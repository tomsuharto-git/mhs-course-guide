// Helpers for the access-rule tests. They talk to the LOCAL Supabase stack only.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

type Env = { url: string; anonKey: string; serviceKey: string };

let cached: Env | undefined;

function readEnv(): Env {
  if (cached) return cached;
  const out = spawnSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8' }).stdout ?? '';
  const vars: Record<string, string> = {};
  for (const line of out.split('\n')) {
    const m = line.match(/^([A-Z_0-9]+)="?(.*?)"?$/);
    if (m) vars[m[1]] = m[2];
  }
  const url = process.env.SUPABASE_TEST_URL ?? vars.API_URL;
  const anonKey = process.env.SUPABASE_TEST_ANON_KEY ?? vars.PUBLISHABLE_KEY ?? vars.ANON_KEY;
  const serviceKey = process.env.SUPABASE_TEST_SERVICE_KEY ?? vars.SERVICE_ROLE_KEY ?? vars.SECRET_KEY;
  if (!url || !anonKey || !serviceKey) {
    throw new Error('Local Supabase stack not running. Start it with `supabase start`.');
  }
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url)) {
    throw new Error(`Refusing to run access tests against a non-local URL: ${url}`);
  }
  cached = { url, anonKey, serviceKey };
  return cached;
}

/** A client with only the anon key and no session. */
export function anonClient(): TestClient {
  const { url, anonKey } = readEnv();
  return createClient<Database>(url, anonKey, opts);
}

export type TestClient = SupabaseClient<Database>;

const opts = { auth: { persistSession: false, autoRefreshToken: false } };

export function serviceClient(): TestClient {
  const { url, serviceKey } = readEnv();
  return createClient<Database>(url, serviceKey, opts);
}

const createdUserIds: string[] = [];

/**
 * Creates a confirmed user via the admin API and returns a signed-in client. `fullName` lands
 * in user_metadata.full_name, as Google sign-in puts it, so it travels in the session token.
 */
export async function createTestUser(
  email: string,
  options: { fullName?: string } = {},
): Promise<{ client: TestClient; userId: string }> {
  const { url, anonKey } = readEnv();
  const password = `pw-${randomUUID()}`;
  const admin = serviceClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    ...(options.fullName ? { user_metadata: { full_name: options.fullName } } : {}),
  });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);
  createdUserIds.push(data.user.id);
  const client = createClient<Database>(url, anonKey, opts);
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw new Error(`sign-in failed: ${signIn.error.message}`);
  return { client, userId: data.user.id };
}

/** A unique email per run so reruns never collide. */
export function uniqueEmail(label: string): string {
  return `${label}-${randomUUID().slice(0, 8)}@test.local`;
}

/** Links a new student user to a child (service role; invites arrive in Plan 5). */
export async function seedStudent(familyId: string, childId: string): Promise<TestClient> {
  const { client, userId } = await createTestUser(uniqueEmail('student'));
  const { error } = await serviceClient()
    .from('family_members')
    .insert({ family_id: familyId, user_id: userId, role: 'student', child_id: childId });
  if (error) throw new Error(`seedStudent failed: ${error.message}`);
  return client;
}

/** Deletes every user created through createTestUser (cascades to their rows). */
export async function cleanupTestUsers(): Promise<void> {
  const admin = serviceClient();
  for (const id of createdUserIds.splice(0)) {
    await admin.auth.admin.deleteUser(id);
  }
}

/** Deletes families (cascades to children and members) and their photo objects. */
export async function cleanupFamilies(familyIds: string[]): Promise<void> {
  const admin = serviceClient();
  for (const fid of familyIds) {
    const { data } = await admin.storage.from('child-photos').list(fid);
    if (data?.length) {
      await admin.storage.from('child-photos').remove(data.map((f) => `${fid}/${f.name}`));
    }
    await admin.from('families').delete().eq('id', fid);
  }
}

export const JPEG = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])], {
  type: 'image/jpeg',
});
