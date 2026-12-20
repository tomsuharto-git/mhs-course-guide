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

function splitGrades(body: string): string[][] | null {
  const parts = body.split('|');
  if (parts.length !== 4) return null;
  return parts.map((p) => p.split(',').filter(Boolean));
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
          if (typeof id === 'string' && knownIds.has(id)) plan[g].push(id);
          else unknownCount++;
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
