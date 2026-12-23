import { describe, expect, it } from 'vitest';
import { openPeriod } from '@/data/marking-periods';
import { compareMarks } from './compare-marks';
import { parseGenesis } from './report-card';
import { gradebookPages } from './sample-gradebook';

describe('parseGenesis on a printed Grade Summary', () => {
  const pages = gradebookPages([
    ['FY', 'GEOMETRY H', { MP1: '97.70 (A)', MP2: '94.10 (A)' }],
    ['S1', 'POETRY WORKSHOP', { MP1: '100.00 (A)', MP2: 'B' }],
    ['S2', 'FILM MAKING', {}],
    ['Q2', 'HEALTH 10', { MP2: '96.70 (A)' }],
    ['FY', ['THE HOLOCAUST, GENOCIDE, AND', 'MODERN HUMANITY'], { MP1: '81.00 (B)' }],
    ['FY', 'CHEMISTRY', { MP1: '79.50 (C)' }],
  ]);
  it('reads every course with its term and percentages, past the menu, and never the running final', () => {
    expect(parseGenesis(pages)).toEqual({
      kind: 'gradebook',
      courses: [
        { name: 'GEOMETRY H', term: 'FY', grades: { MP1: 97.7, MP2: 94.1 }, final: null },
        { name: 'POETRY WORKSHOP', term: 'S1', grades: { MP1: 100, MP2: 'B' }, final: null },
        { name: 'FILM MAKING', term: 'S2', grades: {}, final: null },
        { name: 'HEALTH 10', term: 'Q2', grades: { MP2: 96.7 }, final: null },
        { name: 'THE HOLOCAUST, GENOCIDE, AND MODERN HUMANITY', term: 'FY', grades: { MP1: 81 }, final: null },
        { name: 'CHEMISTRY', term: 'FY', grades: { MP1: 79.5 }, final: null },
      ],
    });
  });
  it('returns nothing personal, whatever order the text comes in', () => {
    const parsed = parseGenesis([...pages].reverse());
    expect(parsed).toEqual(parseGenesis(pages));
    expect(JSON.stringify(parsed)).not.toMatch(/Sam|Teacher|Pat/);
  });
});

it('a percentage replaces the letter it agrees with, and a changed number', () => {
  const file = { grades: { MP1: 97.7, MP2: 88, MP3: 90 }, final: null };
  expect(compareMarks(file, { grades: { MP1: 'A', MP2: 85, MP3: 90 }, final: null }, true)).toEqual({
    missing: { grades: { MP1: 97.7 }, final: null },
    different: { grades: { MP2: 88 }, final: null },
    mine: { grades: { MP2: 85 }, final: null },
  });
});

it('knows the open marking period, and says nothing without the year', () => {
  expect(openPeriod(2027, new Date('2026-12-23T17:00:00Z'))).toEqual({ period: 'MP2', ends: 'February 1' });
  expect(openPeriod(2027, new Date('2027-02-02T17:00:00Z'))?.period).toBe('MP3');
  expect(openPeriod(2027, new Date('2027-06-25T17:00:00Z'))).toBeNull();
  expect(openPeriod(2030, new Date('2029-12-01T17:00:00Z'))).toBeNull();
});
