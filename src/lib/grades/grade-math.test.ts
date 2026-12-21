import { describe, expect, it } from 'vitest';
import {
  GPA_NOTE,
  PERIODS,
  finalGrade,
  formatGpa,
  gpaLevel,
  gpaOf,
  gpaSummary,
  letterFor,
  parsePercent,
  periodsForTerm,
  qualityPoints,
  roundHalfUp,
  type GpaCourse,
} from './grade-math';

function course(over: Partial<GpaCourse> = {}): GpaCourse {
  return {
    grade: 9,
    credits: 5,
    level: 'academic',
    levelOverride: null,
    final: { letter: 'A' },
    countsInGpa: true,
    finished: true,
    ...over,
  };
}

describe('roundHalfUp', () => {
  it('rounds halves up', () => {
    expect(roundHalfUp(87.5)).toBe(88);
    expect(roundHalfUp(92.5)).toBe(93);
    expect(roundHalfUp(89.5)).toBe(90);
    expect(roundHalfUp(84.49)).toBe(84);
    expect(roundHalfUp(3.875, 2)).toBe(3.88);
    expect(roundHalfUp(1.005, 2)).toBe(1.01);
  });
});

describe('letterFor', () => {
  it('maps percent to letter', () => {
    expect(letterFor(90.2)).toBe('A');
    expect(letterFor(89.99)).toBe('B');
    expect(letterFor(59.99)).toBe('F');
    expect(letterFor(100)).toBe('A');
  });
});

describe('periodsForTerm', () => {
  it('returns allowed periods', () => {
    expect(PERIODS).toEqual(['MP1', 'MP2', 'MP3', 'MP4']);
    expect(periodsForTerm('full-year', null)).toEqual(['MP1', 'MP2', 'MP3', 'MP4']);
    expect(periodsForTerm('s1', null)).toEqual(['MP1', 'MP2']);
    expect(periodsForTerm('s2', null)).toEqual(['MP3', 'MP4']);
    expect(periodsForTerm('quarter', 'MP3')).toEqual(['MP3']);
    expect(periodsForTerm('quarter', null)).toEqual([]);
  });
});

describe('parsePercent', () => {
  it('parses valid input', () => {
    expect(parsePercent('')).toEqual({ ok: true, value: null });
    expect(parsePercent('  ')).toEqual({ ok: true, value: null });
    expect(parsePercent(' 91.5 ')).toEqual({ ok: true, value: 91.5 });
    expect(parsePercent('0')).toEqual({ ok: true, value: 0 });
    expect(parsePercent('100')).toEqual({ ok: true, value: 100 });
    expect(parsePercent('97.10')).toEqual({ ok: true, value: 97.1 });
  });
  it('rejects invalid input', () => {
    for (const bad of ['90.', 'abc', '100.5', '-1', '90.123']) {
      expect(parsePercent(bad)).toEqual({ ok: false });
    }
  });
});

describe('finalGrade', () => {
  it('Art I H: average of MP grades (the other screenshot courses were not recorded in numbers)', () => {
    expect(
      finalGrade({ grades: { MP1: 97.1, MP2: 87.5 }, term: 'full-year', quarterPeriod: null, finalOverride: null }),
    ).toEqual({ percent: 93, letter: 'A', fromGenesis: false });
  });
  it('filters by term', () => {
    expect(
      finalGrade({ grades: { MP1: 80, MP3: 100 }, term: 's1', quarterPeriod: null, finalOverride: null })?.percent,
    ).toBe(80);
    expect(finalGrade({ grades: { MP2: 77 }, term: 'quarter', quarterPeriod: null, finalOverride: null })).toBeNull();
    expect(finalGrade({ grades: { MP2: 77 }, term: 'quarter', quarterPeriod: 'MP2', finalOverride: null })?.percent).toBe(77);
  });
  it('returns null with no allowed grades', () => {
    expect(finalGrade({ grades: {}, term: 'full-year', quarterPeriod: null, finalOverride: null })).toBeNull();
  });
  it('override wins', () => {
    expect(finalGrade({ grades: {}, term: 'full-year', quarterPeriod: null, finalOverride: 91 })).toEqual({
      percent: 91,
      letter: 'A',
      fromGenesis: true,
    });
  });
});

describe('gpaLevel and qualityPoints', () => {
  it('maps levels', () => {
    expect(gpaLevel('ap', null)).toBe('hh');
    expect(gpaLevel('high-honors', null)).toBe('hh');
    expect(gpaLevel('honors', null)).toBe('h');
    expect(gpaLevel('academic', null)).toBe('a');
    expect(gpaLevel('resource', null)).toBe('a');
    expect(gpaLevel('academic', 'honors')).toBe('h');
  });
  it('reads the GPA table', () => {
    expect(qualityPoints('A', 'hh')).toBe(5);
    expect(qualityPoints('B', 'h')).toBe(3.5);
    expect(qualityPoints('F', 'a')).toBe(0);
  });
});

describe('gpaOf', () => {
  it('weights by credits', () => {
    expect(gpaOf([course({ level: 'honors' }), course({ final: { letter: 'B' } })])).toEqual({ gpa: 3.75, credits: 10 });
    expect(gpaOf([course({ level: 'ap' }), course({ credits: 2.5, final: { letter: 'C' } })])?.gpa).toBe(4);
    expect(gpaOf([course({ level: 'resource' })])?.gpa).toBe(4);
  });
  it('ignores excluded courses and returns null when none count', () => {
    expect(gpaOf([course({ countsInGpa: false }), course({ final: { letter: 'B' } })])?.gpa).toBe(3);
    expect(gpaOf([course({ countsInGpa: false }), course({ final: null }), course({ credits: 0 })])).toBeNull();
  });
  it('uses levelOverride', () => {
    expect(gpaOf([course({ levelOverride: 'honors' })])?.gpa).toBe(4.5);
  });
});

describe('gpaSummary', () => {
  it('splits by grade and by finished', () => {
    const s = gpaSummary([
      course({ grade: 9 }),
      course({ grade: 10, final: { letter: 'B' }, finished: false }),
    ]);
    expect(s.projected.byGrade[9]?.gpa).toBe(4);
    expect(s.projected.byGrade[10]?.gpa).toBe(3);
    expect(s.projected.byGrade[11]).toBeNull();
    expect(s.projected.cumulative?.gpa).toBe(3.5);
    expect(s.finished.byGrade[10]).toBeNull();
    expect(s.finished.cumulative?.gpa).toBe(4);
  });
});

describe('formatGpa', () => {
  it('formats', () => {
    expect(formatGpa(null)).toBe('No grades yet');
    expect(formatGpa({ gpa: 3.875 })).toBe('3.88');
    expect(GPA_NOTE).toMatch(/^Estimate\./);
  });
});
