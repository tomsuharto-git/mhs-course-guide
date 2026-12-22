import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fake browser client that records every builder call and answers with `db.result`.
type Call = { table: string; method: string; args: unknown[] };
const db = vi.hoisted(() => ({
  calls: [] as Call[],
  results: [] as Array<{ data: unknown; error: unknown; status?: number }>,
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: (table: string) => {
      const result = db.results.shift() ?? { data: null, error: null, status: 200 };
      const b: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'delete', 'upsert', 'update', 'single', 'order']) {
        b[method] = (...args: unknown[]) => {
          db.calls.push({ table, method, args });
          return b;
        };
      }
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve(result).then(res, rej);
      return b;
    },
  }),
}));

import {
  classifyGradeSaveError,
  GRADE_SAVE_MESSAGES,
  gradedEnrollmentIds,
  hasGrades,
  loadChildGrades,
  saveGrade,
  saveGrading,
} from './grades';
import { SAVE_MESSAGES } from './enrollments';

const calls = (method: string) => db.calls.filter((c) => c.method === method);

beforeEach(() => {
  db.calls = [];
  db.results = [];
});

describe('saveGrade', () => {
  it('an empty grade deletes that marking period', async () => {
    await saveGrade('e1', 'MP1', null);
    expect(calls('delete')).toHaveLength(1);
    expect(db.calls[0].table).toBe('grades');
    expect(calls('eq').map((c) => c.args)).toEqual([['enrollment_id', 'e1'], ['period', 'MP1']]);
    expect(calls('upsert')).toHaveLength(0);
  });

  it('a value upserts one row on (enrollment_id, period), marked manual', async () => {
    db.results.push({ data: { updated_at: '2026-12-20T10:00:00Z' }, error: null, status: 201 });
    const at = await saveGrade('e1', 'MP1', 91.25);
    expect(calls('upsert')).toEqual([
      {
        table: 'grades',
        method: 'upsert',
        args: [
          { enrollment_id: 'e1', period: 'MP1', percent: 91.25, letter: null, source: 'manual' },
          { onConflict: 'enrollment_id,period' },
        ],
      },
    ]);
    expect(calls('delete')).toHaveLength(0);
    expect(at).toBe('2026-12-20T10:00:00Z');
  });

  it('a refusal throws with its code and status', async () => {
    db.results.push({ data: null, error: { message: 'This course has no MP3', code: 'P0001' }, status: 400 });
    await expect(saveGrade('e1', 'MP3', 80)).rejects.toMatchObject({ code: 'P0001', status: 400 });
  });
});

describe('saveGrading', () => {
  it('sends exactly the changed column, snake_case', async () => {
    db.results.push({ data: [{ id: 'e1' }], error: null, status: 200 });
    await saveGrading('e1', { countsInGpa: false });
    expect(calls('update').map((c) => c.args)).toEqual([[{ counts_in_gpa: false }]]);
    expect(calls('eq').map((c) => c.args)).toEqual([['id', 'e1']]);
  });

  it('maps every field', async () => {
    db.results.push({ data: [{ id: 'e1' }], error: null, status: 200 });
    await saveGrading('e1', { countsInGpa: true, finalOverride: 88.5, finished: true, quarterPeriod: 'MP2' });
    expect(calls('update')[0].args[0]).toEqual({
      counts_in_gpa: true, final_override: 88.5, final_letter: null, finished: true, quarter_period: 'MP2',
    });
  });

  it('a letter goes in its own column and clears the percentage', async () => {
    db.results.push({ data: { updated_at: 't' }, error: null, status: 201 }, { data: [{ id: 'e1' }], error: null, status: 200 });
    await saveGrade('e1', 'MP1', 'B');
    expect(calls('upsert')[0].args[0]).toEqual({ enrollment_id: 'e1', period: 'MP1', percent: null, letter: 'B', source: 'manual' });
    await saveGrading('e1', { finalOverride: 'A' });
    expect(calls('update')[0].args[0]).toEqual({ final_override: null, final_letter: 'A' });
  });

  it('an update that matched no course (removed, or no access) is a refusal', async () => {
    db.results.push({ data: [], error: null, status: 200 });
    await expect(saveGrading('e1', { finished: true })).rejects.toMatchObject({ name: 'SaveError' });
  });

  it('an empty patch sends nothing', async () => {
    await saveGrading('e1', {});
    expect(db.calls).toHaveLength(0);
  });
});

describe('loadChildGrades', () => {
  it("reads the child's grading columns and grades, keyed by enrollment", async () => {
    db.results.push({
      data: [
        { id: 'e1', counts_in_gpa: true, final_override: null, finished: false, quarter_period: null },
        { id: 'e2', counts_in_gpa: false, final_override: '88.50', finished: true, quarter_period: 'MP3' },
      ],
      error: null,
    });
    db.results.push({
      data: [
        { enrollment_id: 'e1', period: 'MP1', percent: '91.25', updated_at: 't1', enrollments: { child_id: 'c' } },
        { enrollment_id: 'e1', period: 'MP2', percent: 85, updated_at: 't2', updated_by: 'u2', enrollments: { child_id: 'c' } },
        { enrollment_id: 'e2', period: 'MP3', percent: 70, updated_at: 't3', enrollments: { child_id: 'c' } },
      ],
      error: null,
    });
    const g = await loadChildGrades('c');
    expect(calls('eq').map((c) => [c.table, ...c.args])).toEqual([
      ['enrollments', 'child_id', 'c'],
      ['grades', 'enrollments.child_id', 'c'],
    ]);
    expect(String(calls('select')[1].args[0])).toContain('enrollments!inner(child_id)');
    expect(g.grades.get('e1')).toEqual({ MP1: 91.25, MP2: 85 });
    expect(g.grades.get('e2')).toEqual({ MP3: 70 });
    expect(g.grading.get('e2')).toEqual({ countsInGpa: false, finalOverride: 88.5, finished: true, quarterPeriod: 'MP3' });
    expect(g.grading.get('e1')).toEqual({ countsInGpa: true, finalOverride: null, finished: false, quarterPeriod: null });
    expect(g.updatedAt.get('e1:MP2')).toBe('t2');
    expect(g.updatedBy.get('e1:MP2')).toBe('u2');
    expect(g.updatedBy.has('e1:MP1')).toBe(false);
  });

  it('throws when either read fails', async () => {
    db.results.push({ data: null, error: { message: 'network down' } });
    await expect(loadChildGrades('c')).rejects.toBeTruthy();
  });
});

describe('hasGrades', () => {
  it('a grade row or a final typed from Genesis counts; neither does not', () => {
    expect(hasGrades({ gradeRows: 1, finalOverride: null })).toBe(true);
    expect(hasGrades({ gradeRows: 0, finalOverride: 88 })).toBe(true);
    expect(hasGrades({ gradeRows: 0, finalOverride: 0 })).toBe(true);
    expect(hasGrades({ gradeRows: 0, finalOverride: null })).toBe(false);
  });
});

describe('gradedEnrollmentIds', () => {
  it("the child's enrollments with a grade row or a typed final, as a set of ids", async () => {
    db.results.push(
      {
        data: [
          { id: 'e1', final_override: null },
          { id: 'e2', final_override: null },
          { id: 'e3', final_override: '88.00' },
          { id: 'e4', final_override: null },
          { id: 'e5', final_override: null, final_letter: 'B' },
        ],
        error: null,
      },
      {
        data: [
          { enrollment_id: 'e1', enrollments: { child_id: 'c' } },
          { enrollment_id: 'e1', enrollments: { child_id: 'c' } },
          { enrollment_id: 'e2', enrollments: { child_id: 'c' } },
        ],
        error: null,
      },
    );
    const ids = await gradedEnrollmentIds('c');
    expect(db.calls.filter((c) => c.method === 'select').map((c) => c.table)).toEqual(['enrollments', 'grades']);
    expect(String(calls('select')[0].args[0])).toContain('final_override');
    expect(String(calls('select')[1].args[0])).toContain('enrollments!inner(child_id)');
    expect(calls('eq').map((c) => c.args)).toEqual([['child_id', 'c'], ['enrollments.child_id', 'c']]);
    expect([...ids].sort()).toEqual(['e1', 'e2', 'e3', 'e5']);
  });

  it('throws when either read fails', async () => {
    db.results.push({ data: null, error: { message: 'network down' } });
    await expect(gradedEnrollmentIds('c')).rejects.toBeTruthy();
    db.results.push({ data: [], error: null }, { data: null, error: { message: 'network down' } });
    await expect(gradedEnrollmentIds('c')).rejects.toBeTruthy();
  });
});

describe('classifyGradeSaveError', () => {
  it("shows the database's reason for a marking period the course doesn't have, and stops", () => {
    expect(classifyGradeSaveError({ code: 'P0001', status: 400, message: 'This course has no MP3' })).toEqual({
      permanent: true, message: 'This course has no MP3.',
    });
    expect(
      classifyGradeSaveError({ code: 'P0001', status: 400, message: 'Pick which marking period this quarter course runs in' }),
    ).toEqual({ permanent: true, message: 'Pick which marking period this quarter course runs in.' });
  });

  it('a course gone from the plan stops with its own message', () => {
    expect(classifyGradeSaveError({ code: '23503', status: 409, message: 'fk' })).toEqual({
      permanent: true, message: GRADE_SAVE_MESSAGES.courseGone,
    });
  });

  it('otherwise follows the planner: network retries, other P0001 is generic', () => {
    expect(classifyGradeSaveError({ code: '', status: 0, message: 'Failed to fetch' }).permanent).toBe(false);
    expect(classifyGradeSaveError({ code: 'P0001', status: 400, message: 'something else' })).toEqual({
      permanent: true, message: SAVE_MESSAGES.generic,
    });
    expect(classifyGradeSaveError({ code: '42501', status: 403, message: 'rls' }).message).toBe(SAVE_MESSAGES.noAccess);
  });
});
