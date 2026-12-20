import { describe, expect, it } from 'vitest';
import {
  classOfForGrade,
  gradeChoiceFor,
  gradeForClassOf,
  gradeLabel,
  preMhsClassYears,
  schoolYearEnd,
} from './school-year';

describe('schoolYearEnd', () => {
  it('rolls over on July 1', () => {
    expect(schoolYearEnd(new Date('2026-06-30'))).toBe(2026);
    expect(schoolYearEnd(new Date('2026-07-01T12:00:00-04:00'))).toBe(2027);
    expect(schoolYearEnd(new Date('2026-12-20'))).toBe(2027);
    expect(schoolYearEnd(new Date('2027-01-01'))).toBe(2027);
  });
});

describe('rollover in New Jersey time', () => {
  it('is still the old school year at 11pm on June 30', () => {
    expect(schoolYearEnd(new Date('2026-06-30T23:00:00-04:00'))).toBe(2026);
  });
  it('is the new school year at 12:30am on July 1', () => {
    expect(schoolYearEnd(new Date('2026-07-01T00:30:00-04:00'))).toBe(2027);
  });
  it('uses NJ time in winter too (EST)', () => {
    expect(schoolYearEnd(new Date('2026-12-31T23:30:00-05:00'))).toBe(2027);
  });
});

describe('gradeForClassOf', () => {
  it('matches the brief', () => {
    expect(gradeForClassOf(2029, new Date('2026-06-30'))).toBe(9);
    // The brief wrote new Date('2026-07-01'), which is UTC midnight: 8pm on June 30 in New
    // Jersey, so still the old school year now that rollover is in NJ time. Same calendar
    // day, pinned to NJ noon.
    expect(gradeForClassOf(2029, new Date('2026-07-01T12:00:00-04:00'))).toBe(10);
    expect(gradeForClassOf(2029, new Date('2026-12-20'))).toBe(10);
    expect(gradeForClassOf(2031, new Date('2026-12-20'))).toBe('pre');
    expect(gradeForClassOf(2026, new Date('2026-12-20'))).toBe('graduated');
    expect(gradeForClassOf(2027, new Date('2027-06-30'))).toBe(12);
  });

  it('covers the edges of the 9–12 window', () => {
    const today = new Date('2026-12-20');
    expect(gradeForClassOf(2027, today)).toBe(12);
    expect(gradeForClassOf(2030, today)).toBe(9);
  });
});

describe('classOfForGrade', () => {
  it('is the inverse of gradeForClassOf for 9–12', () => {
    const today = new Date('2026-12-20');
    for (const g of [9, 10, 11, 12] as const) {
      expect(gradeForClassOf(classOfForGrade(g, today), today)).toBe(g);
    }
    expect(classOfForGrade(9, today)).toBe(2030);
    expect(classOfForGrade(12, today)).toBe(2027);
  });
});

describe('preMhsClassYears', () => {
  it('runs from current+4 to current+8, all "pre"', () => {
    const today = new Date('2026-12-20');
    expect(preMhsClassYears(today)).toEqual([2031, 2032, 2033, 2034, 2035]);
    for (const y of preMhsClassYears(today)) expect(gradeForClassOf(y, today)).toBe('pre');
  });

  it('never goes past the database limit of 2040', () => {
    expect(preMhsClassYears(new Date('2034-12-20'))).toEqual([2039, 2040]);
    expect(preMhsClassYears(new Date('2035-12-20'))).toEqual([2040]);
  });

  it('is empty from the 2036–37 school year until the cap is raised', () => {
    expect(preMhsClassYears(new Date('2036-12-20'))).toEqual([]);
  });
});

describe('gradeChoiceFor', () => {
  const today = new Date('2026-12-20');
  it('maps a class year to the form choice', () => {
    expect(gradeChoiceFor(2029, today)).toEqual({ kind: 'grade', grade: 10 });
    expect(gradeChoiceFor(2033, today)).toEqual({ kind: 'pre', classOf: 2033 });
    expect(gradeChoiceFor(2026, today)).toEqual({ kind: 'other', classOf: 2026 });
    // Further out than the select offers.
    expect(gradeChoiceFor(2040, today)).toEqual({ kind: 'other', classOf: 2040 });
  });
});

describe('gradeLabel', () => {
  const today = new Date('2026-12-20');
  it('uses the card copy', () => {
    expect(gradeLabel(2029, today)).toBe('Grade 10 · Class of 2029');
    expect(gradeLabel(2031, today)).toBe('Not yet at MHS · Class of 2031');
    expect(gradeLabel(2026, today)).toBe('Graduated · Class of 2026');
  });
});
