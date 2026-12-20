import { allCourses } from '@/data/courses';
import type { CoursePlan } from './plan-state';
import type { KeepEntry, PlanChange } from './plan-edits';

// The plan edits behind the wizard's autofill (pick a pathway, swap one grade's course,
// clear a department). Pure, so the rules can be tested without the UI. `keep` marks the
// entries autofill must leave alone: Confirmed courses on a child's plan (spec A3).

const GRADES = [9, 10, 11, 12] as const;
const keepNothing: KeepEntry = () => false;

export interface PlanBatch {
  removes: PlanChange[];
  adds: PlanChange[];
}

function departmentIds(department: string, grade?: number): Set<string> {
  return new Set(
    allCourses
      .filter((c) => c.department === department && (grade === undefined || c.grades.includes(grade)))
      .map((c) => c.id),
  );
}

/** Removes every course of the department, except kept ones. */
export function departmentClearChanges(plan: CoursePlan, department: string, keep: KeepEntry = keepNothing): PlanChange[] {
  const ids = departmentIds(department);
  const removes: PlanChange[] = [];
  for (const grade of GRADES) {
    for (const courseId of plan[grade] ?? []) {
      if (ids.has(courseId) && !keep(grade, courseId)) removes.push({ grade, courseId });
    }
  }
  return removes;
}

/**
 * Swaps the department's courses for a pathway's. A kept course stays, and the pathway's
 * course for that grade is not added: the kept one already fills the slot.
 */
export function pathwayChanges(
  plan: CoursePlan,
  department: string,
  courses: Record<number, string>,
  keep: KeepEntry = keepNothing,
): PlanBatch {
  const ids = departmentIds(department);
  const removes: PlanChange[] = [];
  const blocked = new Set<number>();
  for (const grade of GRADES) {
    for (const courseId of plan[grade] ?? []) {
      if (!ids.has(courseId)) continue;
      if (keep(grade, courseId)) blocked.add(grade);
      else removes.push({ grade, courseId });
    }
  }
  const adds = Object.entries(courses)
    .map(([g, courseId]) => ({ grade: Number(g), courseId }))
    .filter(({ grade }) => !blocked.has(grade));
  return { removes, adds };
}

/**
 * Swaps one grade's course in the department. Null when a kept course holds that grade:
 * nothing changes.
 */
export function gradeChoiceChanges(
  plan: CoursePlan,
  grade: number,
  department: string,
  courseId: string,
  keep: KeepEntry = keepNothing,
): PlanBatch | null {
  const ids = departmentIds(department, grade);
  const inGrade = (plan[grade] ?? []).filter((id) => ids.has(id));
  if (inGrade.some((id) => keep(grade, id))) return null;
  return { removes: inGrade.map((id) => ({ grade, courseId: id })), adds: [{ grade, courseId }] };
}
