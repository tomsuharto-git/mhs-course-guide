// Runs scripts/backup-supabase.sh and scripts/restore-supabase.sh against the LOCAL stack
// and checks they account for enrollments and grades. Needs `supabase start` and libpq (pg_dump).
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

afterAll(async () => {
  rmSync(work, { recursive: true, force: true });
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
    expect(restore.stderr).toMatch(/refusing: target already has \d+ rows\/objects \(.*enrollments, grades.*\)/);
  });
});
