import { plannableCourses } from '@/data/courses';
import { NEEDS_ALL, NOT_AFTER } from '@/data/courses/prerequisite-rules';
import type { Course } from '@/data/types';
import type { CoursePlan } from './plan-state';

// "Still possible by 12th grade": which AP and High Honors courses in a subject the course
// order still allows, at one class a year in that subject. Worked out from the catalog. It
// knows nothing about grades or recommendations, and the note on screen says so.
// TODO(refactor): isPrerequisiteMet (picker, Electives, Review) still treats NEEDS_ALL
// courses as "any one is enough"; move it to canTake.

const GRADES = [9, 10, 11, 12] as const;
const byId = new Map(plannableCourses.map((c) => [c.id, c]));

/** Whether the earlier courses allow this one. Rules that aren't courses are ignored. */
export function canTake(course: Course, taken: ReadonlySet<string>): boolean {
  if (ruledOut(course, taken)) return false;
  return needsOf(course).every((group) => group.some((id) => taken.has(id)));
}

function ruledOut(course: Course, taken: ReadonlySet<string>): boolean {
  const rule = NOT_AFTER[course.id];
  if (!rule?.after.some((id) => taken.has(id))) return false;
  return !rule.unless?.some((id) => taken.has(id));
}

/**
 * Whether the course can come next in its own subject. A need from another subject (AP
 * Chemistry's Algebra II Honors) isn't checked: that subject may not be planned yet.
 */
export function canFollow(course: Course, taken: ReadonlySet<string>): boolean {
  if (ruledOut(course, taken)) return false;
  return needsOf(course).every(
    (group) => group.some((id) => taken.has(id)) || !group.some((id) => byId.get(id)?.department === course.department),
  );
}

/** Groups that must all be met, any one course in each. */
function needsOf(course: Course): string[][] {
  if (NEEDS_ALL[course.id]) return NEEDS_ALL[course.id];
  const any = course.prerequisites.filter((p) => byId.has(p));
  return any.length > 0 ? [any] : [];
}

/** Everything in the plan before a grade, every subject. */
export function takenBefore(plan: CoursePlan, grade: number): Set<string> {
  return new Set(GRADES.filter((g) => g < grade).flatMap((g) => plan[g] ?? []));
}

const LANGUAGES: [string, RegExp][] = [
  ['Mandarin', /Mandarin|Chinese/],
  ...['Spanish', 'French', 'German', 'Italian', 'Latin'].map((l): [string, RegExp] => [l, new RegExp(l)]),
];
const languageOf = (c: Course) => LANGUAGES.find(([, re]) => re.test(c.name))?.[0];

const isTop = (c: Course) => c.level === 'ap' || c.level === 'high-honors';

export interface Possible {
  /** AP and High Honors courses still open, in catalog order. */
  open: Course[];
  /** The ones the course order rules out. */
  closed: Course[];
}

/**
 * What's open after the plan's courses up to and including `through`. Later years in this
 * subject are free; other subjects count as planned. Null when there's nothing useful to
 * say: no course yet, no year left, a Resource course, or no AP or High Honors to reach.
 */
export function stillPossible(plan: CoursePlan, department: string, through: number): Possible | null {
  if (through >= 12) return null;
  const inDept = (id: string) => byId.get(id)?.department === department;
  const done = GRADES.filter((g) => g <= through).flatMap((g) => (plan[g] ?? []).filter(inDept));
  if (done.length === 0 || done.some((id) => byId.get(id)!.level === 'resource')) return null;

  const languages = new Set(done.map((id) => languageOf(byId.get(id)!)));
  const pool = plannableCourses.filter(
    (c) => c.department === department && (department !== 'world-languages' || languages.has(languageOf(c))),
  );

  // Every set of courses the student could have by each year, taking one or none a year.
  let states = new Map([[done.slice().sort().join(), new Set(done)]]);
  const reached = new Set(done);
  for (const grade of GRADES.filter((g) => g > through)) {
    const others = [...takenBefore(plan, grade)].filter((id) => !inDept(id));
    const next = new Map(states);
    for (const have of states.values()) {
      const taken = new Set([...have, ...others]);
      for (const c of pool) {
        if (have.has(c.id) || !c.grades.includes(grade) || !canTake(c, taken)) continue;
        reached.add(c.id);
        const more = new Set(have).add(c.id);
        next.set([...more].sort().join(), more);
      }
    }
    states = next;
  }

  const doneSet = new Set(done);
  const leadsTo = (id: string) => pool.filter((n) => n.prerequisites.includes(id)).map((n) => n.id);
  // A need from another subject (AP Chemistry's Algebra II Honors) that the plan doesn't meet,
  // while that subject still has empty years: it may yet be met, so the course is left out.
  const undecided = (c: Course): boolean =>
    needsOf(c).some((group) => {
      if (group.some((id) => Object.values(plan).flat().includes(id))) return false;
      // Within the subject: undecided only through a course that is (AP Physics 2 after 1).
      if (group.some(inDept)) return group.some((id) => !reached.has(id) && undecided(byId.get(id)!));
      const other = byId.get(group[0])!.department;
      return [9, 10, 11].some((g) => !(plan[g] ?? []).some((id) => byId.get(id)?.department === other));
    });
  // Earlier steps toward a course already taken (AP Calculus AB once BC is done).
  const behind = new Set<string>();
  const addBehind = (id: string) => {
    for (const p of byId.get(id)?.prerequisites ?? []) {
      if (!inDept(p) || behind.has(p)) continue;
      behind.add(p);
      addBehind(p);
    }
  };
  done.forEach(addBehind);
  const candidates = pool.filter((c) => {
    if (!isTop(c) || doneSet.has(c.id) || behind.has(c.id)) return false;
    if (!reached.has(c.id) && undecided(c)) return false;
    // A step the student is already past: a course they've had leads everywhere this one
    // does, and doesn't lead to this one (AP Precalculus after Precalculus Honors).
    const next = leadsTo(c.id);
    return !(
      next.length > 0 &&
      done.some((d) => {
        const ahead = leadsTo(d);
        return !ahead.includes(c.id) && next.every((id) => ahead.includes(id));
      })
    );
  });
  if (candidates.length === 0) return null;
  return {
    open: candidates.filter((c) => reached.has(c.id)),
    closed: candidates.filter((c) => !reached.has(c.id)),
  };
}

/** One course swapped for another in a year. */
export interface CourseChange {
  department: string;
  grade: number;
  from: string;
  to: string;
}

/** What the swap opened and closed. The plan already holds the new course. */
export function choiceEffect(plan: CoursePlan, change: CourseChange): { opens: Course[]; closes: Course[] } | null {
  const after = stillPossible(plan, change.department, change.grade);
  const old = { ...plan, [change.grade]: (plan[change.grade] ?? []).map((id) => (id === change.to ? change.from : id)) };
  const before = stillPossible(old, change.department, change.grade);
  if (!after || !before) return null;
  const ids = (list: Course[]) => new Set(list.map((c) => c.id));
  const [openAfter, closedAfter, openBefore, closedBefore] = [after.open, after.closed, before.open, before.closed].map(ids);
  return {
    opens: after.open.filter((c) => closedBefore.has(c.id) && openAfter.has(c.id)),
    closes: before.open.filter((c) => closedAfter.has(c.id) && openBefore.has(c.id)),
  };
}
