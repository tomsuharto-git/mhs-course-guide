// Tries to break the access rules in 20261220000001_families_children.sql.
// Needs the local stack: run `supabase start`, then `npm run test:db`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  JPEG,
  cleanupFamilies,
  cleanupTestUsers,
  createTestUser,
  seedStudent,
  serviceClient,
  uniqueEmail,
  type TestClient,
} from './test-helpers';

const BUCKET = 'child-photos';
const families: string[] = [];

async function newParent(label: string) {
  const { client, userId } = await createTestUser(uniqueEmail(label));
  const { data, error } = await client.rpc('ensure_family');
  if (error || !data) throw new Error(`ensure_family failed: ${error?.message}`);
  families.push(data);
  return { client, userId, familyId: data };
}

async function addChild(client: TestClient, familyId: string, name = 'Kid', classOf = 2029) {
  const { data, error } = await client
    .from('children')
    .insert({ family_id: familyId, display_name: name, class_of: classOf })
    .select()
    .single();
  if (error || !data) throw new Error(`addChild failed: ${error?.message}`);
  return data;
}

let A: Awaited<ReturnType<typeof newParent>>;
let B: Awaited<ReturnType<typeof newParent>>;

beforeAll(async () => {
  A = await newParent('a');
  B = await newParent('b');
});

// Each test starts with no children in A and B (the 6-child limit would otherwise bite).
beforeEach(async () => {
  await serviceClient().from('children').delete().in('family_id', [A.familyId, B.familyId]);
});

afterAll(async () => {
  await cleanupFamilies(families);
  await cleanupTestUsers();
});

describe('ensure_family', () => {
  it('creates one family per user, even in parallel', async () => {
    const { client, userId } = await createTestUser(uniqueEmail('par'));
    const [r1, r2] = await Promise.all([client.rpc('ensure_family'), client.rpc('ensure_family')]);
    expect(r1.error).toBeNull();
    expect(r2.error).toBeNull();
    expect(r1.data).toBeTruthy();
    expect(r1.data).toBe(r2.data);
    families.push(r1.data as string);
    const { data } = await serviceClient().from('family_members').select('family_id').eq('user_id', userId);
    expect(data).toHaveLength(1);
    const fams = await client.from('families').select('id');
    expect(fams.data).toHaveLength(1);
  });

  it('is refused for anonymous callers', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const url = (serviceClient() as unknown as { supabaseUrl: string }).supabaseUrl;
    const anon = createClient(url, 'invalid-anon-key');
    const { error } = await anon.rpc('ensure_family');
    expect(error).not.toBeNull();
  });
});

describe('children access', () => {
  it('parent sees only their own family\'s children', async () => {
    const child = await addChild(A.client, A.familyId, 'Only A');
    const all = await B.client.from('children').select('*');
    expect(all.error).toBeNull();
    expect(all.data).toHaveLength(0);
    const one = await B.client.from('children').select('*').eq('id', child.id);
    expect(one.data).toHaveLength(0);
    const mine = await A.client.from('children').select('*').eq('id', child.id);
    expect(mine.data).toHaveLength(1);
  });

  it('insert().select() returns the new row to the parent', async () => {
    const { data, error } = await A.client
      .from('children')
      .insert({ family_id: A.familyId, display_name: 'Returned', class_of: 2030 })
      .select()
      .single();
    expect(error).toBeNull();
    expect(data?.display_name).toBe('Returned');
    expect(data?.id).toBeTruthy();
    expect(data?.family_id).toBe(A.familyId);
  });

  it('an insert with an explicit id is refused', async () => {
    const { error } = await A.client
      .from('children')
      .insert({ id: randomUUID(), family_id: A.familyId, display_name: 'Pick id', class_of: 2030 } as never);
    expect(error).not.toBeNull();
    expect(error?.message).toMatch(/permission denied/i);
  });

  it('rejects out-of-range class_of and bad names', async () => {
    const bad1 = await A.client.from('children').insert({ family_id: A.familyId, display_name: 'X', class_of: 2025 });
    expect(bad1.error).not.toBeNull();
    const bad2 = await A.client.from('children').insert({ family_id: A.familyId, display_name: '', class_of: 2030 });
    expect(bad2.error).not.toBeNull();
    const bad3 = await A.client
      .from('children')
      .insert({ family_id: A.familyId, display_name: 'x'.repeat(41), class_of: 2030 });
    expect(bad3.error).not.toBeNull();
  });

  it('parent cannot write into another family', async () => {
    const child = await addChild(A.client, A.familyId, 'Victim');
    const ins = await B.client
      .from('children')
      .insert({ family_id: A.familyId, display_name: 'Intruder', class_of: 2030 });
    expect(ins.error).not.toBeNull();

    const upd = await B.client.from('children').update({ display_name: 'Hacked' }).eq('id', child.id).select();
    expect(upd.data ?? []).toHaveLength(0);
    const del = await B.client.from('children').delete().eq('id', child.id).select();
    expect(del.data ?? []).toHaveLength(0);

    const { data } = await serviceClient().from('children').select('display_name').eq('id', child.id).single();
    expect(data?.display_name).toBe('Victim');
  });

  it('refuses a seventh child', async () => {
    const C = await newParent('six');
    for (let i = 0; i < 6; i++) await addChild(C.client, C.familyId, `Kid ${i}`);
    const seventh = await C.client
      .from('children')
      .insert({ family_id: C.familyId, display_name: 'Seventh', class_of: 2030 });
    expect(seventh.error).not.toBeNull();
    const { count } = await serviceClient()
      .from('children')
      .select('*', { count: 'exact', head: true })
      .eq('family_id', C.familyId);
    expect(count).toBe(6);
  });

  it('refuses a seventh child even when inserts race', async () => {
    const C = await newParent('race');
    for (let i = 0; i < 5; i++) await addChild(C.client, C.familyId, `Kid ${i}`);
    await Promise.all(
      [1, 2, 3].map(() =>
        C.client.from('children').insert({ family_id: C.familyId, display_name: 'Racer', class_of: 2030 }),
      ),
    );
    const { count } = await serviceClient()
      .from('children')
      .select('*', { count: 'exact', head: true })
      .eq('family_id', C.familyId);
    expect(count).toBe(6);
  });

  it('family_id cannot be moved', async () => {
    const child = await addChild(A.client, A.familyId, 'Mover');
    const { error } = await A.client.from('children').update({ family_id: B.familyId } as never).eq('id', child.id);
    expect(error).not.toBeNull();
    // Even the service role can't move it (trigger).
    const svc = await serviceClient().from('children').update({ family_id: B.familyId }).eq('id', child.id);
    expect(svc.error).not.toBeNull();
  });

  it('photo_path must match {family_id}/{child_id}.jpg', async () => {
    const child = await addChild(A.client, A.familyId, 'Path');
    const bad = await A.client.from('children').update({ photo_path: `${B.familyId}/${child.id}.jpg` }).eq('id', child.id);
    expect(bad.error).not.toBeNull();
    const good = await A.client
      .from('children')
      .update({ photo_path: `${A.familyId}/${child.id}.jpg` })
      .eq('id', child.id)
      .select()
      .single();
    expect(good.error).toBeNull();
  });
});

describe('families and members are not writable by clients', () => {
  it('cannot insert a family or a membership directly', async () => {
    const fam = await A.client.from('families').insert({});
    expect(fam.error).not.toBeNull();
    const mem = await A.client
      .from('family_members')
      .insert({ family_id: B.familyId, user_id: A.userId, role: 'parent' });
    expect(mem.error).not.toBeNull();
  });

  it('a parent cannot see another family or its members', async () => {
    const fams = await B.client.from('families').select('id');
    expect(fams.data?.map((f) => f.id)).toEqual([B.familyId]);
    const mems = await B.client.from('family_members').select('user_id');
    expect(mems.data?.map((m) => m.user_id)).toEqual([B.userId]);
  });
});

describe('student access', () => {
  it('sees only their own child and own membership', async () => {
    const x = await addChild(A.client, A.familyId, 'Linked');
    const y = await addChild(A.client, A.familyId, 'Sibling');
    const student = await seedStudent(A.familyId, x.id);

    const kids = await student.from('children').select('id');
    expect(kids.data?.map((c) => c.id)).toEqual([x.id]);
    const sib = await student.from('children').select('id').eq('id', y.id);
    expect(sib.data).toHaveLength(0);

    const upd = await student.from('children').update({ display_name: 'Renamed' }).eq('id', x.id).select();
    expect(upd.data ?? []).toHaveLength(0);
    const del = await student.from('children').delete().eq('id', x.id).select();
    expect(del.data ?? []).toHaveLength(0);
    const ins = await student
      .from('children')
      .insert({ family_id: A.familyId, display_name: 'Student made', class_of: 2030 });
    expect(ins.error).not.toBeNull();

    const mems = await student.from('family_members').select('user_id,role,child_id');
    expect(mems.data).toHaveLength(1);
    expect(mems.data?.[0]).toMatchObject({ role: 'student', child_id: x.id });

    const { data } = await serviceClient().from('children').select('display_name').eq('id', x.id).single();
    expect(data?.display_name).toBe('Linked');
  });

  it('cannot be linked to a child in a different family', async () => {
    const childOfB = await addChild(B.client, B.familyId, 'B kid');
    await expect(seedStudent(A.familyId, childOfB.id)).rejects.toThrow();
  });

  it('cannot call ensure_family to escape into a second family', async () => {
    const x = await addChild(A.client, A.familyId, 'Escape');
    const student = await seedStudent(A.familyId, x.id);
    const { data, error } = await student.rpc('ensure_family');
    expect(error).toBeNull();
    expect(data).toBe(A.familyId);
  });
});

describe('photos', () => {
  const path = (f: string, c: string) => `${f}/${c}.jpg`;

  it('are family-only', async () => {
    const x = await addChild(A.client, A.familyId, 'Photo');
    const p = path(A.familyId, x.id);

    const up = await A.client.storage.from(BUCKET).upload(p, JPEG, { contentType: 'image/jpeg' });
    expect(up.error).toBeNull();

    const bRead = await B.client.storage.from(BUCKET).download(p);
    expect(bRead.error).not.toBeNull();
    const bWrite = await B.client.storage.from(BUCKET).upload(p, JPEG, { contentType: 'image/jpeg', upsert: true });
    expect(bWrite.error).not.toBeNull();
    const bOverwrite = await B.client.storage.from(BUCKET).update(p, JPEG, { contentType: 'image/jpeg' });
    expect(bOverwrite.error).not.toBeNull();
    const bDelete = await B.client.storage.from(BUCKET).remove([p]);
    expect(bDelete.data ?? []).toHaveLength(0);

    const aRead = await A.client.storage.from(BUCKET).download(p);
    expect(aRead.error).toBeNull();

    const strayId = randomUUID();
    const stray = await A.client.storage
      .from(BUCKET)
      .upload(path(A.familyId, strayId), JPEG, { contentType: 'image/jpeg' });
    expect(stray.error).not.toBeNull();

    const student = await seedStudent(A.familyId, x.id);
    const sRead = await student.storage.from(BUCKET).download(p);
    expect(sRead.error).toBeNull();
    const sWrite = await student.storage.from(BUCKET).upload(p, JPEG, { contentType: 'image/jpeg', upsert: true });
    expect(sWrite.error).not.toBeNull();

    const sibling = await addChild(A.client, A.familyId, 'Sibling photo');
    await A.client.storage.from(BUCKET).upload(path(A.familyId, sibling.id), JPEG, { contentType: 'image/jpeg' });
    const sSib = await student.storage.from(BUCKET).download(path(A.familyId, sibling.id));
    expect(sSib.error).not.toBeNull();
  });

  it('parent can replace and delete their own photo through the API', async () => {
    const x = await addChild(A.client, A.familyId, 'Replace');
    const p = path(A.familyId, x.id);
    expect((await A.client.storage.from(BUCKET).upload(p, JPEG, { contentType: 'image/jpeg' })).error).toBeNull();
    expect((await A.client.storage.from(BUCKET).update(p, JPEG, { contentType: 'image/jpeg' })).error).toBeNull();
    const rm = await A.client.storage.from(BUCKET).remove([p]);
    expect(rm.error).toBeNull();
    expect(rm.data).toHaveLength(1);
    expect((await A.client.storage.from(BUCKET).download(p)).error).not.toBeNull();
  });

  it('bad object names are refused cleanly, not with a server error', async () => {
    for (const name of ['garbage', `${A.familyId}/not-a-uuid.jpg`, `${A.familyId}/${randomUUID()}/x/y.jpg`, '/', '']) {
      const { error } = await A.client.storage.from(BUCKET).upload(name, JPEG, { contentType: 'image/jpeg' });
      expect(error, name).not.toBeNull();
      expect(String((error as { statusCode?: string }).statusCode ?? ''), name).not.toBe('500');
    }
  });

  it('only accept JPEG up to 1 MB', async () => {
    const x = await addChild(A.client, A.familyId, 'Limits');
    const p = path(A.familyId, x.id);
    const png = await A.client.storage.from(BUCKET).upload(p, new Blob([new Uint8Array(10)], { type: 'image/png' }), {
      contentType: 'image/png',
    });
    expect(png.error).not.toBeNull();
    const big = await A.client.storage
      .from(BUCKET)
      .upload(p, new Blob([new Uint8Array(1048577)], { type: 'image/jpeg' }), { contentType: 'image/jpeg' });
    expect(big.error).not.toBeNull();
  });

  it('a wrong extension at the right path is refused', async () => {
    const x = await addChild(A.client, A.familyId, 'Ext');
    const { error } = await A.client.storage
      .from(BUCKET)
      .upload(`${A.familyId}/${x.id}.png`, JPEG, { contentType: 'image/jpeg' });
    expect(error).not.toBeNull();
  });

  it('an orphaned photo is unreadable by everyone, including another family', async () => {
    const svc = serviceClient();
    const orphan = await addChild(A.client, A.familyId, 'Orphan');
    const p = path(A.familyId, orphan.id);
    expect((await A.client.storage.from(BUCKET).upload(p, JPEG, { contentType: 'image/jpeg' })).error).toBeNull();
    // Child row removed while the object stays.
    expect((await svc.from('children').delete().eq('id', orphan.id)).error).toBeNull();

    expect((await A.client.storage.from(BUCKET).download(p)).error).not.toBeNull();
    expect((await B.client.storage.from(BUCKET).download(p)).error).not.toBeNull();
    // B has a child of their own that shares nothing with the orphan.
    await addChild(B.client, B.familyId, 'B has a kid');
    expect((await B.client.storage.from(BUCKET).download(p)).error).not.toBeNull();
    expect((await svc.storage.from(BUCKET).download(p)).error).toBeNull(); // still there
  });

  it('a file planted at {familyB}/{childOfA}.jpg is unreadable by B', async () => {
    const childOfA = await addChild(A.client, A.familyId, 'Planted');
    const p = path(B.familyId, childOfA.id);
    const planted = await serviceClient().storage.from(BUCKET).upload(p, JPEG, { contentType: 'image/jpeg' });
    expect(planted.error).toBeNull();
    expect((await B.client.storage.from(BUCKET).download(p)).error).not.toBeNull();
    expect((await A.client.storage.from(BUCKET).download(p)).error).not.toBeNull();
  });
});
