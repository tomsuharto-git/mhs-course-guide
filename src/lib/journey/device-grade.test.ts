import { beforeEach, describe, expect, it, vi } from 'vitest';
import { yearState } from './year-state';
import { loadClassOf } from './device-grade';

let value: string | null;
beforeEach(() => vi.stubGlobal('localStorage', { getItem: () => value }));

describe('the grade saved on this device', () => {
  it('moves up on July 1, and asks again after graduation', () => {
    value = '2029';
    const june = new Date('2027-06-15T12:00:00Z');
    const july = new Date('2027-07-15T12:00:00Z');
    expect(loadClassOf(june)).toBe(2029);
    expect([yearState(10, 2029, june), yearState(10, 2029, july)]).toEqual(['in-progress', 'completed']);
    expect(loadClassOf(new Date('2029-09-01T12:00:00Z'))).toBeNull();
  });
  it('reads skipped, and ignores junk', () => {
    value = 'skipped';
    expect(loadClassOf()).toBe('skipped');
    for (value of [null, '', 'abc', '0']) expect(loadClassOf()).toBeNull();
  });
});
