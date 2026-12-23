// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ChildGrades, GradingFields } from '@/lib/accounts/grades';
import type { Period } from './grade-math';

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));

const api = vi.hoisted(() => ({
  loadChildGrades: undefined as unknown as Mock<(childId: string) => Promise<ChildGrades>>,
  saveGrade: undefined as unknown as Mock<(id: string, p: Period, v: number | null) => Promise<string | null>>,
  saveGrading: undefined as unknown as Mock<(id: string, patch: Partial<GradingFields>) => Promise<void>>,
}));

vi.mock('@/lib/accounts/grades', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/grades')>()),
  loadChildGrades: (...a: [string]) => api.loadChildGrades(...a),
  saveGrade: (...a: [string, Period, number | null]) => api.saveGrade(...a),
  saveGrading: (...a: [string, Partial<GradingFields>]) => api.saveGrading(...a),
}));

const plans = vi.hoisted(() => ({ save: undefined as unknown as Mock<() => Promise<void>> }));
vi.mock('@/lib/accounts/enrollments', async (orig) => {
  const real = await orig<typeof import('@/lib/accounts/enrollments')>();
  return { ...real, loadChildPlan: async () => real.emptyChildPlanState(), saveChildPlanDiff: () => plans.save() };
});

import { forgetChildGrades, resetChildGradesSyncs, useChildGrades } from './use-child-grades';
import { anyUnsaved, resetChildPlanSyncs, useChildPlan } from '@/lib/journey/use-child-plan';

const settle = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

let n = 0;
const newChild = () => `child-${++n}`;

function fresh(): ChildGrades {
  return {
    grades: new Map([['e1', { MP2: 80 }]]),
    grading: new Map([
      ['e1', { countsInGpa: true, finalOverride: null, finished: false, quarterPeriod: null }],
    ]),
    updatedAt: new Map([['e1:MP2', '2026-12-01T00:00:00Z']]),
    updatedBy: new Map(),
  };
}

const offline = () => Promise.reject(Object.assign(new Error('Failed to fetch'), { code: '', status: 0 }));
const refused = () =>
  Promise.reject(Object.assign(new Error('This course has no MP3'), { name: 'SaveError', code: 'P0001', status: 400 }));

beforeEach(() => {
  vi.useFakeTimers();
  api.loadChildGrades = vi.fn(async () => fresh());
  api.saveGrade = vi.fn(async (_id: string, _p: Period, v: number | null) => (v === null ? null : '2026-12-20T12:00:00Z'));
  api.saveGrading = vi.fn(async () => {});
  plans.save = vi.fn(async () => {});
});
afterEach(() => {
  cleanup();
  resetChildGradesSyncs();
  resetChildPlanSyncs();
  vi.useRealTimers();
});

async function mount(child = newChild()) {
  const hook = renderHook(({ id }) => useChildGrades(id), { initialProps: { id: child } });
  await settle();
  expect(hook.result.current.data).not.toBeNull();
  return hook;
}

describe('saveMarks', () => {
  async function both() {
    const child = newChild();
    const hook = renderHook(() => ({ plan: useChildPlan(child), grades: useChildGrades(child) }));
    await settle();
    return hook;
  }

  it('waits for the courses to be saved, then saves only what each course can hold', async () => {
    let done = () => {};
    plans.save = vi.fn(() => new Promise<void>((resolve) => { done = resolve; }));
    const { result } = await both();
    act(() => {
      result.current.plan.addCourse(9, 'film-making');
      result.current.plan.setSemester(9, 'film-making', 's2');
      result.current.plan.addCourse(9, 'health-9');
      result.current.plan.addCustomCourse(9, { name: 'Chess', credits: 5, level: 'academic', term: 'full-year' });
      result.current.grades.saveMarks(9, [
        { key: 'film-making', marks: { grades: { MP2: 'C', MP3: 'A' }, final: null } },
        { key: 'health-9', marks: { grades: { MP2: 'B' }, final: null } },
        { customName: 'Chess', marks: { grades: { MP1: 'A' }, final: 'B' } },
        { key: 'geom-h', marks: { grades: { MP1: 'A' }, final: null } },
      ]);
    });
    await settle();
    expect(api.saveGrade).not.toHaveBeenCalled();
    expect(result.current.grades.status).toBe('saving');
    expect(anyUnsaved()).toBe(true);
    done();
    await settle();
    const id = (key: string) => result.current.plan.meta[`9:${key}`].id;
    const chess = Object.values(result.current.plan.meta).find((m) => m.name === 'Chess')!.id;
    expect(api.saveGrade.mock.calls).toEqual([
      [id('film-making'), 'MP3', 'A'],
      [id('health-9'), 'MP2', 'B'],
      [chess, 'MP1', 'A'],
    ]);
    expect(api.saveGrading.mock.calls).toEqual([
      [id('health-9'), { quarterPeriod: 'MP2' }],
      [chess, { finalOverride: 'B' }],
    ]);
    // The quarter goes first: without it the server refuses the grade.
    expect(api.saveGrading.mock.invocationCallOrder[0]).toBeLessThan(api.saveGrade.mock.invocationCallOrder[1]);
    expect(anyUnsaved()).toBe(false);
  });

  it('drops waiting grades on sign-out', async () => {
    plans.save = vi.fn(() => new Promise<void>(() => {}));
    const { result } = await both();
    act(() => {
      result.current.plan.addCourse(9, 'bio-h');
      result.current.grades.saveMarks(9, [{ key: 'bio-h', marks: { grades: { MP1: 'A' }, final: null } }]);
    });
    await settle();
    resetChildPlanSyncs();
    resetChildGradesSyncs();
    expect(anyUnsaved()).toBe(false);
    expect(api.saveGrade).not.toHaveBeenCalled();
  });
});

describe('useChildGrades', () => {
  it('loads the child', async () => {
    const { result } = await mount();
    expect(result.current.data?.grades.get('e1')).toEqual({ MP2: 80 });
    expect(result.current.status).toBe('saved');
  });

  it('three quick edits to MP1 send one or two writes and end with the last value', async () => {
    const { result } = await mount();
    act(() => result.current.setGrade('e1', 'MP1', 90));
    expect(result.current.data?.grades.get('e1')).toEqual({ MP1: 90, MP2: 80 });
    act(() => result.current.setGrade('e1', 'MP1', 91));
    act(() => result.current.setGrade('e1', 'MP1', 92.5));
    await settle();
    const writes = api.saveGrade.mock.calls;
    expect(writes.length).toBeGreaterThanOrEqual(1);
    expect(writes.length).toBeLessThanOrEqual(2);
    expect(writes.at(-1)).toEqual(['e1', 'MP1', 92.5]);
    expect(result.current.data?.grades.get('e1')?.MP1).toBe(92.5);
    expect(result.current.data?.updatedAt.get('e1:MP1')).toBe('2026-12-20T12:00:00Z');
    expect(result.current.status).toBe('saved');
  });

  it('clearing a period removes it from the screen and saves a null', async () => {
    const { result } = await mount();
    act(() => result.current.setGrade('e1', 'MP2', null));
    expect(result.current.data?.grades.get('e1')).toEqual({});
    await settle();
    expect(api.saveGrade.mock.calls).toEqual([['e1', 'MP2', null]]);
    expect(result.current.data?.updatedAt.has('e1:MP2')).toBe(false);
  });

  it('an offline failure shows retrying, then saved after the next attempt, with one row of writes', async () => {
    api.saveGrade.mockImplementationOnce(offline);
    const { result } = await mount();
    act(() => result.current.setGrade('e1', 'MP1', 77));
    await settle();
    expect(result.current.status).toBe('retrying');
    expect(result.current.data?.grades.get('e1')?.MP1).toBe(77);
    expect(anyUnsaved()).toBe(true);
    await advance(1000);
    await settle();
    expect(result.current.status).toBe('saved');
    expect(api.saveGrade.mock.calls).toEqual([['e1', 'MP1', 77], ['e1', 'MP1', 77]]);
    expect(anyUnsaved()).toBe(false);
  });

  it('a newer value typed while offline replaces the queued one', async () => {
    api.saveGrade.mockImplementationOnce(offline);
    const { result } = await mount();
    act(() => result.current.setGrade('e1', 'MP1', 77));
    await settle();
    act(() => result.current.setGrade('e1', 'MP1', 78));
    await advance(1000);
    await settle();
    expect(api.saveGrade.mock.calls).toEqual([['e1', 'MP1', 77], ['e1', 'MP1', 78]]);
    expect(result.current.status).toBe('saved');
  });

  it("a permanent refusal shows failed with the database's reason, keeps the value and stops", async () => {
    api.saveGrade.mockImplementation(refused);
    const { result } = await mount();
    act(() => result.current.setGrade('e1', 'MP3', 85));
    await settle();
    expect(result.current.status).toBe('failed');
    expect(result.current.error).toBe('This course has no MP3.');
    expect(result.current.data?.grades.get('e1')?.MP3).toBe(85);
    await advance(60_000);
    expect(api.saveGrade).toHaveBeenCalledTimes(1);
    expect(anyUnsaved()).toBe(true);
  });

  it('reload drops a failed edit and shows the server copy', async () => {
    api.saveGrade.mockImplementation(refused);
    const { result } = await mount();
    act(() => result.current.setGrade('e1', 'MP3', 85));
    await settle();
    await act(async () => { await result.current.reload(); });
    expect(result.current.status).toBe('saved');
    expect(result.current.error).toBeNull();
    expect(result.current.data?.grades.get('e1')).toEqual({ MP2: 80 });
    expect(anyUnsaved()).toBe(false);
  });

  it('anyUnsaved() is true while a grade is pending and false after it saves', async () => {
    let finish!: (v: string) => void;
    api.saveGrade.mockImplementationOnce(() => new Promise<string>((r) => (finish = r)));
    const { result } = await mount();
    expect(anyUnsaved()).toBe(false);
    act(() => result.current.setGrade('e1', 'MP1', 90));
    expect(anyUnsaved()).toBe(true);
    await settle();
    expect(result.current.status).toBe('saving');
    expect(anyUnsaved()).toBe(true);
    await act(async () => finish('t'));
    await settle();
    expect(anyUnsaved()).toBe(false);
    expect(result.current.status).toBe('saved');
  });

  it('grading edits merge per course and send only the changed fields', async () => {
    const { result } = await mount();
    act(() => {
      result.current.setGrading('e1', { countsInGpa: false });
      result.current.setGrading('e1', { finished: true });
    });
    expect(result.current.data?.grading.get('e1')).toMatchObject({ countsInGpa: false, finished: true });
    await settle();
    expect(api.saveGrading.mock.calls).toEqual([['e1', { countsInGpa: false, finished: true }]]);
    expect(result.current.status).toBe('saved');
  });

  it('a grade refused for a missing quarter period is tried again once the period saves', async () => {
    api.saveGrade.mockImplementationOnce(() =>
      Promise.reject(Object.assign(new Error('Pick which marking period this quarter course runs in'), { code: 'P0001', status: 400 })),
    );
    const { result } = await mount();
    act(() => result.current.setGrade('e1', 'MP1', 95));
    await settle();
    expect(result.current.status).toBe('failed');
    act(() => result.current.setGrading('e1', { quarterPeriod: 'MP1' }));
    await settle();
    expect(api.saveGrade.mock.calls).toEqual([['e1', 'MP1', 95], ['e1', 'MP1', 95]]);
    expect(result.current.status).toBe('saved');
  });

  it('refuses a value the database would refuse, so it cannot jam the saves', async () => {
    const { result } = await mount();
    expect(() => result.current.setGrade('e1', 'MP1', 101)).toThrow(RangeError);
    expect(() => result.current.setGrade('e1', 'MP1', 90.123)).toThrow(RangeError);
    expect(() => result.current.setGrading('e1', { finalOverride: -1 })).toThrow(RangeError);
    expect(() => result.current.setGrading('e1', { quarterPeriod: 'MP5' as Period })).toThrow(RangeError);
  });

  it('forgetChildGrades drops pending writes so nothing stays unsaved', async () => {
    api.saveGrade.mockImplementation(offline);
    const child = newChild();
    const { result, unmount } = await mount(child);
    act(() => result.current.setGrade('e1', 'MP1', 90));
    await settle();
    expect(anyUnsaved()).toBe(true);
    unmount();
    forgetChildGrades(child);
    expect(anyUnsaved()).toBe(false);
    await advance(60_000);
    expect(api.saveGrade).toHaveBeenCalledTimes(1);
  });

  it('resetChildGradesSyncs stops every child', async () => {
    api.saveGrade.mockImplementation(offline);
    const { result, unmount } = await mount();
    act(() => result.current.setGrade('e1', 'MP1', 90));
    await settle();
    unmount();
    resetChildGradesSyncs();
    expect(anyUnsaved()).toBe(false);
    await advance(60_000);
    expect(api.saveGrade).toHaveBeenCalledTimes(1);
  });

  it('a failed first load keeps trying with backoff', async () => {
    api.loadChildGrades.mockImplementationOnce(() => Promise.reject(new Error('down')));
    const child = newChild();
    const { result } = renderHook(() => useChildGrades(child));
    await settle();
    expect(result.current.data).toBeNull();
    await advance(1000);
    await settle();
    expect(result.current.data).not.toBeNull();
  });
});
