import { Course } from '@/data/types';
import { CoursePlan } from './plan-state';
import { CourseLookup, toLookup } from './course-lookup';
import { canTake } from './prerequisites';

/** All course IDs selected in grades before the target grade */
export function getCompletedCourseIds(plan: CoursePlan, beforeGrade: number): Set<string> {
  const ids = new Set<string>();
  for (let g = 9; g < beforeGrade; g++) {
    for (const id of plan[g] ?? []) {
      ids.add(id);
    }
  }
  return ids;
}

/** All course IDs selected across all grades */
export function getAllSelectedIds(plan: CoursePlan): Set<string> {
  const ids = new Set<string>();
  for (let g = 9; g <= 12; g++) {
    for (const id of plan[g] ?? []) {
      ids.add(id);
    }
  }
  return ids;
}

/** Returns text prerequisites that aren't course IDs */
export function getTextPrerequisites(course: Course, allCourseIds: Set<string>): string[] {
  return course.prerequisites.filter((p) => !allCourseIds.has(p));
}

/**
 * Get all courses available for a specific grade given the current plan.
 * Filters by: grade eligibility, not already selected, prerequisites met.
 */
export function getAvailableCourses(
  plan: CoursePlan,
  targetGrade: number,
  allCourses?: Course[] | CourseLookup,
): Course[] {
  const all = toLookup(allCourses).all;
  const completedIds = getCompletedCourseIds(plan, targetGrade);
  const selectedIds = getAllSelectedIds(plan);

  return all.filter((course) => {
    // Must be offered in this grade
    if (!course.grades.includes(targetGrade)) return false;
    // Can't already be in the plan anywhere
    if (selectedIds.has(course.id)) return false;
    // Prerequisites must be met
    if (!canTake(course, completedIds)) return false;
    return true;
  });
}

/**
 * Check if removing a course would break prerequisites for any course in later grades.
 * Returns the list of dependent courses that would lose their prerequisite.
 */
export function getDependentCourses(
  plan: CoursePlan,
  courseId: string,
  grade: number,
  allCourses?: Course[] | CourseLookup,
): Course[] {
  const lookup = toLookup(allCourses);
  const dependents: Course[] = [];

  // Check courses in later grades
  for (let g = grade + 1; g <= 12; g++) {
    for (const selectedId of plan[g] ?? []) {
      const course = lookup.get(selectedId);
      if (!course) continue;

      const before = getCompletedCourseIds(plan, g);
      const without = new Set(before);
      without.delete(courseId);
      if (canTake(course, before) && !canTake(course, without)) dependents.push(course);
    }
  }

  return dependents;
}
