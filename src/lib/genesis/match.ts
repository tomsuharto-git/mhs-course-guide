import { plannableCourses } from '@/data/courses';
import type { Course, CourseLevel } from '@/data/types';
import type { CustomCourseTerm } from '@/lib/journey/child-plan-controls';
import type { ScheduleCourse } from './schedule';

// Matches the names on a Genesis schedule to our courses. By name only, and no guessing: a
// near match is reported as unknown.

export type ScheduleLine =
  | { kind: 'match'; name: string; course: Course; /** As printed: FY, S1, S2, Q1 to Q4. */ term: string }
  /** The same name in a regular and a Resource version: the parent says which. */
  | { kind: 'choice'; name: string; options: Course[]; term: string }
  | { kind: 'gym'; name: string }
  | { kind: 'unknown'; name: string; term: CustomCourseTerm; level: CourseLevel };

const ROMAN: Record<string, string> = { I: '1', II: '2', III: '3', IV: '4', V: '5', VI: '6' };

/** The same course spelled two ways gives the same key: "GEOMETRY  H" and "Geometry Honors". */
export function nameKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/[.'’]/g, '')
    .replace(/&/g, ' AND ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\bHIGH HONORS\b/g, 'HH')
    .replace(/\bHONORS\b/g, 'H')
    .trim()
    .split(' ')
    .map((word) => ROMAN[word] ?? word)
    .join(' ');
}

/** Which half of a year of health and gym a name on the card is, or null for any other course. */
export function gymPart(name: string): 'health' | 'pe' | null {
  const key = nameKey(name);
  if (/^(HEALTH|DRIVERS ED)/.test(key) && GYM.test(key)) return 'health';
  const found = byKey.get(key) ?? [];
  return GYM.test(key) || (found.length > 0 && found.every((c) => c.department === 'health-pe')) ? 'pe' : null;
}

const byKey = new Map<string, Course[]>();
for (const c of plannableCourses) byKey.set(nameKey(c.name), [...(byKey.get(nameKey(c.name)) ?? []), c]);

const SKIP = /^LUNCH( \d+)?$/;
// Quarters of gym, and the health class that fills the other one.
const GYM = /^(PHYSICAL EDUCATION( HEALTH)?|PE|HEALTH|DRIVERS ED(UCATION)?)( GRADE)?( \d+)?$/;

/** "POETRY WORKSHOP II H" reads better as "Poetry Workshop II H". */
export function tidyName(name: string): string {
  return name
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => (/^(I{1,3}|IV|VI?|H|HH|AP|ESL|US|U\.S\.|CAD|STEM)$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');
}

function levelOf(key: string): CourseLevel {
  if (key.startsWith('AP ')) return 'ap';
  if (key.endsWith(' HH')) return 'high-honors';
  return key.endsWith(' H') ? 'honors' : 'academic';
}

function termOf(term: string): CustomCourseTerm {
  if (term === 'S1') return 's1';
  if (term === 'S2') return 's2';
  return term.startsWith('Q') ? 'quarter' : 'full-year';
}

export function matchSchedule(courses: ScheduleCourse[]): ScheduleLine[] {
  const lines: ScheduleLine[] = [];
  const seen = new Set<string>();
  for (const { name, term } of courses) {
    const key = nameKey(name);
    if (SKIP.test(key)) continue;
    const found = byKey.get(key) ?? [];
    const gym = GYM.test(key) || (found.length > 0 && found.every((c) => c.department === 'health-pe'));
    const once = gym ? 'gym' : key;
    if (seen.has(once)) continue;
    seen.add(once);
    if (gym) lines.push({ kind: 'gym', name: 'Health and gym' });
    else if (found.length > 1) {
      lines.push({ kind: 'choice', name: tidyName(name), term, options: [...found].sort((a, b) => Number(a.level === 'resource') - Number(b.level === 'resource')) });
    } else if (found.length === 1) lines.push({ kind: 'match', name: tidyName(name), course: found[0], term });
    else lines.push({ kind: 'unknown', name: tidyName(name), term: termOf(term), level: levelOf(key) });
  }
  return lines;
}

/** The grade the schedule itself names (gym, health and lunch carry one), when they agree. */
export function scheduleGrade(courses: ScheduleCourse[]): number | null {
  const grades = new Set(
    courses.flatMap(({ name }) => {
      const m = /^(?:PHYSICAL EDUCATION|PE|HEALTH|LUNCH) (?:GRADE )?(9|10|11|12)$/.exec(nameKey(name));
      return m ? [Number(m[1])] : [];
    }),
  );
  return grades.size === 1 ? [...grades][0] : null;
}
