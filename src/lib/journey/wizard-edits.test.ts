import { describe, expect, it } from 'vitest';
import {
  departmentClearChanges, financeAutofillGrade, gradeChoiceChanges, healthAutofillAdds, pathwayChanges,
} from './wizard-edits';
import { HEALTH_AUTO_COURSES } from '@/data/wizard/health-auto';
import { batchApply, type KeepEntry } from './plan-edits';
import type { CoursePlan } from './plan-state';

const plan = (): CoursePlan => ({ 9: ['geom-h', 'world-lit-h'], 10: ['alg-2-h'], 11: ['precalc-h'], 12: [] });
const confirmed = (...entries: Array<[number, string]>): KeepEntry =>
  (grade, key) => entries.some(([g, k]) => g === grade && k === key);

describe('pathwayChanges', () => {
  const academic = { 9: 'geom', 10: 'alg-2', 11: 'precalc', 12: 'prob-stats' };

  it('without Confirmed courses, swaps every grade', () => {
    const { removes, adds } = pathwayChanges(plan(), 'math', academic);
    expect(removes).toEqual([
      { grade: 9, courseId: 'geom-h' }, { grade: 10, courseId: 'alg-2-h' }, { grade: 11, courseId: 'precalc-h' },
    ]);
    expect(adds.map((a) => a.grade)).toEqual([9, 10, 11, 12]);
  });

  it('a Confirmed course in grade 10 stays, and that grade gets no pathway course', () => {
    const keep = confirmed([10, 'alg-2-h']);
    const { removes, adds } = pathwayChanges(plan(), 'math', academic, keep);
    expect(removes).not.toContainEqual({ grade: 10, courseId: 'alg-2-h' });
    expect(adds).toEqual([
      { grade: 9, courseId: 'geom' }, { grade: 11, courseId: 'precalc' }, { grade: 12, courseId: 'prob-stats' },
    ]);
    const next = batchApply(plan(), removes, adds, keep);
    expect(next[10]).toEqual(['alg-2-h']);
    expect(next[9]).toEqual(['world-lit-h', 'geom']);
  });

  it("leaves other departments' courses alone, Confirmed or not", () => {
    const { removes } = pathwayChanges(plan(), 'math', academic, confirmed([9, 'world-lit-h']));
    expect(removes).not.toContainEqual({ grade: 9, courseId: 'world-lit-h' });
  });
});

describe('gradeChoiceChanges', () => {
  it('swaps the grade when nothing there is Confirmed', () => {
    expect(gradeChoiceChanges(plan(), 10, 'math', 'alg-2-trig-h')).toEqual({
      removes: [{ grade: 10, courseId: 'alg-2-h' }],
      adds: [{ grade: 10, courseId: 'alg-2-trig-h' }],
    });
  });

  it('changes nothing when that grade holds a Confirmed course', () => {
    expect(gradeChoiceChanges(plan(), 10, 'math', 'alg-2-trig-h', confirmed([10, 'alg-2-h']))).toBeNull();
  });
});

describe('departmentClearChanges', () => {
  it('spares Confirmed courses', () => {
    expect(departmentClearChanges(plan(), 'math', confirmed([11, 'precalc-h']))).toEqual([
      { grade: 9, courseId: 'geom-h' }, { grade: 10, courseId: 'alg-2-h' },
    ]);
  });
});

describe('autofill grades', () => {
  const openFrom = (first: number) => (g: number) => g >= first;

  it('Finance: the first open grade; null when none is open', () => {
    const p: CoursePlan = { 9: [], 10: [], 11: [], 12: [] };
    expect(financeAutofillGrade(p, [9, 10, 11, 12])).toBe(9);
    expect(financeAutofillGrade(p, [9, 10, 11, 12], openFrom(11))).toBe(11);
    expect(financeAutofillGrade(p, [9, 10, 11, 12], () => false)).toBeNull();
  });

  it('Health & PE: open grades lacking their course only', () => {
    const p: CoursePlan = { 9: [], 10: ['drivers-ed-10'], 11: [], 12: [] };
    expect(healthAutofillAdds(p, HEALTH_AUTO_COURSES, openFrom(10))).toEqual([
      { grade: 11, courseId: 'health-11' }, { grade: 12, courseId: 'health-12' },
    ]);
  });
});
