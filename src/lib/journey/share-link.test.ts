import { describe, expect, it } from 'vitest';
import {
  allAmbiguousResolved,
  ambiguousKey,
  canSaveShared,
  decodeShareHash,
  encodeShareHash,
  isPlanEmpty,
  isShareHash,
  joinWithOr,
  unavailableChoices,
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

  it('counts a repeated unknown course once per grade in every format', () => {
    expect(decodeShareHash('#s=retired-id,retired-id|||')!.unknownCount).toBe(1);
    expect(decodeShareHash('#p=9999,9999|||')!.unknownCount).toBe(1);
    const legacy = '#plan=' + btoa(JSON.stringify({ 9: ['retired-id', 'retired-id'], 10: [], 11: [], 12: [] }));
    expect(decodeShareHash(legacy)!.unknownCount).toBe(1);
    // different grades still count separately
    expect(decodeShareHash('#s=retired-id|retired-id||')!.unknownCount).toBe(2);
  });

  it('reads legacy #p= codes', () => {
    expect(decodeShareHash('#p=1001H|||')!.plan[9]).toEqual(['world-lit-h']);
  });

  it('never guesses a repeated code', () => {
    const s = decodeShareHash('#p=1001H|1108||')!;
    expect(s.plan[10]).toEqual([]);
    expect(s.ambiguous).toEqual([
      { grade: 10, code: '1108', n: 0, candidates: ['philosophy-comp', 'journalism-1'] },
    ]);
    expect(resolveAmbiguous(s, { '10:1108:0': 'journalism-1' })[10]).toEqual(['journalism-1']);
  });

  it('dedupes repeated ids per grade in every format', () => {
    expect(decodeShareHash('#s=geom-h,geom-h|||')!.plan[9]).toEqual(['geom-h']);
    expect(decodeShareHash('#p=1001H,1001H|||')!.plan[9]).toEqual(['world-lit-h']);
    const legacy = '#plan=' + btoa(JSON.stringify({ 9: ['geom-h', 'geom-h'], 10: [], 11: [], 12: [] }));
    expect(decodeShareHash(legacy)!.plan[9]).toEqual(['geom-h']);
  });

  it('keeps each occurrence of an ambiguous code as its own picker', () => {
    // A junior taking both Philosophy & Composition and Journalism I (both code 1108)
    const s = decodeShareHash('#p=||1108,1108|')!;
    expect(s.ambiguous.map(ambiguousKey)).toEqual(['11:1108:0', '11:1108:1']);
    const choices = { '11:1108:0': 'philosophy-comp', '11:1108:1': 'journalism-1' };
    expect(allAmbiguousResolved(s, choices)).toBe(true);
    expect(resolveAmbiguous(s, choices)[11]).toEqual(['philosophy-comp', 'journalism-1']);
  });

  it('caps pickers for one code at the number of courses that share it', () => {
    expect(decodeShareHash('#p=||1108,1108,1108|')!.ambiguous).toHaveLength(2);
  });

  it('never puts one course twice in a grade through sibling pickers', () => {
    const s = decodeShareHash('#p=||1108,1108|')!;
    const same = { '11:1108:0': 'journalism-1', '11:1108:1': 'journalism-1' };
    expect(allAmbiguousResolved(s, same)).toBe(false);
    expect(resolveAmbiguous(s, same)[11]).toEqual(['journalism-1']);
    expect([...unavailableChoices(s, { '11:1108:0': 'journalism-1' }, s.ambiguous[1])]).toEqual([
      'journalism-1',
    ]);
    expect(unavailableChoices(s, { '11:1108:0': 'journalism-1' }, s.ambiguous[0]).size).toBe(0);
  });

  it('opens links whose separators were percent-encoded', () => {
    const s = decodeShareHash('#s=geom-h%7Ceng-10-h%7C%7C')!;
    expect(s.plan[9]).toEqual(['geom-h']);
    expect(s.plan[10]).toEqual(['eng-10-h']);
  });

  it('falls back to the raw body on malformed percent-encoding', () => {
    expect(decodeShareHash('#s=geom-h|%E0%A4%A||')!.plan[9]).toEqual(['geom-h']);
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

  it('recognises share-link hashes, valid or not', () => {
    for (const h of ['#s=a|b', '#p=a|b', '#plan=!!!', '#s=geom-h|||']) expect(isShareHash(h)).toBe(true);
    for (const h of ['', '#', '#section', '#other=1', '#planner']) expect(isShareHash(h)).toBe(false);
  });
});

describe('shared-plan save gating', () => {
  const s = decodeShareHash('#p=1001H|1108||')!;

  it('blocks save until every ambiguous course is picked', () => {
    expect(allAmbiguousResolved(s, {})).toBe(false);
    expect(allAmbiguousResolved(s, { '10:1108:0': 'not-a-candidate' })).toBe(false);
    expect(allAmbiguousResolved(s, { '10:1108:0': 'journalism-1' })).toBe(true);
  });

  it('counts "leave it out" as resolved and omits the course', () => {
    const choices = { '10:1108:0': LEAVE_OUT };
    expect(allAmbiguousResolved(s, choices)).toBe(true);
    expect(resolveAmbiguous(s, choices)[10]).toEqual([]);
  });

  it('allows save straight away when nothing is ambiguous', () => {
    expect(allAmbiguousResolved(decodeShareHash('#s=geom-h|||')!, {})).toBe(true);
  });

  it('blocks save when the resolved plan is empty', () => {
    const onlyUnknown = decodeShareHash('#s=nope-1|||')!;
    expect(canSaveShared(onlyUnknown, {})).toBe(false);
    const leftOut = decodeShareHash('#p=|1108||')!;
    expect(canSaveShared(leftOut, { '10:1108:0': LEAVE_OUT })).toBe(false);
    expect(canSaveShared(decodeShareHash('#s=geom-h|||')!, {})).toBe(true);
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
