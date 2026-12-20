// loadChildPlan after saveChildPlanDiff, against the local stack (`npm run test:db`).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { cleanupFamilies, cleanupTestUsers, createTestUser, uniqueEmail, type TestClient } from './test-helpers';

// The data helpers call the browser client; hand them a signed-in test client instead.
const current = vi.hoisted(() => ({ client: undefined as unknown }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => current.client }));

import {
  diffChildPlan,
  emptyChildPlanState,
  loadChildPlan,
  metaKey,
  saveChildPlanDiff,
  type ChildPlanState,
} from '@/lib/accounts/enrollments';

const families: string[] = [];
let client: TestClient;
let childId: string;

beforeAll(async () => {
  ({ client } = await createTestUser(uniqueEmail('roundtrip')));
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
});

afterAll(async () => {
  await cleanupFamilies(families);
  await cleanupTestUsers();
});

describe('child plan round trip', () => {
  it('keeps a custom course and a Confirmed flag', async () => {
    const customId = randomUUID();
    const catalogId = randomUUID();
    const customKey = `custom:${customId}`;
    const after: ChildPlanState = {
      plan: { 9: ['geom-h'], 10: [customKey], 11: [], 12: [] },
      meta: {
        [metaKey(9, 'geom-h')]: {
          id: catalogId, name: 'Geometry Honors', credits: 5, level: 'honors', term: 'full-year',
          confirmed: true, levelOverride: null, courseId: 'geom-h', department: 'math', fulfills: ['Math', 'Geometry'],
        },
        [metaKey(10, customKey)]: {
          id: customId, name: 'Robotics', credits: 2.5, level: 'academic', term: 's2',
          confirmed: false, levelOverride: 'honors', courseId: null, department: 'custom', fulfills: [],
        },
      },
    };

    await saveChildPlanDiff(childId, diffChildPlan(emptyChildPlanState(), after, childId));
    const loaded = await loadChildPlan(childId);
    expect(loaded).toEqual(after);

    // Saving the same diff again (a retry) changes nothing.
    await saveChildPlanDiff(childId, diffChildPlan(emptyChildPlanState(), after, childId));
    expect(await loadChildPlan(childId)).toEqual(after);
    expect(diffChildPlan(loaded, after, childId)).toEqual({ removes: [], upserts: [], moves: [] });
  });
});
