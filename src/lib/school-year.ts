// School-year arithmetic for child profiles. A child is stored by class year (the June
// they graduate), so their grade moves on by itself each July 1.
//
// Dates are read in New Jersey time (MHS's), whatever the visitor's or server's time zone.

export type Grade = 9 | 10 | 11 | 12;
export type GradeOrStage = Grade | 'pre' | 'graduated';

export const GRADES: readonly Grade[] = [9, 10, 11, 12];

// Matches the children.class_of check constraint.
export const MIN_CLASS_OF = 2026;
export const MAX_CLASS_OF = 2040;

const NJ_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: 'numeric',
});

/** The calendar year the current school year ends (rollover July 1, New Jersey time). */
export function schoolYearEnd(today: Date): number {
  const parts = NJ_DATE.formatToParts(today);
  const year = Number(parts.find((p) => p.type === 'year')!.value);
  const month = Number(parts.find((p) => p.type === 'month')!.value);
  return month >= 7 ? year + 1 : year;
}

export function gradeForClassOf(classOf: number, today: Date): GradeOrStage {
  const grade = 12 - (classOf - schoolYearEnd(today));
  if (grade < 9) return 'pre';
  if (grade > 12) return 'graduated';
  return grade as Grade;
}

export function classOfForGrade(grade: Grade, today: Date): number {
  return schoolYearEnd(today) + (12 - grade);
}

/** Class years offered under "Not yet at MHS": current+4 … current+8, capped at the DB limit. */
// TODO(ui): empty from the 2036–37 school year (current+4 > 2040); raise MAX_CLASS_OF and the class_of check before then.
export function preMhsClassYears(today: Date): number[] {
  const end = schoolYearEnd(today);
  const years: number[] = [];
  for (let y = end + 4; y <= end + 8 && y <= MAX_CLASS_OF; y++) years.push(y);
  return years;
}

export type GradeChoice =
  | { kind: 'grade'; grade: Grade }
  | { kind: 'pre'; classOf: number }
  // Graduated, or further out than the select offers: the form keeps it as-is.
  | { kind: 'other'; classOf: number };

export function gradeChoiceFor(classOf: number, today: Date): GradeChoice {
  const g = gradeForClassOf(classOf, today);
  if (typeof g === 'number') return { kind: 'grade', grade: g };
  if (g === 'pre' && preMhsClassYears(today).includes(classOf)) return { kind: 'pre', classOf };
  return { kind: 'other', classOf };
}

/** Card line: "Grade 10 · Class of 2029", "Not yet at MHS · Class of 2031". */
export function gradeLabel(classOf: number, today: Date): string {
  const g = gradeForClassOf(classOf, today);
  if (g === 'pre') return `Not yet at MHS · Class of ${classOf}`;
  if (g === 'graduated') return `Graduated · Class of ${classOf}`;
  return `Grade ${g} · Class of ${classOf}`;
}
