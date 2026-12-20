// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { Enrollment } from '@/lib/accounts/enrollments';

type RpcResult = { data: null; error: null | { message: string; code?: string } };

// A fake browser client: enrollments come from `db.rows`, save_enrollments goes to `db.rpc`.
const db = vi.hoisted(() => ({
  rows: new Map<string, Enrollment[]>(),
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
          Promise.resolve({ data: db.rows.get(child) ?? [], error: null }).then(res, rej),
      };
      return b;
    },
    rpc: (...args: unknown[]) => db.rpc(...args),
  }),
}));

import { useChildPlan } from './use-child-plan';

let n = 0;
const newChild = () => `child-${++n}-${Math.random().toString(36).slice(2)}`;

function row(child: string, over: Partial<Enrollment>): Enrollment {
  return {
    id: crypto.randomUUID(), child_id: child, grade_level: 9, position: 0, course_id: null,
    name: 'Course', credits: 5, level: 'academic', term: 'full-year', confirmed: false,
    level_override: null, updated_by: 'u', created_at: '2026-12-20T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z', ...over,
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

type Payload = { p_child: string; p_removes: string[]; p_upserts: Array<Record<string, unknown>> };
const payload = (i: number) => db.rpc.mock.calls[i][1] as Payload;

beforeEach(() => {
  vi.useFakeTimers();
  db.rows.clear();
  db.rpc = vi.fn(ok);
});
afterEach(() => {
  cleanup();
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
