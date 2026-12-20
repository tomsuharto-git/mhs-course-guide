import { describe, expect, it } from 'vitest';
import {
  allAmbiguousResolved,
  decodeShareHash,
  encodeShareHash,
  isPlanEmpty,
  joinWithOr,
  LEAVE_OUT,
  resolveAmbiguous,
} from './share-link';

const plan = { 9: ['world-lit-h', 'geom-h'], 10: ['eng-10-h'], 11: [], 12: ['ap-eng-lit'] };

describe('share-link codec', () => {
  it('round-trips catalog ids', () => {
    expect(encodeShareHash(plan)).toBe('#s=world-lit-h,geom-h|eng-10-h||ap-eng-lit');
    expect(decodeShareHash('#s=world-lit-h,geom-h|eng-10-h||ap-eng-lit')).toEqual({
      plan,
      ambiguous: [],
      unknownCount: 0,
    });
  });

  it('drops unknown ids and counts them', () => {
    expect(decodeShareHash('#s=world-lit-h,not-a-course|||')!.unknownCount).toBe(1);
  });

  it('reads legacy #p= codes', () => {
    expect(decodeShareHash('#p=1001H|||')!.plan[9]).toEqual(['world-lit-h']);
  });

  it('never guesses a repeated code', () => {
    const s = decodeShareHash('#p=1001H|1108||')!;
    expect(s.plan[10]).toEqual([]);
    expect(s.ambiguous).toEqual([
      { grade: 10, code: '1108', candidates: ['philosophy-comp', 'journalism-1'] },
    ]);
    expect(resolveAmbiguous(s, { '10:1108': 'journalism-1' })[10]).toEqual(['journalism-1']);
  });

  it('reads legacy #plan= base64', () => {
    const b64 = btoa(JSON.stringify(plan));
    expect(decodeShareHash('#plan=' + b64)!.plan).toEqual(plan);
  });

  it.each(['', '#', '#s=', '#s=a|b', '#p=a|b', '#plan=!!!', '#other=1'])(
    'rejects malformed %s',
    (h) => {
      expect(decodeShareHash(h)).toBeNull();
    },
  );
});

describe('shared-plan save gating', () => {
  const s = decodeShareHash('#p=1001H|1108||')!;

  it('blocks save until every ambiguous course is picked', () => {
    expect(allAmbiguousResolved(s, {})).toBe(false);
    expect(allAmbiguousResolved(s, { '10:1108': 'not-a-candidate' })).toBe(false);
    expect(allAmbiguousResolved(s, { '10:1108': 'journalism-1' })).toBe(true);
  });

  it('counts "leave it out" as resolved and omits the course', () => {
    const choices = { '10:1108': LEAVE_OUT };
    expect(allAmbiguousResolved(s, choices)).toBe(true);
    expect(resolveAmbiguous(s, choices)[10]).toEqual([]);
  });

  it('allows save straight away when nothing is ambiguous', () => {
    expect(allAmbiguousResolved(decodeShareHash('#s=geom-h|||')!, {})).toBe(true);
  });

  it('joins names with "or"', () => {
    expect(joinWithOr(['A', 'B'])).toBe('A or B');
    expect(joinWithOr(['A', 'B', 'C'])).toBe('A, B or C');
  });

  it('detects an empty plan', () => {
    expect(isPlanEmpty({ 9: [], 10: [], 11: [], 12: [] })).toBe(true);
    expect(isPlanEmpty({ 9: ['geom-h'], 10: [], 11: [], 12: [] })).toBe(false);
  });
});
