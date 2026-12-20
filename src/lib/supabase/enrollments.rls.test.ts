// Tries to break the access rules in 20261221000001_enrollments.sql.
// Needs the local stack: run `supabase start`, then `npm run test:db`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  anonClient,
  cleanupFamilies,
  cleanupTestUsers,
  createTestUser,
  seedStudent,
  serviceClient,
  uniqueEmail,
  type TestClient,
} from './test-helpers';

const families: string[] = [];

async function newParent(label: string) {
  const { client, userId } = await createTestUser(uniqueEmail(label));
  const { data, error } = await client.rpc('ensure_family');
  if (error || !data) throw new Error(`ensure_family failed: ${error?.message}`);
  families.push(data);
  return { client, userId, familyId: data };
}

async function addChild(client: TestClient, familyId: string, name = 'Kid') {
  const { data, error } = await client
    .from('children')
    .insert({ family_id: familyId, display_name: name, class_of: 2029 })
    .select()
    .single();
  if (error || !data) throw new Error(`addChild failed: ${error?.message}`);
  return data;
}

type Upsert = {
  id: string;
  grade_level: number;
  position: number;
  course_id: string | null;
  name: string;
  credits: number;
  level: string;
  department: string;
  fulfills: string[];
  term: string;
  confirmed: boolean;
  level_override: string | null;
};

function enrollment(over: Partial<Upsert> = {}): Upsert {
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

function save(
  client: TestClient,
  child: string,
  upserts: Upsert[],
  removes: string[] = [],
  moves?: Array<{ id: string; position: number }>,
) {
  return client.rpc('save_enrollments', { p_child: child, p_removes: removes, p_upserts: upserts, p_moves: moves });
}

async function rowsFor(child: string) {
  const { data, error } = await serviceClient().from('enrollments').select('*').eq('child_id', child);
  if (error) throw new Error(error.message);
  return data ?? [];
}

let A: Awaited<ReturnType<typeof newParent>>;
let B: Awaited<ReturnType<typeof newParent>>;
let childA: string;
let childB: string;

beforeAll(async () => {
  A = await newParent('ea');
  B = await newParent('eb');
});

// Each test starts with one fresh child per family and no enrollments.
beforeEach(async () => {
  await serviceClient().from('children').delete().in('family_id', [A.familyId, B.familyId]);
  childA = (await addChild(A.client, A.familyId, 'Ann')).id;
  childB = (await addChild(B.client, B.familyId, 'Ben')).id;
});

afterAll(async () => {
  await cleanupFamilies(families);
  await cleanupTestUsers();
});

describe('enrollments: own family', () => {
  it('parent A can save, read, update and remove an enrollment for A\'s child', async () => {
    const e = enrollment({ course_id: 'eng-1', name: 'English I', credits: 5, level: 'honors' });
    const saved = await save(A.client, childA, [e]);
    expect(saved.error).toBeNull();

    const read = await A.client.from('enrollments').select('*').eq('child_id', childA);
    expect(read.error).toBeNull();
    expect(read.data).toHaveLength(1);
    expect(read.data?.[0]).toMatchObject({
      id: e.id,
      child_id: childA,
      grade_level: 9,
      course_id: 'eng-1',
      name: 'English I',
      level: 'honors',
      term: 'full-year',
      confirmed: false,
      updated_by: A.userId,
    });
    expect(Number(read.data?.[0].credits)).toBe(5);

    const upd = await save(A.client, childA, [{ ...e, confirmed: true, position: 3, level_override: 'ap' }]);
    expect(upd.error).toBeNull();
    const after = await rowsFor(childA);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ confirmed: true, position: 3, level_override: 'ap' });

    const rem = await save(A.client, childA, [], [e.id]);
    expect(rem.error).toBeNull();
    expect(await rowsFor(childA)).toHaveLength(0);
  });

  it('removes and upserts in one call, removes first', async () => {
    const old = enrollment({ course_id: 'math-1' });
    expect((await save(A.client, childA, [old])).error).toBeNull();
    // Same (child, grade, course) under a new id: only works if the remove runs first.
    const fresh = enrollment({ course_id: 'math-1' });
    const res = await save(A.client, childA, [fresh], [old.id]);
    expect(res.error).toBeNull();
    const rows = await rowsFor(childA);
    expect(rows.map((r) => r.id)).toEqual([fresh.id]);
  });

  it('a move from a stale tab changes position only: Confirmed stays, a deleted row stays deleted', async () => {
    const a = enrollment({ course_id: 'eng-1', position: 0 });
    const b = enrollment({ course_id: 'math-1', position: 1 });
    const c = enrollment({ course_id: null, name: 'Robotics', position: 2 });
    expect((await save(A.client, childA, [a, b, c])).error).toBeNull();
    // Another parent Confirms b and deletes c.
    expect((await save(A.client, childA, [{ ...b, confirmed: true }], [c.id])).error).toBeNull();

    // The stale tab removes a; b and c move up by position only.
    const res = await save(A.client, childA, [], [a.id], [
      { id: b.id, position: 0 },
      { id: c.id, position: 1 },
    ]);
    expect(res.error).toBeNull();
    const rows = await rowsFor(childA);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: b.id, position: 0, confirmed: true });
  });

  it('a move cannot touch another child\'s row, and a malformed p_moves fails before any remove', async () => {
    const e = enrollment({ position: 4 });
    expect((await save(A.client, childA, [e])).error).toBeNull();
    expect((await save(B.client, childB, [], [], [{ id: e.id, position: 0 }])).error).toBeNull();
    expect(await rowsFor(childA)).toEqual([expect.objectContaining({ id: e.id, position: 4 })]);

    const bad = await A.client.rpc('save_enrollments', {
      p_child: childA, p_removes: [e.id], p_upserts: [], p_moves: { id: e.id, position: 0 },
    });
    expect(bad.error?.code).toBe('22023');
    expect(await rowsFor(childA)).toHaveLength(1);
  });

  it('the same catalog course twice in one grade is refused', async () => {
    const res = await save(A.client, childA, [
      enrollment({ course_id: 'sci-1' }),
      enrollment({ course_id: 'sci-1' }),
    ]);
    expect(res.error?.code).toBe('23505');
    expect(await rowsFor(childA)).toHaveLength(0);
  });

  it('custom courses (no course_id) can repeat', async () => {
    const res = await save(A.client, childA, [enrollment(), enrollment()]);
    expect(res.error).toBeNull();
    expect(await rowsFor(childA)).toHaveLength(2);
  });

  it('rejects out-of-range values', async () => {
    const bad = [
      enrollment({ grade_level: 8 }),
      enrollment({ position: -1 }),
      enrollment({ name: '' }),
      enrollment({ name: 'x'.repeat(121) }),
      enrollment({ credits: 41 }),
      enrollment({ level: 'gifted' }),
      enrollment({ term: 'summer' }),
      enrollment({ level_override: 'gifted' }),
    ];
    for (const e of bad) {
      const res = await save(A.client, childA, [e]);
      expect(res.error?.code, JSON.stringify(e)).toBe('23514');
    }
    expect(await rowsFor(childA)).toHaveLength(0);
  });

  it('a whole save rolls back if one upsert fails', async () => {
    const good = enrollment();
    const res = await save(A.client, childA, [good, enrollment({ grade_level: 13 })]);
    expect(res.error).not.toBeNull();
    expect(await rowsFor(childA)).toHaveLength(0);
  });

  it('a malformed p_upserts fails the save before any remove runs', async () => {
    const e = enrollment();
    expect((await save(A.client, childA, [e])).error).toBeNull();
    const malformed: unknown[] = [{}, { 0: enrollment() }, 'x', 42, true, JSON.stringify([enrollment()])];
    for (const bad of malformed) {
      const res = await A.client.rpc('save_enrollments', {
        p_child: childA,
        p_removes: [e.id],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        p_upserts: bad as any,
      });
      expect(res.error?.code, JSON.stringify(bad)).toBe('22023');
      expect((await rowsFor(childA)).map((r) => r.id), JSON.stringify(bad)).toEqual([e.id]);
    }
    // null and [] are still valid: a pure remove.
    const res = await A.client.rpc('save_enrollments', {
      p_child: childA,
      p_removes: [e.id],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      p_upserts: null as any,
    });
    expect(res.error).toBeNull();
    expect(await rowsFor(childA)).toHaveLength(0);
  });

  it('an existing id cannot switch to a different course', async () => {
    const catalog = enrollment({ course_id: 'eng-1', name: 'English I' });
    const custom = enrollment({ course_id: null, name: 'Robotics club' });
    expect((await save(A.client, childA, [catalog, custom])).error).toBeNull();

    const swaps: Upsert[] = [
      { ...catalog, course_id: 'eng-2', name: 'English II' },
      { ...catalog, course_id: null, name: 'English II' },
      { ...custom, course_id: 'eng-2', name: 'English II' },
    ];
    for (const swap of swaps) {
      const res = await save(A.client, childA, [swap]);
      expect(res.error?.code, JSON.stringify(swap)).toBe('22023');
      expect(res.error?.message).toContain('cannot change course');
    }
    const rows = await rowsFor(childA);
    expect(rows.find((r) => r.id === catalog.id)).toMatchObject({ course_id: 'eng-1', name: 'English I' });
    expect(rows.find((r) => r.id === custom.id)).toMatchObject({ course_id: null, name: 'Robotics club' });

    // Removing the id in the same call and re-adding it as a new course is allowed.
    const reAdd = await save(A.client, childA, [{ ...catalog, course_id: 'eng-2', name: 'English II' }], [catalog.id]);
    expect(reAdd.error).toBeNull();
    expect((await rowsFor(childA)).find((r) => r.id === catalog.id)).toMatchObject({ course_id: 'eng-2' });
  });

  it('retrying the same save is idempotent', async () => {
    const batch = [enrollment({ course_id: 'a' }), enrollment({ course_id: 'b' }), enrollment()];
    expect((await save(A.client, childA, batch)).error).toBeNull();
    expect((await save(A.client, childA, batch)).error).toBeNull();
    const rows = await rowsFor(childA);
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((r) => r.id))).toEqual(new Set(batch.map((e) => e.id)));
    // Removing an id that is already gone is not an error either.
    expect((await save(A.client, childA, [], [batch[0].id])).error).toBeNull();
    expect((await save(A.client, childA, [], [batch[0].id])).error).toBeNull();
    expect(await rowsFor(childA)).toHaveLength(2);
  });

  it('a linked student can read and save their own plan, not a sibling\'s', async () => {
    const sibling = (await addChild(A.client, A.familyId, 'Sib')).id;
    const student = await seedStudent(A.familyId, childA);
    expect((await save(A.client, sibling, [enrollment()])).error).toBeNull();

    expect((await save(student, childA, [enrollment()])).error).toBeNull();
    const own = await student.from('enrollments').select('id');
    expect(own.data).toHaveLength(1);

    const sib = await save(student, sibling, [enrollment()]);
    expect(sib.error?.code).toBe('42501');
    expect(await rowsFor(sibling)).toHaveLength(1);
  });
});

describe('enrollments: another family', () => {
  it('parent B cannot read A\'s enrollments', async () => {
    expect((await save(A.client, childA, [enrollment()])).error).toBeNull();
    const { data, error } = await B.client.from('enrollments').select('*');
    expect(error).toBeNull();
    expect(data).toHaveLength(0);
  });

  it('parent B cannot write them', async () => {
    const e = enrollment();
    expect((await save(A.client, childA, [e])).error).toBeNull();

    // Through the function: refused outright, not a silent no-op.
    const viaRpc = await save(B.client, childA, [enrollment()]);
    expect(viaRpc.error?.code).toBe('42501');
    const overwrite = await save(B.client, childA, [{ ...e, name: 'Hacked' }]);
    expect(overwrite.error?.code).toBe('42501');
    const remove = await save(B.client, childA, [], [e.id]);
    expect(remove.error?.code).toBe('42501');

    // Directly against the table.
    const ins = await B.client.from('enrollments').insert({ ...enrollment(), child_id: childA });
    expect(ins.error?.code).toBe('42501');
    const upd = await B.client.from('enrollments').update({ name: 'Hacked' }).eq('id', e.id).select();
    expect(upd.data ?? []).toHaveLength(0);
    const del = await B.client.from('enrollments').delete().eq('id', e.id).select();
    expect(del.data ?? []).toHaveLength(0);

    const rows = await rowsFor(childA);
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('English I');
  });

  it('B removing A\'s enrollment id under B\'s own child deletes nothing', async () => {
    const e = enrollment();
    expect((await save(A.client, childA, [e])).error).toBeNull();
    const res = await save(B.client, childB, [], [e.id]);
    expect(res.error).toBeNull();
    expect(await rowsFor(childA)).toHaveLength(1);
  });

  it('parent B cannot move an enrollment into A\'s child', async () => {
    const e = enrollment();
    expect((await save(B.client, childB, [e])).error).toBeNull();
    const res = await save(B.client, childA, [e]);
    expect(res.error?.code).toBe('42501');
    expect(await rowsFor(childA)).toHaveLength(0);
    const rows = await rowsFor(childB);
    expect(rows).toHaveLength(1);
    expect(rows[0].child_id).toBe(childB);
  });

  it('B cannot claim A\'s enrollment id under B\'s own child', async () => {
    const e = enrollment();
    expect((await save(A.client, childA, [e])).error).toBeNull();
    const res = await save(B.client, childB, [{ ...e, name: 'Hacked' }]);
    expect(res.error).not.toBeNull();
    expect(await rowsFor(childB)).toHaveLength(0);
    const rows = await rowsFor(childA);
    expect(rows[0]).toMatchObject({ child_id: childA, name: 'English I' });
  });

  it('a parent cannot move an enrollment between their own children through save', async () => {
    const second = (await addChild(A.client, A.familyId, 'Two')).id;
    const e = enrollment();
    expect((await save(A.client, childA, [e])).error).toBeNull();
    const res = await save(A.client, second, [{ ...e, name: 'Moved' }]);
    expect(res.error).not.toBeNull();
    const rows = await rowsFor(childA);
    expect(rows[0]).toMatchObject({ child_id: childA, name: 'English I' });
    expect(await rowsFor(second)).toHaveLength(0);
  });
});

describe('enrollments: server-controlled columns', () => {
  it('child_id cannot change on update', async () => {
    const second = (await addChild(A.client, A.familyId, 'Two')).id;
    const e = enrollment();
    expect((await save(A.client, childA, [e])).error).toBeNull();

    const direct = await A.client.from('enrollments').update({ child_id: second }).eq('id', e.id);
    expect(direct.error?.code).toBe('42501');

    // Even the service role is stopped by the trigger.
    const svc = await serviceClient().from('enrollments').update({ child_id: second }).eq('id', e.id);
    expect(svc.error?.code).toBe('P0001');
    expect((await rowsFor(childA))[0].child_id).toBe(childA);
  });

  it('updated_by is set from auth.uid() and cannot be supplied', async () => {
    const e = enrollment();
    // An extra updated_by key in the payload is ignored.
    const res = await A.client.rpc('save_enrollments', {
      p_child: childA,
      p_removes: [],
      p_upserts: [{ ...e, updated_by: B.userId }],
    });
    expect(res.error).toBeNull();
    expect((await rowsFor(childA))[0].updated_by).toBe(A.userId);

    // Not a writable column for clients.
    const ins = await A.client.from('enrollments').insert({ ...enrollment(), child_id: childA, updated_by: B.userId });
    expect(ins.error?.code).toBe('42501');
    const upd = await A.client.from('enrollments').update({ updated_by: B.userId }).eq('id', e.id);
    expect(upd.error?.code).toBe('42501');

    // A second editor becomes updated_by on their save.
    const student = await seedStudent(A.familyId, childA);
    const studentId = (await student.auth.getUser()).data.user?.id;
    expect((await save(student, childA, [{ ...e, position: 2 }])).error).toBeNull();
    expect((await rowsFor(childA))[0].updated_by).toBe(studentId);
  });

  it('updated_at moves on update and created_at does not', async () => {
    const e = enrollment();
    expect((await save(A.client, childA, [e])).error).toBeNull();
    const before = (await rowsFor(childA))[0];
    await new Promise((r) => setTimeout(r, 20));
    expect((await save(A.client, childA, [{ ...e, position: 5 }])).error).toBeNull();
    const after = (await rowsFor(childA))[0];
    expect(after.created_at).toBe(before.created_at);
    expect(new Date(after.updated_at).getTime()).toBeGreaterThan(new Date(before.updated_at).getTime());
  });
});

describe('enrollments: limits and cascade', () => {
  it('a child is limited to 60 enrollments', async () => {
    const sixty = Array.from({ length: 60 }, (_, i) => enrollment({ position: i }));
    expect((await save(A.client, childA, sixty)).error).toBeNull();
    expect(await rowsFor(childA)).toHaveLength(60);

    // Re-saving rows that already exist is still fine at the cap.
    expect((await save(A.client, childA, sixty.slice(0, 5).map((e) => ({ ...e, confirmed: true })))).error).toBeNull();

    const viaRpc = await save(A.client, childA, [enrollment()]);
    expect(viaRpc.error?.code).toBe('P0001');
    const direct = await A.client.from('enrollments').insert({ ...enrollment(), child_id: childA });
    expect(direct.error?.code).toBe('P0001');
    expect(await rowsFor(childA)).toHaveLength(60);
  });

  it('one save of 61 new rows is refused as a whole', async () => {
    const sixtyOne = Array.from({ length: 61 }, (_, i) => enrollment({ position: i }));
    const res = await save(A.client, childA, sixtyOne);
    expect(res.error?.code).toBe('P0001');
    expect(await rowsFor(childA)).toHaveLength(0);
  });

  it('the 60 cap holds when saves race', async () => {
    const fiftyEight = Array.from({ length: 58 }, (_, i) => enrollment({ position: i }));
    expect((await save(A.client, childA, fiftyEight)).error).toBeNull();
    const results = await Promise.all(
      Array.from({ length: 4 }, () => save(A.client, childA, [enrollment()])),
    );
    expect(results.filter((r) => r.error === null)).toHaveLength(2);
    expect(await rowsFor(childA)).toHaveLength(60);
  });

  it('deleting a child deletes its enrollments', async () => {
    expect((await save(A.client, childA, [enrollment(), enrollment()])).error).toBeNull();
    const del = await A.client.from('children').delete().eq('id', childA);
    expect(del.error).toBeNull();
    expect(await rowsFor(childA)).toHaveLength(0);
  });
});

describe('enrollments: anon and the API surface', () => {
  it('anon has no access to the table', async () => {
    const { error } = await anonClient().from('enrollments').select('id');
    expect(error?.code).toBe('42501');
    const ins = await anonClient().from('enrollments').insert({ ...enrollment(), child_id: childA });
    expect(ins.error).not.toBeNull();
  });

  it('anon cannot call save_enrollments', async () => {
    const { error } = await save(anonClient(), childA, [enrollment()]);
    expect(error).not.toBeNull();
    expect(await rowsFor(childA)).toHaveLength(0);
  });

  it('policy helpers are no longer callable over the API', async () => {
    for (const fn of ['can_access_child', 'is_family_parent'] as const) {
      const args = fn === 'can_access_child' ? { cid: childA } : { fid: A.familyId };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (A.client.rpc as any)(fn, args);
      expect(data).toBeNull();
      expect(error?.code, fn).toBe('PGRST202');
    }
  });

  it('ensure_family is still callable', async () => {
    const { data, error } = await A.client.rpc('ensure_family');
    expect(error).toBeNull();
    expect(data).toBe(A.familyId);
  });
});
