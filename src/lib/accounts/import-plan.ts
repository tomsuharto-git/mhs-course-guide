import { addChild, type Child } from './children';
import {
  childPlanStateFromPlan,
  diffChildPlan,
  emptyChildPlanState,
  ENROLLMENT_LIMIT,
  GRADES,
  saveChildPlanDiff,
  type ChildPlanDiff,
} from './enrollments';
import type { CoursePlan } from '@/lib/journey/plan-state';

// Brings a plan from outside the account (the device plan, or a share link) in as a NEW
// child. Never writes to an existing child. Browser only: imports the Supabase client.

export const COURSES_NOT_SAVED =
  "The profile was created but the courses didn't save. Try again from the planner.";

/** The child was created but its courses didn't save. The child is kept; `retry` re-sends the same save. */
export class CoursesNotSavedError extends Error {
  constructor(
    readonly child: Child,
    readonly diff: ChildPlanDiff,
    readonly reason: unknown,
  ) {
    super(COURSES_NOT_SAVED);
    this.name = 'CoursesNotSavedError';
  }

  /** Safe to repeat: the save is by enrollment id. */
  retry(): Promise<void> {
    return saveChildPlanDiff(this.child.id, this.diff);
  }
}

/** The plan has more courses than a child can hold. Raised before the child is created. */
export class PlanTooLargeError extends Error {
  constructor(readonly count: number) {
    super(`A child can have up to ${ENROLLMENT_LIMIT} courses. This plan has ${count}.`);
    this.name = 'PlanTooLargeError';
  }
}

/** How many of the plan's courses will come in, and how many are skipped (not in the catalog). */
export function importCounts(plan: CoursePlan): { courses: number; skipped: number } {
  const { state, skipped } = childPlanStateFromPlan(plan);
  const courses = GRADES.reduce((n, g) => n + state.plan[g].length, 0);
  return { courses, skipped };
}

/**
 * Adds a child, then saves every catalog course in `plan` as its enrollments (same copies,
 * terms and positions the planner would make). Unknown ids are skipped (see importCounts).
 * If the courses fail to save, throws CoursesNotSavedError: the new child stays.
 */
export async function createChildFromPlan(input: {
  displayName: string;
  classOf: number;
  plan: CoursePlan;
}): Promise<Child> {
  const { state } = childPlanStateFromPlan(input.plan);
  const count = GRADES.reduce((n, g) => n + state.plan[g].length, 0);
  if (count > ENROLLMENT_LIMIT) throw new PlanTooLargeError(count);

  const child = await addChild({ displayName: input.displayName, classOf: input.classOf });
  const diff = diffChildPlan(emptyChildPlanState(), state, child.id);
  try {
    await saveChildPlanDiff(child.id, diff);
  } catch (err) {
    throw new CoursesNotSavedError(child, diff, err);
  }
  return child;
}

const OFFER_PREFIX = 'mhs-device-offer-dismissed:';

/** The plan as one canonical string: grade by grade, in order. */
function planText(plan: CoursePlan): string {
  return GRADES.map((g) => `${g}=${(plan[g] ?? []).join(',')}`).join('|');
}

// FNV-1a, 32-bit: short keys, and a changed plan almost surely gets a new one.
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** localStorage key that records "Not now" for this user and this exact plan. */
export function deviceOfferKey(userId: string, plan: CoursePlan): string {
  return `${OFFER_PREFIX}${userId}:${fnv1a(planText(plan))}`;
}

// A plan whose child was created but whose courses didn't save. Remembered (per user and
// exact plan) until the courses save, so closing the step and opening it again offers
// "Try again" for that same child instead of creating a second one. The same save is
// re-sent (same enrollment ids), so a save that landed but lost its reply can't duplicate.
const PARTIAL_PREFIX = 'mhs-import-partial:';

export function partialImportKey(userId: string, plan: CoursePlan): string {
  return `${PARTIAL_PREFIX}${userId}:${fnv1a(planText(plan))}`;
}

// Fallback for when localStorage refuses: lasts as long as the page.
const partialsInMemory = new Map<string, string>();

export function rememberPartialImport(key: string, err: CoursesNotSavedError): void {
  if (!err.diff) return;
  const value = JSON.stringify({ child: err.child, diff: err.diff });
  try {
    localStorage.setItem(key, value);
  } catch {
    // Kept in memory for this page instead.
    partialsInMemory.set(key, value);
  }
}

export function partialImport(key: string): CoursesNotSavedError | null {
  let value: string | null;
  try {
    value = localStorage.getItem(key);
  } catch {
    value = partialsInMemory.get(key) ?? null;
  }
  if (!value) return null;
  try {
    const { child, diff } = JSON.parse(value) as { child: Child; diff: ChildPlanDiff };
    if (!child?.id || !diff) return null;
    return new CoursesNotSavedError(child, { removes: diff.removes ?? [], upserts: diff.upserts ?? [], moves: diff.moves ?? [] }, null);
  } catch {
    return null;
  }
}

/** Sign-out: forget every remembered half-finished import on this browser (they hold a child's name). */
export function forgetAllPartialImports(): void {
  partialsInMemory.clear();
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(PARTIAL_PREFIX)) localStorage.removeItem(k);
    }
  } catch {
    // Storage refused: nothing was stored there.
  }
}

/** Removes every "Not now" this user left on this device. For after the account is deleted. */
export function forgetDeviceOffers(userId: string): void {
  const prefix = `${OFFER_PREFIX}${userId}:`;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(prefix)) localStorage.removeItem(k);
    }
  } catch {
    // Storage refused: nothing was stored there.
  }
}

export function forgetPartialImport(key: string): void {
  partialsInMemory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing stored.
  }
}
