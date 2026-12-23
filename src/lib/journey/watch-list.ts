import { entryNeedsOf, type EntryNeeds } from '@/data/courses/entry-needs';
import { finalGrade, letterFor, LETTER_CUTOFFS, roundHalfUp, type GradeValue } from '@/lib/grades/grade-math';
import type { Marks } from '@/lib/genesis/report-card';
import { CATALOG_LOOKUP, type CourseLookup } from './course-lookup';
import { courseLabel } from './course-label';
import { entryRuleOf } from './entry-rules';
import type { CoursePlan } from './plan-state';
import { orderProblem } from './prerequisites';

// Reads the entry rules against the plan and says what's left to do about them, by the year
// it has to be done in: a grade to earn, someone to ask, a course that has to sit alongside.

const GRADES = [9, 10, 11, 12] as const;

export interface Target {
  /** The course the grade is for, and the year it's planned. */
  name: string;
  grade: number;
  min: number;
  /** How the grades entered so far compare. Absent without grades. */
  standing?: Standing;
}

export type Standing = 'met' | 'below' | 'unsure';

/** A grade to earn in one course. */
export interface GradeToEarn {
  courseId: string;
  name: string;
  /** Highest first. */
  targets: Target[];
  /** The final, or the average of the grades entered so far. */
  soFar?: GradeValue;
}

export interface WatchYear {
  grade: number;
  earn: GradeToEarn[];
  /** Whole sentences: recommendations, auditions, courses the plan doesn't show. */
  todo: string[];
}

/** A letter covers ten points, so a B may or may not be an 87. */
export function standingOf(value: GradeValue, min: number): Standing {
  if (typeof value === 'number') return roundHalfUp(value) >= min ? 'met' : 'below';
  const at = LETTER_CUTOFFS.findIndex((c) => c.letter === value);
  const low = at === -1 ? 0 : LETTER_CUTOFFS[at].min;
  const high = at === 0 ? 100 : (at === -1 ? LETTER_CUTOFFS[LETTER_CUTOFFS.length - 1].min : LETTER_CUTOFFS[at - 1].min) - 1;
  return low >= min ? 'met' : high < min ? 'below' : 'unsure';
}

const ordinal = (g: number) => `${g}th grade`;
const orList = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;

export interface WatchOptions {
  lookup?: CourseLookup;
  /** Years whose courses are settled: the student is already in them. */
  settled?: (grade: number) => boolean;
  /** Signed in with grades: a course's marks. */
  marks?: (grade: number, courseId: string) => Marks | null;
}

export function watchList(plan: CoursePlan, { lookup = CATALOG_LOOKUP, settled = () => false, marks }: WatchOptions = {}): WatchYear[] {
  const years = new Map<number, WatchYear>(GRADES.map((g) => [g, { grade: g, earn: [], todo: [] }]));
  const takenIn = new Map<string, number>();
  for (const g of GRADES) for (const id of plan[g] ?? []) if (!takenIn.has(id)) takenIn.set(id, g);
  const label = (id: string) => {
    const c = lookup.get(id);
    return c ? courseLabel(c) : id;
  };

  for (const grade of GRADES) {
    if (settled(grade)) continue;
    // Recommendations and auditions happen the year before.
    const before = years.get(Math.max(9, grade - 1))!;
    const earlier = new Set([...takenIn].filter(([, g]) => g < grade).map(([id]) => id));
    for (const courseId of plan[grade] ?? []) {
      const course = lookup.get(courseId);
      if (!course || course.department === 'custom') continue;
      const name = courseLabel(course);
      const where = `${name} in ${ordinal(grade)}`;
      const needs: EntryNeeds | undefined = entryNeedsOf(courseId, grade);
      if (!needs) {
        const rule = entryRuleOf(course);
        if (rule) before.todo.push(`${where}: ${rule}`);
        continue;
      }
      // The table already marks a course that's out of order, and says what's missing.
      const outOfOrder = grade !== 9 && orderProblem(course, earlier) !== null;

      for (const { any, called } of needs.grades ?? []) {
        const options = Object.entries(any);
        const inPlan = options.filter(([id]) => earlier.has(id));
        if (inPlan.length === 0) {
          if (outOfOrder) continue;
          const mins = new Set(options.map(([, min]) => min));
          const what = called ?? orList(options.map(([id, min]) => (mins.size > 1 && min !== null ? `${label(id)} (${min} or higher)` : label(id))));
          const min = mins.size === 1 ? options[0][1] : null;
          before.todo.push(
            `${where} needs ${min === null ? '' : `${min} or higher in `}${what}, which isn't earlier in this plan. If it was taken in middle school, check that grade.`,
          );
          continue;
        }
        // Any one is enough: a course with no grade stated settles it, otherwise the easiest.
        if (inPlan.some(([, min]) => min === null)) continue;
        const [id, min] = (inPlan as [string, number][]).reduce((a, b) => (b[1] < a[1] ? b : a));
        const year = years.get(takenIn.get(id)!)!;
        let entry = year.earn.find((e) => e.courseId === id);
        if (!entry) year.earn.push((entry = { courseId: id, name: label(id), targets: [] }));
        entry.targets.push({ name, grade, min });
      }

      const beside = needs.alongside;
      if (beside && !beside.any.some((id) => id !== courseId && (takenIn.get(id) ?? 99) <= grade)) {
        before.todo.push(`${where} has to be taken alongside ${beside.called ?? orList(beside.any.map(label))}.`);
      }
      if (needs.ask) before.todo.push(`${where} needs ${needs.ask}.`);
    }
  }

  for (const year of years.values()) {
    for (const e of year.earn) {
      e.targets.sort((a, b) => b.min - a.min || a.grade - b.grade);
      const m = marks?.(year.grade, e.courseId);
      const final = m && finalGrade({ grades: m.grades, term: 'full-year', quarterPeriod: null, finalOverride: m.final });
      if (final) {
        const value = final.percent ?? final.letter;
        e.soFar = value;
        for (const t of e.targets) t.standing = standingOf(value, t.min);
      }
    }
    year.earn.sort((a, b) => b.targets[0].min - a.targets[0].min);
  }
  return [...years.values()].filter((y) => y.earn.length > 0 || y.todo.length > 0);
}

/** "90 or higher (an A)"; just the number when it falls inside a letter. */
export function minText(min: number): string {
  const exact = LETTER_CUTOFFS.find((c) => c.min === min);
  return `${min} or higher${exact ? ` (${exact.letter === 'A' ? 'an' : 'a'} ${letterFor(min)})` : ''}`;
}
