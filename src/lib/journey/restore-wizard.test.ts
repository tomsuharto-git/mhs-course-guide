import { describe, expect, it } from 'vitest';
import { WIZARD_STEPS } from '@/data/wizard/steps';
import { PATHWAY_MAP } from '@/data/wizard/pathways';
import { mathEntryPoints } from '@/data/wizard/math-pathways';
import { languageEntryPoints } from '@/data/wizard/language-pathways';
import { INITIAL_WIZARD_STATE, type PathwayOption } from '@/data/wizard/types';
import type { CoursePlan } from './plan-state';
import { restoreWizard } from './restore-wizard';

const planOf = (p: PathwayOption): CoursePlan =>
  Object.fromEntries([9, 10, 11, 12].map((g) => [g, p.courses[g] ? [p.courses[g]] : []]));

describe('restoreWizard', () => {
  it('an empty plan starts at step 1', () => {
    expect(restoreWizard({ 9: [], 10: [], 11: [], 12: [] })).toEqual(INITIAL_WIZARD_STATE);
  });

  it('finds every pathway again from its own courses, and opens on Review', () => {
    for (const step of WIZARD_STEPS.filter((s) => s.type === 'pathway-select')) {
      for (const p of PATHWAY_MAP[step.id]) {
        const w = restoreWizard(planOf(p));
        expect(w.selections[step.department as 'english']).toBe(p.id);
        expect(w.currentStep).toBe(WIZARD_STEPS.length - 1);
      }
    }
    for (const [department, entries] of [['math', mathEntryPoints], ['world-languages', languageEntryPoints]] as const) {
      for (const p of (entries as { pathways: PathwayOption[] }[]).flatMap((e) => e.pathways)) {
        expect(restoreWizard(planOf(p)).selections[department]).toBe(p.id);
      }
    }
  });

  it('remembers a swapped year, and the math starting point', () => {
    const w = restoreWizard({ 9: ['alg-1'], 10: ['geom'], 11: ['alg-2'], 12: ['prob-stats'] });
    expect(w.selections).toEqual({ math: 'math-alg1-academic', mathEntry: 'need-algebra' });
    expect(w.gradeChoices['math-12']).toBe('prob-stats');
  });

  it('claims no pathway for a department changed by hand', () => {
    expect(restoreWizard({ 9: ['alg-1'], 10: [], 11: [], 12: [] }).selections).toEqual({});
    expect(restoreWizard({ 9: ['alg-1', 'geom'], 10: ['geom'], 11: ['alg-2'], 12: ['precalc'] }).selections).toEqual({});
  });
});
