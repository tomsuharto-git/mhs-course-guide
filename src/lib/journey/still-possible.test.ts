import { describe, expect, it } from 'vitest';
import { plannableCourses } from '@/data/courses';
import { NEEDS_ALL, NOT_AFTER } from '@/data/courses/prerequisite-rules';
import { canTake } from './prerequisites';
import { choiceEffect, stillPossible } from './still-possible';
import type { CoursePlan } from './plan-state';

const plan = (p: Partial<Record<number, string[]>>): CoursePlan => ({ 9: [], 10: [], 11: [], 12: [], ...p });
const get = (id: string) => plannableCourses.find((c) => c.id === id)!;
const ids = (r: ReturnType<typeof stillPossible>) => r && { open: r.open.map((c) => c.id).sort(), closed: r.closed.map((c) => c.id).sort() };

describe('prerequisite rules', () => {
  it('only name courses that exist', () => {
    const known = new Set(plannableCourses.map((c) => c.id));
    const named = [...Object.keys(NEEDS_ALL), ...Object.values(NEEDS_ALL).flat(2), ...Object.entries(NOT_AFTER).flatMap(([k, v]) => [k, ...v.after, ...(v.unless ?? [])])];
    expect(named.filter((id) => !known.has(id))).toEqual([]);
  });
  it('AP Biology needs both Honors Biology and Honors Chemistry', () => {
    expect(canTake(get('ap-bio'), new Set(['bio-h']))).toBe(false);
    expect(canTake(get('ap-bio'), new Set(['bio-h', 'chem-h']))).toBe(true);
  });
  it('Calculus Honors rules out AP Calculus AB', () => {
    expect(canTake(get('ap-calc-ab'), new Set(['precalc-h']))).toBe(true);
    expect(canTake(get('ap-calc-ab'), new Set(['precalc-h', 'calc-h']))).toBe(false);
  });
});

// Checked by hand against the Program of Studies, one math class a year from 9th grade.
describe('stillPossible: math from 9th grade', () => {
  const cases: [string, string[], string[]][] = [
    ['alg-1', [], ['ap-calc-ab', 'ap-calc-bc', 'ap-precalc', 'ap-precalc-calc', 'ap-stats', 'calc-3-hh']],
    ['alg-1-h', ['ap-precalc', 'ap-stats'], ['ap-calc-ab', 'ap-calc-bc', 'calc-3-hh']],
    ['geom', ['ap-calc-ab', 'ap-precalc', 'ap-stats'], ['ap-calc-bc', 'ap-precalc-calc', 'calc-3-hh']],
    ['geom-h', ['ap-calc-ab', 'ap-calc-bc', 'ap-precalc', 'ap-precalc-calc', 'ap-stats'], ['calc-3-hh']],
    ['alg-2-h', ['ap-calc-ab', 'ap-calc-bc', 'ap-precalc', 'ap-stats'], ['ap-precalc-calc', 'calc-3-hh']],
    ['alg-2-trig-h', ['ap-calc-ab', 'ap-calc-bc', 'ap-precalc', 'ap-precalc-calc', 'ap-stats', 'calc-3-hh'], []],
  ];
  it.each(cases)('%s', (start, open, closed) => {
    const r = ids(stillPossible(plan({ 9: [start] }), 'math', 9))!;
    expect(r.open).toEqual(open);
    for (const id of closed) expect(r.closed).toContain(id);
  });
});

describe('stillPossible: other cases', () => {
  it('drops an earlier step toward a course already taken', () => {
    const bc = plan({ 9: ['alg-2-trig-h'], 10: ['ap-precalc-calc'], 11: ['ap-calc-bc'] });
    expect(ids(stillPossible(bc, 'math', 11))).toEqual({ open: ['ap-stats', 'calc-3-hh'], closed: [] });
  });
  it('drops a step the student is past', () => {
    const r = ids(stillPossible(plan({ 9: ['alg-2-trig-h'], 10: ['ap-precalc-calc'] }), 'math', 10))!;
    expect(r.open).toEqual(['ap-calc-ab', 'ap-calc-bc', 'ap-stats', 'calc-3-hh']);
    expect(r.closed).toEqual([]);
  });
  it('science: chemistry in 11th leaves one AP science for 12th', () => {
    const math = [['geom-h'], ['alg-2-h'], ['precalc-h']];
    const r = ids(stillPossible(plan({ 9: ['bio-h', ...math[0]], 10: ['geosci', ...math[1]], 11: ['chem-h', 'us-hist-2', ...math[2]] }), 'science', 11))!;
    expect(r.open).toEqual(['ap-bio', 'ap-chem', 'ap-enviro', 'ap-physics-1']);
    expect(r.closed).toEqual(['ap-physics-2', 'ap-physics-c1', 'ap-physics-c2']);
  });
  it('AP sciences that need Algebra II Honors wait for the math plan, then follow it', () => {
    const science = { 9: ['bio-h'], 10: ['chem-h'] };
    expect(ids(stillPossible(plan(science), 'science', 10))).toEqual({ open: ['ap-bio'], closed: [] });
    const academic = plan({ 9: ['bio-h', 'geom'], 10: ['chem-h', 'alg-2'], 11: ['precalc'] });
    expect(ids(stillPossible(academic, 'science', 10))!.closed).toContain('ap-chem');
  });
  it('Physics C follows the planned math, and is left out while math is empty', () => {
    const science = { 9: ['bio-h'], 10: ['chem-h'] };
    const all = (r: ReturnType<typeof ids>) => [...r!.open, ...r!.closed];
    expect(all(ids(stillPossible(plan(science), 'science', 10)))).not.toContain('ap-physics-c1');
    const withMath = plan({ 9: ['bio-h', 'alg-2-trig-h'], 10: ['chem-h', 'ap-precalc-calc'] });
    expect(ids(stillPossible(withMath, 'science', 10))!.open).toContain('ap-physics-c1');
  });
  it('a language lists only its own courses, and Academic Spanish does not reach AP', () => {
    const r = ids(stillPossible(plan({ 9: ['spanish-2-h'] }), 'world-languages', 9))!;
    expect(r).toEqual({ open: ['ap-spanish-5'], closed: ['ap-spanish-6', 'spanish-6-hh-cinema'] });
    expect(ids(stillPossible(plan({ 9: ['spanish-1'] }), 'world-languages', 9))!.open).toEqual([]);
  });
  it('says nothing for an empty subject, senior year, Resource, or a language with no AP', () => {
    expect(stillPossible(plan({}), 'math', 9)).toBeNull();
    expect(stillPossible(plan({ 12: ['ap-stats'] }), 'math', 12)).toBeNull();
    expect(stillPossible(plan({ 9: ['alg-1-r'] }), 'math', 9)).toBeNull();
    expect(stillPossible(plan({ 9: ['latin-1-h'] }), 'world-languages', 9)).toBeNull();
  });
});

describe('choiceEffect', () => {
  it('Geometry Honors to Geometry closes BC', () => {
    const e = choiceEffect(plan({ 9: ['geom'] }), { department: 'math', grade: 9, from: 'geom-h', to: 'geom' })!;
    expect(e.closes.map((c) => c.id).sort()).toEqual(['ap-calc-bc', 'ap-precalc-calc']);
    expect(e.opens).toEqual([]);
  });
});
