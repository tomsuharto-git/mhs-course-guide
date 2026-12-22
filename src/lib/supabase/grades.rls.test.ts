// Tries to break the access rules in 20261222000001_grades.sql: the grades table and the
// grading columns on enrollments.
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
import type { Database } from './database.types';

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
  return data.id;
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

/** Saves one enrollment for a child through save_enrollments and returns its id. */
async function addEnrollment(client: TestClient, child: string, over: Record<string, unknown> = {}) {
  const row = enrollmentRow(over);
  const { error } = await client.rpc('save_enrollments', { p_child: child, p_removes: [], p_upserts: [row] });
  if (error) throw new Error(`save_enrollments failed: ${error.message}`);
  return row.id;
}

/** The way the app saves a grade: upsert on the primary key. */
function putGrade(client: TestClient, enrollmentId: string, period: string, percent: number) {
  return client
    .from('grades')
    .upsert({ enrollment_id: enrollmentId, period, percent, source: 'manual' }, { onConflict: 'enrollment_id,period' })
    .select();
}

async function gradesFor(enrollmentId: string) {
  const { data, error } = await serviceClient().from('grades').select('*').eq('enrollment_id', enrollmentId);
  if (error) throw new Error(error.message);
  return data ?? [];
}

let A: Awaited<ReturnType<typeof newParent>>;
let B: Awaited<ReturnType<typeof newParent>>;
let childA: string;

beforeAll(async () => {
  A = await newParent('ga');
  B = await newParent('gb');
});

// Each test starts with one fresh child per family (cascades to enrollments and grades).
beforeEach(async () => {
  await serviceClient().from('children').delete().in('family_id', [A.familyId, B.familyId]);
  childA = await addChild(A.client, A.familyId, 'Ann');
  await addChild(B.client, B.familyId, 'Ben');
});

afterAll(async () => {
  await cleanupFamilies(families);
  await cleanupTestUsers();
});

describe('grades: own family', () => {
  it('parent writes, reads, updates and clears a grade', async () => {
    const e = await addEnrollment(A.client, childA);

    const put = await putGrade(A.client, e, 'MP1', 91.25);
    expect(put.error).toBeNull();

    const read = await A.client.from('grades').select('*').eq('enrollment_id', e);
    expect(read.error).toBeNull();
    expect(read.data).toHaveLength(1);
    expect(read.data?.[0]).toMatchObject({ enrollment_id: e, period: 'MP1', source: 'manual', updated_by: A.userId });
    expect(Number(read.data?.[0].percent)).toBe(91.25);

    // Saving the same period again updates the row, never adds a second one.
    const again = await putGrade(A.client, e, 'MP1', 88);
    expect(again.error).toBeNull();
    const after = await gradesFor(e);
    expect(after).toHaveLength(1);
    expect(Number(after[0].percent)).toBe(88);

    const del = await A.client.from('grades').delete().eq('enrollment_id', e).eq('period', 'MP1').select();
    expect(del.error).toBeNull();
    expect(del.data).toHaveLength(1);
    expect(await gradesFor(e)).toHaveLength(0);
  });

  it('linked student writes their own child\'s grades but not a sibling\'s', async () => {
    const sibling = await addChild(A.client, A.familyId, 'Sib');
    const own = await addEnrollment(A.client, childA);
    const sib = await addEnrollment(A.client, sibling);
    const student = await seedStudent(A.familyId, childA);
    const studentId = (await student.auth.getUser()).data.user?.id;

    const ok = await putGrade(student, own, 'MP2', 95);
    expect(ok.error).toBeNull();
    expect((await gradesFor(own))[0].updated_by).toBe(studentId);

    const refused = await putGrade(student, sib, 'MP2', 95);
    expect(refused.error?.code).toBe('42501');
    expect(await gradesFor(sib)).toHaveLength(0);
  });

  it('semester 1 course refuses MP3', async () => {
    const e = await addEnrollment(A.client, childA, { term: 's1' });
    expect((await putGrade(A.client, e, 'MP2', 90)).error).toBeNull();
    const res = await putGrade(A.client, e, 'MP3', 90);
    expect(res.error?.code).toBe('P0001');
    expect(res.error?.message).toBe('This course has no MP3');

    const s2 = await addEnrollment(A.client, childA, { term: 's2', position: 1 });
    const res2 = await putGrade(A.client, s2, 'MP1', 90);
    expect(res2.error?.message).toBe('This course has no MP1');
    expect((await putGrade(A.client, s2, 'MP4', 90)).error).toBeNull();
  });

  it('quarter course without quarter_period refuses any grade, then accepts its picked period', async () => {
    const e = await addEnrollment(A.client, childA, { term: 'quarter' });
    for (const p of ['MP1', 'MP2', 'MP3', 'MP4']) {
      const res = await putGrade(A.client, e, p, 90);
      expect(res.error?.code).toBe('P0001');
      expect(res.error?.message).toBe('Pick which marking period this quarter course runs in');
    }

    const pick = await A.client.from('enrollments').update({ quarter_period: 'MP2' }).eq('id', e).select();
    expect(pick.error).toBeNull();
    expect(pick.data).toHaveLength(1);

    expect((await putGrade(A.client, e, 'MP2', 90)).error).toBeNull();
    const other = await putGrade(A.client, e, 'MP3', 90);
    expect(other.error?.message).toBe('This course has no MP3');
    expect(await gradesFor(e)).toHaveLength(1);
  });

  it('percent outside 0–100 is refused', async () => {
    const e = await addEnrollment(A.client, childA);
    expect((await putGrade(A.client, e, 'MP1', 100.01)).error?.code).toBe('23514');
    expect((await putGrade(A.client, e, 'MP1', -1)).error?.code).toBe('23514');
    expect((await putGrade(A.client, e, 'MP1', 100)).error).toBeNull();
    expect((await putGrade(A.client, e, 'MP2', 0)).error).toBeNull();
  });

  it('a grade is a percentage or a letter: not both, not neither, and only A, B, C, D or F', async () => {
    const e = await addEnrollment(A.client, childA);
    const put = (v: { percent: number | null; letter: string | null }) =>
      A.client.from('grades').upsert({ enrollment_id: e, period: 'MP1', ...v }, { onConflict: 'enrollment_id,period' });
    expect((await put({ percent: null, letter: 'B' })).error).toBeNull();
    for (const bad of [{ percent: 90, letter: 'A' }, { percent: null, letter: null }, { percent: null, letter: 'E' }]) {
      expect((await put(bad)).error?.code).toBe('23514');
    }
    const both = await A.client.from('enrollments').update({ final_override: 88, final_letter: 'B' }).eq('id', e);
    expect(both.error?.code).toBe('23514');
  });

  it('updated_by is always the caller', async () => {
    const e = await addEnrollment(A.client, childA);
    // Naming updated_by at all is refused: the column isn't granted.
    const res = await A.client
      .from('grades')
      .insert({ enrollment_id: e, period: 'MP1', percent: 90, updated_by: B.userId });
    expect(res.error?.code).toBe('42501');
    expect(await gradesFor(e)).toHaveLength(0);

    // Service-role writes keep the given editor (no auth.uid()).
    const svc = await serviceClient()
      .from('grades')
      .insert({ enrollment_id: e, period: 'MP1', percent: 90, updated_by: A.userId });
    expect(svc.error).toBeNull();
    expect((await gradesFor(e))[0].updated_by).toBe(A.userId);
  });

  it('a grade cannot move to another course or period', async () => {
    const e = await addEnrollment(A.client, childA);
    const other = await addEnrollment(A.client, childA, { position: 1 });
    expect((await putGrade(A.client, e, 'MP1', 90)).error).toBeNull();
    const toPeriod = await A.client.from('grades').update({ period: 'MP2' }).eq('enrollment_id', e);
    expect(toPeriod.error?.code).toBe('P0001');
    const toCourse = await A.client.from('grades').update({ enrollment_id: other }).eq('enrollment_id', e);
    expect(toCourse.error?.code).toBe('P0001');
    expect(await gradesFor(e)).toEqual([expect.objectContaining({ period: 'MP1' })]);
    expect(await gradesFor(other)).toHaveLength(0);
  });

  it('deleting the enrollment deletes its grades', async () => {
    const e = await addEnrollment(A.client, childA);
    expect((await putGrade(A.client, e, 'MP1', 90)).error).toBeNull();
    expect((await putGrade(A.client, e, 'MP2', 91)).error).toBeNull();
    const rm = await A.client.rpc('save_enrollments', {
      p_child: childA,
      p_removes: [e],
      p_upserts: [],
      p_confirmed_removes: [e],
    });
    expect(rm.error).toBeNull();
    expect(await gradesFor(e)).toHaveLength(0);
  });

  it('a planner save keeps grading fields', async () => {
    const row = enrollmentRow();
    expect((await A.client.rpc('save_enrollments', { p_child: childA, p_removes: [], p_upserts: [row] })).error).toBeNull();

    const set = await A.client
      .from('enrollments')
      .update({
        counts_in_gpa: false,
        final_override: 93,
        finished: true,
        quarter_period: 'MP2',
        genesis_name: 'ENGLISH I',
        genesis_code: '1101',
      })
      .eq('id', row.id)
      .select();
    expect(set.error).toBeNull();
    expect(set.data).toHaveLength(1);

    const resave = await A.client.rpc('save_enrollments', {
      p_child: childA,
      p_removes: [],
      p_upserts: [{ ...row, position: 4 }],
    });
    expect(resave.error).toBeNull();

    const { data } = await serviceClient().from('enrollments').select('*').eq('id', row.id).single();
    expect(data).toMatchObject({
      position: 4,
      counts_in_gpa: false,
      finished: true,
      quarter_period: 'MP2',
      genesis_name: 'ENGLISH I',
      genesis_code: '1101',
    });
    expect(Number(data?.final_override)).toBe(93);
  });

  it('grading columns reject bad values', async () => {
    const e = await addEnrollment(A.client, childA);
    const bad: Database['public']['Tables']['enrollments']['Update'][] = [
      { final_override: 100.5 },
      { final_override: -0.01 },
      { quarter_period: 'MP5' },
      { genesis_name: 'x'.repeat(121) },
      { genesis_code: 'x'.repeat(21) },
    ];
    for (const patch of bad) {
      const res = await A.client.from('enrollments').update(patch).eq('id', e);
      expect(res.error?.code, JSON.stringify(patch)).toBe('23514');
    }
    const good = await A.client
      .from('enrollments')
      .update({ genesis_name: 'ENGLISH I', genesis_code: '1101', final_override: null })
      .eq('id', e)
      .select();
    expect(good.error).toBeNull();
    expect(good.data?.[0]).toMatchObject({ genesis_name: 'ENGLISH I', genesis_code: '1101', counts_in_gpa: true, finished: false });
  });
});

describe('grades: another family', () => {
  it('another family cannot select, insert, update or delete a grade', async () => {
    const e = await addEnrollment(A.client, childA);
    expect((await putGrade(A.client, e, 'MP1', 90)).error).toBeNull();

    const sel = await B.client.from('grades').select('*');
    expect(sel.error).toBeNull();
    expect(sel.data).toHaveLength(0);

    // Insert (and the app's upsert) is refused outright, with no hint about the course's term.
    const ins = await B.client.from('grades').insert({ enrollment_id: e, period: 'MP2', percent: 50 });
    expect(ins.error?.code).toBe('42501');
    const ups = await putGrade(B.client, e, 'MP1', 10);
    expect(ups.error?.code).toBe('42501');

    const upd = await B.client.from('grades').update({ percent: 10 }).eq('enrollment_id', e).select();
    expect(upd.data ?? []).toHaveLength(0);
    const del = await B.client.from('grades').delete().eq('enrollment_id', e).select();
    expect(del.data ?? []).toHaveLength(0);

    const rows = await gradesFor(e);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].percent)).toBe(90);
  });

  it('an outsider learns nothing from the term check', async () => {
    // A quarter course with no period picked would refuse A with P0001. B gets the same
    // 42501 it gets for any course it can't see.
    const e = await addEnrollment(A.client, childA, { term: 'quarter' });
    const res = await B.client.from('grades').insert({ enrollment_id: e, period: 'MP1', percent: 50 });
    expect(res.error?.code).toBe('42501');
    const missing = await B.client.from('grades').insert({ enrollment_id: randomUUID(), period: 'MP1', percent: 50 });
    expect(missing.error?.code).toBe('42501');
  });

  it('another family cannot update grading columns', async () => {
    const e = await addEnrollment(A.client, childA);
    const upd = await B.client
      .from('enrollments')
      .update({ counts_in_gpa: false, final_override: 10, finished: true, quarter_period: 'MP1' })
      .eq('id', e)
      .select();
    expect(upd.data ?? []).toHaveLength(0);
    const { data } = await serviceClient().from('enrollments').select('*').eq('id', e).single();
    expect(data).toMatchObject({ counts_in_gpa: true, final_override: null, finished: false, quarter_period: null });
  });
});

describe('grades: anon', () => {
  it('anon is refused on grades', async () => {
    const e = await addEnrollment(A.client, childA);
    const sel = await anonClient().from('grades').select('*');
    expect(sel.error?.code).toBe('42501');
    const ins = await anonClient().from('grades').insert({ enrollment_id: e, period: 'MP1', percent: 90 });
    expect(ins.error?.code).toBe('42501');
  });
});

describe('save_enrollments: a graded course is removed only when confirmed', () => {
  const REFUSAL = 'This course has grades. Reload the plan.';

  async function enrollmentExists(id: string) {
    const { data, error } = await serviceClient().from('enrollments').select('id').eq('id', id);
    if (error) throw new Error(error.message);
    return (data ?? []).length === 1;
  }

  it('refuses to remove a course with a grade unless confirmed, and removes nothing', async () => {
    const graded = await addEnrollment(A.client, childA);
    const plain = await addEnrollment(A.client, childA, { position: 1, name: 'Art' });
    expect((await putGrade(A.client, graded, 'MP1', 90)).error).toBeNull();

    const res = await A.client.rpc('save_enrollments', {
      p_child: childA,
      p_removes: [graded, plain],
      p_upserts: [],
    });
    expect(res.error?.code).toBe('P0001');
    expect(res.error?.message).toBe(REFUSAL);
    // The whole save rolls back: the ungraded course in the same call stays too.
    expect(await enrollmentExists(graded)).toBe(true);
    expect(await enrollmentExists(plain)).toBe(true);
    expect(await gradesFor(graded)).toHaveLength(1);
  });

  it('removes a graded course and its grades when confirmed', async () => {
    const e = await addEnrollment(A.client, childA);
    expect((await putGrade(A.client, e, 'MP1', 90)).error).toBeNull();
    const res = await A.client.rpc('save_enrollments', {
      p_child: childA,
      p_removes: [e],
      p_upserts: [],
      p_confirmed_removes: [e],
    });
    expect(res.error).toBeNull();
    expect(await enrollmentExists(e)).toBe(false);
    expect(await gradesFor(e)).toHaveLength(0);
  });

  it.each([{ final_override: 88 }, { final_letter: 'B' }])('protects a course whose only grade is a final typed from Genesis: %o', async (final) => {
    const e = await addEnrollment(A.client, childA);
    expect((await A.client.from('enrollments').update(final).eq('id', e)).error).toBeNull();
    const refused = await A.client.rpc('save_enrollments', { p_child: childA, p_removes: [e], p_upserts: [] });
    expect(refused.error?.code).toBe('P0001');
    expect(await enrollmentExists(e)).toBe(true);
    const ok = await A.client.rpc('save_enrollments', {
      p_child: childA,
      p_removes: [e],
      p_upserts: [],
      p_confirmed_removes: [e],
    });
    expect(ok.error).toBeNull();
    expect(await enrollmentExists(e)).toBe(false);
  });

  it('removes an ungraded course without confirmation', async () => {
    const e = await addEnrollment(A.client, childA);
    const res = await A.client.rpc('save_enrollments', { p_child: childA, p_removes: [e], p_upserts: [] });
    expect(res.error).toBeNull();
    expect(await enrollmentExists(e)).toBe(false);
  });

  it("another family can't remove a graded course, confirmed or not", async () => {
    const e = await addEnrollment(A.client, childA);
    expect((await putGrade(A.client, e, 'MP1', 90)).error).toBeNull();
    const res = await B.client.rpc('save_enrollments', {
      p_child: childA,
      p_removes: [e],
      p_upserts: [],
      p_confirmed_removes: [e],
    });
    expect(res.error?.code).toBe('42501');
    expect(await enrollmentExists(e)).toBe(true);
    expect(await gradesFor(e)).toHaveLength(1);
  });

  it("confirming another child's course id doesn't remove it", async () => {
    const e = await addEnrollment(A.client, childA);
    const childA2 = await addChild(A.client, A.familyId, 'Amy');
    const res = await A.client.rpc('save_enrollments', {
      p_child: childA2,
      p_removes: [e],
      p_upserts: [],
      p_confirmed_removes: [e],
    });
    expect(res.error).toBeNull();
    expect(await enrollmentExists(e)).toBe(true);
  });
});
