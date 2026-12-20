"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { getCourseById } from '@/data/courses';
import type { CourseLevel } from '@/data/types';
import {
  diffChildPlan,
  emptyChildPlanState,
  ENROLLMENT_LIMIT,
  GRADES,
  isEmptyDiff,
  loadChildPlan,
  lookupFor,
  metaKey,
  saveChildPlanDiff,
  termForDuration,
  type ChildPlanState,
  type EntryMeta,
  type Term,
} from '@/lib/accounts/enrollments';
import { CUSTOM_PREFIX, type CourseLookup } from './course-lookup';
import type { CoursePlan } from './plan-state';
import {
  addToPlan,
  batchApply,
  clearAllOf,
  clearGradeOf,
  removeFromPlan,
  type KeepEntry,
  type PlanChange,
} from './plan-edits';

// A signed-in family's plan for one child, synced to Supabase. Imports the Supabase client
// (through enrollments.ts), so only account pages may import this, behind the flag.

export type SyncStatus = 'saved' | 'saving' | 'retrying';

const BACKOFF_START_MS = 1000;
const BACKOFF_MAX_MS = 30_000;

function backoff(attempt: number): number {
  return Math.min(BACKOFF_START_MS * 2 ** (attempt - 1), BACKOFF_MAX_MS);
}

interface Snapshot {
  plan: CoursePlan;
  meta: ChildPlanState['meta'];
  loaded: boolean;
  status: SyncStatus;
  hasUnsaved: boolean;
}

function countEntries(plan: CoursePlan): number {
  return GRADES.reduce((n, g) => n + (plan[g]?.length ?? 0), 0);
}

function catalogMeta(key: string): EntryMeta | undefined {
  const c = getCourseById(key);
  if (!c) return undefined;
  return {
    id: crypto.randomUUID(),
    name: c.name,
    credits: c.credits,
    level: c.level,
    term: termForDuration(c.duration),
    confirmed: false,
    levelOverride: null,
    courseId: c.id,
  };
}

/**
 * Applies a plan edit and brings meta along: entries that stayed keep their meta (and id),
 * new catalog keys get fresh meta copied from the catalog, and keys with no meta to be had
 * (an unknown id) are dropped.
 */
function withPlan(state: ChildPlanState, nextPlan: CoursePlan, added: Record<string, EntryMeta> = {}): ChildPlanState {
  if (nextPlan === state.plan) return state;
  const plan: CoursePlan = { 9: [], 10: [], 11: [], 12: [] };
  const meta: ChildPlanState['meta'] = {};
  for (const grade of GRADES) {
    for (const key of nextPlan[grade] ?? []) {
      const mk = metaKey(grade, key);
      const m = state.meta[mk] ?? added[mk] ?? catalogMeta(key);
      if (!m) continue;
      plan[grade].push(key);
      meta[mk] = m;
    }
  }
  return { plan, meta };
}

function withMeta(state: ChildPlanState, grade: number, key: string, patch: Partial<EntryMeta>): ChildPlanState {
  const mk = metaKey(grade, key);
  const m = state.meta[mk];
  if (!m) return state;
  if ((Object.keys(patch) as (keyof EntryMeta)[]).every((k) => m[k] === patch[k])) return state;
  return { plan: state.plan, meta: { ...state.meta, [mk]: { ...m, ...patch } } };
}

const keepConfirmed = (state: ChildPlanState): KeepEntry => (grade, key) =>
  state.meta[metaKey(grade, key)]?.confirmed === true;

/**
 * Keeps one child's plan in step with the server. Lives outside React so that pending
 * writes keep retrying after the page switches to another child (or unmounts).
 *
 * `server` is what the server is known to hold; `local` is what the user sees. Each save
 * sends diff(server, local) — so edits made while a save is in flight join the next one —
 * and on success `server` becomes the state that was sent.
 */
class ChildPlanSync {
  private server = emptyChildPlanState();
  private local = emptyChildPlanState();
  private loaded = false;
  private loading = false;
  private loadAttempt = 0;
  private loadTimer: ReturnType<typeof setTimeout> | null = null;
  private version = 0;
  private inFlight = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private flushQueued = false;
  private status: SyncStatus = 'saved';
  private listeners = new Set<() => void>();
  private snap: Snapshot;

  constructor(readonly childId: string) {
    this.snap = this.build();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.loaded) this.reloadIfIdle();
    else this.load();
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): Snapshot => this.snap;

  /** Pending = a save in flight, a retry scheduled, or local edits the server doesn't have. */
  private pending(): boolean {
    return (
      this.inFlight ||
      this.retryTimer !== null ||
      !isEmptyDiff(diffChildPlan(this.server, this.local, this.childId))
    );
  }

  private build(): Snapshot {
    return {
      plan: this.local.plan,
      meta: this.local.meta,
      loaded: this.loaded,
      status: this.status,
      hasUnsaved: this.pending(),
    };
  }

  private emit(): void {
    this.snap = this.build();
    for (const l of this.listeners) l();
  }

  private load(): void {
    if (this.loading || this.loadTimer) return;
    this.loading = true;
    const startVersion = this.version;
    loadChildPlan(this.childId).then(
      (fresh) => {
        this.loading = false;
        this.loadAttempt = 0;
        if (!this.loaded) {
          this.server = fresh;
          this.local = fresh;
          this.loaded = true;
        } else if (startVersion === this.version && !this.pending()) {
          // A reload: only take it if nothing was edited while it ran.
          this.server = fresh;
          this.local = fresh;
        }
        this.emit();
      },
      () => {
        this.loading = false;
        // A failed reload leaves the plan as it is. A failed first load tries again.
        if (this.loaded) return;
        this.loadAttempt += 1;
        this.loadTimer = setTimeout(() => {
          this.loadTimer = null;
          this.load();
        }, backoff(this.loadAttempt));
        // TODO(ui): show that the plan couldn't be loaded yet (loaded stays false meanwhile).
      },
    );
  }

  /** Picks up changes made on another device. Skipped while anything is pending. */
  reloadIfIdle(): void {
    if (!this.loaded || this.pending()) return;
    this.load();
  }

  edit(fn: (s: ChildPlanState) => ChildPlanState): void {
    // Before the first load there is nothing to edit; an edit now would be lost on load.
    if (!this.loaded) return;
    const next = fn(this.local);
    if (next === this.local) return;
    const count = countEntries(next.plan);
    // The database refuses more; a refused save would retry forever.
    // TODO(ui): tell the parent when an add is refused for being over the limit.
    if (count > ENROLLMENT_LIMIT && count > countEntries(this.local.plan)) return;
    this.local = next;
    this.version += 1;
    this.queueFlush();
    this.emit();
  }

  private queueFlush(): void {
    if (this.flushQueued) return;
    this.flushQueued = true;
    // A microtask, so several edits in one event go in one save.
    queueMicrotask(() => {
      this.flushQueued = false;
      void this.flush();
    });
  }

  private async flush(): Promise<void> {
    if (this.inFlight || this.retryTimer !== null || !this.loaded) return;
    const sent = this.local;
    const diff = diffChildPlan(this.server, sent, this.childId);
    if (isEmptyDiff(diff)) {
      if (this.status !== 'saved') {
        this.status = 'saved';
        this.emit();
      }
      return;
    }
    this.inFlight = true;
    if (this.status !== 'retrying') this.status = 'saving';
    this.emit();
    try {
      await saveChildPlanDiff(this.childId, diff);
      this.inFlight = false;
      this.attempt = 0;
      this.server = sent;
      this.status = isEmptyDiff(diffChildPlan(this.server, this.local, this.childId)) ? 'saved' : 'saving';
      this.emit();
      void this.flush();
    } catch {
      // Keep the edit and try again. The save is idempotent (ids are the client's), so a
      // save that reached the server before the connection failed is safe to resend.
      // TODO(api): errors that can't succeed on retry (access lost, a refused payload) retry
      // forever at the 30s cap; surface them once the UI has somewhere to say so.
      this.inFlight = false;
      this.attempt += 1;
      this.status = 'retrying';
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        void this.flush();
      }, backoff(this.attempt));
      this.emit();
    }
  }
}

// One sync per child for the page's lifetime, so a child switched away from keeps saving,
// and switching back shows its pending edits rather than a stale server copy.
const syncs = new Map<string, ChildPlanSync>();

function syncFor(childId: string): ChildPlanSync {
  let s = syncs.get(childId);
  if (!s) {
    s = new ChildPlanSync(childId);
    syncs.set(childId, s);
  }
  return s;
}

export interface NewCustomCourse {
  name: string;
  credits: number;
  level: CourseLevel;
  term: Term;
}

export function useChildPlan(childId: string) {
  const sync = useMemo(() => syncFor(childId), [childId]);
  const snap = useSyncExternalStore(sync.subscribe, sync.getSnapshot, sync.getSnapshot);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') sync.reloadIfIdle();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [sync]);

  const lookup: CourseLookup = useMemo(
    () => lookupFor({ plan: snap.plan, meta: snap.meta }),
    [snap.plan, snap.meta],
  );

  const addCourse = useCallback((grade: number, courseId: string) => {
    sync.edit((s) => withPlan(s, addToPlan(s.plan, grade, courseId)));
  }, [sync]);

  /** A Confirmed course is not removed: the UI unconfirms it first. */
  const removeCourse = useCallback((grade: number, courseId: string) => {
    sync.edit((s) =>
      keepConfirmed(s)(grade, courseId) ? s : withPlan(s, removeFromPlan(s.plan, grade, courseId)),
    );
  }, [sync]);

  const clearGrade = useCallback((grade: number) => {
    sync.edit((s) => withPlan(s, clearGradeOf(s.plan, grade, keepConfirmed(s))));
  }, [sync]);

  const clearAll = useCallback(() => {
    sync.edit((s) => withPlan(s, clearAllOf(s.plan, keepConfirmed(s))));
  }, [sync]);

  const batchUpdate = useCallback((removes: PlanChange[], adds: PlanChange[]) => {
    sync.edit((s) => withPlan(s, batchApply(s.plan, removes, adds, keepConfirmed(s))));
  }, [sync]);

  const setConfirmed = useCallback((grade: number, key: string, confirmed: boolean) => {
    sync.edit((s) => withMeta(s, grade, key, { confirmed }));
  }, [sync]);

  const setLevelOverride = useCallback((grade: number, key: string, level: CourseLevel | null) => {
    sync.edit((s) => withMeta(s, grade, key, { levelOverride: level }));
  }, [sync]);

  /** Throws RangeError for input the database would refuse (so it can't retry forever). */
  const addCustomCourse = useCallback((grade: number, c: NewCustomCourse) => {
    const name = c.name.trim();
    if (name.length < 1 || name.length > 120) throw new RangeError('Course name must be 1–120 characters');
    if (!Number.isFinite(c.credits) || c.credits < 0 || c.credits > 40) {
      throw new RangeError('Credits must be between 0 and 40');
    }
    if (!(GRADES as readonly number[]).includes(grade)) throw new RangeError('Grade must be 9–12');
    const id = crypto.randomUUID();
    const key = `${CUSTOM_PREFIX}${id}`;
    const meta: EntryMeta = {
      id, name, credits: c.credits, level: c.level, term: c.term,
      confirmed: false, levelOverride: null, courseId: null,
    };
    sync.edit((s) => withPlan(s, addToPlan(s.plan, grade, key), { [metaKey(grade, key)]: meta }));
  }, [sync]);

  return {
    plan: snap.plan,
    meta: snap.meta,
    lookup,
    loaded: snap.loaded,
    status: snap.status,
    hasUnsaved: snap.hasUnsaved,
    addCourse,
    removeCourse,
    clearGrade,
    clearAll,
    batchUpdate,
    setConfirmed,
    setLevelOverride,
    addCustomCourse,
  };
}
