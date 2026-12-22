// Runs the backup, restore and photo sweep scripts against the LOCAL stack. Needs
// `supabase start`, libpq (pg_dump) and age. The encryption key is made here and thrown away.
import { afterAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { cleanupFamilies, cleanupTestUsers, createTestUser, JPEG, serviceClient, uniqueEmail } from './test-helpers';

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

// The PATH launchd gives a job: the scripts must find age, psql and pg_dump themselves.
const LAUNCHD_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
const BUCKET = 'child-photos';

function age(tool: 'age' | 'age-keygen', args: string[], input?: string) {
  return spawnSync(tool, args, { input, env: { ...process.env, PATH: LIBPQ_PATH }, maxBuffer: 1 << 28 });
}
// The real key is post-quantum too. It stays in memory: age reads it from stdin.
const ageKey = age('age-keygen', []).stdout.toString();
const recipientFile = path.join(work, 'recipient.txt');
writeFileSync(recipientFile, age('age-keygen', ['-y', '-'], ageKey).stdout);

type Vars = Record<string, string>;

function runScript(name: string, args: string[], vars: Vars) {
  return spawnSync('/bin/bash', [path.join(root, 'scripts', name), ...args], {
    encoding: 'utf8',
    env: { NODE_ENV: 'test', PATH: LAUNCHD_PATH, HOME: work, PGSSLMODE: 'prefer', ...vars },
  });
}

function stackVars(): Vars {
  const env = localEnv();
  return {
    SUPABASE_DB_URL: env.DB_URL,
    SUPABASE_URL: env.API_URL,
    SUPABASE_SERVICE_KEY: env.SERVICE_ROLE_KEY ?? env.SECRET_KEY,
  };
}

function runBackup(backupRoot: string, vars: Vars = {}) {
  return runScript('backup-supabase.sh', [], {
    ...stackVars(), BACKUP_ROOT: backupRoot, BACKUP_RECIPIENT_FILE: recipientFile, ...vars,
  });
}

function runSweep(vars: Vars = {}) {
  return runScript('sweep-orphan-photos.sh', [], { ...stackVars(), ...vars });
}

const newRoot = (label: string) => mkdtempSync(path.join(work, `${label}-`));

function archiveIn(dir: string): string {
  const names = readdirSync(dir).filter((f) => f.endsWith('.tar.age'));
  expect(names).toHaveLength(1);
  return path.join(dir, names[0]);
}

/** Decrypts and unpacks an archive into a new folder. */
function unpack(archive: string): string {
  const out = newRoot('unpacked');
  const plain = age('age', ['-d', '-i', '-', archive], ageKey);
  expect(plain.status, plain.stderr.toString()).toBe(0);
  const tar = spawnSync('tar', ['-xf', '-', '-C', out], { input: plain.stdout });
  expect(tar.status, tar.stderr.toString()).toBe(0);
  return out;
}

/** The local date N days ago, as the scripts name their files. */
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const two = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** An empty database on the local server, dropped at the end. */
function scratchDb(url: string): string {
  const db = `restore_test_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  scratchDbs.push(db);
  psql(url, `create database ${db}`);
  return withDb(url, db);
}

/** A scratch database with the stack's schema (auth, storage, public, private) and no rows. */
function emptyCopy(url: string): string {
  const target = scratchDb(url);
  const schemaFile = path.join(newRoot('schema'), 'schema-all.sql');
  const pgEnv = { ...process.env, PATH: LIBPQ_PATH, PGSSLMODE: 'prefer' };
  const dump = spawnSync('pg_dump', [url, '--schema-only', '--no-owner', '--no-privileges', '-f', schemaFile], { encoding: 'utf8', env: pgEnv });
  expect(dump.status, dump.stderr).toBe(0);
  // Not ON_ERROR_STOP: a few Supabase-internal statements (setting log_min_messages) need a
  // superuser and fail harmlessly.
  spawnSync('psql', [target, '-q', '-f', schemaFile], { encoding: 'utf8', env: pgEnv });
  return target;
}

/**
 * A stand-in storage server in its own process (the scripts run synchronously). `answer` is the
 * body of a function of (method, prefix) that returns the JSON to send, or undefined to never answer.
 */
async function withServer(answer: string, run: (url: string, methods: () => string[]) => void | Promise<void>) {
  const seen = path.join(newRoot('server'), 'methods.txt');
  const server = spawn(process.execPath, ['-e', `
    const fs = require('fs');
    const answer = new Function('method', 'prefix', ${JSON.stringify(answer)});
    require('http').createServer((q, s) => {
      let body = '';
      q.on('data', (d) => { body += d; }).on('end', () => {
        fs.appendFileSync(${JSON.stringify(seen)}, q.method + '\\n');
        const out = answer(q.method, JSON.parse(body || '{}').prefix);
        if (out !== undefined) s.end(JSON.stringify(out));
      });
    }).listen(0, '127.0.0.1', function () { console.log(this.address().port); });`]);
  try {
    const port = await new Promise<string>((ok) => server.stdout.once('data', (d) => ok(String(d).trim())));
    await run(`http://127.0.0.1:${port}`, () => readFileSync(seen, 'utf8').trim().split('\n'));
  } finally {
    server.kill();
  }
}

/** Uploads a photo, optionally making it look `hoursOld` hours old. */
async function putPhoto(name: string, hoursOld = 0): Promise<void> {
  const { error } = await serviceClient().storage.from(BUCKET).upload(name, JPEG, { contentType: 'image/jpeg' });
  expect(error).toBeNull();
  if (hoursOld) agePhotos([name], hoursOld);
}

/** Replica mode skips the trigger that would set updated_at back to now. */
function agePhotos(names: string[], hoursOld: number): void {
  psql(localEnv().DB_URL, `set session_replication_role = replica;
    update storage.objects set created_at = now() - interval '${hoursOld} hours', updated_at = now() - interval '${hoursOld} hours'
    where bucket_id = '${BUCKET}' and name in (${names.map((n) => `'${n}'`).join(',')})`);
}

function photoExists(name: string): boolean {
  return psql(localEnv().DB_URL, `select count(*) from storage.objects where bucket_id = '${BUCKET}' and name = '${name}'`) === '1';
}

/** An orphan path. Its made-up family goes on the cleanup list, which removes the photo. */
function orphanPath(): string {
  const fid = randomUUID();
  families.push(fid);
  return `${fid}/${randomUUID()}.jpg`;
}

async function newChild(label: string) {
  const { client, userId } = await createTestUser(uniqueEmail(label));
  const { data: familyId } = await client.rpc('ensure_family');
  families.push(familyId!);
  const { data: child } = await client
    .from('children')
    .insert({ family_id: familyId!, display_name: 'Kid', class_of: 2029 })
    .select()
    .single();
  return { client, userId, familyId: familyId!, childId: child!.id, photo: `${familyId}/${child!.id}.jpg` };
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

    const backupRoot = newRoot('backup');
    const backup = runBackup(backupRoot);
    expect(backup.status, backup.stderr).toBe(0);
    const dir = unpack(archiveIn(backupRoot));
    const manifest = readFileSync(path.join(dir, 'manifest.txt'), 'utf8');
    const count = Number(manifest.match(/^rows\.enrollments: (\d+)$/m)?.[1]);
    expect(count).toBeGreaterThanOrEqual(1);
    const grades = Number(manifest.match(/^rows\.grades: (\d+)$/m)?.[1]);
    expect(grades).toBeGreaterThanOrEqual(1);
    const invites = Number(manifest.match(/^rows\.family_invites: (\d+)$/m)?.[1]);
    expect(invites).toBeGreaterThanOrEqual(1);
    expect(Number(manifest.match(/^rows\.user_activity: (\d+)$/m)?.[1])).toBeGreaterThanOrEqual(0);
    expect(Number(manifest.match(/^rows\.terms_acceptances: (\d+)$/m)?.[1])).toBeGreaterThanOrEqual(0);
    const data = readFileSync(path.join(dir, 'data.sql'), 'utf8');
    expect(data).toContain(id);
    expect(data).toMatch(/^COPY public\.grades /m);

    // The local stack has rows (this test just added some), so restore refuses before it
    // writes anything, and says enrollments and grades are among what it counted.
    // An unpacked folder is still accepted, up to that refusal.
    const restore = runScript('restore-supabase.sh', [dir, '--yes'], { ...stackVars(), TARGET_DB_URL: env.DB_URL });
    expect(restore.status).not.toBe(0);
    expect(restore.stderr).toMatch(/refusing: target already has \d+ rows\/objects \(.*enrollments, grades, invites.*\)/);
  });

  it('backup, reset, restore from the encrypted archive (a stale grade and every timestamp survive)', async () => {
    const env = localEnv();
    const { client, userId, childId, photo } = await newChild('restore');
    const id = randomUUID();
    const saved = await client.rpc('save_enrollments', {
      p_child: childId,
      p_removes: [],
      p_upserts: [{
        id, grade_level: 9, position: 0, course_id: null, name: 'Robotics', credits: 2.5,
        level: 'academic', department: 'custom', fulfills: [], term: 'quarter',
        confirmed: false, level_override: null,
      }],
    });
    expect(saved.error).toBeNull();
    expect((await client.from('enrollments').update({ quarter_period: 'MP2' }).eq('id', id)).error).toBeNull();
    const graded = await client.from('grades').insert({ enrollment_id: id, period: 'MP2', letter: 'B' });
    expect(graded.error).toBeNull();
    expect((await client.from('enrollments').update({ final_letter: 'A' }).eq('id', id)).error).toBeNull();
    // The family then moves the course to MP3: the MP2 grade stays, and no longer fits.
    expect((await client.from('enrollments').update({ quarter_period: 'MP3' }).eq('id', id)).error).toBeNull();

    const stamp = `select to_char(updated_at at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS.US') || ' ' || updated_by || ' ' || letter
                   from public.grades where enrollment_id = '${id}' and period = 'MP2'`;
    const before = psql(env.DB_URL, stamp);
    // Sessions aren't backed up, so the stored date is what keeps a restored account from the purge.
    const activity = `select last_active_at at time zone 'utc' from public.user_activity where user_id = '${userId}'`;
    psql(env.DB_URL, `insert into public.user_activity values ('${userId}', '2026-05-04 03:02:01+00')`);
    expect(before).not.toBe('');

    await putPhoto(photo);
    expect((await client.from('children').update({ photo_path: photo }).eq('id', childId)).error).toBeNull();

    const root2 = newRoot('restore');
    const backup = runBackup(root2);
    expect(backup.status, backup.stderr).toBe(0);
    const archive = archiveIn(root2);
    await serviceClient().storage.from(BUCKET).remove([photo]);
    expect(photoExists(photo)).toBe(false);

    // Restore refuses a non-empty target, and other test files use the stack's own database.
    const target = emptyCopy(env.DB_URL);
    expect(psql(target, 'select count(*) from public.grades')).toBe('0');

    const tmp = newRoot('tmp');
    const restoreWith = (vars: Vars) =>
      runScript('restore-supabase.sh', [archive, '--yes'], { ...stackVars(), TARGET_DB_URL: target, TMPDIR: tmp, ...vars });

    const noKey = restoreWith({});
    expect(noKey.status).not.toBe(0);
    expect(noKey.stderr).toMatch(/BACKUP_AGE_KEY is not set/);
    const wrongKey = restoreWith({ BACKUP_AGE_KEY: age('age-keygen', []).stdout.toString() });
    expect(wrongKey.status).not.toBe(0);
    expect(wrongKey.stderr).toMatch(/could not decrypt/);
    const cut = path.join(newRoot('cut'), 'cut.tar.age');
    const whole = readFileSync(archive);
    writeFileSync(cut, whole.subarray(0, whole.length - 100));
    const truncated = runScript('restore-supabase.sh', [cut, '--yes'], {
      ...stackVars(), TARGET_DB_URL: target, TMPDIR: tmp, BACKUP_AGE_KEY: ageKey,
    });
    expect(truncated.status).not.toBe(0);
    expect(truncated.stderr).toMatch(/could not decrypt.*Nothing was restored/);
    expect(psql(target, 'select (select count(*) from public.children) + (select count(*) from auth.users)')).toBe('0');
    expect(photoExists(photo)).toBe(false);
    expect(readdirSync(tmp)).toEqual([]);

    const restore = restoreWith({ BACKUP_AGE_KEY: ageKey });
    expect(restore.status, restore.stderr).toBe(0);
    expect(restore.stdout + restore.stderr).not.toContain('AGE-SECRET-KEY');
    expect(readdirSync(tmp)).toEqual([]); // the decrypted copy is gone
    const restored = await serviceClient().storage.from(BUCKET).download(photo);
    expect(new Uint8Array(await restored.data!.arrayBuffer())).toEqual(new Uint8Array(await JPEG.arrayBuffer()));
    expect(psql(target, stamp)).toBe(before);
    expect(psql(target, activity)).toBe('2026-05-04 03:02:01');
    expect(psql(target, `select quarter_period || final_letter from public.enrollments where id = '${id}'`)).toBe('MP3A');
  });
  it('a backup leaves only an encrypted archive and a manifest', async () => {
    const { client, childId, photo } = await newChild('encrypted');
    await putPhoto(photo);
    expect((await client.from('children').update({ photo_path: photo }).eq('id', childId)).error).toBeNull();
    const dir = newRoot('only');
    const r = runBackup(dir);
    expect(r.status, r.stderr).toBe(0);
    const today = daysAgo(0);
    expect(readdirSync(dir).sort()).toEqual([`${today}.manifest.txt`, `${today}.tar.age`]);
    for (const f of readdirSync(dir)) expect(statSync(path.join(dir, f)).mode & 0o077).toBe(0);

    // Counts, dates and sizes only: no ids, emails or names.
    const manifest = readFileSync(path.join(dir, `${today}.manifest.txt`), 'utf8');
    for (const line of manifest.trim().split('\n')) expect(line).toMatch(/^[a-z_.]+: [0-9TZ:-]+$/);

    // The archive holds the photo, and no macOS "._" files.
    const out = unpack(archiveIn(dir));
    expect(existsSync(path.join(out, 'photos', photo))).toBe(true);
    const names = readdirSync(out, { recursive: true }).map(String);
    expect(names.filter((n) => path.basename(n).startsWith('._'))).toEqual([]);

    // A second run on the same day replaces the first.
    const again = runBackup(dir);
    expect(again.status, again.stderr).toBe(0);
    expect(readdirSync(dir).sort()).toEqual([`${today}.manifest.txt`, `${today}.tar.age`]);
  }, 60000);

  it('the archive cannot be opened without the key', async () => {
    const { childId } = await newChild('locked');
    const dir = newRoot('locked');
    expect(runBackup(dir).status).toBe(0);
    const archive = archiveIn(dir);
    const raw = readFileSync(archive);
    expect(raw.subarray(0, 21).toString()).toBe('age-encryption.org/v1');
    expect(raw.includes(childId)).toBe(false);
    expect(readFileSync(path.join(unpack(archive), 'data.sql'), 'utf8')).toContain(childId);
    const other = age('age', ['-d', '-i', '-', archive], age('age-keygen', []).stdout.toString());
    expect(other.status).not.toBe(0);
    expect(other.stdout).toHaveLength(0);
  });

  it('a failed encryption leaves no plaintext and keeps older backups', () => {
    const dir = newRoot('failed');
    const old = [`${daysAgo(90)}.tar.age`, `${daysAgo(90)}.manifest.txt`, `${daysAgo(0)}.tar.age`];
    for (const f of old) writeFileSync(path.join(dir, f), 'earlier');
    const bad = path.join(work, 'bad-recipient.txt');
    writeFileSync(bad, 'age1notakey\n');
    const r = runBackup(dir, { BACKUP_RECIPIENT_FILE: bad });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/encryption failed/);
    expect(readdirSync(dir).sort()).toEqual([...old].sort());
    for (const f of old) expect(readFileSync(path.join(dir, f), 'utf8')).toBe('earlier');

    const missing = runBackup(dir, { BACKUP_RECIPIENT_FILE: path.join(work, 'nope.txt') });
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toMatch(/recipient file/);
  });

  it('backups older than 56 days are pruned, but only after a good new one', () => {
    const dir = newRoot('prune');
    const pair = (n: number) => [`${daysAgo(n)}.manifest.txt`, `${daysAgo(n)}.tar.age`];
    const others = ['2020-01-01.tar.age.bak', 'notes.txt'];
    for (const f of [...pair(1), ...pair(55), ...pair(57), ...pair(300), ...others]) writeFileSync(path.join(dir, f), 'x');
    // An old unencrypted folder isn't ours to delete.
    mkdirSync(path.join(dir, '2020-01-01'));
    const before = readdirSync(dir).sort();

    expect(runBackup(dir, { SUPABASE_SERVICE_KEY: 'wrong' }).status).not.toBe(0);
    expect(readdirSync(dir).sort()).toEqual(before);

    const good = runBackup(dir);
    expect(good.status, good.stderr).toBe(0);
    expect(readdirSync(dir).sort()).toEqual([...pair(0), ...pair(1), ...pair(55), ...others, '2020-01-01'].sort());
  });

  it('only the newest 8 backups are kept', () => {
    const dir = newRoot('keep');
    for (let n = 1; n <= 10; n++) writeFileSync(path.join(dir, `${daysAgo(n)}.tar.age`), 'x');
    const r = runBackup(dir);
    expect(r.status, r.stderr).toBe(0);
    const kept = readdirSync(dir).filter((f) => f.endsWith('.tar.age')).sort();
    expect(kept).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((n) => `${daysAgo(n)}.tar.age`).sort());
  });

  it('a backup clears plaintext left by a killed run, but not a run in progress', () => {
    const dir = newRoot('stale');
    const stale = path.join(dir, `.partial-${daysAgo(7)}.abc123`);
    const live = path.join(dir, `.partial-${daysAgo(0)}.abc123`);
    for (const d of [stale, live]) {
      mkdirSync(d);
      writeFileSync(path.join(d, 'data.sql'), 'x');
    }
    spawnSync('touch', ['-t', `${daysAgo(7).replace(/-/g, '')}0400`, stale]);
    // Even a run that then fails clears it.
    expect(runBackup(dir, { SUPABASE_SERVICE_KEY: 'wrong' }).status).not.toBe(0);
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(live)).toBe(true);
  });

  it('a count that fails stops the backup', () => {
    const db = emptyCopy(localEnv().DB_URL);
    psql(db, 'drop table public.user_activity cascade');
    const dir = newRoot('count');
    expect(runBackup(dir, { SUPABASE_DB_URL: db }).status).not.toBe(0);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('a missing tool is named', () => {
    const r = spawnSync('/bin/bash', ['-c', '. "$1"; need_tools jq no-such-tool', 'sh', path.join(root, 'scripts/_common.sh')], { encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/missing tool: no-such-tool/);
  });
});

// The sweep lists the bucket one folder per request, which takes a while on a busy machine.
describe('orphan photo sweep', { timeout: 120000 }, () => {

  it('the sweep deletes a photo with no child row and keeps the others', async () => {
    const { photo } = await newChild('sweep');
    await putPhoto(photo, 48); // photo_path is still null, as when the row update failed
    const orphan = orphanPath();
    await putPhoto(orphan, 48);
    const odd = `${orphan.split('/')[0]}/notes.jpg`; // not a photo name the site can write
    await putPhoto(odd, 48);
    const r = runSweep();
    expect(r.status, r.stderr).toBe(0);
    expect(photoExists(orphan)).toBe(false);
    expect(photoExists(photo)).toBe(true);
    expect(photoExists(odd)).toBe(true);
    expect(r.stdout).toMatch(/WARNING: \d+ object/);
  });

  it('the sweep keeps an orphan younger than 24 hours', async () => {
    await newChild('young'); // with no child rows at all the sweep refuses
    const [fresh, young, old] = [orphanPath(), orphanPath(), orphanPath()];
    await putPhoto(fresh);
    await putPhoto(young, 23);
    await putPhoto(old, 25);
    const r = runSweep();
    expect(r.status, r.stderr).toBe(0);
    expect(photoExists(fresh)).toBe(true);
    expect(photoExists(young)).toBe(true);
    expect(photoExists(old)).toBe(false);
  });

  it('a failed query deletes nothing', async () => {
    const orphan = orphanPath();
    await putPhoto(orphan, 48);
    const { DB_URL } = localEnv();
    const refused = (vars: Vars, message: RegExp) => {
      const r = runSweep(vars);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(message);
      expect(photoExists(orphan)).toBe(true);
    };
    // No children table.
    const db = scratchDb(DB_URL);
    refused({ SUPABASE_DB_URL: db }, /children query failed/);
    // Rows that don't make a photo path.
    psql(db, 'create table public.children (id uuid, family_id uuid); insert into public.children values (gen_random_uuid(), null)');
    refused({ SUPABASE_DB_URL: db }, /children query .*not understood/);
    // Rows hidden by row-level security would look like an empty table. authenticator can log in
    // on the local stack, and the policy-less table shows it nothing.
    psql(db, `truncate public.children; alter table public.children enable row level security;
      grant select on public.children to public`);
    const limited = new URL(db);
    limited.username = 'authenticator';
    refused({ SUPABASE_DB_URL: limited.toString() }, /children query failed/);
    refused({ SUPABASE_DB_URL: 'postgres://postgres:wrong@127.0.0.1:1/postgres' }, /children query failed/);
    refused({ SUPABASE_SERVICE_KEY: 'wrong' }, /listing failed/);
    refused({ MAX_ORPHANS: 'lots' }, /MAX_ORPHANS/);
    refused({ SUPABASE_URL: 'https://abcdefgh.supabase.co' }, /not the same project/);
  });

  it('a listing that is not a list deletes nothing', async () => {
    await withServer(`return { message: 'busy' }`, (url, methods) => {
      const r = runSweep({ SUPABASE_URL: url });
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/listing failed/);
      expect(methods()).toEqual(['POST']);
    });
  });

  it('a photo listed twice is not an orphan', async () => {
    const [fid, id] = [randomUUID(), randomUUID()];
    const db = scratchDb(localEnv().DB_URL);
    psql(db, `create table public.children (id uuid, family_id uuid); insert into public.children values ('${id}', '${fid}')`);
    const photo = `{ name: '${id}.jpg', id: 'x', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' }`;
    await withServer(
      `if (method === 'DELETE') return [{}];
       return prefix ? [${photo}, ${photo}] : [{ name: '${fid}', id: null }];`,
      (url, methods) => {
        const r = runSweep({ SUPABASE_DB_URL: db, SUPABASE_URL: url });
        expect(r.status, r.stderr).toBe(0);
        expect(r.stdout).toMatch(/nothing to delete \(0 orphaned/);
        expect(r.stdout).not.toMatch(/WARNING/);
        expect(methods()).toEqual(['POST', 'POST']);
      },
    );
  });

  it('no child rows at all is refused, unless ALLOW_EMPTY_CHILDREN=1', async () => {
    const orphan = orphanPath();
    await putPhoto(orphan, 48);
    const db = scratchDb(localEnv().DB_URL);
    psql(db, 'create table public.children (id uuid, family_id uuid)');
    for (const vars of [{}, { ALLOW_EMPTY_CHILDREN: '0' }] as Vars[]) {
      const r = runSweep({ SUPABASE_DB_URL: db, ...vars });
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/no child rows.*ALLOW_EMPTY_CHILDREN=1/);
      expect(photoExists(orphan)).toBe(true);
    }

    // The override lifts this check only.
    const limited = runSweep({ SUPABASE_DB_URL: db, ALLOW_EMPTY_CHILDREN: '1', MAX_ORPHANS: '0' });
    expect(limited.status).not.toBe(0);
    expect(limited.stderr).toMatch(/more than the limit of 0/);
    const young = orphanPath();
    await putPhoto(young);
    const r = runSweep({ SUPABASE_DB_URL: db, ALLOW_EMPTY_CHILDREN: '1' });
    expect(r.status, r.stderr).toBe(0);
    expect(photoExists(orphan)).toBe(false);
    expect(photoExists(young)).toBe(true);

    // With no photos there is nothing to lose, so an empty table is fine.
    await withServer('return []', (url) => {
      const none = runSweep({ SUPABASE_DB_URL: db, SUPABASE_URL: url });
      expect(none.status, none.stderr).toBe(0);
    });
  });

  it('child rows that vanish before the delete are refused', async () => {
    const orphan = orphanPath();
    await putPhoto(orphan, 48);
    const db = scratchDb(localEnv().DB_URL);
    psql(db, `create sequence public.reads;
      create view public.children as select gen_random_uuid() as id, gen_random_uuid() as family_id where nextval('public.reads') = 1`);
    const r = runSweep({ SUPABASE_DB_URL: db });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/no child rows/);
    expect(psql(db, 'select last_value from public.reads')).toBe('2');
    expect(photoExists(orphan)).toBe(true);
  });

  it('more than 25 orphans is refused', async () => {
    await newChild('limit');
    // 101 folders, so the listing also needs a second page.
    const orphans = Array.from({ length: 101 }, orphanPath);
    await Promise.all(orphans.map((o) => putPhoto(o)));
    agePhotos(orphans, 48);
    const left = () => psql(localEnv().DB_URL, `select count(*) from storage.objects where name in (${orphans.map((n) => `'${n}'`).join(',')})`);
    const r = runSweep();
    expect(r.status).not.toBe(0);
    expect(Number(r.stderr.match(/refusing: (\d+) photos/)?.[1])).toBeGreaterThanOrEqual(101);
    expect(left()).toBe('101');

    // An empty children table looks the same, and is refused the same way.
    const db = scratchDb(localEnv().DB_URL);
    psql(db, 'create table public.children (id uuid, family_id uuid)');
    expect(runSweep({ SUPABASE_DB_URL: db, ALLOW_EMPTY_CHILDREN: '1' }).status).not.toBe(0);
    expect(left()).toBe('101');

    // A person who has looked can raise the limit.
    const raised = runSweep({ MAX_ORPHANS: '1000' });
    expect(raised.status, raised.stderr).toBe(0);
    expect(left()).toBe('0');
  }, 180000);

  it('the child rows are checked again just before deleting', async () => {
    const photo = orphanPath();
    await putPhoto(photo, 48);
    const [fid, id] = photo.replace('.jpg', '').split('/');
    // A children view that lacks this photo's row the first time it is read and has it after that.
    const db = scratchDb(localEnv().DB_URL);
    psql(db, `create sequence public.reads;
      create view public.children as select gen_random_uuid() as id, gen_random_uuid() as family_id
      union all select '${id}'::uuid as id, '${fid}'::uuid as family_id where nextval('public.reads') > 1`);
    const r = runSweep({ SUPABASE_DB_URL: db });
    expect(r.status, r.stderr).toBe(0);
    expect(psql(db, 'select last_value from public.reads')).toBe('2');
    expect(photoExists(photo)).toBe(true);
  });
});

describe('run-backup.sh', () => {
  /** Runs the launchd entry point with stand-ins for op and the notification. */
  function runJob(failing: string) {
    return runWithOp((calls) => `for last; do :; done; echo "$last" >> '${calls}'; [ "$last" != '${failing}' ]`);
  }

  function runWithOp(op: (calls: string) => string, vars: Vars = {}) {
    const dir = newRoot('job');
    const calls = path.join(dir, 'calls.txt');
    const script = (name: string, body: string) => {
      const file = path.join(dir, name);
      writeFileSync(file, `#!/bin/bash\n${body}\n`);
      chmodSync(file, 0o755);
      return file;
    };
    const r = runScript('run-backup.sh', [], {
      OP_SERVICE_ACCOUNT_TOKEN: 'not-a-token',
      OP_BIN: script('op', op(calls)),
      OSASCRIPT_BIN: script('osascript', `echo "notify: $*" >> '${calls}'`),
      ...vars,
    });
    return { status: r.status, out: r.stdout, calls: readFileSync(calls, 'utf8').trim().split('\n') };
  }

  it('the sweep runs after a good backup', () => {
    const job = runJob('');
    expect(job.status).toBe(0);
    expect(job.calls).toEqual(['scripts/backup-supabase.sh', 'scripts/sweep-orphan-photos.sh']);
  });

  it('a failed backup notifies and skips the sweep', () => {
    const job = runJob('scripts/backup-supabase.sh');
    expect(job.status).not.toBe(0);
    expect(job.out).toMatch(/BACKUP FAILED: the backup/);
    expect(job.calls).toEqual(['scripts/backup-supabase.sh', expect.stringMatching(/^notify: .*the backup/)]);
  });

  it('a failed sweep notifies too', () => {
    const job = runJob('scripts/sweep-orphan-photos.sh');
    expect(job.status).not.toBe(0);
    expect(job.out).toMatch(/BACKUP FAILED: the photo sweep/);
    expect(job.calls[2]).toMatch(/^notify: .*the photo sweep/);
  });
  it('a timed-out backup leaves no plaintext when op forwards the signal too', async () => {
    // Storage never answers, so the backup hangs with the database dump already on disk.
    await withServer('return undefined', (url) => {
      const dir = newRoot('timeout');
      // The stand-in adds many files, so deleting takes a while, and passes TERM on again and again.
      const job = runWithOp((calls) => `
        for last; do :; done
        "$last" & child=$!
        # Each repeat reaches the whole group, so it also hits whatever the script is running then.
        trap 'trap "" TERM; for i in 1 2 3 4 5 6 7 8; do kill -TERM 0; perl -e "select(undef,undef,undef,0.03)"; done; wait $child; exit 143' TERM
        until [ -s "$(echo '${dir}'/.partial-*/contents/data.sql)" ]; do sleep 0.05; done
        cd '${dir}'/.partial-*/contents/photos && touch $(seq 1 5000) && echo filled >> '${calls}'
        wait $child`, { ...stackVars(), SUPABASE_URL: url, BACKUP_ROOT: dir, BACKUP_RECIPIENT_FILE: recipientFile, TIME_LIMIT_SECS: '4' });
      expect(job.status).not.toBe(0);
      expect(job.out).toMatch(/the backup was stopped/);
      expect(job.calls).toEqual(['filled', expect.stringMatching(/^notify: /)]);
      expect(readdirSync(dir)).toEqual([]);
    });
  });

  it('a stopped script gets time to clean up, even when op is already gone', () => {
    // op dies on the first signal; the script under it needs 6 seconds to clean up.
    const job = runWithOp((calls) => `
      ( trap 'sleep 6; echo cleaned >> "${calls}"; exit 143' TERM; while :; do sleep 0.1; done ) &
      wait`, { TIME_LIMIT_SECS: '1' });
    expect(job.status).not.toBe(0);
    expect(job.calls).toEqual(['cleaned', expect.stringMatching(/^notify: /)]);
  });
});
