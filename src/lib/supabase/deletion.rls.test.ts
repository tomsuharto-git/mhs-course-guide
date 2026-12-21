// Tries to break 20261224000001_account_deletion.sql: deleting an account (and the family, when
// its last parent goes), and the daily job that records activity and purges accounts unused for
// four years.
// Needs the local stack: run `supabase start`, then `npm run test:db`.
import { afterAll, describe, expect, test } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  anonClient,
  cleanupFamilies,
  cleanupTestUsers,
  createTestUser,
  JPEG,
  serviceClient,
  uniqueEmail,
  type TestClient,
} from './test-helpers';

const BUCKET = 'child-photos';
const CHANGED = 'Your family changed. Reload the page.';
const families: string[] = [];

type Preview = { deletes_family: boolean; children: { id: string; name: string }[]; student_logins: number };
type User = { client: TestClient; userId: string; email: string };

const svc = () => serviceClient();

// ---------------------------------------------------------------------------
// psql, for what the API can't reach: the auth, cron and private schemas
// ---------------------------------------------------------------------------

const PSQL_PATH = `/opt/homebrew/opt/libpq/bin:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH ?? ''}`;
const psqlOpts = { env: { ...process.env, PATH: PSQL_PATH, PGSSLMODE: 'prefer' } };
let dbUrl: string | undefined;

function psqlArgs(sql: string): string[] {
  if (!dbUrl) {
    const out = spawnSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8' }).stdout ?? '';
    dbUrl = out.match(/^DB_URL="?(.*?)"?$/m)?.[1];
    if (!/^postgres(ql)?:\/\/[^@]+@(127\.0\.0\.1|localhost):/.test(dbUrl ?? '')) {
      dbUrl = undefined;
      throw new Error('Local Supabase stack not running (or DB_URL is not local).');
    }
  }
  return [dbUrl!, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql];
}

function psql(sql: string): string {
  const r = spawnSync('psql', psqlArgs(sql), { ...psqlOpts, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  return r.stdout.trim();
}

/** Makes an account look last used `ago` (a Postgres interval): sign-in, creation, sessions, stored value. */
function age(userId: string, ago: string) {
  psql(`
    update auth.users set created_at = now() - interval '${ago}', last_sign_in_at = now() - interval '${ago}'
      where id = '${userId}';
    update auth.sessions set created_at = now() - interval '${ago}', updated_at = now() - interval '${ago}',
      refreshed_at = (now() - interval '${ago}') at time zone 'UTC' where user_id = '${userId}';
    update public.user_activity set last_active_at = now() - interval '${ago}' where user_id = '${userId}';`);
}

/**
 * Holds a family's lock in another session, starts `calls`, and lets go only once every one of
 * them is waiting on it. `sql` runs in the holding session just before it commits.
 */
async function raceOnFamilyLock<T>(familyId: string, calls: (() => PromiseLike<T>)[], sql = ''): Promise<T[]> {
  const key = `hashtext('members:${familyId}')`;
  const locks = (granted: boolean) =>
    Number(psql(`select count(*) from pg_locks where locktype = 'advisory' and objsubid = 1
      and objid::bigint = (${key}::bigint & 4294967295) and granted = ${granted}`));
  const holder = spawn('psql', psqlArgs(
    `begin; select pg_advisory_xact_lock(${key}); select pg_sleep(2); ${sql} commit;`), psqlOpts);
  const closed = new Promise<number | null>((resolve) => holder.on('close', resolve));
  await expect.poll(() => locks(true), { timeout: 1500 }).toBe(1);
  const running = Promise.all(calls.map((c) => c()));
  await expect.poll(() => locks(false), { timeout: 1500 }).toBe(calls.length);
  const results = await running;
  expect(await closed).toBe(0);
  return results;
}

const purge = () => Number(psql('select private.purge_inactive_accounts()'));
/** The stored activity date, or '' when there is none. */
const stored = (id: string) => psql(`select last_active_at from public.user_activity where user_id = '${id}'`);
const userExists = (id: string) => psql(`select count(*) from auth.users where id = '${id}'`) === '1';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

async function newUser(label: string, fullName?: string): Promise<User> {
  const email = uniqueEmail(label);
  const { client, userId } = await createTestUser(email, { fullName });
  return { client, userId, email };
}

/** A signed-in user who is the sole parent of a new family. */
async function newParent(label: string) {
  const u = await newUser(label);
  const { data, error } = await u.client.rpc('ensure_family');
  if (error || !data) throw new Error(`ensure_family failed: ${error?.message}`);
  families.push(data);
  return { ...u, familyId: data as string };
}

async function addChild(client: TestClient, familyId: string, name = 'Kid') {
  const { data, error } = await client
    .from('children')
    .insert({ family_id: familyId, display_name: name, class_of: 2029 })
    .select()
    .single();
  if (error || !data) throw new Error(`addChild failed: ${error?.message}`);
  return data.id as string;
}

async function invite(client: TestClient, childId?: string) {
  const { data, error } = await client.rpc('create_invite', {
    p_role: childId ? 'student' : 'parent',
    ...(childId ? { p_child_id: childId } : {}),
  });
  if (error || !data) throw new Error(`create_invite failed: ${error?.message}`);
  return data as unknown as { id: string; token: string };
}

/** A new user who joins through a real invite: a co-parent, or the student for `childId`. */
async function join(parent: TestClient, label: string, childId?: string, fullName?: string) {
  const u = await newUser(label, fullName);
  const { token } = await invite(parent, childId);
  const { error } = await u.client.rpc('accept_invite', { p_token: token });
  if (error) throw new Error(`accept_invite failed: ${error.message}`);
  return u;
}

function enrollment() {
  return {
    id: randomUUID(), grade_level: 9, position: 0, course_id: null, name: 'English I', credits: 5,
    level: 'academic', department: 'english', fulfills: ['ELA'], term: 'full-year', confirmed: false,
    level_override: null,
  };
}

/** One course with an MP1 grade of 93; returns the enrollment id. */
async function addGradedCourse(client: TestClient, childId: string) {
  const row = enrollment();
  const saved = await client.rpc('save_enrollments', { p_child: childId, p_removes: [], p_upserts: [row] });
  if (saved.error) throw new Error(`save_enrollments failed: ${saved.error.message}`);
  const g = await client.from('grades').insert({ enrollment_id: row.id, period: 'MP1', percent: 93 });
  if (g.error) throw new Error(`grade failed: ${g.error.message}`);
  return row.id;
}

async function preview(client: TestClient) {
  const { data, error } = await client.rpc('delete_account_preview');
  if (error) throw new Error(`delete_account_preview failed: ${error.message}`);
  return data as unknown as Preview;
}

const deleteAccount = (client: TestClient, ids: string[]) => client.rpc('delete_account', { p_child_ids: ids });

/** Previews, then deletes exactly what the preview named, as the page does. */
async function mustDelete(client: TestClient) {
  const p = await preview(client);
  const { error } = await deleteAccount(client, p.children.map((c) => c.id));
  expect(error).toBeNull();
}

async function membership(userId: string) {
  const { data, error } = await svc().from('family_members').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function familyExists(id: string) {
  const { data, error } = await svc().from('families').select('id').eq('id', id);
  if (error) throw new Error(error.message);
  return data.length === 1;
}

async function childIds(familyId: string) {
  const { data, error } = await svc().from('children').select('id').eq('family_id', familyId);
  if (error) throw new Error(error.message);
  return data.map((c) => c.id).sort();
}

async function gradeOf(enrollmentId: string) {
  const { data, error } = await svc().from('grades').select('percent').eq('enrollment_id', enrollmentId);
  if (error) throw new Error(error.message);
  return data.map((g) => Number(g.percent));
}

afterAll(async () => {
  await cleanupFamilies(families);
  await cleanupTestUsers();
});

// ---------------------------------------------------------------------------
// delete_account
// ---------------------------------------------------------------------------

describe('delete_account', () => {
  test('a sole parent deletes everything', async () => {
    const A = await newParent('del');
    const bystander = await newParent('del-by');
    const otherChild = await addChild(bystander.client, bystander.familyId);
    const otherCourse = await addGradedCourse(bystander.client, otherChild);
    const child = await addChild(A.client, A.familyId, 'Ann');
    const course = await addGradedCourse(A.client, child);
    const inv = await invite(A.client);
    // A sign-in flow in progress for each (no foreign key to users, so no cascade).
    for (const u of [A, bystander]) {
      psql(`insert into auth.flow_state (id, user_id, provider_type, authentication_method)
        values (gen_random_uuid(), '${u.userId}', 'google', 'pkce')`);
    }

    await mustDelete(A.client);

    expect(await familyExists(A.familyId)).toBe(false);
    expect(await childIds(A.familyId)).toEqual([]);
    expect((await svc().from('enrollments').select('id').eq('id', course)).data).toEqual([]);
    expect(await gradeOf(course)).toEqual([]);
    expect((await svc().from('family_invites').select('id').eq('id', inv.id)).data).toEqual([]);
    expect(await membership(A.userId)).toBeNull();
    expect(userExists(A.userId)).toBe(false);
    for (const table of ['sessions', 'identities', 'refresh_tokens', 'flow_state']) {
      expect(psql(`select count(*) from auth.${table} where user_id::text = '${A.userId}'`)).toBe('0');
    }

    // Nobody else is touched.
    expect(userExists(bystander.userId)).toBe(true);
    expect(psql(`select count(*) from auth.flow_state where user_id = '${bystander.userId}'`)).toBe('1');
    expect(await childIds(bystander.familyId)).toEqual([otherChild]);
    expect(await gradeOf(otherCourse)).toEqual([93]);
  });

  test('preview names the children and counts student logins', async () => {
    const A = await newParent('pv');
    expect(await preview(A.client)).toEqual({ deletes_family: true, children: [], student_logins: 0 });

    const ann = await addChild(A.client, A.familyId, 'Ann');
    const ben = await addChild(A.client, A.familyId, 'Ben');
    const S = await join(A.client, 'pv-s', ann);
    expect(await preview(A.client)).toEqual({
      deletes_family: true,
      children: [{ id: ann, name: 'Ann' }, { id: ben, name: 'Ben' }],
      student_logins: 1,
    });

    const stays = { deletes_family: false, children: [], student_logins: 0 };
    expect(await preview(S.client)).toEqual(stays);
    const B = await join(A.client, 'pv-b');
    expect(await preview(A.client)).toEqual(stays);
    expect(await preview(B.client)).toEqual(stays);
    // Previewing changes nothing.
    expect(await childIds(A.familyId)).toEqual([ann, ben].sort());
  });

  test("a co-parent's deletion leaves the family's data working", async () => {
    const A = await newParent('co');
    const child = await addChild(A.client, A.familyId, 'Ann');
    const B = await join(A.client, 'co-b');
    // B, who will leave, uploaded the photo, typed the grade and sent an invite.
    const photo = `${A.familyId}/${child}.jpg`;
    expect((await B.client.storage.from(BUCKET).upload(photo, JPEG, { contentType: 'image/jpeg' })).error).toBeNull();
    expect((await B.client.from('children').update({ photo_path: photo }).eq('id', child)).error).toBeNull();
    const course = await addGradedCourse(B.client, child);
    const open = await invite(B.client);
    const kept = await invite(A.client);

    await mustDelete(B.client);

    expect(userExists(B.userId)).toBe(false);
    expect((await A.client.from('family_members').select('user_id')).data).toEqual([{ user_id: A.userId }]);
    expect((await A.client.from('children').select('id, photo_path')).data).toEqual([{ id: child, photo_path: photo }]);
    const file = await A.client.storage.from(BUCKET).download(photo);
    expect(file.error).toBeNull();
    expect(file.data?.size).toBe(JPEG.size);
    const grades = await A.client.from('grades').select('percent').eq('enrollment_id', course);
    expect(grades.data?.map((g) => Number(g.percent))).toEqual([93]);
    // Still editable, not just readable.
    expect((await A.client.from('grades').update({ percent: 95 }).eq('enrollment_id', course)).error).toBeNull();
    expect(await gradeOf(course)).toEqual([95]);

    const invites = await svc().from('family_invites').select('id').in('id', [open.id, kept.id]);
    expect(invites.data).toEqual([{ id: kept.id }]);
    const late = await newUser('co-late');
    const joined = await late.client.rpc('accept_invite', { p_token: open.token });
    expect(joined.error?.message).toBe('This invite link is not valid.');
  });

  test("a student's deletion keeps the child, plan and grades", async () => {
    const A = await newParent('st');
    const child = await addChild(A.client, A.familyId, 'Ann');
    const S = await join(A.client, 'st-s', child);
    const course = await addGradedCourse(S.client, child);

    await mustDelete(S.client);

    expect(userExists(S.userId)).toBe(false);
    expect(await membership(S.userId)).toBeNull();
    expect((await A.client.from('children').select('id')).data).toEqual([{ id: child }]);
    expect((await A.client.from('enrollments').select('id')).data).toEqual([{ id: course }]);
    expect(await gradeOf(course)).toEqual([93]);
  });

  test("the last parent's deletion gives a linked student a new empty family", async () => {
    const A = await newParent('ls');
    const child = await addChild(A.client, A.familyId, 'Ann');
    const S = await join(A.client, 'ls-s', child, 'Ann Student');

    await mustDelete(A.client);

    expect(await familyExists(A.familyId)).toBe(false);
    expect(await childIds(A.familyId)).toEqual([]);
    expect(userExists(S.userId)).toBe(true);
    const m = await membership(S.userId);
    families.push(m!.family_id);
    expect(m!.family_id).not.toBe(A.familyId);
    expect(m).toMatchObject({ role: 'parent', child_id: null, display_name: 'Ann Student', email: S.email });
    // The student's session keeps working, on the new family.
    expect((await S.client.rpc('ensure_family')).data).toBe(m!.family_id);
    expect((await S.client.from('children').select('id')).data).toEqual([]);
  });

  test('a changed family refuses the delete', async () => {
    const A = await newParent('ch');
    const ann = await addChild(A.client, A.familyId, 'Ann');
    const shown = (await preview(A.client)).children.map((c) => c.id);
    const ben = await addChild(A.client, A.familyId, 'Ben');

    const unchanged = async (ids: string[]) => {
      const { error } = await deleteAccount(A.client, ids);
      expect(error?.code).toBe('P0001');
      expect(error?.message).toBe(CHANGED);
      expect(userExists(A.userId)).toBe(true);
      expect((await membership(A.userId))?.family_id).toBe(A.familyId);
      expect(await childIds(A.familyId)).toEqual([ann, ben].sort());
    };
    await unchanged(shown); // a child added since
    await unchanged([]);
    await unchanged([ann, ben, randomUUID()]); // a child that isn't there (any more)
    await unchanged([ann, ann]); // a set, not a count
    await unchanged(null as unknown as string[]);

    // A co-parent joined since: the family would now stay, which isn't what the dialog said.
    const B = await join(A.client, 'ch-b');
    await unchanged([ann, ben]);

    // Order and repeats don't matter once the set is right.
    expect((await deleteAccount(B.client, [])).error).toBeNull();
    expect((await deleteAccount(A.client, [ben, ann, ben])).error).toBeNull();
    expect(await familyExists(A.familyId)).toBe(false);
  });

  test('both parents deleting at once never leaves a family without a parent', async () => {
    const A = await newParent('bo');
    const child = await addChild(A.client, A.familyId);
    const B = await join(A.client, 'bo-b');

    // Both have read "there is another parent" by the time either can go on.
    const results = await raceOnFamilyLock(A.familyId, [
      () => deleteAccount(A.client, []),
      () => deleteAccount(B.client, []),
    ]);
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    expect(results.find((r) => r.error)?.error?.message).toBe(CHANGED);

    const { data: left } = await svc().from('family_members').select('user_id, role').eq('family_id', A.familyId);
    const survivor = results[0].error ? A : B;
    expect(left).toEqual([{ user_id: survivor.userId, role: 'parent' }]);
    expect(await childIds(A.familyId)).toEqual([child]);
  });

  test('a student who joins while the delete waits is not swept up in it', async () => {
    const A = await newParent('sj');
    const child = await addChild(A.client, A.familyId);
    const S = await newUser('sj-s');
    const [res] = await raceOnFamilyLock(
      A.familyId,
      [() => deleteAccount(A.client, [child])],
      `insert into public.family_members (family_id, user_id, role, child_id)
         values ('${A.familyId}', '${S.userId}', 'student', '${child}');`,
    );
    expect(res.error?.message).toBe(CHANGED);
    expect(await childIds(A.familyId)).toEqual([child]);
    expect(await membership(S.userId)).toMatchObject({ family_id: A.familyId, role: 'student' });
  });

  test("a deleted user's old token can do nothing", async () => {
    const A = await newParent('old');
    const child = await addChild(A.client, A.familyId);
    await mustDelete(A.client);
    const count = () => psql('select count(*) from public.families');
    const before = count();

    expect((await A.client.rpc('ensure_family')).error).not.toBeNull();
    const save = await A.client.rpc('save_enrollments', { p_child: child, p_removes: [], p_upserts: [enrollment()] });
    expect(save.error?.code).toBe('42501');
    const kid = await A.client.from('children').insert({ family_id: A.familyId, display_name: 'X', class_of: 2029 });
    expect(kid.error).not.toBeNull();
    expect((await A.client.rpc('create_invite', { p_role: 'parent' })).error?.code).toBe('42501');
    expect((await A.client.rpc('leave_family')).error).not.toBeNull();
    const up = await A.client.storage.from(BUCKET)
      .upload(`${A.familyId}/${child}.jpg`, JPEG, { contentType: 'image/jpeg' });
    expect(up.error).not.toBeNull();
    // Nor join another family with a link it was sent.
    const B = await newParent('old-b');
    const inv = await invite(B.client);
    expect((await A.client.rpc('accept_invite', { p_token: inv.token })).error).not.toBeNull();
    expect((await svc().from('family_invites').select('used_at').eq('id', inv.id).single()).data?.used_at).toBeNull();

    expect(Number(count())).toBe(Number(before) + 1); // B's family only
    expect(await membership(A.userId)).toBeNull();
  });

  test('a user who never got a family can delete their login', async () => {
    const U = await newUser('nofam');
    await mustDelete(U.client);
    expect(userExists(U.userId)).toBe(false);
  });

  test('auth audit entries for the user are removed', async () => {
    const A = await newParent('au');
    const B = await newParent('au-b');
    const entries = (u: User) =>
      Number(psql(`select count(*) from auth.audit_log_entries
        where payload::text like '%${u.userId}%' or payload::text like '%${u.email}%'`));
    // One as the actor (login) and one as the subject (created by the admin API).
    expect(entries(A)).toBeGreaterThanOrEqual(2);
    const others = entries(B);

    await mustDelete(A.client);
    expect(entries(A)).toBe(0);
    expect(entries(B)).toBe(others);
  });

  test('anon cannot execute either RPC; authenticated cannot execute the private functions', async () => {
    const anon = anonClient();
    expect((await anon.rpc('delete_account_preview')).error?.code).toBe('42501');
    expect((await deleteAccount(anon, [])).error?.code).toBe('42501');

    const fns = psql(`select p.oid::regprocedure from pg_proc p
      where p.pronamespace = 'private'::regnamespace
        and p.proname in ('delete_user', 'last_active', 'purge_inactive_accounts')`).split('\n');
    expect(fns).toHaveLength(3);
    for (const fn of fns) {
      for (const role of ['anon', 'authenticated']) {
        expect(psql(`select has_function_privilege('${role}', '${fn}', 'execute')`), `${role} ${fn}`).toBe('f');
      }
    }
  });
});

// ---------------------------------------------------------------------------
// purge_inactive_accounts
// ---------------------------------------------------------------------------

describe('purge_inactive_accounts', () => {
  test('purge deletes an account inactive for four years and one day, and keeps one at three years 364 days', async () => {
    const gone = await newParent('pu-gone');
    const kept = await newParent('pu-kept');
    const goneChild = await addChild(gone.client, gone.familyId);
    const course = await addGradedCourse(gone.client, goneChild);
    const keptChild = await addChild(kept.client, kept.familyId);
    age(gone.userId, '4 years 1 day');
    age(kept.userId, '3 years 364 days');

    expect(purge()).toBe(1);
    expect(userExists(gone.userId)).toBe(false);
    expect(await familyExists(gone.familyId)).toBe(false);
    expect(await gradeOf(course)).toEqual([]);
    expect(userExists(kept.userId)).toBe(true);
    expect(await childIds(kept.familyId)).toEqual([keptChild]);
  });

  test('a refreshed session counts as activity', async () => {
    const A = await newParent('pu-ref');
    age(A.userId, '5 years');
    expect((await A.client.auth.refreshSession()).error).toBeNull();
    // The refresh didn't move the sign-in date, so only the session shows the activity.
    expect(psql(`select last_sign_in_at < now() - interval '4 years' from auth.users where id = '${A.userId}'`)).toBe('t');

    expect(purge()).toBe(0);
    expect(userExists(A.userId)).toBe(true);

    // refreshed_at alone is enough (without the date that run stored).
    psql(`delete from public.user_activity where user_id = '${A.userId}';
          update auth.sessions set updated_at = now() - interval '5 years' where user_id = '${A.userId}'`);
    expect(purge()).toBe(0);
    expect(userExists(A.userId)).toBe(true);
  });

  test('purge keeps an inactive last parent while a linked student is active', async () => {
    const A = await newParent('pu-ls');
    const child = await addChild(A.client, A.familyId);
    const B = await join(A.client, 'pu-ls-b');
    const S = await join(A.client, 'pu-ls-s', child);
    age(A.userId, '6 years');
    age(B.userId, '5 years');

    // Both parents are inactive: one goes as a co-parent, the other is then the last and stays.
    expect(purge()).toBe(1);
    const { data } = await svc().from('family_members').select('role').eq('family_id', A.familyId).order('role');
    expect(data).toEqual([{ role: 'parent' }, { role: 'student' }]);
    expect(purge()).toBe(0);
    expect(await childIds(A.familyId)).toEqual([child]);

    // Once the student is inactive too, everything goes.
    age(S.userId, '5 years');
    expect(purge()).toBe(2);
    expect(await familyExists(A.familyId)).toBe(false);
    for (const u of [A, B, S]) expect(userExists(u.userId)).toBe(false);
  });

  test('purge removes only the inactive co-parent', async () => {
    const A = await newParent('pu-co');
    const child = await addChild(A.client, A.familyId);
    const B = await join(A.client, 'pu-co-b');
    const course = await addGradedCourse(A.client, child);
    age(A.userId, '4 years 1 day');

    expect(purge()).toBe(1);
    expect(userExists(A.userId)).toBe(false);
    expect((await B.client.from('children').select('id')).data).toEqual([{ id: child }]);
    expect(await gradeOf(course)).toEqual([93]);
  });

  test("one account that can't be deleted doesn't stop the rest", async () => {
    const stuck = await newParent('pu-stuck');
    const next = await newParent('pu-next');
    age(stuck.userId, '6 years'); // oldest, so it is tried first
    age(next.userId, '5 years');
    psql(`create function private.test_refuse_delete() returns trigger language plpgsql as
            $f$ begin raise exception 'refused by test'; end $f$;
          create trigger test_refuse_delete before delete on public.families for each row
            when (old.id = '${stuck.familyId}') execute function private.test_refuse_delete();`);
    try {
      expect(purge()).toBe(1);
    } finally {
      psql(`drop trigger test_refuse_delete on public.families; drop function private.test_refuse_delete();`);
    }
    expect(userExists(next.userId)).toBe(false);
    // Everyone's activity was still recorded, and the failed one is untouched, not half deleted.
    expect(stored(stuck.userId)).not.toBe('');
    expect(userExists(stuck.userId)).toBe(true);
    expect((await membership(stuck.userId))?.family_id).toBe(stuck.familyId);
    // The next run tries it again.
    expect(purge()).toBe(1);
    expect(userExists(stuck.userId)).toBe(false);
  });

  test('activity recorded by one run survives signing out, until the stored date is four years old', async () => {
    const A = await newParent('ac-out');
    age(A.userId, '5 years');
    expect((await A.client.auth.refreshSession()).error).toBeNull();
    expect(purge()).toBe(0);
    expect((await A.client.auth.signOut()).error).toBeNull();
    // Nothing live shows the refresh any more.
    expect(psql(`select count(*) from auth.sessions where user_id = '${A.userId}'`)).toBe('0');
    expect(psql(`select greatest(last_sign_in_at, created_at) < now() - interval '4 years'
      from auth.users where id = '${A.userId}'`)).toBe('t');

    expect(purge()).toBe(0);
    expect(userExists(A.userId)).toBe(true);

    psql(`update public.user_activity set last_active_at = now() - interval '4 years 1 day' where user_id = '${A.userId}'`);
    expect(purge()).toBe(1);
    expect(userExists(A.userId)).toBe(false);
  });

  test('a run never lowers a stored value, and raises an older one', async () => {
    const low = await newParent('ac-low');
    const high = await newParent('ac-high');
    purge();
    age(low.userId, '5 years');
    psql(`update public.user_activity set last_active_at = now() - interval '1 year' where user_id = '${low.userId}'`);
    psql(`update public.user_activity set last_active_at = now() - interval '1 year' where user_id = '${high.userId}'`);
    const before = stored(low.userId);

    expect(purge()).toBe(0);
    expect(stored(low.userId)).toBe(before);
    expect(psql(`select last_active_at > now() - interval '1 hour' from public.user_activity
      where user_id = '${high.userId}'`)).toBe('t');
  });

  test('a user being deleted during a run neither blocks nor fails it', async () => {
    const A = await newParent('ac-race');
    const other = await newParent('ac-race-o');
    const key = `hashtext('test:${A.userId}')`;
    const holder = spawn('psql', psqlArgs(`begin; delete from auth.users where id = '${A.userId}';
      select pg_advisory_xact_lock(${key}); select pg_sleep(2); commit;`), psqlOpts);
    const closed = new Promise<number | null>((resolve) => holder.on('close', resolve));
    const deleting = () => psql(`select count(*) from pg_locks where locktype = 'advisory'
      and objid::bigint = (${key}::bigint & 4294967295) and granted`);
    await expect.poll(deleting, { timeout: 1500 }).toBe('1');

    expect(purge()).toBe(0);
    expect(deleting()).toBe('1'); // the run finished while the delete was still open
    expect(stored(other.userId)).not.toBe('');
    expect(await closed).toBe(0);
    expect(stored(A.userId)).toBe('');
  });

  test('anon and authenticated cannot read or write user_activity', async () => {
    const A = await newParent('ac-rls');
    purge();
    const before = stored(A.userId);
    const row = { user_id: A.userId, last_active_at: new Date().toISOString() };
    for (const client of [anonClient(), A.client]) {
      const t = () => client.from('user_activity');
      expect((await t().select('user_id')).error?.code).toBe('42501');
      expect((await t().insert(row)).error?.code).toBe('42501');
      expect((await t().update(row).eq('user_id', A.userId)).error?.code).toBe('42501');
      expect((await t().delete().eq('user_id', A.userId)).error?.code).toBe('42501');
    }
    expect(before).not.toBe('');
    expect(stored(A.userId)).toBe(before);
  });

  test('deleting an account removes its stored activity', async () => {
    const A = await newParent('ac-del');
    const B = await newParent('ac-del-b');
    purge();
    expect(stored(A.userId)).not.toBe('');
    await mustDelete(A.client);
    expect(stored(A.userId)).toBe('');
    expect(stored(B.userId)).not.toBe('');
  });

  test('the purge job is scheduled once a day', () => {
    expect(psql(`select schedule, command, active from cron.job where command like '%purge_inactive_accounts%'`))
      .toBe('17 9 * * *|select private.purge_inactive_accounts()|t');
  });
});
