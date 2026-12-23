import { HEALTH_AUTO_COURSES } from '@/data/wizard/health-auto';
import type { ChildPlanControls, CustomCourseInput } from '@/lib/journey/child-plan-controls';
import type { CourseLookup } from '@/lib/journey/course-lookup';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { hasPhysicalEducation } from '@/lib/journey/wizard-edits';
import type { Marks } from './report-card';

// What the parent agreed to add from a report card or schedule, and the edits that add it.

/** Grades to save for one course: by its plan key, or by name for a custom course just added. */
export type MarksEntry = ({ key: string } | { customName: string }) & { marks: Marks };

export interface ImportAdds {
  /** The year it all goes into. */
  grade: number;
  courses: {
    id: string;
    /** Planned for this other year, but really taken in `grade`: it moves. */
    movesFrom: number | null;
    /** Which half a semester course ran in, when the file says. */
    semester: 's1' | 's2' | null;
    marks: Marks | null;
  }[];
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
  child?: Pick<ChildPlanControls, 'addCustomCourse' | 'hasGrades' | 'setSemester'>;
  /** The Grades page only: the planner adds courses and leaves grades out. */
  saveMarks?: (grade: number, entries: MarksEntry[]) => void;
}

/** Makes the edits. Returns how many courses were added, gym and health aside. */
export function applyImport(adds: ImportAdds, { plan, lookup, addCourse, removeCourse, child, saveMarks }: ImportTarget): number {
  const { grade } = adds;
  const entries: MarksEntry[] = [];
  let added = 0;
  for (const { id, movesFrom, semester, marks } of adds.courses) {
    if (!(plan[grade] ?? []).includes(id)) {
      if (movesFrom !== null) removeCourse(movesFrom, id);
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
  if (entries.length > 0) saveMarks?.(grade, entries);
  return added;
}
