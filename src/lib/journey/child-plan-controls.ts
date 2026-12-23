import type { CourseLevel } from '@/data/types';
import type { Marks } from '@/lib/genesis/report-card';
import type { YearState } from './year-state';

// What the year columns and course slots need for a child's plan (year states, Confirmed,
// Honors by contract, custom courses). Types only, and no account code: the signed-in
// planner builds one of these and passes it down; signed out there is none, and the
// columns look exactly as before.

export type CustomCourseTerm = 'full-year' | 's1' | 's2' | 'quarter';

export interface CustomCourseInput {
  name: string;
  credits: number;
  level: CourseLevel;
  term: CustomCourseTerm;
}

/** `withGrades`: the parent confirmed removing the course together with its grades. */
export interface RemoveOptions {
  withGrades?: boolean;
}

/** Grades to save for one course: by its plan key, or by name for a custom course just added. */
export type MarksEntry = ({ key: string } | { customName: string }) & { marks: Marks };

export interface ChildPlanControls {
  yearState: (grade: number) => YearState;
  isConfirmed: (grade: number, key: string) => boolean;
  setConfirmed: (grade: number, key: string, confirmed: boolean) => void;
  /** The level the course is taken at, when it differs from the catalog's. */
  levelOverride: (grade: number, key: string) => CourseLevel | null;
  setLevelOverride: (grade: number, key: string, level: CourseLevel | null) => void;
  /** The second tap: removes a Confirmed course (unconfirms it, then removes it). */
  removeConfirmed: (grade: number, key: string, opts?: RemoveOptions) => void;
  /**
   * The course has grades (or might: until they've loaded, any course in an In progress or
   * Completed year). Bulk edits leave it alone and removing it by hand asks first.
   */
  hasGrades?: (grade: number, key: string) => boolean;
  /** False if refused (the 60-course limit). Throws RangeError for invalid input. */
  addCustomCourse: (grade: number, course: CustomCourseInput) => boolean;
  /** Moves a semester course to the other half of the year. Any other course is left alone. */
  setSemester?: (grade: number, key: string, term: 's1' | 's2') => void;
  /** The grades a course has now, or null for a course not in the plan. Absent until they load. */
  marks?: (grade: number, key: string) => Marks | null;
  /** Saves grades once the courses they belong to are saved. */
  saveMarks?: (grade: number, entries: MarksEntry[]) => void;
}
