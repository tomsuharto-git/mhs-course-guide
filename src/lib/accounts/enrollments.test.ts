import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));

import { calculateProgress } from '@/lib/journey/credit-calculator';
import { graduationRequirements } from '@/data/graduation-requirements';
import {
  catalogEntryMeta,
  classifySaveError,
  GRADED_REFUSAL,
  isGradedRefusal,
  diffChildPlan,
  SAVE_MESSAGES,
  keyFor,
  lookupFor,
  termForDuration,
  toChildPlanState,
  type ChildPlanState,
  type Enrollment,
} from './enrollments';

const CHILD = 'child-1';

function row(over: Partial<Enrollment>): Enrollment {
  return {
    id: 'id',
    child_id: CHILD,
    grade_level: 9,
    position: 0,
    course_id: null,
    name: 'Course',
    credits: 5,
    level: 'academic',
    department: 'custom',
    fulfills: [],
    term: 'full-year',
    confirmed: false,
    level_override: null,
    updated_by: 'u',
    created_at: '2026-12-20T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
    counts_in_gpa: true,
    final_letter: null,
    final_override: null,
    finished: false,
    quarter_period: null,
    genesis_name: null,
    genesis_code: null,
    ...over,
  };
}

const base = toChildPlanState([
  row({ id: 'a', course_id: 'geom-h', name: 'Geometry Honors', level: 'honors', position: 0 }),
  row({ id: 'b', course_id: 'eng-9', name: 'English I', position: 1 }),
  row({ id: 'c', course_id: null, name: 'Robotics Club', credits: 2.5, grade_level: 10, position: 0 }),
]);

function clone(s: ChildPlanState): ChildPlanState {
  return structuredClone(s);
}

describe('keyFor', () => {
  it('uses the catalog id, or custom:<id> for an unlisted course', () => {
    expect(keyFor(row({ id: 'x', course_id: 'geom-h' }))).toBe('geom-h');
    expect(keyFor(row({ id: 'x', course_id: null }))).toBe('custom:x');
  });
});

describe('toChildPlanState', () => {
  it('orders each grade by position, not by row order', () => {
    const s = toChildPlanState([
      row({ id: 'p2', course_id: 'c2', position: 2 }),
      row({ id: 'p0', course_id: 'c0', position: 0 }),
      row({ id: 'p1', course_id: 'c1', position: 1 }),
      row({ id: 't0', course_id: 't', grade_level: 12, position: 0 }),
    ]);
    expect(s.plan).toEqual({ 9: ['c0', 'c1', 'c2'], 10: [], 11: [], 12: ['t'] });
  });

  it('keys meta by grade and plan key, with credits as a number', () => {
    const s = toChildPlanState([row({ id: 'c', course_id: null, credits: '2.50' as unknown as number })]);
    expect(s.meta['9:custom:c']).toMatchObject({ id: 'c', courseId: null, credits: 2.5 });
  });
});

describe('diffChildPlan', () => {
  it('nothing changed gives an empty diff', () => {
    expect(diffChildPlan(base, clone(base), CHILD)).toEqual({ removes: [], upserts: [], moves: [] });
  });

  it('an add is one upsert carrying the client id and copied fields', () => {
    const after = clone(base);
    after.plan[11] = ['chem-h'];
    after.meta['11:chem-h'] = {
      id: 'new-id', name: 'Chemistry Honors', credits: 5, level: 'honors', term: 'full-year',
      confirmed: false, levelOverride: null, courseId: 'chem-h', department: 'science', fulfills: ['Science'],
    };
    expect(diffChildPlan(base, after, CHILD)).toEqual({
      removes: [],
      upserts: [{
        id: 'new-id', grade_level: 11, position: 0, course_id: 'chem-h', name: 'Chemistry Honors',
        credits: 5, level: 'honors', department: 'science', fulfills: ['Science'], term: 'full-year',
        confirmed: false, level_override: null,
      }],
      moves: [],
    });
  });

  it('a remove sends the id and moves later entries up', () => {
    const after = clone(base);
    after.plan[9] = ['eng-9'];
    delete after.meta['9:geom-h'];
    const d = diffChildPlan(base, after, CHILD);
    expect(d.removes).toEqual(['a']);
    // Position only: the server keeps the row's other fields and skips it if it's gone.
    expect(d.upserts).toEqual([]);
    expect(d.moves).toEqual([{ id: 'b', position: 0 }]);
  });

  it('a reorder updates positions only for entries that moved', () => {
    const after = clone(base);
    after.plan[9] = ['eng-9', 'geom-h'];
    const d = diffChildPlan(base, after, CHILD);
    expect(d.removes).toEqual([]);
    expect(d.upserts).toEqual([]);
    expect(d.moves.map((m) => [m.id, m.position]).sort()).toEqual([['a', 1], ['b', 0]]);
  });

  it('a moved row that also changed is a whole upsert, not a move', () => {
    const after = clone(base);
    after.plan[9] = ['eng-9', 'geom-h'];
    after.meta['9:geom-h'].confirmed = true;
    const d = diffChildPlan(base, after, CHILD);
    expect(d.upserts).toEqual([expect.objectContaining({ id: 'a', position: 1, confirmed: true })]);
    expect(d.moves).toEqual([{ id: 'b', position: 0 }]);
  });

  it('a Confirmed flip is exactly one upsert', () => {
    const after = clone(base);
    after.meta['10:custom:c'].confirmed = true;
    const d = diffChildPlan(base, after, CHILD);
    expect(d.removes).toEqual([]);
    expect(d.upserts).toEqual([expect.objectContaining({ id: 'c', confirmed: true, course_id: null })]);
  });
});

describe('lookupFor', () => {
  it('turns a retired catalog id into a Course from its stored copy, department and fulfills included', () => {
    const s = toChildPlanState([
      row({
        id: 'r', course_id: 'retired-course', name: 'Old Course', credits: 2.5, level: 'honors', term: 's1',
        department: 'english', fulfills: ['ELA'],
      }),
    ]);
    const c = lookupFor(s).get('retired-course');
    expect(c).toMatchObject({
      id: 'retired-course', name: 'Old Course', credits: 2.5, level: 'honors',
      department: 'english', fulfills: ['ELA'], duration: 'semester', grades: [9],
    });
  });

  it('a course dropped from the catalog still counts toward its graduation requirement', () => {
    const s = toChildPlanState([
      row({ id: 'r', course_id: 'retired-english', credits: 5, department: 'english', fulfills: ['ELA'] }),
      row({ id: 'c', course_id: null, name: 'Robotics', credits: 5, position: 1 }),
    ]);
    const progress = calculateProgress(s.plan, lookupFor(s), graduationRequirements);
    expect(progress.find((p) => p.area === 'English Language Arts')?.earned).toBe(5);
    // A custom course counts toward credits only, never a requirement.
    expect(progress.reduce((n, p) => n + p.earned, 0)).toBe(5);
  });

  it('a stored department the app doesn\'t know shows as custom, and its fulfills still count', () => {
    const s = toChildPlanState([
      row({ id: 'r', course_id: 'retired-x', credits: 5, department: 'toString', fulfills: ['ELA'] }),
      row({ id: 's', course_id: 'retired-y', credits: 5, department: 'robotics', fulfills: ['Math'], position: 1 }),
    ]);
    const l = lookupFor(s);
    expect(l.get('retired-x')?.department).toBe('custom');
    expect(l.get('retired-y')?.department).toBe('custom');
    const progress = calculateProgress(s.plan, l, graduationRequirements);
    expect(progress.find((p) => p.area === 'English Language Arts')?.earned).toBe(5);
    expect(progress.find((p) => p.area === 'Mathematics')?.earned).toBe(5);
  });

  it('a newly added catalog course copies its department and fulfills; a custom one is custom', () => {
    expect(catalogEntryMeta('geom-h')).toMatchObject({ department: 'math', fulfills: ['Math', 'Geometry'] });
    expect(toChildPlanState([row({ id: 'x', course_id: null })]).meta['9:custom:x']).toMatchObject({
      department: 'custom', fulfills: [],
    });
  });

  it('turns a custom key into a Course and still finds catalog courses', () => {
    const l = lookupFor(base);
    expect(l.get('custom:c')).toMatchObject({ name: 'Robotics Club', credits: 2.5, department: 'custom' });
    expect(l.get('geom-h')?.department).toBe('math');
  });
});

describe('termForDuration', () => {
  it('maps catalog durations to a starting term', () => {
    expect(termForDuration('full-year')).toBe('full-year');
    expect(termForDuration('semester')).toBe('s1');
    expect(termForDuration('quarter')).toBe('quarter');
  });
});

describe('classifySaveError', () => {
  it('retries network failures, timeouts, 5xx and an expired session', () => {
    for (const err of [
      { code: '', status: 0, message: 'TypeError: fetch failed' },
      { code: '57014', status: 500, message: 'canceling statement due to statement timeout' },
      { code: '', status: 503, message: 'unavailable' },
      { code: 'PGRST301', status: 401, message: 'JWT expired' },
      // A failed token refresh sends the save as anon: refused with 42501, but HTTP 401.
      { code: '42501', status: 401, message: 'permission denied for function save_enrollments' },
      { code: '', status: 429, message: 'too many requests' },
      new Error('boom'),
    ]) {
      expect(classifySaveError(err).permanent).toBe(false);
    }
  });

  it('stops on errors retrying cannot fix, with a plain message', () => {
    expect(classifySaveError({ code: '42501', status: 403 })).toEqual({ permanent: true, message: SAVE_MESSAGES.noAccess });
    expect(classifySaveError({ code: 'P0001', status: 400, message: 'A child can have at most 60 enrollments' }))
      .toEqual({ permanent: true, message: SAVE_MESSAGES.limit });
    expect(classifySaveError({ code: '23503', status: 409 })).toEqual({ permanent: true, message: SAVE_MESSAGES.childGone });
    for (const code of ['23505', '22023', 'P0001']) {
      expect(classifySaveError({ code, status: 400, message: 'x' })).toEqual({ permanent: true, message: SAVE_MESSAGES.generic });
    }
    expect(classifySaveError({ code: 'PGRST202', status: 404 }).permanent).toBe(true);
  });

  it('names the refusal to remove a course that has grades', () => {
    expect(classifySaveError({ code: 'P0001', status: 400, message: GRADED_REFUSAL }))
      .toEqual({ permanent: true, message: SAVE_MESSAGES.graded });
    expect(isGradedRefusal({ code: 'P0001', status: 400, message: GRADED_REFUSAL })).toBe(true);
    expect(isGradedRefusal({ code: 'P0001', status: 400, message: 'A child can have at most 60 enrollments' })).toBe(false);
    expect(isGradedRefusal({ code: '', status: 0, message: GRADED_REFUSAL })).toBe(false);
  });
});
