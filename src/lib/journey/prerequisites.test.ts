import { describe, expect, it } from 'vitest';
import { plannableCourses } from '@/data/courses';
import { languageEntryPoints } from '@/data/wizard/language-pathways';
import { mathEntryPoints } from '@/data/wizard/math-pathways';
import * as pathways from '@/data/wizard/pathways';
import { entryRules } from './entry-rules';
import { getAvailableCourses, getDependentCourses } from './prerequisite-engine';
import { canTake, needsText } from './prerequisites';
import { canFollow } from './still-possible';
import type { CoursePlan } from './plan-state';

const plan = (p: Partial<Record<number, string[]>>): CoursePlan => ({ 9: [], 10: [], 11: [], 12: [], ...p });
const get = (id: string) => plannableCourses.find((c) => c.id === id)!;
const offered = (p: CoursePlan, grade: number) => getAvailableCourses(p, grade).map((c) => c.id);
const problems = (p: CoursePlan) => entryRules(p).flatMap((r) => r.problem ?? []);

describe('courses that need two earlier courses', () => {
  it('Add Course lists AP Biology only after both', () => {
    expect(offered(plan({ 9: ['bio-h'], 10: ['geosci-h'] }), 11)).not.toContain('ap-bio');
    expect(offered(plan({ 9: ['bio-h'], 10: ['chem-h'] }), 11)).toContain('ap-bio');
  });

  it('Review names only what is missing', () => {
    expect(problems(plan({ 9: ['bio-h'], 11: ['ap-bio'] }))).toEqual(['AP Biology comes after Chemistry H.']);
    expect(problems(plan({ 9: ['bio-h'], 10: ['chem-h'], 11: ['ap-bio'] }))).toEqual([]);
  });

  it('removing either one warns about the course that needs it', () => {
    const p = plan({ 9: ['bio-h'], 10: ['chem-h', 'alg-2-h'], 11: ['ap-chem'] });
    expect(getDependentCourses(p, 'chem-h', 10).map((c) => c.id)).toEqual(['ap-chem']);
    expect(getDependentCourses(p, 'alg-2-h', 10).map((c) => c.id)).toEqual(['ap-chem']);
    expect(getDependentCourses(p, 'bio-h', 9).map((c) => c.id)).not.toContain('ap-chem');
  });

  it('Acting III and Journalism I need both', () => {
    expect(canTake(get('acting-3'), new Set(['acting-1']))).toBe(false);
    expect(canTake(get('acting-3'), new Set(['acting-1', 'acting-2']))).toBe(true);
    expect(canTake(get('journalism-1'), new Set(['world-lit-h']))).toBe(false);
    expect(canTake(get('journalism-1'), new Set(['world-lit-h', 'eng-10']))).toBe(true);
  });
});

describe('a course that rules another out', () => {
  it('is left off Add Course and explained on Review', () => {
    const p = plan({ 10: ['precalc-h'], 11: ['calc-h'] });
    expect(offered(p, 12)).not.toContain('ap-calc-ab');
    expect(problems({ ...p, 12: ['ap-calc-ab'] })).toContain("AP Calculus (AB) can't be taken after Calculus Honors.");
  });
});

it("a later course shows an earlier one was taken, when the plan doesn't list that year", () => {
  expect(canTake(get('ap-chem'), new Set(['chem-h', 'precalc-h']))).toBe(true);
  expect(canTake(get('ap-chem'), new Set(['chem-h', 'precalc']))).toBe(false);
});

it('says and/or without ambiguity', () => {
  expect(needsText([['bio-h'], ['chem-h']])).toBe('Biology H and Chemistry H');
  expect(needsText([['bio-h'], ['chem-h', 'chem']])).toBe('Biology H, and Chemistry H or Chemistry');
});

it('every pathway we suggest keeps to its own subject’s course order', () => {
  const all = [
    ...mathEntryPoints.flatMap((e) => e.pathways),
    ...languageEntryPoints.flatMap((e) => e.pathways),
    ...Object.values(pathways).filter(Array.isArray).flat(),
  ].filter((p) => p && typeof p === 'object' && 'courses' in p) as { id: string; courses: Record<number, string | string[]> }[];
  expect(all.length).toBeGreaterThan(30);
  const bad: string[] = [];
  for (const p of all) {
    const taken = new Set<string>();
    for (const g of [9, 10, 11, 12]) {
      const ids = [p.courses[g] ?? []].flat();
      if (g > 9) for (const id of ids) {
        // Needs from another subject depend on what the family picks there: Review flags those.
        if (!canFollow(get(id), taken)) bad.push(`${p.id}: ${id} in grade ${g}`);
      }
      ids.forEach((id) => taken.add(id));
    }
  }
  expect(bad).toEqual([]);
});
