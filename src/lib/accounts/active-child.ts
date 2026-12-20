"use client";

import { useSyncExternalStore } from 'react';
import { createClient } from '@/lib/supabase/client';
import { listChildren, type Child } from './children';

// Which child the signed-in parent is planning for. One store for the page, shared by the
// header switcher and the planner. Imports the Supabase client: only load it behind the
// accounts flag (next/dynamic), never from a page that ships signed out.

const KEY_PREFIX = 'mhs-active-child:';

/** The child this user last picked on this device, or null. */
export function getActiveChildId(userId: string): string | null {
  try {
    return localStorage.getItem(KEY_PREFIX + userId);
  } catch {
    return null;
  }
}

export function setActiveChildId(userId: string, childId: string | null): void {
  try {
    if (childId === null) localStorage.removeItem(KEY_PREFIX + userId);
    else localStorage.setItem(KEY_PREFIX + userId, childId);
  } catch {
    // Storage refused (private mode, quota): the pick lasts for this page only.
  }
}

/** The stored child if it still exists, else the first child, else null. */
export function pickActiveChild(children: readonly Child[], storedId: string | null): Child | null {
  return children.find((c) => c.id === storedId) ?? children[0] ?? null;
}

interface State {
  /** False until the session is known and, when signed in, the children have loaded (or failed). */
  ready: boolean;
  userId: string | null;
  children: Child[] | null;
  activeId: string | null;
  /** The last children load failed. Children keep their previous value, if any. */
  error: boolean;
}

const INITIAL: State = { ready: false, userId: null, children: null, activeId: null, error: false };

let state: State = INITIAL;
let started = false;
let unsubscribeAuth: (() => void) | null = null;
let loadGen = 0;
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<State>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

function setUser(userId: string | null): void {
  // Token refreshes repeat the same user: keep what's loaded.
  if (state.userId === userId && (state.ready || userId !== null)) return;
  loadGen += 1;
  inFlight = null;
  set({ ready: userId === null, userId, children: null, activeId: null, error: false });
  if (userId) void loadChildren();
}

function loadChildren(): Promise<void> {
  if (inFlight) return inFlight;
  const gen = loadGen;
  const userId = state.userId;
  if (!userId) return Promise.resolve();
  const p: Promise<void> = listChildren().then(
    (rows) => {
      if (gen !== loadGen) return;
      const keep = rows.find((c) => c.id === state.activeId);
      const active = keep ?? pickActiveChild(rows, getActiveChildId(userId));
      set({ ready: true, children: rows, activeId: active?.id ?? null, error: false });
    },
    () => {
      if (gen !== loadGen) return;
      set({ ready: true, error: true });
    },
  ).finally(() => {
    if (inFlight === p) inFlight = null;
  });
  inFlight = p;
  return p;
}

function start(): void {
  if (started) return;
  started = true;
  const supabase = createClient();
  // Reads the cookie session: no network call when signed out.
  supabase.auth.getSession().then(({ data }) => setUser(data.session?.user.id ?? null));
  const { data } = supabase.auth.onAuthStateChange((_event, session) => setUser(session?.user.id ?? null));
  unsubscribeAuth = () => data.subscription.unsubscribe();
  // TODO(auth): a sign-out in another tab leaves this tab's child syncs retrying against no
  // session. Decide whether to stop them (dropping unsaved edits) or keep them for re-sign-in.
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  start();
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => state;
const getServerSnapshot = () => INITIAL;

/** Loads the children again (after the family page changed them, or the planner opened). */
export function refreshActiveChildren(): Promise<void> {
  if (!state.userId) return Promise.resolve();
  return loadChildren(); // joins a load already running

}

export function setActive(id: string): void {
  const userId = state.userId;
  if (!userId || !state.children?.some((c) => c.id === id)) return;
  setActiveChildId(userId, id);
  if (state.activeId !== id) set({ activeId: id });
}

/**
 * After a child was just created: load the children again and make it the active one.
 * A load already running when the child was added may have missed it, so if the list
 * doesn't have it, load once more.
 */
export async function showNewChild(id: string): Promise<void> {
  const userId = state.userId;
  if (!userId) return;
  setActiveChildId(userId, id);
  await loadChildren();
  if (!state.children?.some((c) => c.id === id)) await loadChildren();
  setActive(id);
}

/** Test only: forget the session and children. */
export function resetActiveChildStore(): void {
  unsubscribeAuth?.();
  unsubscribeAuth = null;
  started = false;
  loadGen += 1;
  inFlight = null;
  state = INITIAL;
}

export function useActiveChild(): {
  ready: boolean;
  userId: string | null;
  children: Child[] | null;
  active: Child | null;
  error: boolean;
  setActive(id: string): void;
  refresh(): Promise<void>;
} {
  const s = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const active = s.children?.find((c) => c.id === s.activeId) ?? null;
  return {
    ready: s.ready,
    userId: s.userId,
    children: s.children,
    active,
    error: s.error,
    setActive,
    refresh: refreshActiveChildren,
  };
}
