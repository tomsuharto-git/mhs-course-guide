import { HEALTH_AUTO_COURSES } from '@/data/wizard/health-auto';
import type { ChildPlanControls, CustomCourseInput, MarksEntry } from '@/lib/journey/child-plan-controls';
import type { CourseLookup } from '@/lib/journey/course-lookup';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { hasPhysicalEducation } from '@/lib/journey/wizard-edits';
import type { Marks } from './report-card';

// What the parent agreed to add from a report card or schedule, and the edits that add it.

export interface ImportAdds {
  /** The year it all goes into. */
  grade: number;
  courses: { id: string; /** Which half a semester course ran in, when the file says. */ semester: 's1' | 's2' | null; marks: Marks | null }[];
  custom: { course: CustomCourseInput; marks: Marks | null }[];
  /** The file has gym or health on it. */
  gym: boolean;
  gymMarks: { health: Marks | null; pe: Marks | null };
}

export interface ImportTarget {
  plan: CoursePlan;
  lookup: CourseLookup;
  addCourse: (grade: number, id: string) => void;
  removeCourse: (grade: number, id: string) => void;
  child?: Pick<ChildPlanControls, 'addCustomCourse' | 'hasGrades' | 'setSemester' | 'saveMarks'>;
}

/** Makes the edits. Returns how many courses were added, gym and health aside. */
export function applyImport(adds: ImportAdds, { plan, lookup, addCourse, removeCourse, child }: ImportTarget): number {
  const { grade } = adds;
  const entries: MarksEntry[] = [];
  let added = 0;
  for (const { id, semester, marks } of adds.courses) {
    if (!(plan[grade] ?? []).includes(id)) {
      // Planned for another year, but really taken in this one: it moves.
      for (const g of [9, 10, 11, 12]) if ((plan[g] ?? []).includes(id)) removeCourse(g, id);
      addCourse(grade, id);
      added += 1;
    }
    if (semester && !child?.hasGrades?.(grade, id)) child?.setSemester?.(grade, id, semester);
    if (marks) entries.push({ key: id, marks });
  }
  for (const { course, marks } of adds.custom) {
    if (!child?.addCustomCourse(grade, course)) continue;
    added += 1;
    if (marks) entries.push({ customName: course.name.trim(), marks });
  }
  const { health, pe } = adds.gymMarks;
  // Grades need their course to be there; without any, the caller's own gym box adds them.
  if (health || pe) {
    const healthId = HEALTH_AUTO_COURSES[grade];
    const peId = `pe-year-${grade}`;
    const here = plan[grade] ?? [];
    if (!here.includes(healthId)) addCourse(grade, healthId);
    const otherPe = !here.includes(peId) && hasPhysicalEducation(plan, grade, lookup);
    if (!here.includes(peId) && !otherPe) addCourse(grade, peId);
    if (health) entries.push({ key: healthId, marks: health });
    // With a gym activity in the plan instead, there is no one course for the year's gym grade.
    if (pe && !otherPe) entries.push({ key: peId, marks: pe });
  }
  if (entries.length > 0) child?.saveMarks?.(grade, entries);
  return added;
}
