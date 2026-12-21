// Pure grade and GPA maths. No Supabase or React imports, so signed-out code can use it.
import { gpaTable } from '@/data/graduation-requirements';
import type { CourseLevel as Level } from '@/data/types';
import type { Term } from '@/lib/accounts/enrollments';

export type Period = 'MP1' | 'MP2' | 'MP3' | 'MP4';
export const PERIODS: readonly Period[] = ['MP1', 'MP2', 'MP3', 'MP4'];

export type Letter = 'A' | 'B' | 'C' | 'D' | 'F';

// Assumption: B 80, C 70 and D 60 are the usual scale, not confirmed. Only A at 90 is confirmed (Genesis 90.20 = A).
export const LETTER_CUTOFFS: readonly { letter: Exclude<Letter, 'F'>; min: number }[] = [
  { letter: 'A', min: 90 },
  { letter: 'B', min: 80 },
  { letter: 'C', min: 70 },
  { letter: 'D', min: 60 },
];

/**
 * Round half up to `decimals` places. Shifts the decimal point through the number's string
 * form ("1.005e2" is exactly 100.5), because `1.005 * 100` is 100.49999999999999 and would
 * round down.
 */
export function roundHalfUp(n: number, decimals = 0): number {
  // Already in exponent form (1e-7, 1e21), or not finite: the string shift would give NaN.
  if (!Number.isFinite(n) || /e/i.test(String(n))) return Math.round(n * 10 ** decimals) / 10 ** decimals;
  return Number(`${Math.round(Number(`${n}e${decimals}`))}e-${decimals}`);
}

// TODO(refactor): NaN or Infinity gives a silent F. Inputs are checked before they get here
// (parsePercent, asNumber in accounts/grades.ts), so nothing does today.
export function letterFor(percent: number): Letter {
  for (const { letter, min } of LETTER_CUTOFFS) {
    if (percent >= min) return letter;
  }
  return 'F';
}

export function periodsForTerm(term: Term, quarterPeriod: Period | null): Period[] {
  switch (term) {
    case 'full-year':
      return [...PERIODS];
    case 's1':
      return ['MP1', 'MP2'];
    case 's2':
      return ['MP3', 'MP4'];
    case 'quarter':
      return quarterPeriod ? [quarterPeriod] : [];
  }
}

export function parsePercent(input: string): { ok: true; value: number | null } | { ok: false } {
  const s = input.trim();
  if (s === '') return { ok: true, value: null };
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return { ok: false };
  const value = Number(s);
  if (value < 0 || value > 100) return { ok: false };
  return { ok: true, value };
}

export type GradeMap = Partial<Record<Period, number>>;

export function finalGrade(args: {
  grades: GradeMap;
  term: Term;
  quarterPeriod: Period | null;
  finalOverride: number | null;
}): { percent: number; letter: Letter; fromGenesis: boolean } | null {
  const { grades, term, quarterPeriod, finalOverride } = args;
  // Assumption: final = average of the whole-number MP grades, rounded half up. Inferred from
  // Genesis examples (Art I H 97.10 / 87.50 -> 93).
  if (finalOverride !== null) {
    return { percent: finalOverride, letter: letterFor(finalOverride), fromGenesis: true };
  }
  const rounded = periodsForTerm(term, quarterPeriod)
    .map((p) => grades[p])
    .filter((g): g is number => typeof g === 'number')
    .map((g) => roundHalfUp(g));
  if (rounded.length === 0) return null;
  const percent = roundHalfUp(rounded.reduce((a, b) => a + b, 0) / rounded.length);
  return { percent, letter: letterFor(percent), fromGenesis: false };
}

export type GpaLevel = 'hh' | 'h' | 'a';

export function gpaLevel(level: Level, levelOverride: Level | null): GpaLevel {
  const l = levelOverride ?? level;
  if (l === 'ap' || l === 'high-honors') return 'hh';
  if (l === 'honors') return 'h';
  // Resource counted as Academic is an assumption: the Program of Studies doesn't say.
  return 'a';
}

export function qualityPoints(letter: Letter, level: GpaLevel): number {
  const row = gpaTable.rows.find((r) => r.grade === letter);
  if (!row) throw new Error(`No GPA row for ${letter}`);
  return row[level];
}

export interface GpaCourse {
  grade: number;
  credits: number;
  level: Level;
  levelOverride: Level | null;
  final: { letter: Letter } | null;
  countsInGpa: boolean;
  finished: boolean;
}

type GpaResult = { gpa: number; credits: number };

export function gpaOf(courses: GpaCourse[]): GpaResult | null {
  // Assumption: the Program of Studies doesn't say; each course counts in proportion to its credits.
  let points = 0;
  let credits = 0;
  for (const c of courses) {
    if (!c.final || !c.countsInGpa || !(c.credits > 0)) continue;
    points += qualityPoints(c.final.letter, gpaLevel(c.level, c.levelOverride)) * c.credits;
    credits += c.credits;
  }
  return credits > 0 ? { gpa: points / credits, credits } : null;
}

export interface GpaBreakdown {
  cumulative: GpaResult | null;
  byGrade: Record<9 | 10 | 11 | 12, GpaResult | null>;
}

function breakdown(courses: GpaCourse[]): GpaBreakdown {
  const by = (g: number) => gpaOf(courses.filter((c) => c.grade === g));
  return { cumulative: gpaOf(courses), byGrade: { 9: by(9), 10: by(10), 11: by(11), 12: by(12) } };
}

export function gpaSummary(courses: GpaCourse[]): { projected: GpaBreakdown; finished: GpaBreakdown } {
  return { projected: breakdown(courses), finished: breakdown(courses.filter((c) => c.finished)) };
}

export function formatGpa(g: { gpa: number } | null): string {
  return g ? roundHalfUp(g.gpa, 2).toFixed(2) : 'No grades yet';
}

export const GPA_NOTE = 'Estimate. MHS calculates the official GPA at the end of 11th and 12th grade.';

const cutoff = (letter: Exclude<Letter, 'F'>) => LETTER_CUTOFFS.find((c) => c.letter === letter)!.min;
const pointsForA = (level: GpaLevel) => qualityPoints('A', level);

/**
 * How the GPA on the Grades page is worked out, in words. Built from the cutoffs and the GPA
 * table above, so it can't drift from the maths. Names each assumption.
 */
export const GPA_HOW =
  "Each course's final grade is the average of its marking-period grades, each rounded to a whole number first. " +
  `A is ${cutoff('A')} and up; the B (${cutoff('B')}), C (${cutoff('C')}) and D (${cutoff('D')}) cutoffs are our assumption. ` +
  `Each course counts by its credits and its level: an A is worth ${pointsForA('hh')} in AP and High Honors, ` +
  `${pointsForA('h')} in Honors and ${pointsForA('a')} in Academic. ` +
  'Resource courses are counted as Academic, also an assumption. ' +
  'Courses switched off under Counts toward GPA are left out. ' +
  'A final grade typed from Genesis replaces the calculated one.';
