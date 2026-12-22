import type { Course } from '@/data/types';
import { getCompletedCourseIds, isPrerequisiteMet } from './prerequisite-engine';
import type { CoursePlan } from './plan-state';
import { CATALOG_LOOKUP, type CourseLookup } from './course-lookup';

export interface EntryRule {
  grade: number;
  courseId: string;
  name: string;
  /** None of the course's listed prerequisites is in an earlier year of the plan. */
  missing: string[];
  /** The Program of Studies' own words (grades needed, auditions, recommendations). */
  rule?: string;
}

const RULE = /\b(requires?|required|prerequisites?|placement|recommendation|audition|or better|successful completion|consent)\b/i;
/** "Required for all 9th graders" is about who takes it, not about getting in. */
const NOT_A_RULE = /^(Required for|Also available|Credit varies)/i;

/** The course's entry rule in the Program of Studies' words, if it states one. */
export function entryRuleOf(course: Course): string | undefined {
  const note = course.prerequisiteNote ?? course.notes;
  return note && RULE.test(note) && !NOT_A_RULE.test(note) ? note : undefined;
}

/**
 * Courses in the plan with an entry rule to check. The planner can't see the student's grades
 * or recommendations, so it repeats the rule and never says one is met.
 */
export function entryRules(
  plan: CoursePlan,
  lookup: CourseLookup = CATALOG_LOOKUP,
  /** Years to skip: a finished year is history. */
  skip: (grade: number) => boolean = () => false,
): EntryRule[] {
  const allIds = new Set(lookup.all.map((c) => c.id));
  const rules: EntryRule[] = [];
  for (const grade of [9, 10, 11, 12]) {
    if (skip(grade)) continue;
    const before = getCompletedCourseIds(plan, grade);
    for (const courseId of plan[grade] ?? []) {
      const course = lookup.get(courseId);
      if (!course || course.department === 'custom') continue;
      // Grade 9 prerequisites come from middle school, which the plan doesn't hold.
      const missing =
        grade === 9 || isPrerequisiteMet(course, before, allIds)
          ? []
          : course.prerequisites.filter((p) => allIds.has(p)).map((p) => lookup.get(p)!.name);
      const rule = entryRuleOf(course);
      if (missing.length > 0 || rule) rules.push({ grade, courseId, name: course.name, missing, rule });
    }
  }
  return rules;
}
