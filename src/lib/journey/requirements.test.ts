import { describe, expect, it } from 'vitest';
import { allCourses, getCourseById, isCatalogCourse } from '@/data/courses';
import { graduationRequirements } from '@/data/graduation-requirements';
import { CATALOG_LOOKUP } from './course-lookup';
import { calculateProgress } from './credit-calculator';
import { creditLoad } from './credit-load';
import { entryRules } from './entry-rules';
import { decodeShareHash, encodeShareHash } from './share-link';
import type { CoursePlan } from './plan-state';

const pe = (plan: CoursePlan) =>
  calculateProgress(plan, CATALOG_LOOKUP, graduationRequirements).find((p) => p.area === 'Health & Physical Education')!;

const health = { 9: ['health-9'], 10: ['drivers-ed-10'], 11: ['health-11'], 12: ['health-12'] };
const full = Object.fromEntries(Object.entries(health).map(([g, ids]) => [g, [...ids, `pe-year-${g}`]]));

describe('Health & PE: 3.75 credits every year', () => {
  it('health alone is not enough', () => {
    expect(pe(health)).toMatchObject({ earned: 5, required: 15, met: false });
  });
  it('health plus a year of PE, each year, meets it', () => {
    expect(pe(full)).toMatchObject({ earned: 15, required: 15, met: true });
  });
  it("extra credits in one year don't cover a year without any", () => {
    expect(pe({ ...full, 9: [], 10: [...full[10], 'pe-yoga', 'pe-archery', 'intro-dance'] })).toMatchObject({ earned: 11.25, met: false });
  });
  it('dance counts as PE', () => {
    expect(pe({ ...full, 9: ['health-9', 'intro-dance'] }).met).toBe(true);
  });
  it('the PE years stay out of the catalog but survive a share link', () => {
    expect(getCourseById('pe-year-9')).toBeTruthy();
    expect(isCatalogCourse('pe-year-9')).toBe(false);
    expect(allCourses.some((c) => c.id.startsWith('pe-year'))).toBe(false);
    expect(decodeShareHash(encodeShareHash(full))!.plan).toEqual(full);
  });
});

describe('credit load', () => {
  it.each([[9, 34, 'low'], [9, 35, 'ok'], [12, 30, 'ok'], [9, 40, 'ok'], [9, 41, 'heavy'], [9, 45, 'heavy'], [9, 46, 'overloaded']])(
    'grade %i with %f credits is %s',
    (grade, credits, load) => expect(creditLoad(grade as number, credits as number)).toBe(load),
  );
});

describe('entry rules', () => {
  const plan = { 9: ['health-9', 'world-lit-h'], 10: [], 11: ['alg-2'], 12: ['ap-chem'] };
  it('says which earlier course is missing and repeats the rule', () => {
    const r = entryRules(plan).find((x) => x.courseId === 'ap-chem')!;
    expect(r.problem).toBe('AP Chemistry comes after Chemistry H, and Algebra II Honors or Algebra II/Trigonometry Honors.');
    expect(r.rule).toMatch(/Algebra II Honors with B or better/);
  });
  it("leaves out courses everyone takes, and skipped years", () => {
    expect(entryRules(plan).map((r) => r.courseId)).not.toContain('health-9');
    expect(entryRules(plan, CATALOG_LOOKUP, () => true)).toEqual([]);
  });
});
