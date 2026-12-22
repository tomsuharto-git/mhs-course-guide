import { allCourses } from '@/data/courses';
import { peYearCourses } from '@/data/courses/pe-years';
import { CATALOG_LOOKUP, type CourseLookup } from './course-lookup';
import type { CoursePlan } from './plan-state';
import type { KeepEntry, PlanChange } from './plan-edits';

// The plan edits behind the wizard's autofill (pick a pathway, swap one grade's course,
// clear a department, the Finance and Health & PE autofill). Pure, so the rules can be
// tested without the UI. `keep` marks the entries autofill must leave alone: on a child's
// plan, Confirmed courses (spec A3) and every course in a Completed year.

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
 * course for that grade is not added: the kept one already fills the slot. Nothing is added
 * to a grade that isn't `open` (a finished year holds only what was really taken).
 */
export function pathwayChanges(
  plan: CoursePlan,
  department: string,
  courses: Record<number, string>,
  keep: KeepEntry = keepNothing,
  open: GradeOpen = everyGrade,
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
    .filter(({ grade }) => open(grade) && !blocked.has(grade));
  return { removes, adds };
}

/**
 * The department's courses in that grade that `keep` protects: what stops a grade choice
 * there (gradeChoiceChanges returns null exactly when this is non-empty).
 */
export function gradeChoiceBlockers(
  plan: CoursePlan,
  grade: number,
  department: string,
  keep: KeepEntry = keepNothing,
): string[] {
  const ids = departmentIds(department, grade);
  return (plan[grade] ?? []).filter((id) => ids.has(id) && keep(grade, id));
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
  if (gradeChoiceBlockers(plan, grade, department, keep).length > 0) return null;
  const ids = departmentIds(department, grade);
  const inGrade = (plan[grade] ?? []).filter((id) => ids.has(id));
  return { removes: inGrade.map((id) => ({ grade, courseId: id })), adds: [{ grade, courseId }] };
}

/** Whether autofill may write to a grade. With no grade level known: every grade. */
export type GradeOpen = (grade: number) => boolean;
export const everyGrade: GradeOpen = () => true;

/** Finance, added on the Electives step when no financial-literacy course is planned. */
export const FINANCE_ID = 'finance';

/**
 * The grade Finance is autofilled into: the first open grade it's offered in that doesn't
 * already have it. Null when no open grade is left (a child with every year Completed).
 */
export function financeAutofillGrade(plan: CoursePlan, grades: readonly number[], open: GradeOpen = everyGrade): number | null {
  return grades.find((g) => open(g) && !(plan[g] ?? []).includes(FINANCE_ID)) ?? null;
}

/** The Health & PE courses to autofill: one per open grade that lacks it. */
export function healthAutofillAdds(plan: CoursePlan, courses: Record<number, string>, open: GradeOpen = everyGrade): PlanChange[] {
  return Object.entries(courses)
    .map(([g, courseId]) => ({ grade: Number(g), courseId }))
    .filter(({ grade, courseId }) => open(grade) && !(plan[grade] ?? []).includes(courseId));
}

/** Whether the grade already has gym: a PE year, a PE activity, or a dance course (which counts as PE). */
export function hasPhysicalEducation(plan: CoursePlan, grade: number, lookup: CourseLookup = CATALOG_LOOKUP): boolean {
  return (plan[grade] ?? []).some((id) => {
    const course = lookup.get(id);
    return course !== undefined && (course.tags.includes('pe') || course.fulfills.includes('PE'));
  });
}

/** A year of PE for each open grade without any. */
export function peAutofillAdds(
  plan: CoursePlan,
  open: GradeOpen = everyGrade,
  lookup: CourseLookup = CATALOG_LOOKUP,
): PlanChange[] {
  return peYearCourses
    .map((c) => ({ grade: c.grades[0], courseId: c.id }))
    .filter(({ grade }) => open(grade) && !hasPhysicalEducation(plan, grade, lookup));
}
