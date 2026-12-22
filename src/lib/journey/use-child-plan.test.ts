// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { Enrollment } from '@/lib/accounts/enrollments';

type RpcResult = { data: null; error: null | { message: string; code?: string }; status?: number };

// A fake browser client: enrollments come from `db.rows`, save_enrollments goes to `db.rpc`.
const db = vi.hoisted(() => ({
  rows: new Map<string, Enrollment[]>(),
  failLoad: false,
  rpc: undefined as unknown as Mock<(...args: unknown[]) => Promise<RpcResult>>,
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: () => {
      let child = '';
      const b = {
        select: () => b,
        eq: (_col: string, v: string) => ((child = v), b),
        order: () => b,
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
          Promise.resolve(
            db.failLoad
              ? { data: null, error: { message: 'network down' } }
              : { data: db.rows.get(child) ?? [], error: null },
          ).then(res, rej),
      };
      return b;
    },
    rpc: (...args: unknown[]) => db.rpc(...args),
  }),
}));

import {
  anyUnsaved, emitAnyUnsaved, forgetChildPlan, registerUnsavedSource, resetChildPlanSyncs, subscribeAnyUnsaved,
  useAnyUnsaved, useChildPlan,
} from './use-child-plan';
import { GRADED_REFUSAL, SAVE_MESSAGES } from '@/lib/accounts/enrollments';

let n = 0;
const newChild = () => `child-${++n}-${Math.random().toString(36).slice(2)}`;

function row(child: string, over: Partial<Enrollment>): Enrollment {
  return {
    id: crypto.randomUUID(), child_id: child, grade_level: 9, position: 0, course_id: null,
    name: 'Course', credits: 5, level: 'academic', department: 'custom', fulfills: [],
    term: 'full-year', confirmed: false,
    level_override: null, updated_by: 'u', created_at: '2026-12-20T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z', counts_in_gpa: true, final_letter: null, final_override: null, finished: false,
    quarter_period: null, genesis_name: null, genesis_code: null, ...over,
  };
}

const ok = (): Promise<RpcResult> => Promise.resolve({ data: null, error: null });
const fail = (): Promise<RpcResult> => Promise.resolve({ data: null, error: { message: 'network down', code: '' } });

function deferred() {
  let resolve!: (v: RpcResult) => void;
  const promise = new Promise<RpcResult>((r) => (resolve = r));
  return { promise, resolve };
}

/** Lets pending promises settle without moving the clock. */
const settle = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

type Payload = {
  p_child: string;
  p_removes: string[];
  p_upserts: Array<Record<string, unknown>>;
  p_moves: Array<{ id: string; position: number }>;
  p_confirmed_removes: string[];
};
const payload = (i: number) => db.rpc.mock.calls[i][1] as Payload;

beforeEach(() => {
  vi.useFakeTimers();
  db.rows.clear();
  db.failLoad = false;
  db.rpc = vi.fn(ok);
});
afterEach(() => {
  cleanup();
  resetChildPlanSyncs();
  vi.useRealTimers();
});

async function mount(child: string) {
  const hook = renderHook(({ id }) => useChildPlan(id), { initialProps: { id: child } });
  await settle();
  expect(hook.result.current.loaded).toBe(true);
  return hook;
}

describe('useChildPlan saving', () => {
  it('an add calls the RPC once with a client-made id and the copied catalog fields', async () => {
    const child = newChild();
    const { result } = await mount(child);
    act(() => {
      result.current.addCourse(9, 'geom-h');
      result.current.addCourse(9, 'intro-marketing');
    });
    expect(result.current.hasUnsaved).toBe(true);
    await settle();
    expect(db.rpc).toHaveBeenCalledTimes(1);
    expect(db.rpc.mock.calls[0][0]).toBe('save_enrollments');
    const p = payload(0);
    expect(p.p_child).toBe(child);
    expect(p.p_removes).toEqual([]);
    expect(p.p_upserts).toEqual([
      expect.objectContaining({ course_id: 'geom-h', name: 'Geometry Honors', credits: 5, level: 'honors', term: 'full-year', position: 0 }),
      expect.objectContaining({ course_id: 'intro-marketing', credits: 2.5, term: 's1', position: 1 }),
    ]);
    expect(p.p_upserts[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(result.current.status).toBe('saved');
    expect(result.current.hasUnsaved).toBe(false);
  });

  it('a failed save keeps the edit, retries with backoff and sends the same id', async () => {
    const { result } = await mount(newChild());
    db.rpc.mockImplementationOnce(fail).mockImplementationOnce(fail);
    act(() => result.current.addCourse(10, 'geom-h'));
    await settle();
    expect(result.current.status).toBe('retrying');
    expect(result.current.hasUnsaved).toBe(true);
    expect(result.current.plan[10]).toEqual(['geom-h']);

    await advance(999);
    expect(db.rpc).toHaveBeenCalledTimes(1);
    await advance(1); // 1s
    expect(db.rpc).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('retrying');
    await advance(1999);
    expect(db.rpc).toHaveBeenCalledTimes(2);
    await advance(1); // then 2s; the mock has recovered
    expect(db.rpc).toHaveBeenCalledTimes(3);
    expect(result.current.status).toBe('saved');
    expect(result.current.hasUnsaved).toBe(false);
    const ids = [0, 1, 2].map((i) => payload(i).p_upserts[0].id);
    expect(new Set(ids).size).toBe(1);
  });

  it('serializes writes: edits made during a save go in the next one', async () => {
    const { result } = await mount(newChild());
    const first = deferred();
    db.rpc.mockImplementationOnce(() => first.promise);
    act(() => result.current.addCourse(9, 'geom-h'));
    await settle();
    expect(result.current.status).toBe('saving');
    act(() => result.current.addCourse(11, 'intro-marketing'));
    await settle();
    expect(db.rpc).toHaveBeenCalledTimes(1);
    first.resolve({ data: null, error: null });
    await settle();
    expect(db.rpc).toHaveBeenCalledTimes(2);
    expect(payload(1).p_upserts).toEqual([expect.objectContaining({ course_id: 'intro-marketing' })]);
    expect(result.current.status).toBe('saved');
  });

  it('a swap is a remove of the old id plus a new id', async () => {
    const child = newChild();
    const old = row(child, { course_id: 'geom-h', name: 'Geometry Honors' });
    db.rows.set(child, [old]);
    const { result } = await mount(child);
    act(() => result.current.batchUpdate([{ grade: 9, courseId: 'geom-h' }], [{ grade: 9, courseId: 'intro-marketing' }]));
    await settle();
    const p = payload(0);
    expect(p.p_removes).toEqual([old.id]);
    expect(p.p_upserts).toHaveLength(1);
    expect(p.p_upserts[0].id).not.toBe(old.id);
  });
});

describe('useChildPlan Confirmed entries', () => {
  it('Clear all, Clear grade and batch removes keep a Confirmed course; removeCourse ignores it', async () => {
    const child = newChild();
    db.rows.set(child, [
      row(child, { course_id: 'geom-h', confirmed: true, position: 0 }),
      row(child, { course_id: 'intro-marketing', position: 1 }),
    ]);
    const { result } = await mount(child);
    act(() => result.current.removeCourse(9, 'geom-h'));
    expect(result.current.plan[9]).toEqual(['geom-h', 'intro-marketing']);
    act(() => result.current.batchUpdate([{ grade: 9, courseId: 'geom-h' }], []));
    expect(result.current.plan[9]).toEqual(['geom-h', 'intro-marketing']);
    act(() => result.current.clearAll());
    expect(result.current.plan[9]).toEqual(['geom-h']);
    act(() => result.current.setConfirmed(9, 'geom-h', false));
    act(() => result.current.clearGrade(9));
    expect(result.current.plan[9]).toEqual([]);
  });

  it("batch removes (the wizard's) keep a Completed year's courses; manual removes still work", async () => {
    const child = newChild();
    db.rows.set(child, [
      row(child, { grade_level: 9, course_id: 'geom-h', position: 0 }),
      row(child, { grade_level: 10, course_id: 'alg-2-h', position: 0 }),
    ]);
    const completedYear = (g: number) => g === 9;
    const { result } = renderHook(() => useChildPlan(child, { completedYear }));
    await settle();
    act(() =>
      result.current.batchUpdate(
        [{ grade: 9, courseId: 'geom-h' }, { grade: 10, courseId: 'alg-2-h' }],
        [{ grade: 10, courseId: 'alg-2-trig-h' }],
      ),
    );
    expect(result.current.plan[9]).toEqual(['geom-h']);
    expect(result.current.plan[10]).toEqual(['alg-2-trig-h']);
    act(() => result.current.removeCourse(9, 'geom-h'));
    expect(result.current.plan[9]).toEqual([]);
  });

  it("Start over (clearAll) keeps a Completed year's courses and Confirmed ones", async () => {
    const child = newChild();
    db.rows.set(child, [
      row(child, { grade_level: 9, course_id: 'geom-h', position: 0 }),
      row(child, { grade_level: 10, course_id: 'alg-2-h', position: 0 }),
      row(child, { grade_level: 11, course_id: 'precalc-h', position: 0, confirmed: true }),
    ]);
    const completedYear = (g: number) => g === 9;
    const { result } = renderHook(() => useChildPlan(child, { completedYear }));
    await settle();
    act(() => result.current.clearAll());
    expect(result.current.plan).toEqual({ 9: ['geom-h'], 10: [], 11: ['precalc-h'], 12: [] });
  });

  it('setConfirmed sends one upsert; a custom course gets a custom: key and a lookup entry', async () => {
    const child = newChild();
    const r = row(child, { course_id: 'geom-h' });
    db.rows.set(child, [r]);
    const { result } = await mount(child);
    act(() => result.current.setConfirmed(9, 'geom-h', true));
    await settle();
    expect(payload(0).p_upserts).toEqual([expect.objectContaining({ id: r.id, confirmed: true })]);

    act(() => result.current.addCustomCourse(12, { name: ' Robotics ', credits: 2.5, level: 'academic', term: 's2' }));
    const key = result.current.plan[12][0];
    expect(key).toMatch(/^custom:/);
    expect(result.current.lookup.get(key)).toMatchObject({ name: 'Robotics', department: 'custom', credits: 2.5 });
    await settle();
    expect(payload(1).p_upserts).toEqual([expect.objectContaining({ course_id: null, name: 'Robotics', term: 's2' })]);
  });
});

describe('useChildPlan graded entries', () => {
  // No completedYear option, so no year is Completed: only the graded rule protects.
  async function gradedSetup() {
    const child = newChild();
    const graded = row(child, { grade_level: 10, course_id: 'alg-2-h', position: 0 });
    const plain = row(child, { grade_level: 10, course_id: 'world-lit-h', position: 1 });
    db.rows.set(child, [graded, plain]);
    const ids = new Set([graded.id]);
    const { result } = renderHook(() => useChildPlan(child, { graded: (id) => ids.has(id) }));
    await settle();
    expect(result.current.loaded).toBe(true);
    return result;
  }

  it('a pathway swap leaves a graded course in place and still swaps an ungraded one', async () => {
    const result = await gradedSetup();
    act(() =>
      result.current.batchUpdate(
        [{ grade: 10, courseId: 'alg-2-h' }, { grade: 10, courseId: 'world-lit-h' }],
        [{ grade: 10, courseId: 'eng-10-h' }],
      ),
    );
    expect(result.current.plan[10]).toEqual(['alg-2-h', 'eng-10-h']);
  });

  it('a department clear leaves a graded course and removes an ungraded neighbour', async () => {
    const result = await gradedSetup();
    act(() => result.current.batchUpdate([{ grade: 10, courseId: 'alg-2-h' }, { grade: 10, courseId: 'world-lit-h' }], []));
    expect(result.current.plan[10]).toEqual(['alg-2-h']);
  });

  it('Clear all / Start over and Clear grade keep a graded course', async () => {
    const result = await gradedSetup();
    act(() => result.current.clearAll());
    expect(result.current.plan[10]).toEqual(['alg-2-h']);
    act(() => result.current.addCourse(10, 'world-lit-h'));
    act(() => result.current.clearGrade(10));
    expect(result.current.plan[10]).toEqual(['alg-2-h']);
  });

  it('removing it by hand (after the slot asked) still works', async () => {
    const result = await gradedSetup();
    act(() => result.current.removeCourse(10, 'alg-2-h'));
    expect(result.current.plan[10]).toEqual(['world-lit-h']);
  });
});

describe('useChildPlan removing a graded course', () => {
  async function setup() {
    const child = newChild();
    const graded = row(child, { grade_level: 10, course_id: 'alg-2-h', position: 0 });
    const plain = row(child, { grade_level: 10, course_id: 'world-lit-h', position: 1 });
    db.rows.set(child, [graded, plain]);
    const ids = new Set([graded.id]);
    const { result } = renderHook(() => useChildPlan(child, { graded: (id) => ids.has(id) }));
    await settle();
    expect(result.current.loaded).toBe(true);
    return { child, graded, plain, result };
  }

  it('a remove the parent confirmed with its grades is sent as confirmed', async () => {
    const { graded, result } = await setup();
    act(() => result.current.removeCourse(10, 'alg-2-h', { withGrades: true }));
    await settle();
    expect(payload(0).p_removes).toEqual([graded.id]);
    expect(payload(0).p_confirmed_removes).toEqual([graded.id]);
    expect(result.current.status).toBe('saved');
  });

  it('a plain remove confirms nothing', async () => {
    const { plain, result } = await setup();
    act(() => result.current.removeCourse(10, 'world-lit-h'));
    await settle();
    expect(payload(0).p_removes).toEqual([plain.id]);
    expect(payload(0).p_confirmed_removes).toEqual([]);
  });

  it('the server refusing a remove because the course now has grades reloads the plan and says so', async () => {
    const { child, graded, plain, result } = await setup();
    // Another device enters grades for world-lit-h; this tab still thinks it has none.
    db.rpc.mockImplementation(refuse('P0001', 400, GRADED_REFUSAL));
    act(() => result.current.removeCourse(10, 'world-lit-h'));
    act(() => void result.current.addCourse(11, 'geom-h'));
    expect(result.current.plan[10]).toEqual(['alg-2-h']);
    expect(result.current.gradedRefusals).toBe(0);
    await settle();
    expect(db.rpc).toHaveBeenCalledTimes(1);
    // Back to the server's copy: the course is still there, and the rest of that save is gone.
    expect(result.current.plan[10]).toEqual(['alg-2-h', 'world-lit-h']);
    expect(result.current.plan[11]).toEqual([]);
    expect(result.current.meta['10:world-lit-h'].id).toBe(plain.id);
    expect(result.current.status).toBe('saved');
    expect(result.current.hasUnsaved).toBe(false);
    expect(result.current.notice).toBe(SAVE_MESSAGES.gradedReloaded);
    expect(result.current.gradedRefusals).toBe(1);
    // No retry loop.
    await advance(60_000);
    expect(db.rpc).toHaveBeenCalledTimes(1);
    expect(db.rows.get(child)!.map((r) => r.id)).toEqual([graded.id, plain.id]);
    // The next edit clears the notice.
    db.rpc.mockImplementation(ok);
    act(() => void result.current.addCourse(11, 'geom-h'));
    expect(result.current.notice).toBeNull();
  });

  it('if the reload after that refusal fails, it stops with the message and a Reload', async () => {
    const { result } = await setup();
    db.rpc.mockImplementation(refuse('P0001', 400, GRADED_REFUSAL));
    db.failLoad = true;
    act(() => result.current.removeCourse(10, 'world-lit-h'));
    await settle();
    expect(result.current.status).toBe('failed');
    expect(result.current.error).toBe(SAVE_MESSAGES.graded);
    await advance(60_000);
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });
});

describe('useChildPlan loading', () => {
  it('switching childId mid-save still completes the old save and loads the new child', async () => {
    const a = newChild();
    const b = newChild();
    db.rows.set(b, [row(b, { course_id: 'intro-marketing' })]);
    const { result, rerender } = await mount(a);
    const first = deferred();
    db.rpc.mockImplementationOnce(() => first.promise);
    act(() => result.current.addCourse(9, 'geom-h'));
    await settle();

    rerender({ id: b });
    await settle();
    expect(result.current.plan[9]).toEqual(['intro-marketing']);

    first.resolve({ data: null, error: { message: 'network down' } });
    await settle();
    await advance(1000);
    expect(db.rpc).toHaveBeenCalledTimes(2);
    expect(payload(1).p_child).toBe(a);
    expect(payload(1).p_upserts[0].id).toBe(payload(0).p_upserts[0].id);
  });

  it('reloads from the server when the page becomes visible and nothing is pending', async () => {
    const child = newChild();
    const { result } = await mount(child);
    db.rows.set(child, [row(child, { course_id: 'geom-h', grade_level: 11 })]);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await settle();
    expect(result.current.plan[11]).toEqual(['geom-h']);
  });

  it('does not reload over an edit that has not been saved', async () => {
    const child = newChild();
    const { result } = await mount(child);
    db.rpc.mockImplementation(fail);
    act(() => result.current.addCourse(9, 'geom-h'));
    await settle();
    db.rows.set(child, []);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await settle();
    expect(result.current.plan[9]).toEqual(['geom-h']);
    expect(result.current.status).toBe('retrying');
  });
});

/**
 * save_enrollments against db.rows: removes, then upserts, refusing a second row for the
 * same catalog course in a grade (23505) and rolling back. `loseResponse` commits the save
 * and then reports a network error, as when the response never arrives.
 */
function fakeDb(loseResponse: () => boolean = () => false) {
  return (_fn: unknown, args: unknown): Promise<RpcResult> => {
    const { p_child, p_removes, p_upserts, p_moves } = args as Payload;
    const rows = (db.rows.get(p_child) ?? []).filter((r) => !p_removes.includes(r.id));
    for (const u of p_upserts as unknown as Enrollment[]) {
      const clash = rows.find(
        (r) => r.id !== u.id && r.course_id !== null && r.course_id === u.course_id && r.grade_level === u.grade_level,
      );
      if (clash) {
        return Promise.resolve({
          data: null,
          error: { code: '23505', message: 'duplicate key value violates unique constraint "enrollments_child_grade_course_key"' },
          status: 409,
        });
      }
      const i = rows.findIndex((r) => r.id === u.id);
      const next = { ...(i >= 0 ? rows[i] : row(p_child, {})), ...u, child_id: p_child };
      if (i >= 0) rows[i] = next;
      else rows.push(next);
    }
    // Like the RPC: position only, and an id that's gone is skipped.
    for (const m of p_moves ?? []) {
      const i = rows.findIndex((r) => r.id === m.id);
      if (i >= 0) rows[i] = { ...rows[i], position: m.position };
    }
    db.rows.set(p_child, rows);
    if (loseResponse()) return fail();
    return ok();
  };
}

const refuse = (code: string, status: number, message = 'refused') => (): Promise<RpcResult> =>
  Promise.resolve({ data: null, error: { code, message }, status });

describe('useChildPlan conflicts and failures', () => {
  it('a save whose response was lost, then a remove and re-add of that course, still saves', async () => {
    const child = newChild();
    const { result } = await mount(child);
    let lose = true;
    db.rpc.mockImplementation(fakeDb(() => { const l = lose; lose = false; return l; }));
    act(() => void result.current.addCourse(9, 'geom-h'));
    await settle();
    expect(result.current.status).toBe('retrying');
    const first = payload(0).p_upserts[0].id as string;
    expect(db.rows.get(child)!.map((r) => r.id)).toEqual([first]); // it did commit

    act(() => result.current.removeCourse(9, 'geom-h'));
    act(() => void result.current.addCourse(9, 'geom-h'));
    const second = result.current.meta['9:geom-h'].id;
    expect(second).not.toBe(first);

    await advance(1000);
    expect(payload(1).p_removes).toContain(first);
    expect(result.current.status).toBe('saved');
    expect(result.current.hasUnsaved).toBe(false);
    expect(db.rows.get(child)!.map((r) => r.id)).toEqual([second]);
  });

  it('a stale remove moves the rows below by position only: no Confirmed reset, no row brought back', async () => {
    const child = newChild();
    const a = row(child, { course_id: 'intro-marketing', position: 0 });
    const b = row(child, { course_id: 'geom-h', position: 1 });
    const c = row(child, { course_id: null, name: 'Robotics', position: 2 });
    db.rows.set(child, [a, b, c]);
    const { result } = await mount(child);
    db.rpc.mockImplementation(fakeDb());
    // Another parent Confirms b and deletes c; this tab doesn't know.
    db.rows.set(child, [a, { ...b, confirmed: true }]);

    act(() => result.current.removeCourse(9, 'intro-marketing'));
    await settle();
    const p = payload(0);
    expect(p.p_removes).toEqual([a.id]);
    expect(p.p_upserts).toEqual([]);
    expect(p.p_moves).toEqual([{ id: b.id, position: 0 }, { id: c.id, position: 1 }]);
    expect(result.current.status).toBe('saved');
    expect(db.rows.get(child)).toEqual([expect.objectContaining({ id: b.id, confirmed: true, position: 0 })]);
  });

  it('a duplicate after another tab removed and re-added a course stops retrying and says so', async () => {
    const child = newChild();
    const a = row(child, { course_id: 'intro-marketing', position: 0 });
    const r = row(child, { course_id: 'geom-h', position: 1 });
    db.rows.set(child, [a, r]);
    const { result } = await mount(child);
    db.rpc.mockImplementation(fakeDb());
    // Another tab deletes r and adds Geometry Honors again under a new id.
    const r2 = row(child, { course_id: 'geom-h', position: 1 });
    db.rows.set(child, [a, r2]);

    // Editing r here re-sends the whole row, which now clashes with r2.
    act(() => {
      result.current.removeCourse(9, 'intro-marketing');
      result.current.setLevelOverride(9, 'geom-h', 'academic');
    });
    await settle();
    expect(result.current.status).toBe('failed');
    expect(result.current.error).toBe(SAVE_MESSAGES.generic);
    expect(result.current.hasUnsaved).toBe(true);
    expect(anyUnsaved()).toBe(true);
    expect(result.current.plan[9]).toEqual(['geom-h']); // the edit is kept in memory
    await advance(60_000);
    expect(db.rpc).toHaveBeenCalledTimes(1);

    await act(() => result.current.reload());
    expect(result.current.plan[9]).toEqual(['intro-marketing', 'geom-h']);
    expect(result.current.meta['9:geom-h'].id).toBe(r2.id);
    expect(result.current.status).toBe('saved');
    expect(result.current.error).toBeNull();
    expect(result.current.hasUnsaved).toBe(false);
    expect(anyUnsaved()).toBe(false);
  });

  it('a lost reply followed by undoing that change re-sends the row, not "saved" over a wrong value', async () => {
    const child = newChild();
    const r = row(child, { course_id: 'geom-h' });
    db.rows.set(child, [r]);
    const { result } = await mount(child);
    let lose = true;
    db.rpc.mockImplementation(fakeDb(() => { const l = lose; lose = false; return l; }));
    act(() => result.current.setConfirmed(9, 'geom-h', true));
    await settle();
    expect(result.current.status).toBe('retrying');
    expect(db.rows.get(child)![0].confirmed).toBe(true); // it did commit

    act(() => result.current.setConfirmed(9, 'geom-h', false)); // back to what `server` holds
    expect(result.current.hasUnsaved).toBe(true);
    await advance(1000);
    expect(db.rpc).toHaveBeenCalledTimes(2);
    expect(payload(1).p_upserts).toEqual([expect.objectContaining({ id: r.id, confirmed: false })]);
    expect(db.rows.get(child)![0].confirmed).toBe(false);
    expect(result.current.status).toBe('saved');
    expect(result.current.hasUnsaved).toBe(false);
  });

  it('a save refused with 401 (failed token refresh, sent as anon) retries instead of failing', async () => {
    const { result } = await mount(newChild());
    db.rpc.mockImplementationOnce(refuse('42501', 401, 'permission denied for function save_enrollments'));
    act(() => void result.current.addCourse(9, 'geom-h'));
    await settle();
    expect(result.current.status).toBe('retrying');
    expect(result.current.error).toBeNull();
    await advance(1000);
    expect(db.rpc).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('saved');
  });

  it('a signed-in refusal (42501 with 403) is permanent', async () => {
    const { result } = await mount(newChild());
    db.rpc.mockImplementation(refuse('42501', 403));
    act(() => void result.current.addCourse(9, 'geom-h'));
    await settle();
    expect(result.current.status).toBe('failed');
  });

  it('lost access fails with a plain message; a later edit tries once more', async () => {
    const { result } = await mount(newChild());
    db.rpc.mockImplementation(refuse('42501', 403));
    act(() => void result.current.addCourse(9, 'geom-h'));
    await settle();
    expect(result.current.status).toBe('failed');
    expect(result.current.error).toBe(SAVE_MESSAGES.noAccess);
    await advance(60_000);
    expect(db.rpc).toHaveBeenCalledTimes(1);

    act(() => void result.current.addCourse(10, 'intro-marketing'));
    await settle();
    expect(db.rpc).toHaveBeenCalledTimes(2);
    expect(payload(1).p_upserts).toHaveLength(2); // both edits, still unsaved
    expect(result.current.status).toBe('failed');
  });

  it('the server refusing over 60 courses shows the limit message', async () => {
    const { result } = await mount(newChild());
    db.rpc.mockImplementation(refuse('P0001', 400, 'A child can have at most 60 enrollments'));
    act(() => void result.current.addCourse(9, 'geom-h'));
    await settle();
    expect(result.current.error).toBe(SAVE_MESSAGES.limit);
  });

  it('an add past 60 courses is refused with a reason, not silently', async () => {
    const child = newChild();
    db.rows.set(child, Array.from({ length: 60 }, (_, i) =>
      row(child, { grade_level: 9 + (i % 4), position: Math.floor(i / 4) })));
    const { result } = await mount(child);
    let added = true;
    act(() => { added = result.current.addCourse(9, 'geom-h'); });
    expect(added).toBe(false);
    expect(result.current.lastRefusal).toBe('limit');
    expect(result.current.plan[9]).not.toContain('geom-h');
    act(() => { added = result.current.addCustomCourse(10, { name: 'X', credits: 1, level: 'academic', term: 's1' }); });
    expect(added).toBe(false);
    await settle();
    expect(db.rpc).not.toHaveBeenCalled();

    act(() => result.current.removeCourse(9, result.current.plan[9][0]));
    act(() => { added = result.current.addCourse(9, 'geom-h'); });
    expect(added).toBe(true);
    expect(result.current.lastRefusal).toBeNull();
  });

  it('rejects a custom course level or term the database would refuse', async () => {
    const { result } = await mount(newChild());
    expect(() => result.current.addCustomCourse(9, { name: 'X', credits: 1, level: 'expert' as never, term: 's1' })).toThrow(RangeError);
    expect(() => result.current.addCustomCourse(9, { name: 'X', credits: 1, level: 'academic', term: 'summer' as never })).toThrow(RangeError);
  });
});

describe('unsaved edits across children', () => {
  it('anyUnsaved and useAnyUnsaved see a child the page switched away from', async () => {
    const a = newChild();
    const b = newChild();
    const { result, rerender } = await mount(a);
    db.rpc.mockImplementation(fail);
    act(() => void result.current.addCourse(9, 'geom-h'));
    await settle();
    rerender({ id: b });
    await settle();
    const any = renderHook(() => useAnyUnsaved());
    expect(result.current.hasUnsaved).toBe(false);
    expect(anyUnsaved()).toBe(true);
    expect(any.result.current).toBe(true);

    db.rpc.mockImplementation(ok);
    await advance(1000);
    expect(anyUnsaved()).toBe(false);
    expect(any.result.current).toBe(false);
  });

  it('resetChildPlanSyncs stops retries (sign-out)', async () => {
    const { result } = await mount(newChild());
    db.rpc.mockImplementation(fail);
    act(() => void result.current.addCourse(9, 'geom-h'));
    await settle();
    act(() => resetChildPlanSyncs());
    await advance(60_000);
    expect(db.rpc).toHaveBeenCalledTimes(1);
    expect(anyUnsaved()).toBe(false);
  });
});

describe('a deleted child', () => {
  it('forgetChildPlan drops its unsaved edits so nothing waits on them', async () => {
    const child = newChild();
    const { result } = await mount(child);
    // The child is gone: the save is refused for good (foreign key)
    db.rpc.mockImplementation(() =>
      Promise.resolve({ data: null, error: { message: 'fk', code: '23503' }, status: 409 }),
    );
    act(() => void result.current.addCourse(9, 'geom-h'));
    await settle();
    expect(result.current.status).toBe('failed');
    expect(anyUnsaved()).toBe(true);

    const any = renderHook(() => useAnyUnsaved());
    act(() => forgetChildPlan(child));
    expect(anyUnsaved()).toBe(false);
    expect(any.result.current).toBe(false);
    await advance(60_000);
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });

  it('forgetChildPlan leaves other children alone', async () => {
    const a = newChild();
    const b = newChild();
    const ha = await mount(a);
    db.rpc.mockImplementation(fail);
    act(() => void ha.result.current.addCourse(9, 'geom-h'));
    await settle();
    act(() => forgetChildPlan(b));
    expect(anyUnsaved()).toBe(true);
  });
});

describe('a plan that fails to load', () => {
  it('says so, keeps trying, and Retry loads it at once', async () => {
    db.failLoad = true;
    const child = newChild();
    db.rows.set(child, [row(child, { course_id: 'geom-h', name: 'Geometry Honors' })]);
    const { result } = renderHook(() => useChildPlan(child));
    await settle();
    expect(result.current.loaded).toBe(false);
    expect(result.current.loadFailed).toBe(true);

    db.failLoad = false;
    act(() => result.current.retryLoad());
    await settle();
    expect(result.current.loaded).toBe(true);
    expect(result.current.loadFailed).toBe(false);
    expect(result.current.plan[9]).toEqual(['geom-h']);
  });

  it('keeps retrying on its own with backoff', async () => {
    db.failLoad = true;
    const child = newChild();
    const { result } = renderHook(() => useChildPlan(child));
    await settle();
    expect(result.current.loadFailed).toBe(true);
    db.failLoad = false;
    await advance(1000);
    expect(result.current.loaded).toBe(true);
    expect(result.current.loadFailed).toBe(false);
  });
});

describe('registerUnsavedSource', () => {
  it('another kind of sync counts toward anyUnsaved() until it unregisters, and can notify', () => {
    let pending = true;
    const unregister = registerUnsavedSource({ hasUnsaved: () => pending });
    const listener = vi.fn();
    const unsubscribe = subscribeAnyUnsaved(listener);
    expect(anyUnsaved()).toBe(true);
    pending = false;
    emitAnyUnsaved();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(anyUnsaved()).toBe(false);
    pending = true;
    unregister();
    expect(anyUnsaved()).toBe(false);
    unsubscribe();
  });
});
