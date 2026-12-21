// Runs scripts/backup-supabase.sh and scripts/restore-supabase.sh against the LOCAL stack
// and checks they account for enrollments, grades and invites. Needs `supabase start` and libpq (pg_dump).
import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { cleanupFamilies, cleanupTestUsers, createTestUser, uniqueEmail } from './test-helpers';

function localEnv(): Record<string, string> {
  const out = spawnSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8' }).stdout ?? '';
  const vars: Record<string, string> = {};
  for (const line of out.split('\n')) {
    const m = line.match(/^([A-Z_0-9]+)="?(.*?)"?$/);
    if (m) vars[m[1]] = m[2];
  }
  if (!/^postgres(ql)?:\/\/[^@]+@(127\.0\.0\.1|localhost):/.test(vars.DB_URL ?? '')) {
    throw new Error('Local Supabase stack not running (or DB_URL is not local).');
  }
  return vars;
}

const root = path.resolve(__dirname, '../../..');
const families: string[] = [];
const work = mkdtempSync(path.join(tmpdir(), 'mhs-backup-test-'));
const LIBPQ_PATH = `/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH ?? ''}`;
const scratchDbs: string[] = [];

/** Runs one statement with psql against a local database URL and returns its text output. */
function psql(url: string, sql: string): string {
  const r = spawnSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql], {
    encoding: 'utf8',
    env: { ...process.env, PATH: LIBPQ_PATH, PGSSLMODE: 'prefer' },
  });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  return r.stdout.trim();
}

/** The same URL pointing at another database on the same local server. */
function withDb(url: string, db: string): string {
  const u = new URL(url);
  u.pathname = `/${db}`;
  return u.toString();
}

afterAll(async () => {
  rmSync(work, { recursive: true, force: true });
  // TODO(test): localEnv() throws if the stack is down, which skips the family and user
  // cleanup below; run the cleanup first or guard this.
  const env = localEnv();
  for (const db of scratchDbs) psql(env.DB_URL, `drop database if exists ${db} with (force)`);
  await cleanupFamilies(families);
  await cleanupTestUsers();
});

describe('backup and restore scripts', () => {
  it('the backup reports enrollments and grades, and restore counts them when refusing a non-empty target', async () => {
    const env = localEnv();
    const { client } = await createTestUser(uniqueEmail('backup'));
    const { data: familyId } = await client.rpc('ensure_family');
    families.push(familyId!);
    const { data: child } = await client
      .from('children')
      .insert({ family_id: familyId!, display_name: 'Kid', class_of: 2029 })
      .select()
      .single();
    const id = randomUUID();
    const saved = await client.rpc('save_enrollments', {
      p_child: child!.id,
      p_removes: [],
      p_upserts: [{
        id, grade_level: 9, position: 0, course_id: 'geom-h', name: 'Geometry Honors', credits: 5,
        level: 'honors', department: 'math', fulfills: ['Math', 'Geometry'], term: 'full-year',
        confirmed: false, level_override: null,
      }],
    });
    expect(saved.error).toBeNull();
    const graded = await client
      .from('grades')
      .upsert({ enrollment_id: id, period: 'MP1', percent: 92.5, source: 'manual' }, { onConflict: 'enrollment_id,period' });
    expect(graded.error).toBeNull();
    const invite = await client.rpc('create_invite', { p_role: 'parent' });
    expect(invite.error).toBeNull();

    const base = { NODE_ENV: 'test' as const, PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', PGSSLMODE: 'prefer' };
    const backup = spawnSync('bash', [path.join(root, 'scripts/backup-supabase.sh')], {
      encoding: 'utf8',
      env: {
        ...base,
        SUPABASE_DB_URL: env.DB_URL,
        SUPABASE_URL: env.API_URL,
        SUPABASE_SERVICE_KEY: env.SERVICE_ROLE_KEY ?? env.SECRET_KEY,
        BACKUP_ROOT: work,
      },
    });
    expect(backup.status, backup.stderr).toBe(0);
    const dir = path.join(work, readdirSync(work).find((d) => !d.startsWith('.'))!);
    const manifest = readFileSync(path.join(dir, 'manifest.txt'), 'utf8');
    const count = Number(manifest.match(/^rows\.enrollments: (\d+)$/m)?.[1]);
    expect(count).toBeGreaterThanOrEqual(1);
    const grades = Number(manifest.match(/^rows\.grades: (\d+)$/m)?.[1]);
    expect(grades).toBeGreaterThanOrEqual(1);
    const invites = Number(manifest.match(/^rows\.family_invites: (\d+)$/m)?.[1]);
    expect(invites).toBeGreaterThanOrEqual(1);
    const data = readFileSync(path.join(dir, 'data.sql'), 'utf8');
    expect(data).toContain(id);
    expect(data).toMatch(/^COPY public\.grades /m);

    // The local stack has rows (this test just added some), so restore refuses before it
    // writes anything, and says enrollments and grades are among what it counted.
    const restore = spawnSync('bash', [path.join(root, 'scripts/restore-supabase.sh'), dir, '--yes'], {
      encoding: 'utf8',
      env: {
        ...base,
        TARGET_DB_URL: env.DB_URL,
        SUPABASE_URL: env.API_URL,
        SUPABASE_SERVICE_KEY: env.SERVICE_ROLE_KEY ?? env.SECRET_KEY,
      },
    });
    expect(restore.status).not.toBe(0);
    expect(restore.stderr).toMatch(/refusing: target already has \d+ rows\/objects \(.*enrollments, grades, invites.*\)/);
  });

  it('a full restore succeeds with a stale grade and keeps its timestamps', async () => {
    const env = localEnv();
    const { client, userId } = await createTestUser(uniqueEmail('restore'));
    const { data: familyId } = await client.rpc('ensure_family');
    families.push(familyId!);
    const { data: child } = await client
      .from('children')
      .insert({ family_id: familyId!, display_name: 'Kid', class_of: 2029 })
      .select()
      .single();
    const id = randomUUID();
    const saved = await client.rpc('save_enrollments', {
      p_child: child!.id,
      p_removes: [],
      p_upserts: [{
        id, grade_level: 9, position: 0, course_id: null, name: 'Robotics', credits: 2.5,
        level: 'academic', department: 'custom', fulfills: [], term: 'quarter',
        confirmed: false, level_override: null,
      }],
    });
    expect(saved.error).toBeNull();
    expect((await client.from('enrollments').update({ quarter_period: 'MP2' }).eq('id', id)).error).toBeNull();
    const graded = await client.from('grades').insert({ enrollment_id: id, period: 'MP2', percent: 94 });
    expect(graded.error).toBeNull();
    // The family then moves the course to MP3: the MP2 grade stays, and no longer fits.
    expect((await client.from('enrollments').update({ quarter_period: 'MP3' }).eq('id', id)).error).toBeNull();

    const stamp = `select to_char(updated_at at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS.US') || ' ' || updated_by || ' ' || percent
                   from public.grades where enrollment_id = '${id}' and period = 'MP2'`;
    const before = psql(env.DB_URL, stamp);
    // Sessions aren't backed up, so the stored date is what keeps a restored account from the purge.
    const activity = `select last_active_at at time zone 'utc' from public.user_activity where user_id = '${userId}'`;
    psql(env.DB_URL, `insert into public.user_activity values ('${userId}', '2026-05-04 03:02:01+00')`);
    expect(before).not.toBe('');

    const base = { NODE_ENV: 'test' as const, PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', PGSSLMODE: 'prefer' };
    const root2 = mkdtempSync(path.join(work, 'restore-'));
    const backup = spawnSync('bash', [path.join(root, 'scripts/backup-supabase.sh')], {
      encoding: 'utf8',
      env: {
        ...base,
        SUPABASE_DB_URL: env.DB_URL,
        SUPABASE_URL: env.API_URL,
        SUPABASE_SERVICE_KEY: env.SERVICE_ROLE_KEY ?? env.SECRET_KEY,
        BACKUP_ROOT: root2,
      },
    });
    expect(backup.status, backup.stderr).toBe(0);
    const dir = path.join(root2, readdirSync(root2).find((d) => !d.startsWith('.'))!);

    // A fresh, empty target: a scratch database on the local server with the stack's schema
    // (auth, storage, public, private) and no rows. Restore refuses a non-empty target, and
    // other test files are using the stack's own database.
    const db = `restore_test_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    scratchDbs.push(db);
    psql(env.DB_URL, `create database ${db}`);
    const target = withDb(env.DB_URL, db);
    const schemaFile = path.join(root2, 'schema-all.sql');
    const pgEnv = { ...process.env, PATH: LIBPQ_PATH, PGSSLMODE: 'prefer' };
    const dump = spawnSync('pg_dump', [env.DB_URL, '--schema-only', '--no-owner', '--no-privileges', '-f', schemaFile], { encoding: 'utf8', env: pgEnv });
    expect(dump.status, dump.stderr).toBe(0);
    // Not ON_ERROR_STOP: a few Supabase-internal statements (setting log_min_messages) need a
    // superuser and fail harmlessly.
    spawnSync('psql', [target, '-q', '-f', schemaFile], { encoding: 'utf8', env: pgEnv });
    expect(psql(target, 'select count(*) from public.grades')).toBe('0');

    const restore = spawnSync('bash', [path.join(root, 'scripts/restore-supabase.sh'), dir, '--yes'], {
      encoding: 'utf8',
      env: {
        ...base,
        TARGET_DB_URL: target,
        SUPABASE_URL: env.API_URL,
        SUPABASE_SERVICE_KEY: env.SERVICE_ROLE_KEY ?? env.SECRET_KEY,
      },
    });
    expect(restore.status, restore.stderr).toBe(0);
    expect(psql(target, stamp)).toBe(before);
    expect(psql(target, activity)).toBe('2026-05-04 03:02:01');
    expect(psql(target, `select quarter_period from public.enrollments where id = '${id}'`)).toBe('MP3');
  });
});
