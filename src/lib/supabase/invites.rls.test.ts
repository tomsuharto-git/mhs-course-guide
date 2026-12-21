// Tries to break the access rules in 20261223000001_invites.sql: family invites, joining a
// family (and moving the joiner's children), leaving, and removing a student.
// Needs the local stack: run `supabase start`, then `npm run test:db`.
import { afterAll, describe, expect, test } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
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
const families: string[] = [];
const INVITE_COLS = 'id, family_id, role, child_id, created_by, created_at, expires_at, used_by, used_at, revoked_at';

type Invite = { id: string; token: string; expires_at: string };
type Preview = {
  role: string | null;
  inviter_name: string | null;
  child_name: string | null;
  moves_children: number;
  status: string;
};
type Accepted = { family_id: string; role: string; child_id: string | null; moved_child_ids: string[] };

const svc = () => serviceClient();

/** A signed-in user with no family yet. */
async function newUser(label: string, fullName?: string) {
  const email = uniqueEmail(label);
  const { client, userId } = await createTestUser(email, { fullName });
  return { client, userId, email };
}

/** A signed-in user who is the sole parent of a new family. */
async function newParent(label: string, fullName?: string) {
  const u = await newUser(label, fullName);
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

async function createInvite(client: TestClient, role: 'parent' | 'student' = 'parent', childId?: string) {
  const res = await client.rpc('create_invite', { p_role: role, ...(childId ? { p_child_id: childId } : {}) });
  return res as { data: Invite | null; error: { code?: string; message: string } | null };
}

async function mustInvite(client: TestClient, role: 'parent' | 'student' = 'parent', childId?: string) {
  const { data, error } = await createInvite(client, role, childId);
  if (error || !data) throw new Error(`create_invite failed: ${error?.message}`);
  return data;
}

async function accept(client: TestClient, token: string) {
  return (await client.rpc('accept_invite', { p_token: token })) as {
    data: Accepted | null;
    error: { code?: string; message: string } | null;
  };
}

async function preview(client: TestClient, token: string) {
  const { data, error } = await client.rpc('invite_preview', { p_token: token });
  if (error) throw new Error(`invite_preview failed: ${error.message}`);
  return data as unknown as Preview;
}

async function inviteRow(id: string) {
  const { data, error } = await svc().from('family_invites').select('*').eq('id', id).single();
  if (error) throw new Error(error.message);
  return data;
}

async function membership(userId: string) {
  const { data } = await svc().from('family_members').select('*').eq('user_id', userId).maybeSingle();
  return data;
}

async function childrenOf(familyId: string) {
  const { data } = await svc().from('children').select('id, family_id').eq('family_id', familyId);
  return (data ?? []).map((c) => c.id).sort();
}

function enrollmentRow(over: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    grade_level: 9,
    position: 0,
    course_id: null,
    name: 'English I',
    credits: 5,
    level: 'academic',
    department: 'english',
    fulfills: ['ELA'],
    term: 'full-year',
    confirmed: false,
    level_override: null,
    ...over,
  };
}

/** Gives a child one enrollment with an MP1 grade; returns the enrollment id. */
async function addGradedCourse(client: TestClient, childId: string) {
  const row = enrollmentRow();
  const saved = await client.rpc('save_enrollments', { p_child: childId, p_removes: [], p_upserts: [row] });
  if (saved.error) throw new Error(`save_enrollments failed: ${saved.error.message}`);
  const g = await client.from('grades').insert({ enrollment_id: row.id, period: 'MP1', percent: 93 });
  if (g.error) throw new Error(`grade failed: ${g.error.message}`);
  return row.id;
}

/** A student linked to a child through a real invite. */
async function joinAsStudent(parent: TestClient, childId: string, label = 'stu') {
  const s = await newUser(label);
  const inv = await mustInvite(parent, 'student', childId);
  const res = await accept(s.client, inv.token);
  if (res.error) throw new Error(`accept failed: ${res.error.message}`);
  return s;
}

/** Tracks the family a user ends up in, so cleanup removes it. */
async function track(userId: string) {
  const m = await membership(userId);
  if (m) families.push(m.family_id);
  return m;
}

afterAll(async () => {
  await cleanupFamilies(families);
  await cleanupTestUsers();
});

// ---------------------------------------------------------------------------
// create
// ---------------------------------------------------------------------------

describe('create_invite', () => {
  test('a parent creates a parent invite: 64-hex token, 7-day expiry, only the hash stored', async () => {
    const A = await newParent('ci');
    const inv = await mustInvite(A.client);
    expect(inv.token).toMatch(/^[0-9a-f]{64}$/);
    const weekFromNow = Date.now() + 7 * 24 * 3600 * 1000;
    expect(Math.abs(new Date(inv.expires_at).getTime() - weekFromNow)).toBeLessThan(60_000);

    const row = await inviteRow(inv.id);
    expect(row.token_hash).toBe(createHash('sha256').update(inv.token, 'utf8').digest('hex'));
    expect(row).toMatchObject({ family_id: A.familyId, role: 'parent', child_id: null, created_by: A.userId });
    expect(row.used_at).toBeNull();
    expect(row.revoked_at).toBeNull();
    for (const v of Object.values(row)) expect(v).not.toBe(inv.token);
  });

  test('a student invite needs a child in the same family', async () => {
    const A = await newParent('cs-a');
    const B = await newParent('cs-b');
    const own = await addChild(A.client, A.familyId, 'Ann');
    const other = await addChild(B.client, B.familyId, 'Ben');

    const refused = await createInvite(A.client, 'student', other);
    expect(['42501', 'P0001']).toContain(refused.error?.code);
    const noChild = await createInvite(A.client, 'student');
    expect(noChild.error).not.toBeNull();
    const parentWithChild = await createInvite(A.client, 'parent', own);
    expect(parentWithChild.error).not.toBeNull();
    const { data: rows } = await svc().from('family_invites').select('id').in('family_id', [A.familyId, B.familyId]);
    expect(rows).toHaveLength(0);

    const ok = await mustInvite(A.client, 'student', own);
    expect((await inviteRow(ok.id)).child_id).toBe(own);
  });

  test('a student, an outsider and anon cannot create invites', async () => {
    const A = await newParent('cx');
    const child = await addChild(A.client, A.familyId);
    const student = await joinAsStudent(A.client, child);
    const outsider = await newUser('cx-out');

    expect((await createInvite(student.client, 'parent')).error?.code).toBe('42501');
    expect((await createInvite(student.client, 'student', child)).error?.code).toBe('42501');
    // A user with no family at all.
    expect((await createInvite(outsider.client, 'parent')).error?.code).toBe('42501');
    expect(await membership(outsider.userId)).toBeNull();
    const anon = await anonClient().rpc('create_invite', { p_role: 'parent' });
    expect(anon.error).not.toBeNull();

    const { data: rows } = await svc().from('family_invites').select('id').eq('family_id', A.familyId);
    expect(rows).toHaveLength(1); // only the student's own invite
  });

  test('an 11th open invite is refused', async () => {
    const A = await newParent('c11');
    const made = await Promise.all(Array.from({ length: 10 }, () => createInvite(A.client)));
    for (const r of made) expect(r.error).toBeNull();
    const eleventh = await createInvite(A.client);
    expect(eleventh.error?.code).toBe('P0001');
    expect(eleventh.error?.message).toBe('A family can have at most 10 open invites.');
    const { data: rows } = await svc().from('family_invites').select('id').eq('family_id', A.familyId);
    expect(rows).toHaveLength(10);

    // A revoked one no longer counts.
    expect((await A.client.rpc('revoke_invite', { p_invite_id: made[0].data!.id })).error).toBeNull();
    expect((await createInvite(A.client)).error).toBeNull();
  });

  test('parents read their invites without token_hash; students and outsiders read none', async () => {
    const A = await newParent('cr');
    const B = await newParent('cr-b');
    const child = await addChild(A.client, A.familyId);
    const inv = await mustInvite(A.client);
    const student = await joinAsStudent(A.client, child);

    const read = await A.client.from('family_invites').select(INVITE_COLS);
    expect(read.error).toBeNull();
    expect(read.data?.map((r) => r.id)).toContain(inv.id);
    expect(read.data?.every((r) => r.family_id === A.familyId)).toBe(true);

    const hash = await A.client.from('family_invites').select('token_hash');
    expect(hash.error?.code).toBe('42501');

    expect((await student.client.from('family_invites').select(INVITE_COLS)).data).toEqual([]);
    expect((await B.client.from('family_invites').select(INVITE_COLS)).data).toEqual([]);
    expect((await anonClient().from('family_invites').select(INVITE_COLS)).error).not.toBeNull();

    // No client writes.
    const upd = await A.client.from('family_invites').update({ revoked_at: new Date().toISOString() }).eq('id', inv.id);
    expect(upd.error).not.toBeNull();
    const del = await A.client.from('family_invites').delete().eq('id', inv.id);
    expect(del.error).not.toBeNull();
    expect((await inviteRow(inv.id)).revoked_at).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// preview
// ---------------------------------------------------------------------------

describe('invite_preview', () => {
  test('invite_preview reports ok with inviter and child names, and changes nothing', async () => {
    const A = await newParent('pv', 'Pat Parent');
    const child = await addChild(A.client, A.familyId, 'Ann');
    const joiner = await newParent('pv-j');
    await addChild(joiner.client, joiner.familyId, 'J1');
    await addChild(joiner.client, joiner.familyId, 'J2');

    const pInv = await mustInvite(A.client, 'parent');
    expect(await preview(joiner.client, pInv.token)).toEqual({
      role: 'parent', inviter_name: 'Pat Parent', child_name: null, moves_children: 2, status: 'ok',
    });
    const sInv = await mustInvite(A.client, 'student', child);
    expect(await preview(joiner.client, sInv.token)).toMatchObject({
      role: 'student', inviter_name: 'Pat Parent', child_name: 'Ann', moves_children: 2, status: 'ok',
    });

    expect((await inviteRow(pInv.id)).used_at).toBeNull();
    expect((await membership(joiner.userId))?.family_id).toBe(joiner.familyId);
    expect(await childrenOf(joiner.familyId)).toHaveLength(2);

    // A member of the family sees already_member.
    expect((await preview(A.client, pInv.token)).status).toBe('already_member');
    // Anon cannot call it at all.
    expect((await anonClient().rpc('invite_preview', { p_token: pInv.token })).error).not.toBeNull();
  });

  test('invite_preview reports expired, used, revoked and invalid', async () => {
    const A = await newParent('pe');
    const viewer = await newUser('pe-v');

    const expired = await mustInvite(A.client);
    await svc().from('family_invites').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', expired.id);
    expect((await preview(viewer.client, expired.token)).status).toBe('expired');

    const used = await mustInvite(A.client);
    const u = await newUser('pe-u');
    expect((await accept(u.client, used.token)).error).toBeNull();
    expect((await preview(viewer.client, used.token)).status).toBe('used');

    const revoked = await mustInvite(A.client);
    expect((await A.client.rpc('revoke_invite', { p_invite_id: revoked.id })).error).toBeNull();
    expect((await preview(viewer.client, revoked.token)).status).toBe('revoked');

    const invalid = await preview(viewer.client, 'f'.repeat(64));
    expect(invalid.status).toBe('invalid');
    expect(invalid.inviter_name).toBeNull();
    expect(invalid.child_name).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// accept
// ---------------------------------------------------------------------------

describe('accept_invite', () => {
  test('a new user joins as a parent and sees the family, its children and members', async () => {
    const A = await newParent('ap');
    const c1 = await addChild(A.client, A.familyId, 'Ann');
    const c2 = await addChild(A.client, A.familyId, 'Abe');
    const inv = await mustInvite(A.client);
    const J = await newUser('ap-j');

    const res = await accept(J.client, inv.token);
    expect(res.error).toBeNull();
    expect(res.data).toEqual({ family_id: A.familyId, role: 'parent', child_id: null, moved_child_ids: [] });

    expect((await J.client.from('families').select('id')).data).toEqual([{ id: A.familyId }]);
    const kids = (await J.client.from('children').select('id')).data?.map((c) => c.id).sort();
    expect(kids).toEqual([c1, c2].sort());
    const members = (await J.client.from('family_members').select('user_id')).data?.map((m) => m.user_id).sort();
    expect(members).toEqual([A.userId, J.userId].sort());

    const row = await inviteRow(inv.id);
    expect(row.used_by).toBe(J.userId);
    expect(row.used_at).not.toBeNull();
    // The new parent can invite too.
    expect((await createInvite(J.client)).error).toBeNull();
  });

  test('a new user joins as a student and sees only that child', async () => {
    const A = await newParent('as');
    const own = await addChild(A.client, A.familyId, 'Ann');
    await addChild(A.client, A.familyId, 'Sib');
    const inv = await mustInvite(A.client, 'student', own);
    const S = await newUser('as-s');

    const res = await accept(S.client, inv.token);
    expect(res.error).toBeNull();
    expect(res.data).toEqual({ family_id: A.familyId, role: 'student', child_id: own, moved_child_ids: [] });

    expect((await S.client.from('children').select('id')).data).toEqual([{ id: own }]);
    expect((await S.client.from('family_members').select('user_id')).data).toEqual([{ user_id: S.userId }]);
    expect((await S.client.from('families').select('id')).data).toEqual([]);
  });

  test('accepting the same token twice concurrently admits one user', async () => {
    const A = await newParent('acc');
    const inv = await mustInvite(A.client);
    const U1 = await newUser('acc-1');
    const U2 = await newUser('acc-2');

    const [r1, r2] = await Promise.all([accept(U1.client, inv.token), accept(U2.client, inv.token)]);
    const ok = [r1, r2].filter((r) => !r.error);
    const bad = [r1, r2].filter((r) => r.error);
    expect(ok).toHaveLength(1);
    expect(bad).toHaveLength(1);
    expect(bad[0].error?.message).toBe('This invite link has already been used.');

    const { data: members } = await svc().from('family_members').select('user_id').eq('family_id', A.familyId);
    expect(members).toHaveLength(2);
    // The loser has no membership at all (never called ensure_family).
    const loser = r1.error ? U1 : U2;
    expect(await membership(loser.userId)).toBeNull();
  });

  test('expired, revoked and used tokens are refused and change nothing', async () => {
    const A = await newParent('ar');
    const J = await newParent('ar-j');
    await addChild(J.client, J.familyId, 'Jo');

    const expired = await mustInvite(A.client);
    await svc().from('family_invites').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', expired.id);
    const revoked = await mustInvite(A.client);
    await A.client.rpc('revoke_invite', { p_invite_id: revoked.id });
    const used = await mustInvite(A.client);
    const first = await newUser('ar-u');
    expect((await accept(first.client, used.token)).error).toBeNull();

    const cases: [string, string][] = [
      [expired.token, 'This invite link has expired.'],
      [revoked.token, 'This invite was cancelled.'],
      [used.token, 'This invite link has already been used.'],
      ['0'.repeat(64), 'This invite link is not valid.'],
    ];
    for (const [token, message] of cases) {
      const r = await accept(J.client, token);
      expect(r.error?.code).toBe('P0001');
      expect(r.error?.message).toBe(message);
    }
    expect((await membership(J.userId))?.family_id).toBe(J.familyId);
    expect(await childrenOf(J.familyId)).toHaveLength(1);
    expect((await inviteRow(expired.id)).used_at).toBeNull();
    expect((await inviteRow(revoked.id)).used_at).toBeNull();
    expect((await inviteRow(used.id)).used_by).toBe(first.userId);
  });

  test('a member of the family is refused and the invite stays open', async () => {
    const A = await newParent('am');
    const inv = await mustInvite(A.client);
    const r = await accept(A.client, inv.token);
    expect(r.error?.code).toBe('P0001');
    expect(r.error?.message).toBe('You are already in this family.');
    expect((await inviteRow(inv.id)).used_at).toBeNull();

    const other = await newUser('am-o');
    expect((await accept(other.client, inv.token)).error).toBeNull();
  });

  test("joining moves the sole member's children and deletes the old family", async () => {
    const A = await newParent('mv');
    const target = await addChild(A.client, A.familyId, 'Ann');
    const J = await newParent('mv-j');
    const k1 = await addChild(J.client, J.familyId, 'K1');
    const k2 = await addChild(J.client, J.familyId, 'K2');
    const e1 = await addGradedCourse(J.client, k1);
    const e2 = await addGradedCourse(J.client, k2);
    // k1 has a photo at {old family}/{k1}.jpg, which no longer fits after the move.
    const oldPhoto = `${J.familyId}/${k1}.jpg`;
    expect((await J.client.storage.from(BUCKET).upload(oldPhoto, JPEG, { contentType: 'image/jpeg' })).error).toBeNull();
    expect((await J.client.from('children').update({ photo_path: oldPhoto }).eq('id', k1)).error).toBeNull();
    // An open student invite in the old family must not block the move.
    await mustInvite(J.client, 'student', k1);

    const inv = await mustInvite(A.client);
    const res = await accept(J.client, inv.token);
    expect(res.error).toBeNull();
    expect(res.data?.family_id).toBe(A.familyId);
    expect([...(res.data?.moved_child_ids ?? [])].sort()).toEqual([k1, k2].sort());

    expect(await childrenOf(A.familyId)).toEqual([target, k1, k2].sort());
    expect(await membership(J.userId)).toMatchObject({ family_id: A.familyId, role: 'parent' });
    const { data: moved } = await svc().from('children').select('photo_path').eq('id', k1).single();
    expect(moved?.photo_path).toBeNull();
    // The old object is left behind (cleanup is a TODO); remove it so the test leaves nothing.
    await svc().storage.from(BUCKET).remove([oldPhoto]);
    const { data: oldFamily } = await svc().from('families').select('id').eq('id', J.familyId);
    expect(oldFamily).toEqual([]);
    const { data: enr } = await svc().from('enrollments').select('id, child_id').in('id', [e1, e2]);
    expect(enr).toHaveLength(2);
    const { data: grades } = await svc().from('grades').select('enrollment_id').in('enrollment_id', [e1, e2]);
    expect(grades).toHaveLength(2);

    // The original parent now sees the moved children, their plans and grades.
    expect((await A.client.from('enrollments').select('id').in('id', [e1, e2])).data).toHaveLength(2);
    expect((await A.client.from('grades').select('enrollment_id').in('enrollment_id', [e1, e2])).data).toHaveLength(2);
  });

  test('joining another family while someone joins yours never deadlocks', async () => {
    // C is alone in family O with an open invite into O; C joins T while J accepts O's invite.
    // Either order is fine; a deadlock (40P01) is not.
    for (let i = 0; i < 5; i++) {
      const T = await newParent(`dl-t${i}`);
      const C = await newParent(`dl-c${i}`);
      await addChild(C.client, C.familyId, 'K');
      const intoO = await mustInvite(C.client);
      const intoT = await mustInvite(T.client);
      const J = await newUser(`dl-j${i}`);

      const [rc, rj] = await Promise.all([accept(C.client, intoT.token), accept(J.client, intoO.token)]);
      expect(rc.error?.code).not.toBe('40P01');
      expect(rj.error?.code).not.toBe('40P01');
      if (!rc.error) {
        // C went first: O and its invites are gone.
        expect(rj.error?.message).toBe('This invite link is not valid.');
        expect(await membership(J.userId)).toBeNull();
      } else {
        // J went first: C now shares O and stays put.
        expect(rj.error).toBeNull();
        expect(rc.error?.message).toBe('You share a family with someone else. Leave it before joining another.');
        expect(await childrenOf(C.familyId)).toHaveLength(1);
      }
    }
  });

  test('a caller who shares a family is refused and nothing moves', async () => {
    const A = await newParent('sh');
    const J = await newParent('sh-j');
    const kid = await addChild(J.client, J.familyId, 'K');
    const coParent = await newUser('sh-co');
    expect((await accept(coParent.client, (await mustInvite(J.client)).token)).error).toBeNull();

    const inv = await mustInvite(A.client);
    const r = await accept(J.client, inv.token);
    expect(r.error?.code).toBe('P0001');
    expect(r.error?.message).toBe('You share a family with someone else. Leave it before joining another.');
    expect(await childrenOf(J.familyId)).toEqual([kid]);
    expect((await membership(J.userId))?.family_id).toBe(J.familyId);
    expect((await inviteRow(inv.id)).used_at).toBeNull();
    expect((await preview(J.client, inv.token)).status).toBe('shared_family');
  });

  test('a linked student in another family is refused', async () => {
    const A = await newParent('ls');
    const B = await newParent('ls-b');
    const kid = await addChild(B.client, B.familyId, 'K');
    const S = await joinAsStudent(B.client, kid);

    const inv = await mustInvite(A.client);
    const r = await accept(S.client, inv.token);
    expect(r.error?.code).toBe('P0001');
    expect(r.error?.message).toBe('You share a family with someone else. Leave it before joining another.');
    expect(await membership(S.userId)).toMatchObject({ family_id: B.familyId, role: 'student', child_id: kid });
    expect((await inviteRow(inv.id)).used_at).toBeNull();
  });

  test('joining that would exceed 6 children is refused', async () => {
    const A = await newParent('six');
    for (let i = 0; i < 5; i++) await addChild(A.client, A.familyId, `A${i}`);
    const J = await newParent('six-j');
    await addChild(J.client, J.familyId, 'J1');
    await addChild(J.client, J.familyId, 'J2');

    const inv = await mustInvite(A.client);
    expect((await preview(J.client, inv.token)).status).toBe('too_many_children');
    const r = await accept(J.client, inv.token);
    expect(r.error?.code).toBe('P0001');
    expect(r.error?.message).toBe('Joining would give the family more than 6 children.');
    expect(await childrenOf(A.familyId)).toHaveLength(5);
    expect(await childrenOf(J.familyId)).toHaveLength(2);
    expect((await membership(J.userId))?.family_id).toBe(J.familyId);
    expect((await inviteRow(inv.id)).used_at).toBeNull();
  });

  test("accept records the joiner's name and email from the sign-in token", async () => {
    const A = await newParent('nm');
    const J = await newUser('nm-j', 'Jamie Joiner');
    expect((await accept(J.client, (await mustInvite(A.client)).token)).error).toBeNull();
    expect(await membership(J.userId)).toMatchObject({ display_name: 'Jamie Joiner', email: J.email });

    // A parent sees it; the joiner can't write it.
    const seen = await A.client.from('family_members').select('display_name, email').eq('user_id', J.userId).single();
    expect(seen.data).toEqual({ display_name: 'Jamie Joiner', email: J.email });
    const write = await J.client.from('family_members').update({ display_name: 'Someone' }).eq('user_id', J.userId);
    expect(write.error).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// revoke, remove, leave
// ---------------------------------------------------------------------------

describe('revoke, remove and leave', () => {
  test('a parent revokes an open invite; it can no longer be accepted', async () => {
    const A = await newParent('rv');
    const B = await newParent('rv-b');
    const inv = await mustInvite(A.client);

    // Another family's parent learns nothing and changes nothing.
    const outsider = await B.client.rpc('revoke_invite', { p_invite_id: inv.id });
    expect(outsider.error?.code).toBe('42501');
    const missing = await B.client.rpc('revoke_invite', { p_invite_id: randomUUID() });
    expect(missing.error?.code).toBe('42501');
    expect((await inviteRow(inv.id)).revoked_at).toBeNull();

    expect((await A.client.rpc('revoke_invite', { p_invite_id: inv.id })).error).toBeNull();
    expect((await inviteRow(inv.id)).revoked_at).not.toBeNull();
    const J = await newUser('rv-j');
    expect((await accept(J.client, inv.token)).error?.message).toBe('This invite was cancelled.');
    expect(await membership(J.userId)).toBeNull();

    // Revoking a used invite does nothing.
    const used = await mustInvite(A.client);
    const U = await newUser('rv-u');
    expect((await accept(U.client, used.token)).error).toBeNull();
    expect((await A.client.rpc('revoke_invite', { p_invite_id: used.id })).error).toBeNull();
    expect((await inviteRow(used.id)).revoked_at).toBeNull();
  });

  test('a parent cannot remove another parent', async () => {
    const A = await newParent('rp');
    const P2 = await newUser('rp-2');
    expect((await accept(P2.client, (await mustInvite(A.client)).token)).error).toBeNull();
    const B = await newParent('rp-b');

    const r = await A.client.rpc('remove_student', { p_user_id: P2.userId });
    expect(r.error?.code).toBe('P0001');
    expect(r.error?.message).toBe('That student is not in your family.');
    expect((await membership(P2.userId))?.family_id).toBe(A.familyId);

    // Someone in another family, or nobody at all: same answer.
    expect((await A.client.rpc('remove_student', { p_user_id: B.userId })).error?.message).toBe(
      'That student is not in your family.',
    );
    expect((await A.client.rpc('remove_student', { p_user_id: randomUUID() })).error?.message).toBe(
      'That student is not in your family.',
    );
  });

  test('a removed student loses access to the child, its plan, grades and photo', async () => {
    const A = await newParent('rs');
    const B = await newParent('rs-b');
    const kid = await addChild(A.client, A.familyId, 'Ann');
    const enr = await addGradedCourse(A.client, kid);
    const p = `${A.familyId}/${kid}.jpg`;
    expect((await A.client.storage.from(BUCKET).upload(p, JPEG, { contentType: 'image/jpeg' })).error).toBeNull();
    expect((await A.client.from('children').update({ photo_path: p }).eq('id', kid)).error).toBeNull();
    const S = await joinAsStudent(A.client, kid, 'rs-s');
    expect((await S.client.storage.from(BUCKET).download(p)).error).toBeNull();

    // Not a parent: refused before anything is checked.
    const otherKid = await addChild(B.client, B.familyId, 'Ben');
    const S2 = await joinAsStudent(B.client, otherKid, 'rs-s2');
    expect((await S.client.rpc('remove_student', { p_user_id: S.userId })).error?.code).toBe('42501');
    expect((await B.client.rpc('remove_student', { p_user_id: S.userId })).error?.message).toBe(
      'That student is not in your family.',
    );
    expect((await S2.client.rpc('remove_student', { p_user_id: S.userId })).error?.code).toBe('42501');
    expect((await membership(S.userId))?.family_id).toBe(A.familyId);

    expect((await A.client.rpc('remove_student', { p_user_id: S.userId })).error).toBeNull();
    const m = await track(S.userId);

    expect((await S.client.from('children').select('id')).data).toEqual([]);
    expect((await S.client.from('enrollments').select('id')).data).toEqual([]);
    expect((await S.client.from('grades').select('enrollment_id')).data).toEqual([]);
    const save = await S.client.rpc('save_enrollments', { p_child: kid, p_removes: [], p_upserts: [enrollmentRow()] });
    expect(save.error?.code).toBe('42501');
    expect((await S.client.storage.from(BUCKET).download(p)).error).not.toBeNull();

    // The child and its data stay with the family.
    expect(await childrenOf(A.familyId)).toEqual([kid]);
    expect((await svc().from('grades').select('enrollment_id').eq('enrollment_id', enr)).data).toHaveLength(1);
    // The removed student now has their own empty family.
    expect(m).toMatchObject({ role: 'parent', child_id: null });
    expect(m?.family_id).not.toBe(A.familyId);
    expect(await childrenOf(m!.family_id)).toEqual([]);
  });

  test('a student leaves: access ends, the child and its data stay', async () => {
    const A = await newParent('sl');
    const kid = await addChild(A.client, A.familyId, 'Ann');
    const enr = await addGradedCourse(A.client, kid);
    const S = await joinAsStudent(A.client, kid, 'sl-s');

    const { data: newFamily, error } = await S.client.rpc('leave_family');
    expect(error).toBeNull();
    families.push(newFamily as string);
    expect(newFamily).not.toBe(A.familyId);
    expect(await membership(S.userId)).toMatchObject({ family_id: newFamily, role: 'parent', child_id: null });
    expect((await S.client.from('children').select('id')).data).toEqual([]);
    expect((await S.client.from('grades').select('enrollment_id')).data).toEqual([]);
    expect(await childrenOf(A.familyId)).toEqual([kid]);
    expect((await svc().from('grades').select('enrollment_id').eq('enrollment_id', enr)).data).toHaveLength(1);
  });

  test('the last parent cannot leave', async () => {
    const A = await newParent('lp');
    const kid = await addChild(A.client, A.familyId);
    await joinAsStudent(A.client, kid, 'lp-s'); // a student doesn't count as a parent
    const r = await A.client.rpc('leave_family');
    expect(r.error?.code).toBe('P0001');
    expect(r.error?.message).toBe('You are the only parent in this family.');
    expect((await membership(A.userId))?.family_id).toBe(A.familyId);
  });

  test('a parent leaves a two-parent family and gets a new empty family', async () => {
    const A = await newParent('l2');
    const kid = await addChild(A.client, A.familyId);
    const P2 = await newUser('l2-p', 'Second Parent');
    expect((await accept(P2.client, (await mustInvite(A.client)).token)).error).toBeNull();

    const { data: newFamily, error } = await P2.client.rpc('leave_family');
    expect(error).toBeNull();
    families.push(newFamily as string);
    expect(newFamily).not.toBe(A.familyId);
    expect(await membership(P2.userId)).toMatchObject({
      family_id: newFamily, role: 'parent', display_name: 'Second Parent', email: P2.email,
    });
    expect((await P2.client.from('children').select('id')).data).toEqual([]);
    expect((await P2.client.from('families').select('id')).data).toEqual([{ id: newFamily }]);
    expect(await childrenOf(A.familyId)).toEqual([kid]);
    // ensure_family returns the new family.
    expect((await P2.client.rpc('ensure_family')).data).toBe(newFamily);
    // And now A is the last parent again.
    expect((await A.client.rpc('leave_family')).error?.message).toBe('You are the only parent in this family.');
  });

  test("a parent who leaves cancels their open invites", async () => {
    const A = await newParent('lv');
    const P2 = await newUser('lv-p');
    expect((await accept(P2.client, (await mustInvite(A.client)).token)).error).toBeNull();
    const fromP2 = await mustInvite(P2.client);
    const fromA = await mustInvite(A.client);

    const { data: newFamily, error } = await P2.client.rpc('leave_family');
    expect(error).toBeNull();
    families.push(newFamily as string);

    expect((await inviteRow(fromP2.id)).revoked_at).not.toBeNull();
    const J = await newUser('lv-j');
    const r = await accept(J.client, fromP2.token);
    expect(r.error?.code).toBe('P0001');
    expect(r.error?.message).toBe('This invite was cancelled.');
    expect(await membership(J.userId)).toBeNull();
    // The remaining parent's invite still works.
    expect((await inviteRow(fromA.id)).revoked_at).toBeNull();
    expect((await accept(J.client, fromA.token)).error).toBeNull();
  });

  test("ensure_family refreshes the caller's display name and email", async () => {
    const A = await newParent('ef', 'Old Name');
    expect(await membership(A.userId)).toMatchObject({ display_name: 'Old Name', email: A.email });

    const newEmail = uniqueEmail('ef-new');
    const upd = await svc().auth.admin.updateUserById(A.userId, {
      email: newEmail,
      email_confirm: true,
      user_metadata: { full_name: 'New Name' },
    });
    expect(upd.error).toBeNull();
    expect((await A.client.auth.refreshSession()).error).toBeNull();
    expect((await A.client.rpc('ensure_family')).data).toBe(A.familyId);
    expect(await membership(A.userId)).toMatchObject({ display_name: 'New Name', email: newEmail });
  });
});
