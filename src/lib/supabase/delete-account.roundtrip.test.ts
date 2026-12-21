// previewDeletion and deleteAccount, the browser side of deleting an account, against the local
// stack (`npm run test:db`). Photo removal goes to local storage through the signed-in client.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { cleanupFamilies, cleanupTestUsers, createTestUser, JPEG, serviceClient, uniqueEmail } from './test-helpers';

// The data helpers call the browser client; hand them a signed-in test client instead.
const current = vi.hoisted(() => ({ client: undefined as unknown }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => current.client }));

import { deleteAccount, deleteErrorMessage, FAMILY_CHANGED, previewDeletion } from '@/lib/accounts/delete-account';

const BUCKET = 'child-photos';
const families: string[] = [];

afterAll(async () => {
  await cleanupFamilies(families);
  await cleanupTestUsers();
});

async function soleParentWithChild(label: string) {
  const { client, userId } = await createTestUser(uniqueEmail(label));
  current.client = client;
  const { data: familyId, error } = await client.rpc('ensure_family');
  if (error || !familyId) throw new Error(`ensure_family failed: ${error?.message}`);
  families.push(familyId);
  const { data: child, error: childError } = await client
    .from('children')
    .insert({ family_id: familyId, display_name: 'Zavien', class_of: 2029 })
    .select()
    .single();
  if (childError || !child) throw new Error(`addChild failed: ${childError?.message}`);
  const photo = `${familyId}/${child.id}.jpg`;
  expect((await client.storage.from(BUCKET).upload(photo, JPEG, { contentType: 'image/jpeg' })).error).toBeNull();
  expect((await client.from('children').update({ photo_path: photo }).eq('id', child.id)).error).toBeNull();
  return { client, userId, familyId: familyId as string, childId: child.id as string, photo };
}

describe('delete account round trip', () => {
  it("a sole parent's family, photo and login are all gone afterwards", async () => {
    const { client, userId, familyId, childId, photo } = await soleParentWithChild('delete-roundtrip');
    const svc = serviceClient();

    const preview = await previewDeletion();
    expect(preview).toEqual({ deletesFamily: true, children: [{ id: childId, name: 'Zavien' }], studentLogins: 0 });

    await deleteAccount(preview);

    expect((await svc.from('families').select('id').eq('id', familyId)).data).toEqual([]);
    expect((await svc.from('children').select('id').eq('id', childId)).data).toEqual([]);
    expect((await svc.storage.from(BUCKET).exists(photo)).data).toBe(false);
    const { data: user } = await svc.auth.admin.getUserById(userId);
    expect(user.user).toBeNull();

    // The lost-reply check relies on this answer for a user who is gone.
    const { error } = await client.auth.getUser();
    expect(error?.code).toBe('user_not_found');
  });

  it('a child added after the dialog opened stops it before any photo goes', async () => {
    const { client, userId, familyId, photo } = await soleParentWithChild('delete-roundtrip-changed');
    const svc = serviceClient();
    const preview = await previewDeletion();
    expect((await client.from('children').insert({ family_id: familyId, display_name: 'Maya', class_of: 2031 })).error)
      .toBeNull();

    const err = await deleteAccount(preview).catch((e) => e);
    expect(deleteErrorMessage(err)).toBe(FAMILY_CHANGED);
    expect((await svc.storage.from(BUCKET).exists(photo)).data).toBe(true);
    expect((await svc.auth.admin.getUserById(userId)).data.user?.id).toBe(userId);
  });
});
