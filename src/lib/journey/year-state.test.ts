import { describe, expect, it } from 'vitest';
import { yearState } from './year-state';

const states = (classOf: number, today: Date) => [9, 10, 11, 12].map((g) => yearState(g, classOf, today));

describe('yearState', () => {
  it('class of 2029 on June 30, 2027 (NJ): a sophomore', () => {
    expect(states(2029, new Date('2027-06-30T23:30:00-04:00'))).toEqual([
      'completed', 'in-progress', 'planning', 'planning',
    ]);
  });

  it('class of 2029 on July 1, 2027 (NJ): a junior', () => {
    expect(states(2029, new Date('2027-07-01T00:30:00-04:00'))).toEqual([
      'completed', 'completed', 'in-progress', 'planning',
    ]);
  });

  it('rolls over at midnight New Jersey time, not UTC', () => {
    // 02:00 UTC on July 1 is still June 30 in New Jersey
    expect(yearState(10, 2029, new Date('2027-07-01T02:00:00Z'))).toBe('in-progress');
  });

  it('a child not yet at MHS has four planning years', () => {
    expect(states(2032, new Date('2027-07-01T12:00:00-04:00'))).toEqual([
      'planning', 'planning', 'planning', 'planning',
    ]);
  });

  it('a graduated child has four completed years', () => {
    expect(states(2027, new Date('2027-07-01T12:00:00-04:00'))).toEqual([
      'completed', 'completed', 'completed', 'completed',
    ]);
  });
});
