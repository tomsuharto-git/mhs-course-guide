import { createClient } from '@/lib/supabase/client';
import { removePhotoObject } from './children';

// Deleting the signed-in user's account (Plan 6). The server does the deleting
// (delete_account in 20261224000001_account_deletion.sql); the browser removes the photos
// first, because storage objects can't be deleted from SQL. Browser only.

/** What deleting the account would delete, as the confirmation shows it. */
export interface DeletionPreview {
  /** The caller is the family's last parent: the family and everything in it goes. */
  deletesFamily: boolean;
  /** The children that go with it. Empty unless deletesFamily. */
  children: { id: string; name: string }[];
  /** Student logins linked to the family. They keep their login and start empty. */
  studentLogins: number;
}

export const FAMILY_CHANGED = 'Your family changed since you opened this. Reload the page and check again.';
export const FAMILY_CHANGED_PHOTOS =
  'Your family changed since you opened this, and some photos may have been removed. Reload the page and check again.';

/** The refusal delete_account raises when the family isn't what the confirmation named. */
const SERVER_FAMILY_CHANGED = 'Your family changed. Reload the page.';
/** Deadlock and serialization failure: a planner save raced the delete. Safe to try again. */
const RETRY_CODES = new Set(['40P01', '40001']);
const MAX_RETRIES = 2;

/** Test hook: the pause between tries. */
export const timing = { retryMs: 400 };

export class DeleteAccountError extends Error {
  constructor(
    readonly reason: 'family-changed' | 'failed',
    /** A photo removal had started, so some photos may be gone. */
    readonly photosStarted: boolean,
  ) {
    super(reason === 'family-changed' ? FAMILY_CHANGED : "The account wasn't deleted");
    this.name = 'DeleteAccountError';
  }
}

export function deleteErrorMessage(err: unknown): string {
  if (err instanceof DeleteAccountError && err.reason === 'family-changed') {
    return err.photosStarted ? FAMILY_CHANGED_PHOTOS : FAMILY_CHANGED;
  }
  return err instanceof DeleteAccountError && err.photosStarted
    ? "Your account wasn't deleted, but some photos may have been removed. Try again."
    : "Your account wasn't deleted. Try again.";
}

/** "A", "A and B", "A, B and C". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export async function previewDeletion(): Promise<DeletionPreview> {
  const { data, error } = await createClient().rpc('delete_account_preview');
  if (error) throw error;
  const raw = (data ?? {}) as {
    deletes_family?: unknown;
    children?: { id: string; name: string }[];
    student_logins?: unknown;
  };
  return {
    deletesFamily: raw.deletes_family === true,
    children: (raw.children ?? []).map((c) => ({ id: c.id, name: c.name })),
    studentLogins: typeof raw.student_logins === 'number' ? raw.student_logins : 0,
  };
}

function sameIds(a: readonly { id: string }[], b: readonly { id: string }[]): boolean {
  const x = a.map((c) => c.id).sort();
  const y = b.map((c) => c.id).sort();
  return x.length === y.length && x.every((id, i) => id === y[i]);
}

/**
 * Deletes the account the confirmation described. Checks the preview again first: if the
 * family changed since (a co-parent left, a child was added), nothing is removed. Then the
 * photos of the children named, then the account. A student joining meanwhile doesn't matter:
 * their login survives either way.
 */
export async function deleteAccount(shown: DeletionPreview): Promise<void> {
  const supabase = createClient();

  let now: DeletionPreview;
  try {
    now = await previewDeletion();
  } catch {
    throw new DeleteAccountError('failed', false);
  }
  if (now.deletesFamily !== shown.deletesFamily || !sameIds(now.children, shown.children)) {
    throw new DeleteAccountError('family-changed', false);
  }

  const ids = shown.deletesFamily ? shown.children.map((c) => c.id) : [];
  let photosStarted = false;
  if (ids.length > 0) {
    const { data: rows, error } = await supabase
      .from('children')
      .select('id, family_id, photo_path')
      .in('id', ids);
    if (error) throw new DeleteAccountError('failed', false);
    if (!rows || rows.length !== ids.length) throw new DeleteAccountError('family-changed', false);
    // The storage policies need the child row, so photos must go before the account does.
    // One failure stops everything: the account stays.
    try {
      for (const row of rows) {
        photosStarted = true;
        await removePhotoObject(supabase, row);
      }
    } catch {
      throw new DeleteAccountError('failed', true);
    }
  }

  // Retries only the RPC; the photos are already gone.
  let uncertain = false;
  for (let attempt = 0; ; attempt++) {
    const { error, status } = await supabase.rpc('delete_account', { p_child_ids: ids });
    if (!error) return;
    // No reply (network) or a lost race: the delete may or may not have happened.
    const retryable = status === 0 || RETRY_CODES.has(error.code);
    if (retryable) uncertain = true;
    if (retryable && attempt < MAX_RETRIES) {
      await new Promise((resolve) => setTimeout(resolve, timing.retryMs));
      continue;
    }
    // The delete may have committed anyway: a reply lost after it succeeded makes the next try
    // look like a changed family, and a gateway can answer 5xx after the commit. Only a clean
    // refusal on a first, certain try skips the check.
    const familyChanged = error.message === SERVER_FAMILY_CHANGED;
    if ((uncertain || !familyChanged) && (await userGone(supabase))) return;
    throw new DeleteAccountError(familyChanged ? 'family-changed' : 'failed', photosStarted);
  }
}

/** True only when the server says this user no longer exists. Any other answer: assume they do. */
async function userGone(supabase: ReturnType<typeof createClient>): Promise<boolean> {
  try {
    const { error } = await supabase.auth.getUser();
    return error?.code === 'user_not_found';
  } catch {
    return false;
  }
}
