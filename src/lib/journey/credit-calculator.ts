import { Course, GraduationRequirement } from '@/data/types';
import { CoursePlan } from './plan-state';
import { CourseLookup, toLookup } from './course-lookup';

export interface RequirementProgress {
  area: string;
  required: number;
  earned: number;
  met: boolean;
  notes: string;
}

/**
 * Maps course `fulfills` values to graduation requirement area names.
 * Multiple fulfills values can map to the same area.
 */
const FULFILLS_TO_AREA: Record<string, string> = {
  'ELA': 'English Language Arts',
  'Math': 'Mathematics',
  'Algebra I': 'Mathematics',
  'Geometry': 'Mathematics',
  'Algebra II': 'Mathematics',
  'Social Studies': 'Social Studies',
  'World History': 'Social Studies',
  'US History': 'Social Studies',
  'Science': 'Science',
  'Biology': 'Science',
  'World Language': 'World Languages',
  'Financial Literacy': 'Financial Literacy',
  'Health & PE': 'Health & Physical Education',
  'PE': 'Health & Physical Education',
  'VPA': 'Visual & Performing Arts',
  'CTE': '21st Century Life & Careers / CTE',
  '21st Century Life & Career Skills': '21st Century Life & Careers / CTE',
};

const GRADES = [9, 10, 11, 12] as const;

/** Whether the course counts toward a graduation requirement. */
export const countsToward = (course: Course, area: string): boolean =>
  course.fulfills.some((f) => FULFILLS_TO_AREA[f] === area);

/** Credits over four years: a per-year requirement is owed in each of them. */
export function requiredCredits(req: GraduationRequirement): number {
  return req.perYear ? req.credits * GRADES.length : req.credits;
}

/**
 * Calculate progress toward each graduation requirement.
 * Each course contributes its credits to the requirement area(s) it fulfills.
 * A course with multiple fulfills values in the same area only counts once for that area.
 */
export function calculateProgress(
  plan: CoursePlan,
  allCourses: Course[] | CourseLookup,
  requirements: GraduationRequirement[],
): RequirementProgress[] {
  // Accumulate credits per requirement area
  const earnedByArea: Record<string, number> = {};
  for (const req of requirements) {
    earnedByArea[req.area] = 0;
  }

  const perYear = new Map(requirements.filter((r) => r.perYear).map((r) => [r.area, r.credits]));
  const lookup = toLookup(allCourses);

  for (const grade of GRADES) {
    const earnedThisYear: Record<string, number> = {};
    for (const course of coursesInGrade(plan, grade, lookup)) {
      // Custom courses have no fulfills, so they add credits only. A retired course keeps the
      // fulfills stored with its enrollment (even when its department shows as 'custom').
      // Find unique areas this course contributes to
      const areas = new Set<string>();
      for (const f of course.fulfills) {
        const area = FULFILLS_TO_AREA[f];
        if (area && area in earnedByArea) {
          areas.add(area);
        }
      }
      // Add credits once per area
      for (const area of areas) {
        earnedThisYear[area] = (earnedThisYear[area] ?? 0) + course.credits;
      }
    }
    // A per-year requirement counts at most one year's worth from each year.
    for (const [area, credits] of Object.entries(earnedThisYear)) {
      earnedByArea[area] += Math.min(credits, perYear.get(area) ?? Infinity);
    }
  }

  return requirements.map((req) => {
    const required = requiredCredits(req);
    const earned = earnedByArea[req.area] ?? 0;
    return { area: req.area, required, earned, met: earned >= required, notes: req.notes };
  });
}

/** Credits for a specific grade */
export function creditsForGrade(
  plan: CoursePlan,
  grade: number,
  allCourses?: Course[] | CourseLookup,
): number {
  const lookup = toLookup(allCourses);
  return (plan[grade] ?? []).reduce((sum, id) => {
    const course = lookup.get(id);
    return sum + (course?.credits ?? 0);
  }, 0);
}

/** Total credits across all grades */
export function totalCredits(plan: CoursePlan, allCourses?: Course[] | CourseLookup): number {
  let total = 0;
  for (let g = 9; g <= 12; g++) {
    total += creditsForGrade(plan, g, allCourses);
  }
  return total;
}

function coursesInGrade(plan: CoursePlan, grade: number, lookup: CourseLookup): Course[] {
  return (plan[grade] ?? []).map((id) => lookup.get(id)).filter((c): c is Course => c !== undefined);
}
