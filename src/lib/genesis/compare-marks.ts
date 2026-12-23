import { asLetter, finalGrade, PERIODS, type GradeValue } from '@/lib/grades/grade-math';
import type { Marks } from './report-card';

const NONE: Marks = { grades: {}, final: null };

/** "MP1 A, MP2 B, Final A" */
export function marksText({ grades, final }: Marks): string {
  return [
    ...PERIODS.flatMap((p) => (grades[p] === undefined ? [] : [`${p} ${grades[p]}`])),
    ...(final === null ? [] : [`Final ${final}`]),
  ].join(', ');
}

export function countMarks({ grades, final }: Marks): number {
  return Object.keys(grades).length + (final === null ? 0 : 1);
}

/**
 * What a report card adds to the grades a course already has. A typed 97 and a printed A are
 * the same grade, so the 97 stays. `missing` can be saved without asking; `different` can't:
 * `mine` is what's there now for the same marks.
 *
 * `exact`: the file has percentages (the Gradebook). A letter it agrees with gives way to the
 * number, and any other change in the number counts as different.
 */
export function compareMarks(card: Marks, existing: Marks | null, exact = false): { missing: Marks; different: Marks; mine: Marks } {
  const have = existing ?? NONE;
  const missing: Marks = { grades: {}, final: null };
  const different: Marks = { grades: {}, final: null };
  const mine: Marks = { grades: {}, final: null };
  const same = (a: GradeValue, b: GradeValue) => a === b || asLetter(a) === asLetter(b);
  for (const p of PERIODS) {
    const printed = card.grades[p];
    const typed = have.grades[p];
    if (printed === undefined) continue;
    if (typed === undefined) missing.grades[p] = printed;
    else if (exact && typeof printed === 'number' && typeof typed === 'string' && same(printed, typed)) missing.grades[p] = printed;
    else if (exact ? printed !== typed : !same(printed, typed)) {
      different.grades[p] = printed;
      mine.grades[p] = typed;
    }
  }
  if (card.final !== null) {
    if (have.final !== null) {
      if (!same(card.final, have.final)) {
        different.final = card.final;
        mine.final = have.final;
      }
    } else {
      // The card's final can count exams we don't. Keep it only when ours would differ.
      const ours = finalGrade({
        grades: { ...card.grades, ...have.grades },
        term: 'full-year',
        quarterPeriod: null,
        finalOverride: null,
      });
      if (!ours || !same(ours.percent ?? ours.letter, card.final)) missing.final = card.final;
    }
  }
  return { missing, different, mine };
}

export function mergeMarks(a: Marks, b: Marks): Marks {
  return { grades: { ...a.grades, ...b.grades }, final: b.final ?? a.final };
}
