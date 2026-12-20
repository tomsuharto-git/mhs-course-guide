// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { loadPlan } from './plan-state';
import { useSharedPlan } from './use-shared-plan';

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
const snapshot = () => JSON.stringify(Array.from({ length: localStorage.length }, (_, i) => {
  const k = localStorage.key(i)!;
  return [k, localStorage.getItem(k)];
}));

afterEach(cleanup);

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  history.replaceState(null, '', '/planner');
});

describe('loadPlan', () => {
  it('ignores the hash', () => {
    localStorage.setItem(KEY, stored);
    location.hash = '#s=eng-10-h|||';
    expect(loadPlan()[9]).toEqual(['geom-h']);
    expect(localStorage.getItem(KEY)).toBe(stored);
  });
});

describe('useSharedPlan', () => {
  it('reads then clears the hash', () => {
    location.hash = '#s=eng-10-h|||';
    const { result } = renderHook(() => useSharedPlan());
    expect(result.current.shared?.plan[9]).toEqual(['eng-10-h']);
    expect(location.hash).toBe('');
  });

  it('handles hashchange', () => {
    const { result } = renderHook(() => useSharedPlan());
    expect(result.current.shared).toBeNull();
    act(() => {
      location.hash = '#s=geom-h|||';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current.shared?.plan[9]).toEqual(['geom-h']);
  });

  it('gives each opened link a new key', () => {
    const { result } = renderHook(() => useSharedPlan());
    const open = (hash: string) => act(() => {
      location.hash = hash;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    open('#s=geom-h|||');
    const first = result.current.sharedKey;
    open('#s=eng-10-h|||');
    expect(result.current.sharedKey).not.toBe(first);
  });

  it('drops the open preview and clears the hash when a new share hash is broken', () => {
    const { result } = renderHook(() => useSharedPlan());
    act(() => {
      location.hash = '#s=geom-h|||';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current.shared).not.toBeNull();
    for (const bad of ['#p=a|b', '#s=a|b', '#plan=!!!']) {
      act(() => {
        location.hash = '#s=geom-h|||';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      act(() => {
        location.hash = bad;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      expect(result.current.shared).toBeNull();
      expect(location.hash).toBe('');
    }
  });

  it('leaves unrelated hashes and the open preview alone', () => {
    const { result } = renderHook(() => useSharedPlan());
    act(() => {
      location.hash = '#s=geom-h|||';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    act(() => {
      location.hash = '#section';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current.shared?.plan[9]).toEqual(['geom-h']);
    expect(location.hash).toBe('#section');
  });

  it('dismiss clears shared', () => {
    location.hash = '#s=eng-10-h|||';
    const { result } = renderHook(() => useSharedPlan());
    act(() => result.current.dismiss());
    expect(result.current.shared).toBeNull();
  });

  it('never writes localStorage', () => {
    localStorage.setItem(KEY, stored);
    const before = snapshot();
    location.hash = '#s=eng-10-h|||';
    const { result } = renderHook(() => useSharedPlan());
    act(() => result.current.dismiss());
    expect(snapshot()).toBe(before);
  });
});
