/** What the steps need once the student's grade is known (10th to 12th). */
export interface TakenControls {
  /** Entered as taken, or being taken this year: pathways leave it alone. */
  settled: (grade: number, key: string) => boolean;
  finished: (grade: number) => boolean;
  /** Confirmed or graded: only Review changes it. */
  locked: (grade: number, key: string) => boolean;
  /** Sets the department's course for one year, or clears it. */
  setYearCourse: (department: string, grade: number, courseId: string | null) => void;
  /** Opens "What have you already taken?". */
  edit: () => void;
}
