import { plannableCourses } from '@/data/courses';
import { NEEDS_ALL, NOT_AFTER } from '@/data/courses/prerequisite-rules';
import type { Course } from '@/data/types';

// The one place that decides whether earlier courses allow a course. The Add Course list,
// Electives, Review and "Still possible" all use it. It knows nothing about grades,
// recommendations or auditions.

const byId = new Map(plannableCourses.map((c) => [c.id, c]));

/** Groups that must all be met, any one course in each. Rules that aren't courses are left out. */
export function needsOf(course: Course): string[][] {
  if (NEEDS_ALL[course.id]) return NEEDS_ALL[course.id];
  const any = course.prerequisites.filter((p) => byId.has(p));
  return any.length > 0 ? [any] : [];
}

/**
 * Whether having taken `id` shows the group was met: it's in the group, or it could only be
 * reached through it (Precalculus Honors shows Algebra II Honors). A plan may not list every
 * earlier year, so this avoids calling a course missing that must have been taken.
 */
function shows(id: string, group: readonly string[], seen: ReadonlySet<string> = new Set()): boolean {
  if (group.includes(id)) return true;
  const course = byId.get(id);
  if (!course || seen.has(id)) return false;
  const next = new Set(seen).add(id);
  return needsOf(course).some((need) => need.every((n) => shows(n, group, next)));
}

/** The groups the earlier courses don't meet. */
export function unmetNeeds(course: Course, taken: ReadonlySet<string>): string[][] {
  // Only for courses with several needs: the plain "any one of" rule stays exact.
  const several = course.id in NEEDS_ALL;
  return needsOf(course).filter(
    (group) => !group.some((id) => taken.has(id)) && !(several && [...taken].some((id) => shows(id, group))),
  );
}

export interface RuledOut {
  /** The earlier course that rules this one out. */
  after: string;
  /** Any one of these would lift it. */
  unless: string[];
}

/** An earlier course that rules this one out (AP Calculus AB after Calculus H), if any. */
export function ruledOutBy(course: Course, taken: ReadonlySet<string>): RuledOut | null {
  const rule = NOT_AFTER[course.id];
  const after = rule?.after.find((id) => taken.has(id));
  if (!after || rule.unless?.some((id) => taken.has(id))) return null;
  return { after, unless: rule.unless ?? [] };
}

/** Whether the earlier courses allow this one. */
export function canTake(course: Course, taken: ReadonlySet<string>): boolean {
  return !ruledOutBy(course, taken) && unmetNeeds(course, taken).length === 0;
}

const orList = (ids: readonly string[]) => {
  const names = ids.map((id) => byId.get(id)?.name ?? id);
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
};

/** "Biology H and Chemistry H"; "Biology H, and Chemistry H or Chemistry". */
export function needsText(groups: readonly string[][]): string {
  const parts = groups.map(orList);
  const and = groups.some((g) => g.length > 1) ? ', and ' : ' and ';
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')}${and}${parts[parts.length - 1]}`;
}

/** What stands in the way, as a sentence about the course. Null when nothing does. */
export function orderProblem(course: Course, taken: ReadonlySet<string>): string | null {
  const out = ruledOutBy(course, taken);
  if (out) {
    return out.unless.length > 0
      ? `${course.name} after ${orList([out.after])} needs ${orList(out.unless)}.`
      : `${course.name} can't be taken after ${orList([out.after])}.`;
  }
  const unmet = unmetNeeds(course, taken);
  return unmet.length > 0 ? `${course.name} comes after ${needsText(unmet)}.` : null;
}
