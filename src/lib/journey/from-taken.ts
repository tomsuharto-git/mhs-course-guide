import { getCourseById } from '@/data/courses';
import type { PathwayOption } from '@/data/wizard/types';
import type { CoursePlan } from './plan-state';
import { departmentCourses, pathwaysFor } from './restore-wizard';
import { canFollow } from './still-possible';

// Which pathways follow on from the courses a student has really taken.

/** The department's settled years: grade → course ids. A finished year with none is []. */
export type SettledYears = Partial<Record<number, string[]>>;

export function settledYears(
  plan: CoursePlan,
  department: string,
  settled: (grade: number, key: string) => boolean,
  finished: (grade: number) => boolean,
): SettledYears {
  const years: SettledYears = {};
  for (const grade of [9, 10, 11, 12]) if (finished(grade)) years[grade] = [];
  for (const { grade, courseId } of departmentCourses(plan, department)) {
    if (settled(grade, courseId)) years[grade] = [...(years[grade] ?? []), courseId];
  }
  return years;
}

const offeredIn = (p: PathwayOption, grade: number) =>
  p.choices?.[grade] ?? (p.courses[grade] ? [p.courses[grade]] : []);

/**
 * The pathway as it continues from the courses taken, or null when it doesn't: it must offer
 * a course that was taken in each settled year (a year with nothing entered is given the
 * pathway's own), and each later course must be one that can come next. Where the usual
 * course can't, another of that year's choices stands in.
 */
export function continuePathway(pathway: PathwayOption, years: SettledYears): PathwayOption | null {
  const all = new Set(Object.values(years).flat() as string[]);
  const taken = new Set<string>();
  const courses = { ...pathway.courses };
  let filled = 0;
  for (const grade of [9, 10, 11, 12]) {
    const offered = offeredIn(pathway, grade);
    const settled = years[grade];
    if (settled && settled.length > 0) {
      if (!settled.some((id) => offered.includes(id))) return null;
      settled.forEach((id) => taken.add(id));
    } else if (settled) {
      if (pathway.courses[grade]) taken.add(pathway.courses[grade]);
    } else if (offered.length > 0) {
      const usual = pathway.courses[grade];
      const next = [usual, ...offered].find((id) => id && !all.has(id) && canFollow(getCourseById(id)!, taken));
      if (!next) return null;
      courses[grade] = next;
      taken.add(next);
      filled++;
    }
  }
  return filled > 0 ? { ...pathway, courses } : null;
}

export function fittingPathways(department: string, years: SettledYears) {
  return pathwaysFor(department).flatMap((o) => {
    const pathway = continuePathway(o.pathway, years);
    return pathway ? [{ ...o, pathway }] : [];
  });
}
