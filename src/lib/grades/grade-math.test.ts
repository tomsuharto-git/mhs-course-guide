import { describe, expect, it } from 'vitest';
import {
  GPA_HOW,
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

describe('letterFor at each cutoff', () => {
  it('exactly on a cutoff is that letter; just below is the next one down', () => {
    expect(letterFor(90)).toBe('A');
    expect(letterFor(89.99)).toBe('B');
    expect(letterFor(80)).toBe('B');
    expect(letterFor(79.99)).toBe('C');
    expect(letterFor(70)).toBe('C');
    expect(letterFor(69.99)).toBe('D');
    expect(letterFor(60)).toBe('D');
    expect(letterFor(59.99)).toBe('F');
    expect(letterFor(0)).toBe('F');
  });
});

describe('roundHalfUp with numbers JavaScript writes in exponent form', () => {
  it('still rounds', () => {
    expect(roundHalfUp(1e-7, 2)).toBe(0);
    expect(roundHalfUp(1e21)).toBe(1e21);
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
  it('rounds each period before averaging: 89.5 and 89.4 become 90 and 89, then 89.5 rounds up to 90', () => {
    expect(
      finalGrade({ grades: { MP1: 89.5, MP2: 89.4 }, term: 'full-year', quarterPeriod: null, finalOverride: null }),
    ).toEqual({ percent: 90, letter: 'A', fromGenesis: false });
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
  it('a D is worth 2 in AP and High Honors, 1.5 in Honors, 1 in Academic and Resource', () => {
    expect(qualityPoints('D', gpaLevel('ap', null))).toBe(2);
    expect(qualityPoints('D', gpaLevel('high-honors', null))).toBe(2);
    expect(qualityPoints('D', gpaLevel('honors', null))).toBe(1.5);
    expect(qualityPoints('D', gpaLevel('academic', null))).toBe(1);
    expect(qualityPoints('D', gpaLevel('resource', null))).toBe(1);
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

describe('GPA_HOW', () => {
  it('says how the GPA is worked out, from the same cutoffs and weights the maths uses', () => {
    expect(GPA_HOW).toBe(
      "Each course's final grade is the average of its marking-period grades, each rounded to a whole number first. " +
        'A is 90 and up; the B (80), C (70) and D (60) cutoffs are our assumption. ' +
        'Each course counts by its credits and its level: an A is worth 5 in AP and High Honors, 4.5 in Honors and 4 in Academic. ' +
        'Resource courses are counted as Academic, also an assumption. ' +
        'Courses switched off under Counts toward GPA are left out. ' +
        'A final grade typed from Genesis replaces the calculated one.',
    );
  });
});
