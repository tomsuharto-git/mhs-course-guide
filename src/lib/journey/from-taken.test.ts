import { describe, expect, it } from 'vitest';
import { getCourseById } from '@/data/courses';
import { continuePathway, fittingPathways } from './from-taken';
import { pathwaysFor } from './restore-wizard';
import { canFollow } from './still-possible';

const DEPARTMENTS = ['english', 'math', 'science', 'social-studies', 'world-languages'];

describe('pathways that continue from what was taken', () => {
  it('Geometry Honors then Algebra II Honors: the one pathway through both', () => {
    const fits = fittingPathways('math', { 9: ['geom-h'], 10: ['alg-2-h'] });
    expect(fits.map((f) => [f.pathway.courses[11], f.pathway.courses[12]])).toEqual([['precalc-h', 'calc-h']]);
  });
  it('Academic Spanish I is never followed by an Honors course', () => {
    for (const { pathway } of fittingPathways('world-languages', { 9: ['spanish-1'] })) {
      expect(getCourseById(pathway.courses[10])!.level).toBe('academic');
    }
  });
  it('never repeats a course, and has nothing for a filled-in subject', () => {
    expect(fittingPathways('math', { 9: ['geom-h'], 10: ['alg-2-h'], 11: ['precalc-h'], 12: ['calc-h'] })).toEqual([]);
  });
  it('every pathway follows on from its own first year', () => {
    const broken = DEPARTMENTS.flatMap((d) => pathwaysFor(d))
      .filter(({ pathway }) => pathway.courses[9] && Object.keys(pathway.courses).length > 1)
      .filter(({ pathway }) => !continuePathway(pathway, { 9: [pathway.courses[9]] }))
      .map(({ pathway }) => pathway.id);
    expect(broken).toEqual([]);
  });
  it('the next-course lists follow the Program of Studies', () => {
    const next = (id: string, ...taken: string[]) => canFollow(getCourseById(id)!, new Set(taken));
    expect(next('alg-2', 'alg-1-h', 'geom-h')).toBe(true);
    expect(next('forensic-sci', 'bio-h', 'geosci')).toBe(false);
    expect(next('alg-2-h', 'alg-1', 'geom')).toBe(false);
    expect(next('alg-2-h', 'geom')).toBe(true);
    // Math may not be planned yet, so it doesn't hide a science course.
    expect(next('ap-chem', 'bio-h', 'chem-h')).toBe(true);
  });
});
