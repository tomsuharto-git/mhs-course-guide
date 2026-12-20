import type { Database } from '@/lib/supabase/database.types';
import { createClient } from '@/lib/supabase/client';
import { resizeToSquareJpeg } from '@/lib/photo';

// Child profiles for the signed-in parent's family. Row-level security does the real
// access checks; these helpers only shape the calls. Browser only.

export type Child = Database['public']['Tables']['children']['Row'];

const BUCKET = 'child-photos';
const SIGNED_URL_SECONDS = 60 * 60;

/** Copy for errors the database can raise on purpose. Anything else gets the generic line. */
export function childErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  if (/at most 6 children/i.test(message)) return 'A family can have up to 6 children.';
  return 'Something went wrong. Try again.';
}

/** The only object name the storage policies accept for a child's photo. */
export function childPhotoPath(child: Pick<Child, 'family_id' | 'id'>): string {
  return `${child.family_id}/${child.id}.jpg`;
}

/** Adds a version to a signed URL so a replaced photo isn't served from the browser cache. */
export function withCacheBust(signedUrl: string, version: string): string {
  const url = new URL(signedUrl);
  url.searchParams.set('v', version);
  return url.toString();
}

// The caller's family. ensure_family returns the existing one (it ran at sign-in) and
// never trusts anything from the client.
async function familyId(): Promise<string> {
  const { data, error } = await createClient().rpc('ensure_family');
  if (error) throw error;
  return data;
}

export async function listChildren(): Promise<Child[]> {
  const { data, error } = await createClient()
    .from('children')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data;
}

export async function addChild(input: { displayName: string; classOf: number }): Promise<Child> {
  const family_id = await familyId();
  // No id: the insert grant excludes it, the database generates it.
  const { data, error } = await createClient()
    .from('children')
    .insert({ family_id, display_name: input.displayName.trim(), class_of: input.classOf })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateChild(
  id: string,
  input: Partial<{ displayName: string; classOf: number }>,
): Promise<Child> {
  const patch: Database['public']['Tables']['children']['Update'] = {};
  if (input.displayName !== undefined) patch.display_name = input.displayName.trim();
  if (input.classOf !== undefined) patch.class_of = input.classOf;
  const { data, error } = await createClient()
    .from('children')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteChild(id: string): Promise<void> {
  const supabase = createClient();
  const { data: child, error: readError } = await supabase
    .from('children')
    .select('id, family_id, photo_path')
    .eq('id', id)
    .single();
  if (readError) throw readError;

  // Photo first: the storage delete policy joins through the child row, so once the row
  // is gone the file can't be removed by the parent any more. If this fails, stop.
  if (child.photo_path) {
    const { error } = await supabase.storage.from(BUCKET).remove([childPhotoPath(child)]);
    if (error) throw error;
  }

  const { error } = await supabase.from('children').delete().eq('id', id);
  if (error) throw error;
}

export async function setChildPhoto(child: Child, file: File): Promise<Child> {
  const jpeg = await resizeToSquareJpeg(file);
  const path = childPhotoPath(child);
  const supabase = createClient();
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, jpeg, { upsert: true, contentType: 'image/jpeg' });
  if (uploadError) throw uploadError;

  // Always write the row, even when photo_path is unchanged: the update trigger bumps
  // updated_at, which childPhotoUrl uses to bust the cache after a replace.
  const { data, error } = await supabase
    .from('children')
    .update({ photo_path: path })
    .eq('id', child.id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function removeChildPhoto(child: Child): Promise<Child> {
  const supabase = createClient();
  if (child.photo_path) {
    const { error } = await supabase.storage.from(BUCKET).remove([childPhotoPath(child)]);
    if (error) throw error;
  }
  const { data, error } = await supabase
    .from('children')
    .update({ photo_path: null })
    .eq('id', child.id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** A one-hour signed URL for the child's photo, or null if they have none. */
export async function childPhotoUrl(child: Child): Promise<string | null> {
  if (!child.photo_path) return null;
  const { data, error } = await createClient()
    .storage.from(BUCKET)
    .createSignedUrl(childPhotoPath(child), SIGNED_URL_SECONDS);
  if (error || !data) return null;
  return withCacheBust(data.signedUrl, child.updated_at);
}
