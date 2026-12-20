// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const { auth, listChildren } = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: () => {} } } })),
  },
  listChildren: vi.fn(),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth }) }));
vi.mock('./children', () => ({ listChildren }));

import {
  getActiveChildId,
  pickActiveChild,
  resetActiveChildStore,
  setActiveChildId,
  useActiveChild,
} from './active-child';
import type { Child } from './children';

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

const kid = (id: string, name: string): Child => ({
  id, family_id: 'f1', display_name: name, class_of: 2029, photo_path: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
}) as Child;
const sam = kid('c1', 'Sam');
const alex = kid('c2', 'Alex');

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('localStorage', memoryStorage());
  resetActiveChildStore();
});

describe('active child storage', () => {
  it('is kept per user', () => {
    setActiveChildId('u1', 'c2');
    setActiveChildId('u2', 'c1');
    expect(getActiveChildId('u1')).toBe('c2');
    expect(getActiveChildId('u2')).toBe('c1');
    expect(localStorage.getItem('mhs-active-child:u1')).toBe('c2');
    setActiveChildId('u1', null);
    expect(getActiveChildId('u1')).toBeNull();
    expect(getActiveChildId('u2')).toBe('c1');
  });

  it('falls back to the first child when the stored one is gone', () => {
    expect(pickActiveChild([sam, alex], 'c2')).toBe(alex);
    expect(pickActiveChild([sam, alex], 'gone')).toBe(sam);
    expect(pickActiveChild([sam, alex], null)).toBe(sam);
    expect(pickActiveChild([], 'c1')).toBeNull();
  });
});

describe('useActiveChild', () => {
  it('signed out: nulls, and no children query', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null } });
    const { result } = renderHook(() => useActiveChild());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.userId).toBeNull();
    expect(result.current.children).toBeNull();
    expect(result.current.active).toBeNull();
    expect(listChildren).not.toHaveBeenCalled();
  });

  it('signed in: the stored child if it still exists, and a pick is remembered', async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    listChildren.mockResolvedValue([sam, alex]);
    setActiveChildId('u1', 'c2');
    const { result } = renderHook(() => useActiveChild());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.active?.display_name).toBe('Alex');

    act(() => result.current.setActive('c1'));
    expect(result.current.active?.display_name).toBe('Sam');
    expect(getActiveChildId('u1')).toBe('c1');
  });

  it('signed in: the first child when the stored one was deleted', async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    listChildren.mockResolvedValue([sam, alex]);
    setActiveChildId('u1', 'deleted');
    const { result } = renderHook(() => useActiveChild());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.active?.display_name).toBe('Sam');
  });

  it('signed in with no children: ready, no active child', async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    listChildren.mockResolvedValue([]);
    const { result } = renderHook(() => useActiveChild());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.children).toEqual([]);
    expect(result.current.active).toBeNull();
  });

  it('a failed load is ready with an error and no children', async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    listChildren.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useActiveChild());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.error).toBe(true);
    expect(result.current.children).toBeNull();
  });
});
