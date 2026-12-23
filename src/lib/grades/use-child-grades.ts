"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  classifyGradeSaveError,
  gradeKey,
  loadChildGrades,
  saveGrade,
  saveGrading,
  type ChildGrades,
  type GradingFields,
} from '@/lib/accounts/grades';
import {
  backoff,
  emitAnyUnsaved,
  registerUnsavedSource,
  savedPlanOf,
  subscribeAnyUnsaved,
  type SyncStatus,
} from '@/lib/journey/use-child-plan';
import { metaKey, type Term } from '@/lib/accounts/enrollments';
import type { MarksEntry } from '@/lib/journey/child-plan-controls';
import { PERIODS, periodsForTerm, type GradeValue, type Period } from './grade-math';

// A signed-in family's grades for one child, synced to Supabase. Imports the Supabase client
// (through grades.ts), so only account pages may import this, behind the flag.

type Op =
  | { kind: 'grade'; enrollmentId: string; period: Period; value: GradeValue | null }
  | { kind: 'grading'; enrollmentId: string; patch: Partial<GradingFields> };

interface Snapshot {
  data: ChildGrades | null;
  status: SyncStatus;
  error: string | null;
  hasUnsaved: boolean;
  /** The first load failed (it keeps retrying meanwhile). */
  loadFailed: boolean;
}

const DEFAULT_GRADING: GradingFields = { countsInGpa: true, finalOverride: null, finished: false, quarterPeriod: null };

function opKey(op: Op): string {
  return op.kind === 'grade' ? `g:${gradeKey(op.enrollmentId, op.period)}` : `e:${op.enrollmentId}`;
}

/** A newer edit for the same key: a grade replaces the older one, grading patches merge. */
function merge(older: Op, newer: Op): Op {
  if (older.kind === 'grading' && newer.kind === 'grading') {
    return { ...newer, patch: { ...older.patch, ...newer.patch } };
  }
  return newer;
}

/** `op` applied to `state`, copying only the map it changes. */
function apply(state: ChildGrades, op: Op): ChildGrades {
  if (op.kind === 'grade') {
    const grades = new Map(state.grades);
    const gm = { ...grades.get(op.enrollmentId) };
    if (op.value === null) delete gm[op.period];
    else gm[op.period] = op.value;
    grades.set(op.enrollmentId, gm);
    return { ...state, grades };
  }
  const grading = new Map(state.grading);
  grading.set(op.enrollmentId, { ...(grading.get(op.enrollmentId) ?? DEFAULT_GRADING), ...op.patch });
  return { ...state, grading };
}

function withUpdatedAt(state: ChildGrades, key: string, at: string | null): ChildGrades {
  const updatedAt = new Map(state.updatedAt);
  // Saved here, so the editor is the signed-in user: no entry reads as "you".
  const updatedBy = new Map(state.updatedBy);
  updatedBy.delete(key);
  if (at === null) updatedAt.delete(key);
  else updatedAt.set(key, at);
  return { ...state, updatedAt, updatedBy };
}

/**
 * Keeps one child's grades in step with the server. Lives outside React so pending writes
 * keep retrying after the page switches child (or unmounts), like the planner's sync.
 *
 * Writes queue per key: one per (enrollment, period) for a grade, one per enrollment for
 * its grading fields. A newer edit replaces (grade) or merges into (grading) the queued one.
 * One write is in flight at a time, oldest key first. A transient failure puts the write
 * back at the front and waits (backoff); a permanent one parks it in `failed` (value kept on
 * screen, status 'failed') until the same key is edited again, its course's grading saves,
 * or the parent reloads.
 */
class ChildGradesSync {
  private server: ChildGrades | null = null;
  private local: ChildGrades | null = null;
  private queue = new Map<string, Op>();
  private failed = new Map<string, Op>();
  private inFlight: Op | null = null;
  private flight: Promise<unknown> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private flushQueued = false;
  private reloading = false;
  private loading = false;
  private loadAttempt = 0;
  private loadTimer: ReturnType<typeof setTimeout> | null = null;
  private loadFailed = false;
  private version = 0;
  private error: string | null = null;
  /** Grades read from a report card, waiting for their courses to be saved. */
  private held: { grade: number; entries: MarksEntry[] }[] = [];
  private unwatchPlan: (() => void) | null = null;
  private stopped = false;
  private listeners = new Set<() => void>();
  private snap: Snapshot;

  constructor(readonly childId: string) {
    this.snap = this.build();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.local) this.reloadIfIdle();
    else this.load();
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): Snapshot => this.snap;

  hasUnsaved(): boolean {
    return (
      this.inFlight !== null || this.retryTimer !== null || this.queue.size > 0 || this.failed.size > 0 || this.held.length > 0
    );
  }

  private status(): SyncStatus {
    if (this.failed.size > 0) return 'failed';
    if (this.attempt > 0) return 'retrying';
    if (this.inFlight || this.queue.size > 0 || this.held.length > 0) return 'saving';
    return 'saved';
  }

  private build(): Snapshot {
    return {
      data: this.local,
      status: this.status(),
      error: this.failed.size > 0 ? this.error : null,
      hasUnsaved: this.hasUnsaved(),
      loadFailed: this.loadFailed,
    };
  }

  private emit(): void {
    this.snap = this.build();
    for (const l of this.listeners) l();
    emitAnyUnsaved();
  }

  private load(): void {
    if (this.stopped || this.loading || this.loadTimer) return;
    this.loading = true;
    const startVersion = this.version;
    loadChildGrades(this.childId).then(
      (fresh) => {
        this.loading = false;
        this.loadAttempt = 0;
        if (this.stopped) return;
        if (!this.local) {
          this.server = fresh;
          this.local = fresh;
          this.loadFailed = false;
        } else if (startVersion === this.version && !this.hasUnsaved()) {
          // A reload: only take it if nothing was edited while it ran.
          this.server = fresh;
          this.local = fresh;
        }
        this.emit();
      },
      () => {
        this.loading = false;
        if (this.local || this.stopped) return;
        this.loadAttempt += 1;
        this.loadTimer = setTimeout(() => {
          this.loadTimer = null;
          this.load();
        }, backoff(this.loadAttempt));
        if (!this.loadFailed) {
          this.loadFailed = true;
          this.emit();
        }
      },
    );
  }

  /** Picks up changes made on another device. Skipped while anything is unsaved. */
  reloadIfIdle(): void {
    if (!this.local || this.hasUnsaved()) return;
    this.load();
  }

  /**
   * The parent asked for the server's copy: unsaved and failed edits are dropped. Waits for
   * a write in flight first. Rejects (and changes nothing) if the server can't be reached.
   */
  async reload(): Promise<void> {
    this.reloading = true;
    let fresh: ChildGrades;
    try {
      while (this.inFlight && this.flight) await this.flight;
      fresh = await loadChildGrades(this.childId);
    } catch (err) {
      this.reloading = false;
      this.queueFlush();
      throw err;
    }
    this.reloading = false;
    if (this.stopped) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.attempt = 0;
    this.queue.clear();
    this.failed.clear();
    this.error = null;
    this.server = fresh;
    this.local = fresh;
    this.loadFailed = false;
    this.version += 1;
    this.emit();
  }

  edit(op: Op): void {
    // Before the first load there is nothing on screen to edit.
    if (!this.local || this.stopped) return;
    this.local = apply(this.local, op);
    const key = opKey(op);
    // Editing a refused value again gives it a fresh try.
    const parked = this.failed.get(key);
    if (parked) this.failed.delete(key);
    const queued = this.queue.get(key) ?? parked;
    this.queue.set(key, queued ? merge(queued, op) : op);
    this.version += 1;
    this.queueFlush();
    this.emit();
  }

  /**
   * Saves a report card's grades. A grade can't be stored before its course is, and the plan
   * saves on its own, so these wait here (counted as unsaved) until it has.
   */
  hold(grade: number, entries: MarksEntry[]): void {
    if (entries.length === 0 || this.stopped) return;
    this.held.push({ grade, entries });
    this.unwatchPlan ??= subscribeAnyUnsaved(() => this.release());
    this.emit();
    this.release();
  }

  private release(): void {
    if (this.held.length === 0 || !this.local || this.reloading || this.stopped) return;
    const saved = savedPlanOf(this.childId);
    if (!saved) return;
    const ready = this.held;
    this.held = [];
    this.unwatchPlan?.();
    this.unwatchPlan = null;
    for (const { grade, entries } of ready) {
      for (const entry of entries) {
        const key =
          'key' in entry
            ? entry.key
            : saved.plan[grade]?.findLast((k) => {
                const m = saved.meta[metaKey(grade, k)];
                return m?.courseId === null && m.name === entry.customName;
              });
        const course = key === undefined ? undefined : saved.meta[metaKey(grade, key)];
        // The course never made it into the plan (refused, or dropped by a reload).
        if (!course) continue;
        this.saveMarks(course.id, course.term, entry.marks);
      }
    }
    this.emit();
  }

  private saveMarks(enrollmentId: string, term: Term, { grades, final }: MarksEntry['marks']): void {
    // Added since the grades loaded: give it the row every course starts with.
    const withRow = (s: ChildGrades | null) =>
      s && !s.grading.has(enrollmentId) ? { ...s, grading: new Map(s.grading).set(enrollmentId, DEFAULT_GRADING) } : s;
    this.local = withRow(this.local);
    this.server = withRow(this.server);
    const got = PERIODS.filter((p) => grades[p] !== undefined);
    let quarter = this.local?.grading.get(enrollmentId)?.quarterPeriod ?? null;
    if (term === 'quarter' && quarter === null && got.length > 0) {
      quarter = got[0];
      this.edit({ kind: 'grading', enrollmentId, patch: { quarterPeriod: quarter } });
    }
    // The server refuses a grade for a marking period the course doesn't have.
    for (const period of periodsForTerm(term, quarter)) {
      const value = grades[period];
      if (value !== undefined) this.edit({ kind: 'grade', enrollmentId, period, value });
    }
    if (final !== null) this.edit({ kind: 'grading', enrollmentId, patch: { finalOverride: final } });
  }

  private queueFlush(): void {
    if (this.flushQueued) return;
    this.flushQueued = true;
    // A microtask, so several edits in one event go out as one write per key.
    queueMicrotask(() => {
      this.flushQueued = false;
      void this.flush();
    });
  }

  private async flush(): Promise<void> {
    if (this.stopped || this.reloading || this.inFlight || this.retryTimer !== null || !this.local) return;
    const next = this.queue.entries().next();
    if (next.done) return;
    const [key, op] = next.value;
    this.queue.delete(key);
    this.inFlight = op;
    this.emit();
    try {
      let at: string | null = null;
      const saving =
        op.kind === 'grade'
          ? saveGrade(op.enrollmentId, op.period, op.value).then((t) => {
              at = t;
            })
          : saveGrading(op.enrollmentId, op.patch);
      this.flight = saving.catch(() => undefined);
      await saving;
      this.inFlight = null;
      this.attempt = 0;
      if (this.stopped) return;
      if (this.server) this.server = apply(this.server, op);
      if (op.kind === 'grade') {
        const k = gradeKey(op.enrollmentId, op.period);
        if (this.server) this.server = withUpdatedAt(this.server, k, at);
        if (this.local) this.local = withUpdatedAt(this.local, k, at);
      } else {
        // A grade refused for this course's term or quarter period may be fine now.
        for (const [k, parked] of this.failed) {
          if (parked.kind === 'grade' && parked.enrollmentId === op.enrollmentId) {
            this.failed.delete(k);
            if (!this.queue.has(k)) this.queue.set(k, parked);
          }
        }
      }
      this.emit();
      void this.flush();
    } catch (err) {
      this.inFlight = null;
      if (this.stopped) return;
      const { permanent, message } = classifyGradeSaveError(err);
      const newer = this.queue.get(key);
      if (permanent) {
        // Sending it again gets the same answer. A newer edit to the same key (already
        // queued) gets its own try; otherwise keep the value on screen and say why.
        this.attempt = 0;
        if (newer) this.queue.set(key, merge(op, newer));
        else this.failed.set(key, op);
        // TODO(ui): one message for all refused writes: with two refused for different reasons,
        // the newest wins and stays after that one is fixed while the other is still refused.
        this.error = message;
        this.emit();
        void this.flush();
        return;
      }
      // Network, timeout or server error: put it back first in line and try again later.
      // Grade writes are upserts/deletes by key and grading writes set values, so resending
      // one that did commit is harmless.
      const rest = [...this.queue].filter(([k]) => k !== key);
      this.queue = new Map([[key, newer ? merge(op, newer) : op], ...rest]);
      this.attempt += 1;
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        void this.flush();
      }, backoff(this.attempt));
      this.emit();
    }
  }

  /** Stops all work (sign-out, child deleted). Pending edits are dropped. */
  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.retryTimer = null;
    this.loadTimer = null;
    this.held = [];
    this.unwatchPlan?.();
    this.unwatchPlan = null;
    this.listeners.clear();
  }
}

// One sync per child for the page's lifetime, as the planner does.
const syncs = new Map<string, ChildGradesSync>();
let registered = false;

function syncFor(childId: string): ChildGradesSync {
  if (!registered) {
    registered = true;
    registerUnsavedSource({ hasUnsaved: () => [...syncs.values()].some((s) => s.hasUnsaved()) });
  }
  let s = syncs.get(childId);
  if (!s) {
    s = new ChildGradesSync(childId);
    syncs.set(childId, s);
  }
  return s;
}

/** Forgets one child's grades sync (call after the child is deleted), like forgetChildPlan. */
export function forgetChildGrades(childId: string): void {
  const s = syncs.get(childId);
  if (!s) return;
  s.stop();
  syncs.delete(childId);
  emitAnyUnsaved();
}

/** Forgets every child's grades sync (call on sign-out), like resetChildPlanSyncs. */
export function resetChildGradesSyncs(): void {
  for (const s of syncs.values()) s.stop();
  syncs.clear();
  emitAnyUnsaved();
}

function checkGrade(p: GradeValue | null, what: string): void {
  if (p === null) return;
  if (typeof p !== 'number') {
    if (!/^[ABCDF]$/.test(p)) throw new RangeError(`${what} must be A, B, C, D or F`);
    return;
  }
  if (!Number.isFinite(p) || p < 0 || p > 100 || Math.round(p * 100) / 100 !== p) {
    throw new RangeError(`${what} must be 0–100 with at most two decimals`);
  }
}

function checkPeriod(p: unknown): asserts p is Period {
  if (!(PERIODS as readonly unknown[]).includes(p)) throw new RangeError('Unknown marking period');
}

export function useChildGrades(childId: string) {
  const sync = useMemo(() => syncFor(childId), [childId]);
  const snap = useSyncExternalStore(sync.subscribe, sync.getSnapshot, sync.getSnapshot);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') sync.reloadIfIdle();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [sync]);

  /** null clears that period. Throws RangeError for a value the database would refuse. */
  const setGrade = useCallback((enrollmentId: string, period: Period, value: GradeValue | null) => {
    checkPeriod(period);
    checkGrade(value, 'A grade');
    sync.edit({ kind: 'grade', enrollmentId, period, value });
  }, [sync]);

  /** Throws RangeError for a value the database would refuse. */
  const setGrading = useCallback((enrollmentId: string, patch: Partial<GradingFields>) => {
    if (patch.finalOverride !== undefined) checkGrade(patch.finalOverride, 'A final grade');
    if (patch.quarterPeriod !== undefined && patch.quarterPeriod !== null) checkPeriod(patch.quarterPeriod);
    if (Object.values(patch).every((v) => v === undefined)) return;
    sync.edit({ kind: 'grading', enrollmentId, patch });
  }, [sync]);

  /** Saves a report card's grades once the plan holding their courses is saved. */
  const saveMarks = useCallback((grade: number, entries: MarksEntry[]) => {
    for (const { marks } of entries) {
      for (const v of Object.values(marks.grades)) checkGrade(v, 'A grade');
      checkGrade(marks.final, 'A final grade');
    }
    sync.hold(grade, entries);
  }, [sync]);

  /** Replaces the grades with the server's copy, dropping unsaved edits. Ask first. */
  const reload = useCallback(() => sync.reload(), [sync]);

  return {
    data: snap.data,
    status: snap.status,
    /** Plain message while status is 'failed', otherwise null. */
    error: snap.error,
    hasUnsaved: snap.hasUnsaved,
    /** The grades couldn't be loaded yet (it keeps trying). */
    loadFailed: snap.loadFailed,
    setGrade,
    setGrading,
    saveMarks,
    reload,
  };
}
