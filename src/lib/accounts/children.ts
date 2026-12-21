import type { Database } from '@/lib/supabase/database.types';
import { createClient } from '@/lib/supabase/client';
import { resizeToSquareJpeg } from '@/lib/photo';

// Child profiles for the signed-in parent's family. Row-level security does the real
// access checks; these helpers only shape the calls. Browser only.

export type Child = Database['public']['Tables']['children']['Row'];

const BUCKET = 'child-photos';
const SIGNED_URL_SECONDS = 60 * 60;

/** Raised when a write touched no rows: removed in another tab, or not ours to change. */
export class ChildGoneError extends Error {
  constructor() {
    super('No child row was changed');
    this.name = 'ChildGoneError';
  }
}

/** Raised when storage reports success but removed nothing (row-level security refuses silently). */
export class PhotoNotRemovedError extends Error {
  constructor() {
    super('The photo was not removed');
    this.name = 'PhotoNotRemovedError';
  }
}

/** Copy for errors the database can raise on purpose. Anything else gets the generic line. */
export function childErrorMessage(err: unknown): string {
  const obj = typeof err === 'object' && err ? (err as { message?: unknown; code?: unknown }) : {};
  const message = typeof obj.message === 'string' ? obj.message : '';
  if (/at most 6 children/i.test(message)) return 'A family can have up to 6 children.';
  // PGRST116: .single() found no row.
  if (err instanceof ChildGoneError || obj.code === 'PGRST116') {
    return 'That profile was changed or removed elsewhere. Reload the page.';
  }
  return 'Something went wrong. Try again.';
}

/** The only object name the storage policies accept for a child's photo. */
export function childPhotoPath(child: Pick<Child, 'family_id' | 'id'>): string {
  return `${child.family_id}/${child.id}.jpg`;
}

// Removes the child's photo object. Called even when photo_path is null: a photo can be
// uploaded and then the row update fail, leaving a file the row doesn't mention.
// Storage answers both "refused" and "already gone" with no error and an empty list. When a
// photo was expected, check which: already gone (an interrupted earlier delete, or removed
// in Studio) is fine; still there means the removal was refused, so stop.
export async function removePhotoObject(
  supabase: ReturnType<typeof createClient>,
  child: Pick<Child, 'family_id' | 'id' | 'photo_path'>,
): Promise<void> {
  const path = childPhotoPath(child);
  const bucket = supabase.storage.from(BUCKET);
  const { data, error } = await bucket.remove([path]);
  if (error) throw error;
  if (!child.photo_path || (data && data.length > 0)) return;
  // exists() reads with the select policy, which a parent passes while the child row is
  // alive, so a file they can't see isn't mistaken for a missing one. Unexpected errors throw.
  const { data: stillThere } = await bucket.exists(path);
  if (stillThere) throw new PhotoNotRemovedError();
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
  // .single() errors (PGRST116) if no row was updated.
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
  await removePhotoObject(supabase, child);

  const { data, error } = await supabase.from('children').delete().eq('id', id).select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new ChildGoneError();
}

/**
 * Uploads the child's photo. Pass the JPEG from resizeToSquareJpeg (the form already made
 * it for the preview); a File is resized here first.
 */
export async function setChildPhoto(child: Child, photo: Blob): Promise<Child> {
  const jpeg = photo instanceof File ? await resizeToSquareJpeg(photo) : photo;
  const path = childPhotoPath(child);
  const supabase = createClient();
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, jpeg, { upsert: true, contentType: 'image/jpeg' });
  if (uploadError) throw uploadError;

  // Always write the row, even when photo_path is unchanged: the update trigger bumps
  // updated_at, which childPhotoUrl uses to bust the cache after a replace.
  // .single() errors (PGRST116) if no row was updated.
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
  await removePhotoObject(supabase, child);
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
  // cacheNonce: updated_at moves on every replace, so a new photo is never served from cache.
  const { data, error } = await createClient()
    .storage.from(BUCKET)
    .createSignedUrl(childPhotoPath(child), SIGNED_URL_SECONDS, { cacheNonce: child.updated_at });
  if (error || !data) return null;
  return data.signedUrl;
}
