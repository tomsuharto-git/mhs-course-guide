import { describe, expect, it } from 'vitest';
import { allCourses, plannableCourses } from '@/data/courses';
import { entryNeedsOf } from '@/data/courses/entry-needs';
import { entryRuleOf } from './entry-rules';
import { minText, standingOf, watchList } from './watch-list';

const ids = new Set(plannableCourses.map((c) => c.id));
const PLAN = {
  9: ['world-lit-h', 'alg-2-h', 'bio-h', 'art-1-h', 'spanish-2-h'],
  10: ['eng-10-h', 'ap-precalc', 'geosci-h'],
  11: ['ap-eng-lang', 'ap-calc-ab', 'chem-h'],
  12: ['ap-chem'],
};
const settled = (g: number) => g === 9;

describe('entry needs data', () => {
  it('covers every course whose rule the catalog states', () => {
    const missing = allCourses.filter((c) => entryRuleOf(c) && !c.grades.some((g) => entryNeedsOf(c.id, g))).map((c) => c.id);
    expect(missing).toEqual([]);
  });
  it('names only real courses', () => {
    for (const c of plannableCourses) for (const g of c.grades) {
      const n = entryNeedsOf(c.id, g);
      const named = [...(n?.grades ?? []).flatMap((x) => Object.keys(x.any)), ...(n?.alongside?.any ?? [])];
      expect(named.filter((id) => !ids.has(id)), c.id).toEqual([]);
    }
  });
  it('states numbers the catalog note also prints', () => {
    for (const c of allCourses) {
      const printed = (entryRuleOf(c)?.match(/≥\s?(\d+)/g) ?? []).map((m) => Number(m.replace(/\D/g, '')));
      const ours = c.grades.flatMap((g) => entryNeedsOf(c.id, g)?.grades?.flatMap((n) => Object.values(n.any)) ?? []);
      const ask = c.grades.map((g) => entryNeedsOf(c.id, g)?.ask ?? '').join();
      expect(printed.filter((p) => !ours.includes(p) && !ask.includes(String(p))), c.id).toEqual([]);
    }
  });
});

describe('watchList', () => {
  const years = watchList(PLAN, { settled });
  const y9 = years.find((y) => y.grade === 9)!;

  it('turns rules into grades to earn, highest first, by the year they are earned', () => {
    const alg = y9.earn.find((e) => e.courseId === 'alg-2-h')!;
    expect(alg.targets[0]).toEqual({ name: 'AP Precalculus', grade: 10, min: 90 });
    expect(alg.targets.map((t) => t.name)).toEqual(['AP Precalculus', 'Chemistry H', 'AP Chemistry', 'Geoscience H']);
    expect(y9.earn.find((e) => e.courseId === 'world-lit-h')!.targets[0].min).toBe(87);
  });
  it('leaves out courses the student is already in', () => {
    expect(JSON.stringify(years)).not.toMatch(/Art I H|Spanish II H/);
  });
  it('puts a recommendation in the year before the course', () => {
    expect(y9.todo).toContain('English 10 H in 10th grade needs a teacher recommendation.');
  });
  it('uses the junior rule for Chemistry H in 11th', () => {
    expect(years.find((y) => y.grade === 10)!.earn.find((e) => e.courseId === 'geosci-h')!.targets[0]).toMatchObject({ name: 'Chemistry H', min: 80 });
  });
  it('says when a course has to sit alongside another', () => {
    const t = watchList({ 9: ['alg-2-h', 'geom-h'], 10: ['chem-h'], 11: ['ap-physics-1'], 12: [] }).flatMap((y) => y.todo);
    expect(t.some((x) => /^AP Physics 1 in 11th grade has to be taken alongside/.test(x))).toBe(true);
  });
  it('compares grades entered so far', () => {
    const soFar = (letter: 'A' | 'B' | 'C') =>
      watchList(PLAN, { settled, marks: () => ({ grades: { MP1: letter }, final: null }) })
        .find((y) => y.grade === 9)!.earn.map((e) => [e.courseId, e.targets[0].standing]);
    expect(Object.fromEntries(soFar('B'))).toEqual({ 'alg-2-h': 'below', 'world-lit-h': 'unsure', 'bio-h': 'met' });
    expect(soFar('A').every(([, s]) => s === 'met')).toBe(true);
  });
  it('can be enough for one course and short for another', () => {
    const e = watchList(PLAN, { settled, marks: (_, id) => (id === 'alg-2-h' ? { grades: { MP1: 85 }, final: null } : null) })
      .find((y) => y.grade === 9)!.earn.find((x) => x.courseId === 'alg-2-h')!;
    expect(e.soFar).toBe(85);
    expect(e.targets.map((t) => t.standing)).toEqual(['below', 'met', 'met', 'met']);
  });
  it('has nothing for an empty plan', () => expect(watchList({ 9: [], 10: [], 11: [], 12: [] })).toEqual([]));
});

it('reads letters as ranges', () => {
  expect(standingOf('A', 95)).toBe('unsure');
  expect(standingOf('F', 70)).toBe('below');
  expect(standingOf(86.5, 87)).toBe('met');
  expect(minText(90)).toBe('90 or higher (an A)');
  expect(minText(87)).toBe('87 or higher');
});
