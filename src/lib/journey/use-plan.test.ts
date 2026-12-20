// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { hasSavedPlan, loadPlan, savePlan } from './plan-state';
import { usePlan } from './use-plan';

const KEY = 'mhs-journey-plan';
const stored = JSON.stringify({ 9: ['geom-h'], 10: [], 11: [], 12: [] });

// Node 26 ships its own (broken) global localStorage that shadows jsdom's, so use an in-memory one.
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

let storage: Storage;
afterEach(cleanup);
beforeEach(() => {
  storage = memoryStorage();
  vi.stubGlobal('localStorage', storage);
});

describe('usePlan persistence', () => {
  it('does not write on mount when nothing is stored', () => {
    const spy = vi.spyOn(storage, 'setItem');
    const { result } = renderHook(() => usePlan());
    expect(result.current.loaded).toBe(true);
    expect(spy).not.toHaveBeenCalled();
    expect(storage.getItem(KEY)).toBeNull();
  });

  it('does not rewrite a stored plan on mount', () => {
    storage.setItem(KEY, '{"9":["geom-h"],"10":[],"11":[],"12":[]}');
    const spy = vi.spyOn(storage, 'setItem');
    const { result } = renderHook(() => usePlan());
    expect(result.current.plan[9]).toEqual(['geom-h']);
    expect(spy).not.toHaveBeenCalled();
  });

  it('leaves unreadable stored data alone on mount', () => {
    storage.setItem(KEY, '{not json');
    renderHook(() => usePlan());
    expect(storage.getItem(KEY)).toBe('{not json');
  });

  it('persists real edits', () => {
    const { result } = renderHook(() => usePlan());
    act(() => result.current.addCourse(9, 'geom-h'));
    expect(JSON.parse(storage.getItem(KEY)!)[9]).toEqual(['geom-h']);
    act(() => result.current.removeCourse(9, 'geom-h'));
    expect(JSON.parse(storage.getItem(KEY)!)[9]).toEqual([]);
    act(() => result.current.batchUpdate([], [{ grade: 10, courseId: 'eng-10-h' }]));
    expect(JSON.parse(storage.getItem(KEY)!)[10]).toEqual(['eng-10-h']);
    act(() => result.current.clearGrade(10));
    expect(JSON.parse(storage.getItem(KEY)!)[10]).toEqual([]);
    act(() => result.current.addCourse(11, 'geom-h'));
    act(() => result.current.clearAll());
    expect(JSON.parse(storage.getItem(KEY)!)[11]).toEqual([]);
  });

  it('replacePlan writes straight away and reports success', () => {
    const { result } = renderHook(() => usePlan());
    let ok = false;
    act(() => {
      ok = result.current.replacePlan({ 9: ['geom-h'], 10: [], 11: [], 12: [] });
    });
    expect(ok).toBe(true);
    expect(storage.getItem(KEY)).toBe(stored);
    expect(result.current.plan[9]).toEqual(['geom-h']);
  });

  it('replacePlan reports failure and keeps the plan when storage throws', () => {
    storage.setItem(KEY, stored);
    const { result } = renderHook(() => usePlan());
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    let ok = true;
    act(() => {
      ok = result.current.replacePlan({ 9: [], 10: ['eng-10-h'], 11: [], 12: [] });
    });
    expect(ok).toBe(false);
    expect(result.current.plan[9]).toEqual(['geom-h']);
  });
});

describe('plan-state helpers', () => {
  it('loadPlan cleans every grade in memory and leaves storage alone', () => {
    const bad = '{"9":["geom-h",7],"10":"geom-h","11":[null,"eng-10-h"]}';
    storage.setItem(KEY, bad);
    const spy = vi.spyOn(storage, 'setItem');
    expect(loadPlan()).toEqual({ 9: ['geom-h'], 10: [], 11: ['eng-10-h'], 12: [] });
    expect(spy).not.toHaveBeenCalled();
    expect(storage.getItem(KEY)).toBe(bad);
  });

  it('loadPlan treats a non-object as no plan', () => {
    for (const raw of ['[]', '"x"', 'null', '42']) {
      storage.setItem(KEY, raw);
      expect(loadPlan()).toEqual({ 9: [], 10: [], 11: [], 12: [] });
    }
  });

  it('savePlan reports whether the write worked', () => {
    expect(savePlan({ 9: [], 10: [], 11: [], 12: [] })).toBe(true);
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(savePlan({ 9: [], 10: [], 11: [], 12: [] })).toBe(false);
  });

  it('hasSavedPlan reads storage now, not a value from mount (another tab may have saved)', () => {
    expect(hasSavedPlan()).toBe(false);
    storage.setItem(KEY, stored); // e.g. another tab saved
    expect(hasSavedPlan()).toBe(true);
    storage.setItem(KEY, JSON.stringify({ 9: [], 10: [], 11: [], 12: [] }));
    expect(hasSavedPlan()).toBe(false);
  });
});
