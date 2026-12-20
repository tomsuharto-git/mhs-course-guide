import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, single } = vi.hoisted(() => ({ rpc: vi.fn(), single: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    rpc,
    from: () => ({ insert: () => ({ select: () => ({ single }) }) }),
  }),
}));

import {
  COURSES_NOT_SAVED,
  CoursesNotSavedError,
  createChildFromPlan,
  deviceOfferKey,
  forgetPartialImport,
  importCounts,
  partialImport,
  partialImportKey,
  PlanTooLargeError,
  rememberPartialImport,
} from './import-plan';
import type { EnrollmentUpsert } from './enrollments';

const newChild = {
  id: 'kid-1', family_id: 'fam-1', display_name: 'Sam', class_of: 2030, photo_path: null,
  created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z',
};

let saveResult: { error: unknown; status: number };

beforeEach(() => {
  rpc.mockReset();
  single.mockReset();
  saveResult = { error: null, status: 200 };
  rpc.mockImplementation(async (fn: string) =>
    fn === 'ensure_family' ? { data: 'fam-1', error: null } : saveResult,
  );
  single.mockResolvedValue({ data: newChild, error: null });
});

const savedUpserts = (): EnrollmentUpsert[] => {
  const call = rpc.mock.calls.find(([fn]) => fn === 'save_enrollments');
  return call![1].p_upserts;
};

describe('createChildFromPlan', () => {
  const plan = { 9: ['world-lit-h', 'no-such-course', 'geom-h'], 10: [], 11: ['ap-eng-lang'], 12: [] };

  it('adds the child, then one enrollment per catalog course, skipping an unknown id', async () => {
    const child = await createChildFromPlan({ displayName: 'Sam', classOf: 2030, plan });
    expect(child).toEqual(newChild);
    const [, args] = rpc.mock.calls.find(([fn]) => fn === 'save_enrollments')!;
    expect(args.p_child).toBe('kid-1');
    expect(args.p_removes).toEqual([]);
    const ups = savedUpserts();
    expect(ups.map((u) => [u.grade_level, u.position, u.course_id])).toEqual([
      [9, 0, 'world-lit-h'],
      [9, 1, 'geom-h'],
      [11, 0, 'ap-eng-lang'],
    ]);
    // Copied from the catalog, as the planner would on an add.
    const geom = ups[1];
    expect(geom).toMatchObject({ name: 'Geometry Honors', level: 'honors', term: 'full-year', confirmed: false, level_override: null });
    expect(new Set(ups.map((u) => u.id)).size).toBe(3);
  });

  it('counts the skipped ids', () => {
    expect(importCounts(plan)).toEqual({ courses: 3, skipped: 1 });
  });

  it('a failed enrollment save keeps the child and says so, with a retry that re-sends the same save', async () => {
    saveResult = { error: { message: 'network', code: '' }, status: 0 };
    const err = await createChildFromPlan({ displayName: 'Sam', classOf: 2030, plan }).catch((e) => e);
    expect(err).toBeInstanceOf(CoursesNotSavedError);
    expect(err.message).toBe(COURSES_NOT_SAVED);
    expect(err.message).toBe("The profile was created but the courses didn't save. Try again from the planner.");
    expect(err.child).toEqual(newChild);
    // Nothing deletes the child.
    expect(rpc.mock.calls.map(([fn]) => fn)).toEqual(['ensure_family', 'save_enrollments']);

    const first = savedUpserts();
    saveResult = { error: null, status: 200 };
    await err.retry();
    const retried = rpc.mock.calls.filter(([fn]) => fn === 'save_enrollments');
    expect(retried).toHaveLength(2);
    expect(retried[1][1].p_upserts).toEqual(first);
  });

  it('refuses a plan over 60 courses before creating anyone', async () => {
    // 61 different catalog courses (a repeat within a grade would be skipped).
    const { allCourses } = await import('@/data/courses');
    const ids = allCourses.slice(0, 61).map((c) => c.id);
    const err = await createChildFromPlan({ displayName: 'Sam', classOf: 2030, plan: { 9: ids, 10: [], 11: [], 12: [] } }).catch((e) => e);
    expect(err).toBeInstanceOf(PlanTooLargeError);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('deviceOfferKey', () => {
  const plan = { 9: ['world-lit-h'], 10: [], 11: [], 12: [] };

  it('is per user and per plan content', () => {
    const k = deviceOfferKey('u1', plan);
    expect(deviceOfferKey('u1', { 9: ['world-lit-h'], 10: [], 11: [], 12: [] })).toBe(k);
    expect(deviceOfferKey('u2', plan)).not.toBe(k);
    expect(deviceOfferKey('u1', { ...plan, 10: ['eng-10-h'] })).not.toBe(k);
    expect(deviceOfferKey('u1', { 9: [], 10: ['world-lit-h'], 11: [], 12: [] })).not.toBe(k);
  });
});

describe('a remembered partial import', () => {
  const plan = { 9: ['geom-h'], 10: [], 11: [], 12: [] };
  const diff = { removes: [], moves: [], upserts: [{ id: 'e1' } as unknown as EnrollmentUpsert] };

  function storage(throws: boolean): Storage {
    const data = new Map<string, string>();
    const guard = () => { if (throws) throw new Error('SecurityError'); };
    return {
      get length() { return data.size; },
      clear: () => data.clear(),
      key: () => null,
      getItem: (k) => (guard(), data.get(k) ?? null),
      setItem: (k, v) => { guard(); data.set(k, v); },
      removeItem: (k) => { guard(); data.delete(k); },
    };
  }

  for (const throws of [false, true]) {
    it(`comes back as the same child and save, then is forgotten (storage ${throws ? 'refused' : 'works'})`, () => {
      vi.stubGlobal('localStorage', storage(throws));
      const key = partialImportKey('u1', plan);
      expect(key).not.toBe(partialImportKey('u2', plan));
      expect(partialImport(key)).toBeNull();
      rememberPartialImport(key, new CoursesNotSavedError(newChild, diff, new Error('x')));
      const back = partialImport(key);
      expect(back).toBeInstanceOf(CoursesNotSavedError);
      expect(back?.child.id).toBe('kid-1');
      expect(back?.diff).toEqual(diff);
      forgetPartialImport(key);
      expect(partialImport(key)).toBeNull();
      vi.unstubAllGlobals();
    });
  }
});
