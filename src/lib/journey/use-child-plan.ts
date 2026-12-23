"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import type { CourseLevel } from '@/data/types';
import {
  catalogEntryMeta,
  classifySaveError,
  CUSTOM_DEPARTMENT,
  diffChildPlan,
  emptyChildPlanState,
  ENROLLMENT_LIMIT,
  GRADES,
  isEmptyDiff,
  isGradedRefusal,
  loadChildPlan,
  lookupFor,
  metaKey,
  saveChildPlanDiff,
  SAVE_MESSAGES,
  upsertsOf,
  type ChildPlanDiff,
  type ChildPlanState,
  type EntryMeta,
  type Term,
} from '@/lib/accounts/enrollments';
import { CUSTOM_PREFIX, type CourseLookup } from './course-lookup';
import type { CustomCourseInput, RemoveOptions } from './child-plan-controls';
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

/** 'failed': the server refused the save and retrying won't help; see `error`. */
export type SyncStatus = 'saved' | 'saving' | 'retrying' | 'failed';
export type Refusal = 'limit';

const BACKOFF_START_MS = 1000;
const BACKOFF_MAX_MS = 30_000;

/** Delay before retry number `attempt` (1-based). Shared with the grades sync. */
export function backoff(attempt: number): number {
  return Math.min(BACKOFF_START_MS * 2 ** (attempt - 1), BACKOFF_MAX_MS);
}

interface Snapshot {
  plan: CoursePlan;
  meta: ChildPlanState['meta'];
  loaded: boolean;
  status: SyncStatus;
  hasUnsaved: boolean;
  error: string | null;
  lastRefusal: Refusal | null;
  /** The first load failed (it keeps retrying meanwhile); see retryLoad. */
  loadFailed: boolean;
  /** A plain note about the last save that isn't a failure (cleared by the next edit). */
  notice: string | null;
  /** How many saves the server refused for removing a course that has grades. */
  gradedRefusals: number;
}

function countEntries(plan: CoursePlan): number {
  return GRADES.reduce((n, g) => n + (plan[g]?.length ?? 0), 0);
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
      const m = state.meta[mk] ?? added[mk] ?? catalogEntryMeta(key);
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

/** True for an enrollment with grades. `grade` is the year it's in, for callers that need it. */
export type Graded = (enrollmentId: string, grade: number) => boolean;

const noGrades: Graded = () => false;

/** A Confirmed course, or one with grades (removing it would delete them). */
const keepConfirmedOrGraded = (state: ChildPlanState, graded: Graded): KeepEntry =>
  (grade, key) => {
    const m = state.meta[metaKey(grade, key)];
    return m?.confirmed === true || (m !== undefined && graded(m.id, grade));
  };

/** The wizard's batch edits and Clear all also leave a Completed year's courses alone. */
const keepProtected = (
  state: ChildPlanState,
  completedYear: (grade: number) => boolean,
  graded: Graded,
): KeepEntry =>
  (grade, key) => completedYear(grade) || keepConfirmedOrGraded(state, graded)(grade, key);

const noCompletedYears = () => false;

export interface UseChildPlanOptions {
  /**
   * True for a grade the child has finished. The wizard's batch edits (pathways, grade
   * choices, clearing a department) and Start over never remove its courses. Keep it
   * stable (useCallback).
   */
  completedYear?: (grade: number) => boolean;
  /**
   * True for an enrollment that has grades. Clear all, Clear grade and the wizard's batch
   * edits never remove it (that would delete its grades); removeCourse still does, after
   * the slot has asked. Keep it stable (useCallback).
   */
  graded?: Graded;
}

/**
 * Keeps one child's plan in step with the server. Lives outside React so that pending
 * writes keep retrying after the page switches to another child (or unmounts).
 *
 * `server` is what the server is known to hold; `local` is what the user sees. Each save
 * sends diff(server, local) — so edits made while a save is in flight join the next one —
 * and on success `server` becomes the state that was sent.
 *
 * `unconfirmed` holds every id a save touched when its outcome is unknown (the request
 * failed, but it may have committed before the reply was lost). Until a save succeeds,
 * each is re-sent as it stands in `local`: removed if gone (so a re-add of the same course
 * under a new id can't collide with it), upserted if present (so undoing a change that
 * may have landed, like an un-confirm, still reaches the server).
 */
class ChildPlanSync {
  private server = emptyChildPlanState();
  private local = emptyChildPlanState();
  private unconfirmed = new Set<string>();
  /** Rows a move of unknown outcome touched: re-sent as moves (position only), never whole. */
  private unconfirmedMoves = new Set<string>();
  private loaded = false;
  private loading = false;
  private loadAttempt = 0;
  private loadTimer: ReturnType<typeof setTimeout> | null = null;
  private loadFailed = false;
  private version = 0;
  private inFlight = false;
  private flight: Promise<unknown> | null = null;
  private reloading = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private flushQueued = false;
  private status: SyncStatus = 'saved';
  private error: string | null = null;
  private lastRefusal: Refusal | null = null;
  /** Enrollment ids the parent chose to remove with their grades ("Remove it and its grades?"). */
  private confirmedRemoves = new Set<string>();
  private notice: string | null = null;
  private gradedRefusals = 0;
  private stopped = false;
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

  /**
   * What a save would send now: diff(server, local), plus every unconfirmed row in its
   * current state (an upsert if the plan still has it, a remove if not), even when the
   * diff says nothing changed: `server` may be wrong about those rows.
   */
  private pendingDiff(): ChildPlanDiff {
    const d = this.withConfirmed(diffChildPlan(this.server, this.local, this.childId));
    if (this.unconfirmed.size === 0 && this.unconfirmedMoves.size === 0) return d;
    const now = upsertsOf(this.local);
    const removes = new Set(d.removes);
    const upserts = new Map(d.upserts.map((u) => [u.id, u]));
    const moves = new Map(d.moves.map((m) => [m.id, m]));
    for (const id of this.unconfirmed) {
      const u = now.get(id);
      if (u) {
        upserts.set(id, u);
        moves.delete(id);
      } else removes.add(id);
    }
    // A move that may have landed: send the current position again, still position only.
    for (const id of this.unconfirmedMoves) {
      const u = now.get(id);
      if (u && !upserts.has(id)) moves.set(id, { id, position: u.position });
    }
    return this.withConfirmed({ removes: [...removes], upserts: [...upserts.values()], moves: [...moves.values()] });
  }

  /** Marks the removes the parent confirmed with their grades. */
  private withConfirmed(d: ChildPlanDiff): ChildPlanDiff {
    return { ...d, confirmedRemoves: d.removes.filter((id) => this.confirmedRemoves.has(id)) };
  }

  /** The parent confirmed removing this enrollment with its grades. */
  confirmGradedRemove(enrollmentId: string): void {
    this.confirmedRemoves.add(enrollmentId);
  }

  /** Pending = a save in flight, a retry scheduled, or edits the server may not have. */
  hasUnsaved(): boolean {
    return this.inFlight || this.retryTimer !== null || !isEmptyDiff(this.pendingDiff());
  }

  private build(): Snapshot {
    return {
      plan: this.local.plan,
      meta: this.local.meta,
      loaded: this.loaded,
      status: this.status,
      hasUnsaved: this.hasUnsaved(),
      error: this.error,
      lastRefusal: this.lastRefusal,
      loadFailed: this.loadFailed,
      notice: this.notice,
      gradedRefusals: this.gradedRefusals,
    };
  }

  private emit(): void {
    this.snap = this.build();
    for (const l of this.listeners) l();
    emitAny();
  }

  private load(): void {
    if (this.stopped || this.loading || this.loadTimer) return;
    this.loading = true;
    const startVersion = this.version;
    loadChildPlan(this.childId).then(
      (fresh) => {
        this.loading = false;
        this.loadAttempt = 0;
        if (this.stopped) return;
        if (!this.loaded) {
          this.server = fresh;
          this.local = fresh;
          this.loaded = true;
          this.loadFailed = false;
        } else if (startVersion === this.version && !this.hasUnsaved() && this.status !== 'failed') {
          // A reload: only take it if nothing was edited while it ran.
          this.server = fresh;
          this.local = fresh;
        }
        this.emit();
      },
      () => {
        this.loading = false;
        // A failed reload leaves the plan as it is. A failed first load tries again.
        if (this.loaded || this.stopped) return;
        this.loadAttempt += 1;
        this.loadTimer = setTimeout(() => {
          this.loadTimer = null;
          this.load();
        }, backoff(this.loadAttempt));
        // Say so (the planner offers Retry) while it keeps trying on its own.
        if (!this.loadFailed) {
          this.loadFailed = true;
          this.emit();
        }
      },
    );
  }

  /** The parent pressed Retry after a failed first load: try now, not at the next backoff. */
  retryLoad(): void {
    if (this.loaded || this.stopped || this.loading) return;
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = null;
    this.load();
  }

  /** Picks up changes made on another device. Skipped while anything is unsaved. */
  reloadIfIdle(): void {
    if (!this.loaded || this.hasUnsaved() || this.status === 'failed') return;
    this.load();
  }

  /**
   * The parent asked for the server's copy: unsaved edits are dropped. Waits for a save in
   * flight first. Rejects (and changes nothing) if the server can't be reached.
   */
  async reload(): Promise<void> {
    this.reloading = true; // no new saves start meanwhile
    let fresh: ChildPlanState;
    try {
      while (this.inFlight && this.flight) await this.flight;
      fresh = await loadChildPlan(this.childId);
    } catch (err) {
      // Nothing changed; carry on saving as before (a retry may have been skipped meanwhile).
      this.reloading = false;
      this.queueFlush();
      throw err;
    }
    this.reloading = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.attempt = 0;
    this.unconfirmed.clear();
    this.unconfirmedMoves.clear();
    this.confirmedRemoves.clear();
    this.server = fresh;
    this.local = fresh;
    this.loaded = true;
    this.status = 'saved';
    this.error = null;
    this.lastRefusal = null;
    this.version += 1;
    this.emit();
  }

  /** Returns false when the edit was refused (only for the enrollment limit). */
  edit(fn: (s: ChildPlanState) => ChildPlanState): boolean {
    // Before the first load there is nothing to edit; an edit now would be lost on load.
    if (!this.loaded || this.stopped) return true;
    const next = fn(this.local);
    if (next === this.local) return true;
    const count = countEntries(next.plan);
    // The database refuses more, so refuse here and say why.
    if (count > ENROLLMENT_LIMIT && count > countEntries(this.local.plan)) {
      this.lastRefusal = 'limit';
      this.emit();
      return false;
    }
    this.local = next;
    this.lastRefusal = null;
    this.notice = null;
    this.version += 1;
    // After a permanent failure, an edit gets one fresh try: it may have removed the cause
    // (the course over the limit, say). If not, it fails the same way again.
    if (this.status === 'failed') {
      this.status = 'saving';
      this.error = null;
    }
    this.queueFlush();
    this.emit();
    return true;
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
    if (this.stopped || this.reloading || this.inFlight || this.retryTimer !== null || !this.loaded) return;
    if (this.status === 'failed') return;
    const sent = this.local;
    const diff = this.pendingDiff();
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
      const saving = saveChildPlanDiff(this.childId, diff);
      this.flight = saving.catch(() => undefined);
      await saving;
      this.inFlight = false;
      this.attempt = 0;
      // This save re-sent every unconfirmed row as it stands in `sent`.
      this.unconfirmed.clear();
      this.unconfirmedMoves.clear();
      for (const id of diff.confirmedRemoves ?? []) this.confirmedRemoves.delete(id);
      this.server = sent;
      this.status = isEmptyDiff(this.pendingDiff()) ? 'saved' : 'saving';
      this.emit();
      void this.flush();
    } catch (err) {
      this.inFlight = false;
      if (this.stopped) return;
      if (isGradedRefusal(err)) {
        this.recoverFromGradedRefusal();
        return;
      }
      const { permanent, message } = classifySaveError(err);
      // A refusal rolls back the whole save, so only a retryable failure leaves its outcome
      // unknown: it may have committed before the reply was lost.
      if (!permanent) {
        for (const u of diff.upserts) this.unconfirmed.add(u.id);
        for (const id of diff.removes) this.unconfirmed.add(id);
        for (const m of diff.moves) this.unconfirmedMoves.add(m.id);
      }
      if (permanent) {
        // Sending the same diff again gets the same answer. Keep the edits in memory and
        // say so; the parent reloads (dropping them) or edits again (one more try).
        // TODO(api): a duplicate (23505) after another tab removed and re-added a course
        // lands here. A merge (reload, keep this tab's edits as fresh adds) could resolve it.
        this.attempt = 0;
        this.status = 'failed';
        this.error = message;
        this.emit();
        return;
      }
      // Network, timeout or server error: keep the edit and try again. The save is
      // idempotent (ids are the client's), so resending a committed save is safe.
      this.attempt += 1;
      this.status = 'retrying';
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        void this.flush();
      }, backoff(this.attempt));
      this.emit();
    }
  }

  /**
   * The server refused the save: it removed a course that has grades (entered on another
   * device since this tab loaded, say) without the parent confirming. The whole save rolled
   * back. Show the server's copy (so the grades are seen and the course can be asked about)
   * and say so; no retry. If the reload fails, stop as failed with the same reason and Reload.
   */
  private recoverFromGradedRefusal(): void {
    this.attempt = 0;
    this.status = 'failed';
    this.error = SAVE_MESSAGES.graded;
    this.gradedRefusals += 1;
    this.emit();
    this.reload().then(
      () => {
        this.notice = SAVE_MESSAGES.gradedReloaded;
        this.emit();
      },
      () => {
        // Still failed with SAVE_MESSAGES.graded; the parent can press Reload.
      },
    );
  }

  /** Stops all work (sign-out). Pending edits are dropped. */
  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.retryTimer = null;
    this.loadTimer = null;
    this.listeners.clear();
  }
}

// One sync per child for the page's lifetime, so a child switched away from keeps saving,
// and switching back shows its pending edits rather than a stale server copy.
const syncs = new Map<string, ChildPlanSync>();
const anyListeners = new Set<() => void>();
const unsavedSources = new Set<{ hasUnsaved(): boolean }>();

function emitAny(): void {
  for (const l of anyListeners) l();
}

/** Tells useAnyUnsaved() listeners that a registered source's state changed. */
export function emitAnyUnsaved(): void {
  emitAny();
}

/**
 * Lets another kind of sync (grades) count toward anyUnsaved(), so the leave-page and
 * sign-out prompts cover it too. The source calls emitAnyUnsaved() when it changes.
 * Returns the unregister.
 */
export function registerUnsavedSource(source: { hasUnsaved(): boolean }): () => void {
  unsavedSources.add(source);
  return () => {
    unsavedSources.delete(source);
  };
}

function syncFor(childId: string): ChildPlanSync {
  let s = syncs.get(childId);
  if (!s) {
    s = new ChildPlanSync(childId);
    syncs.set(childId, s);
  }
  return s;
}

/**
 * True if any child's plan, or any registered source (grades), has edits not yet saved
 * (in flight, retrying or failed).
 */
export function anyUnsaved(): boolean {
  for (const s of syncs.values()) if (s.hasUnsaved()) return true;
  for (const s of unsavedSources) if (s.hasUnsaved()) return true;
  return false;
}

/** The child's plan as the server has it, or null while it's loading or has unsaved edits. */
export function savedPlanOf(childId: string): ChildPlanState | null {
  const s = syncs.get(childId);
  if (!s || s.hasUnsaved()) return null;
  const { loaded, plan, meta } = s.getSnapshot();
  return loaded ? { plan, meta } : null;
}

/** Calls `listener` whenever any child's sync state changes. Returns the unsubscribe. */
export function subscribeAnyUnsaved(listener: () => void): () => void {
  anyListeners.add(listener);
  return () => {
    anyListeners.delete(listener);
  };
}

/** anyUnsaved() as React state, for leave-page and sign-out prompts. */
export function useAnyUnsaved(): boolean {
  return useSyncExternalStore(subscribeAnyUnsaved, anyUnsaved, () => false);
}

/**
 * Forgets one child's sync (call after the child is deleted): its pending edits can never
 * save now, and would otherwise keep "unsaved" true for good (every reload warns, sign-out
 * always asks).
 */
// TODO(auth): a child deleted from another device (co-parent) keeps its sync here until the
// page reloads; forget syncs for children a refresh no longer lists.
export function forgetChildPlan(childId: string): void {
  const s = syncs.get(childId);
  if (!s) return;
  s.stop();
  syncs.delete(childId);
  emitAny();
}

/**
 * Forgets every child's sync (call on sign-out, after confirming unsaved edits may go), so
 * nothing keeps retrying under the next session and the next user sees nothing of these.
 */
export function resetChildPlanSyncs(): void {
  for (const s of syncs.values()) s.stop();
  syncs.clear();
  emitAny();
}

export type NewCustomCourse = CustomCourseInput;

const LEVELS: readonly CourseLevel[] = ['academic', 'honors', 'high-honors', 'ap', 'resource'];
const TERMS: readonly Term[] = ['full-year', 's1', 's2', 'quarter'];

export function useChildPlan(childId: string, { completedYear = noCompletedYears, graded = noGrades }: UseChildPlanOptions = {}) {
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

  /** False if refused for the enrollment limit (see lastRefusal). */
  const addCourse = useCallback((grade: number, courseId: string): boolean => {
    return sync.edit((s) => withPlan(s, addToPlan(s.plan, grade, courseId)));
  }, [sync]);

  /**
   * A Confirmed course is not removed: the UI unconfirms it first. A graded course is, but
   * only with `withGrades` (the slot asked "Remove it and its grades?") does the server let
   * it go; without it the server refuses the save (see recoverFromGradedRefusal).
   */
  // TODO(ui): a graded course moved to another year keeps its grades; decide whether moving should ask too.
  const removeCourse = useCallback((grade: number, courseId: string, opts?: RemoveOptions) => {
    sync.edit((s) => {
      if (keepConfirmed(s)(grade, courseId)) return s;
      const m = s.meta[metaKey(grade, courseId)];
      if (m && opts?.withGrades) sync.confirmGradedRemove(m.id);
      return withPlan(s, removeFromPlan(s.plan, grade, courseId));
    });
  }, [sync]);

  const clearGrade = useCallback((grade: number) => {
    sync.edit((s) => withPlan(s, clearGradeOf(s.plan, grade, keepConfirmedOrGraded(s, graded))));
  }, [sync, graded]);

  /** Start over / Clear all: Confirmed and graded courses and a Completed year's courses stay. */
  const clearAll = useCallback(() => {
    sync.edit((s) => withPlan(s, clearAllOf(s.plan, keepProtected(s, completedYear, graded))));
  }, [sync, completedYear, graded]);

  /**
   * The wizard's edits. False if refused for the enrollment limit (nothing in the batch is
   * applied). Confirmed and graded courses and a Completed year's courses are never removed here.
   */
  const batchUpdate = useCallback((removes: PlanChange[], adds: PlanChange[]): boolean => {
    return sync.edit((s) => withPlan(s, batchApply(s.plan, removes, adds, keepProtected(s, completedYear, graded))));
  }, [sync, completedYear, graded]);

  const setConfirmed = useCallback((grade: number, key: string, confirmed: boolean) => {
    sync.edit((s) => withMeta(s, grade, key, { confirmed }));
  }, [sync]);

  const setLevelOverride = useCallback((grade: number, key: string, level: CourseLevel | null) => {
    if (level !== null && !LEVELS.includes(level)) throw new RangeError('Unknown level');
    sync.edit((s) => withMeta(s, grade, key, { levelOverride: level }));
  }, [sync]);

  const setSemester = useCallback((grade: number, key: string, term: 's1' | 's2') => {
    sync.edit((s) => {
      const now = s.meta[metaKey(grade, key)]?.term;
      return now === 's1' || now === 's2' ? withMeta(s, grade, key, { term }) : s;
    });
  }, [sync]);

  /**
   * False if refused for the enrollment limit. Throws RangeError for input the database
   * would refuse, so a bad form value can't jam the saves.
   */
  const addCustomCourse = useCallback((grade: number, c: NewCustomCourse): boolean => {
    const name = c.name.trim();
    if (name.length < 1 || name.length > 120) throw new RangeError('Course name must be 1–120 characters');
    if (!Number.isFinite(c.credits) || c.credits < 0 || c.credits > 40) {
      throw new RangeError('Credits must be between 0 and 40');
    }
    if (!(GRADES as readonly number[]).includes(grade)) throw new RangeError('Grade must be 9–12');
    if (!LEVELS.includes(c.level)) throw new RangeError('Unknown level');
    if (!TERMS.includes(c.term)) throw new RangeError('Unknown term');
    const id = crypto.randomUUID();
    const key = `${CUSTOM_PREFIX}${id}`;
    const meta: EntryMeta = {
      id, name, credits: c.credits, level: c.level, term: c.term,
      confirmed: false, levelOverride: null, courseId: null,
      department: CUSTOM_DEPARTMENT, fulfills: [],
    };
    return sync.edit((s) => withPlan(s, addToPlan(s.plan, grade, key), { [metaKey(grade, key)]: meta }));
  }, [sync]);

  /** Replaces the plan with the server's copy, dropping unsaved edits. Ask first. */
  const reload = useCallback(() => sync.reload(), [sync]);

  /** After a failed first load (loadFailed): try again now. */
  const retryLoad = useCallback(() => sync.retryLoad(), [sync]);

  return {
    plan: snap.plan,
    meta: snap.meta,
    lookup,
    loaded: snap.loaded,
    status: snap.status,
    hasUnsaved: snap.hasUnsaved,
    /** Plain message while status is 'failed', otherwise null. */
    error: snap.error,
    /** Why the last add was refused, cleared by the next accepted edit. */
    lastRefusal: snap.lastRefusal,
    /** The plan couldn't be loaded yet (it keeps trying); offer retryLoad. */
    loadFailed: snap.loadFailed,
    /** A plain note to show next to the save status, or null. */
    notice: snap.notice,
    /** Bumps when a save was refused for removing a course with grades: reload the graded set. */
    gradedRefusals: snap.gradedRefusals,
    retryLoad,
    addCourse,
    removeCourse,
    clearGrade,
    clearAll,
    batchUpdate,
    setConfirmed,
    setLevelOverride,
    setSemester,
    addCustomCourse,
    reload,
  };
}
