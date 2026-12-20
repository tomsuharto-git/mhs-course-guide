import { allCourses } from '@/data/courses';
import type { CoursePlan } from './plan-state';

export type AmbiguousCourse = { grade: number; code: string; candidates: string[] };
export type SharedPlan = { plan: CoursePlan; ambiguous: AmbiguousCourse[]; unknownCount: number };

const GRADES = [9, 10, 11, 12];
const knownIds = new Set(allCourses.map((c) => c.id));

// code -> every catalog id that uses it, in allCourses order
const idsByCode = new Map<string, string[]>();
for (const c of allCourses) {
  const list = idsByCode.get(c.code);
  if (list) list.push(c.id);
  else idsByCode.set(c.code, [c.id]);
}

const emptyPlan = (): CoursePlan => ({ 9: [], 10: [], 11: [], 12: [] });

export function encodeShareHash(plan: CoursePlan): string {
  return '#s=' + GRADES.map((g) => (plan[g] ?? []).filter((id) => knownIds.has(id)).join(',')).join('|');
}

function splitGrades(rawBody: string): string[][] | null {
  let body = rawBody;
  try {
    body = decodeURIComponent(rawBody);
  } catch {
    // keep the raw body
  }
  const parts = body.split('|');
  if (parts.length !== 4) return null;
  return parts.map((p) => [...new Set(p.split(',').filter(Boolean))]);
}

export function decodeShareHash(hash: string): SharedPlan | null {
  const s = hash.match(/^#s=(.*)$/);
  if (s) {
    const grades = splitGrades(s[1]);
    if (!grades) return null;
    const plan = emptyPlan();
    let unknownCount = 0;
    GRADES.forEach((g, i) => {
      for (const id of grades[i]) {
        if (knownIds.has(id)) plan[g].push(id);
        else unknownCount++;
      }
    });
    return { plan, ambiguous: [], unknownCount };
  }

  const p = hash.match(/^#p=(.*)$/);
  if (p) {
    const grades = splitGrades(p[1]);
    if (!grades) return null;
    const plan = emptyPlan();
    const ambiguous: AmbiguousCourse[] = [];
    let unknownCount = 0;
    GRADES.forEach((g, i) => {
      for (const code of grades[i]) {
        const ids = idsByCode.get(code);
        if (!ids) unknownCount++;
        else if (ids.length === 1) plan[g].push(ids[0]);
        else ambiguous.push({ grade: g, code, candidates: [...ids] });
      }
    });
    return { plan, ambiguous, unknownCount };
  }

  const legacy = hash.match(/^#plan=(.+)$/);
  if (legacy) {
    try {
      const parsed = JSON.parse(atob(legacy[1]));
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed[9])) return null;
      const plan = emptyPlan();
      let unknownCount = 0;
      for (const g of GRADES) {
        const ids: unknown[] = Array.isArray(parsed[g]) ? parsed[g] : [];
        for (const id of ids) {
          if (typeof id === 'string' && knownIds.has(id)) {
            if (!plan[g].includes(id)) plan[g].push(id);
          } else unknownCount++;
        }
      }
      return { plan, ambiguous: [], unknownCount };
    } catch {
      return null;
    }
  }

  return null;
}

export function resolveAmbiguous(shared: SharedPlan, choices: Record<string, string>): CoursePlan {
  const plan: CoursePlan = {};
  for (const g of GRADES) plan[g] = [...(shared.plan[g] ?? [])];
  for (const a of shared.ambiguous) {
    const chosen = choices[`${a.grade}:${a.code}`];
    if (chosen && a.candidates.includes(chosen)) plan[a.grade].push(chosen);
  }
  return plan;
}

/** Choice value meaning "leave this course out". Never a catalog id, so resolveAmbiguous drops it. */
export const LEAVE_OUT = '';

export const ambiguousKey = (a: AmbiguousCourse) => `${a.grade}:${a.code}`;

/** Save is allowed once every ambiguous course has a pick (a candidate or LEAVE_OUT). */
export function allAmbiguousResolved(shared: SharedPlan, choices: Record<string, string>): boolean {
  return shared.ambiguous.every((a) => {
    const key = ambiguousKey(a);
    if (!Object.prototype.hasOwnProperty.call(choices, key)) return false;
    const v = choices[key];
    return v === LEAVE_OUT || a.candidates.includes(v);
  });
}

/** "A or B", "A, B or C" */
export function joinWithOr(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

export function isPlanEmpty(plan: CoursePlan): boolean {
  return GRADES.every((g) => (plan[g]?.length ?? 0) === 0);
}

/** Save needs every ambiguous course picked and at least one course to save. */
export function canSaveShared(shared: SharedPlan, choices: Record<string, string>): boolean {
  return allAmbiguousResolved(shared, choices) && !isPlanEmpty(resolveAmbiguous(shared, choices));
}
