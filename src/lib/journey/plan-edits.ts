import type { CoursePlan } from './plan-state';

// Pure plan edits shared by usePlan (signed out, localStorage) and useChildPlan (a child's
// plan in an account). No storage and no Supabase here: signed-out pages import this.

/** Return true to protect an entry from bulk removal (a Confirmed course in an account). */
export type KeepEntry = (grade: number, key: string) => boolean;

export interface PlanChange {
  grade: number;
  courseId: string;
}

const keepNothing: KeepEntry = () => false;

export function addToPlan(prev: CoursePlan, grade: number, key: string): CoursePlan {
  if (prev[grade]?.includes(key)) return prev;
  return { ...prev, [grade]: [...(prev[grade] ?? []), key] };
}

export function removeFromPlan(prev: CoursePlan, grade: number, key: string): CoursePlan {
  return { ...prev, [grade]: (prev[grade] ?? []).filter((id) => id !== key) };
}

export function clearGradeOf(prev: CoursePlan, grade: number, keep: KeepEntry = keepNothing): CoursePlan {
  return { ...prev, [grade]: (prev[grade] ?? []).filter((id) => keep(grade, id)) };
}

export function clearAllOf(prev: CoursePlan, keep: KeepEntry = keepNothing): CoursePlan {
  const next: CoursePlan = { 9: [], 10: [], 11: [], 12: [] };
  for (const grade of [9, 10, 11, 12]) {
    next[grade] = (prev[grade] ?? []).filter((id) => keep(grade, id));
  }
  return next;
}

/** Atomic batch: remove keys from the given grades, then add new ones. Kept entries stay. */
export function batchApply(
  prev: CoursePlan,
  removes: PlanChange[],
  adds: PlanChange[],
  keep: KeepEntry = keepNothing,
): CoursePlan {
  const next = { ...prev };
  for (const { grade, courseId } of removes) {
    if (keep(grade, courseId)) continue;
    next[grade] = (next[grade] ?? []).filter((id) => id !== courseId);
  }
  for (const { grade, courseId } of adds) {
    if (!next[grade]?.includes(courseId)) {
      next[grade] = [...(next[grade] ?? []), courseId];
    }
  }
  return next;
}
