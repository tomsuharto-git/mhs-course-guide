// loadChildGrades after saveGrade / saveGrading, against the local stack (`npm run test:db`).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { cleanupFamilies, cleanupTestUsers, createTestUser, uniqueEmail, type TestClient } from './test-helpers';

// The data helpers call the browser client; hand them a signed-in test client instead.
const current = vi.hoisted(() => ({ client: undefined as unknown }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => current.client }));

import { diffChildPlan, emptyChildPlanState, metaKey, saveChildPlanDiff, type ChildPlanState } from '@/lib/accounts/enrollments';
import { classifyGradeSaveError, loadChildGrades, saveGrade, saveGrading } from '@/lib/accounts/grades';

const families: string[] = [];
let client: TestClient;
let childId: string;
const fullYear = randomUUID();
const quarter = randomUUID();

beforeAll(async () => {
  ({ client } = await createTestUser(uniqueEmail('grades-roundtrip')));
  current.client = client;
  const { data: familyId, error } = await client.rpc('ensure_family');
  if (error || !familyId) throw new Error(`ensure_family failed: ${error?.message}`);
  families.push(familyId);
  const { data: child, error: childError } = await client
    .from('children')
    .insert({ family_id: familyId, display_name: 'Kid', class_of: 2029 })
    .select()
    .single();
  if (childError || !child) throw new Error(`addChild failed: ${childError?.message}`);
  childId = child.id;

  const customKey = `custom:${quarter}`;
  const plan: ChildPlanState = {
    plan: { 9: ['geom-h', customKey], 10: [], 11: [], 12: [] },
    meta: {
      [metaKey(9, 'geom-h')]: {
        id: fullYear, name: 'Geometry Honors', credits: 5, level: 'honors', term: 'full-year',
        confirmed: false, levelOverride: null, courseId: 'geom-h', department: 'math', fulfills: ['Math'],
      },
      [metaKey(9, customKey)]: {
        id: quarter, name: 'Health', credits: 1.25, level: 'academic', term: 'quarter',
        confirmed: false, levelOverride: null, courseId: null, department: 'custom', fulfills: [],
      },
    },
  };
  await saveChildPlanDiff(childId, diffChildPlan(emptyChildPlanState(), plan, childId));
});

afterAll(async () => {
  await cleanupFamilies(families);
  await cleanupTestUsers();
});

describe('grades round trip', () => {
  it('saves grades and grading fields and loads the same values back', async () => {
    const at1 = await saveGrade(fullYear, 'MP1', 91.25);
    expect(typeof at1).toBe('string');
    await saveGrade(fullYear, 'MP2', 84);

    // A quarter course takes no grade until its period is picked.
    let refusal: unknown;
    await saveGrade(quarter, 'MP2', 90).catch((e) => (refusal = e));
    expect(classifyGradeSaveError(refusal)).toEqual({
      permanent: true, message: 'Pick which marking period this quarter course runs in.',
    });
    await saveGrading(quarter, { quarterPeriod: 'MP2' });
    await saveGrade(quarter, 'MP2', 90);

    await saveGrading(fullYear, { finalOverride: 88.5 });

    const loaded = await loadChildGrades(childId);
    expect(loaded.grades.get(fullYear)).toEqual({ MP1: 91.25, MP2: 84 });
    expect(loaded.grades.get(quarter)).toEqual({ MP2: 90 });
    expect(loaded.grading.get(fullYear)).toEqual({ countsInGpa: true, finalOverride: 88.5, finished: false, quarterPeriod: null });
    expect(loaded.grading.get(quarter)).toEqual({ countsInGpa: true, finalOverride: null, finished: false, quarterPeriod: 'MP2' });
    expect(loaded.updatedAt.get(`${fullYear}:MP1`)).toBe(at1);
    expect(loaded.updatedAt.has(`${quarter}:MP2`)).toBe(true);
  });

  it('a letter replaces a percentage and back, for a period and for the final', async () => {
    const load = async () => {
      const g = await loadChildGrades(childId);
      return [g.grades.get(fullYear)?.MP3, g.grading.get(fullYear)?.finalOverride];
    };
    await saveGrade(fullYear, 'MP3', 81);
    await saveGrade(fullYear, 'MP3', 'B');
    await saveGrading(fullYear, { finalOverride: 'A' });
    expect(await load()).toEqual(['B', 'A']);
    await saveGrade(fullYear, 'MP3', 81);
    await saveGrading(fullYear, { finalOverride: 88.5 });
    expect(await load()).toEqual([81, 88.5]);
    await saveGrade(fullYear, 'MP3', null);
  });

  it('a retried save changes nothing, and a cleared period is gone', async () => {
    await saveGrade(fullYear, 'MP2', 84);
    await saveGrade(fullYear, 'MP1', null);
    await saveGrade(fullYear, 'MP1', null);
    const loaded = await loadChildGrades(childId);
    expect(loaded.grades.get(fullYear)).toEqual({ MP2: 84 });
    expect(loaded.updatedAt.has(`${fullYear}:MP1`)).toBe(false);
  });

  it("a marking period the course doesn't have is refused with the database's reason", async () => {
    let refusal: unknown;
    await saveGrade(quarter, 'MP3', 80).catch((e) => (refusal = e));
    expect(classifyGradeSaveError(refusal)).toEqual({ permanent: true, message: 'This course has no MP3.' });
  });

  it("a course that isn't there is a refusal, not a silent no-op", async () => {
    let refusal: unknown;
    await saveGrading(randomUUID(), { finished: true }).catch((e) => (refusal = e));
    expect(classifyGradeSaveError(refusal).permanent).toBe(true);
  });
});
