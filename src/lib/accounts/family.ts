import { createClient } from '@/lib/supabase/client';
import { childPhotoPath, listChildren } from './children';

// Family membership, invites, joining and leaving. Row-level security and the invite
// functions do the real checks; these helpers shape the calls. Browser only.

export type Role = 'parent' | 'student';
export type Membership = { userId: string; familyId: string; role: Role; childId: string | null };
export type Member = {
  userId: string;
  role: Role;
  childId: string | null;
  name: string | null;
  email: string | null;
  joinedAt: string;
};
export type OpenInvite = { id: string; role: Role; childId: string | null; createdAt: string; expiresAt: string };
export type InvitePreview = {
  role: Role;
  inviterName: string | null;
  childName: string | null;
  movesChildren: number;
  status: 'ok' | 'expired' | 'used' | 'revoked' | 'invalid' | 'already_member' | 'shared_family' | 'too_many_children';
};
export type JoinResult = { familyId: string; role: Role; childId: string | null; photosLost: number };

/** sessionStorage key the invite page parks the token under while the visitor signs in. */
export const INVITE_TOKEN_KEY = 'mhs-invite-token';

/** sessionStorage key for a message the invite page leaves for /account to show once. */
export const JOIN_NOTICE_KEY = 'mhs-join-notice';

// A full page load after joining or leaving, so per-child plan and grade caches start clean.
// An object so tests can replace it (jsdom's location can't be spied on).
export const nav = {
  go: (url: string) => location.assign(url),
  // Opens the parent's mail app with a real link click. location.assign would fire the page's
  // beforeunload prompt in some browsers, for a navigation that never leaves the page.
  mail: (href: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.style.display = 'none';
    document.body.appendChild(a);
    try {
      a.click();
    } finally {
      a.remove();
    }
  },
};

const BUCKET = 'child-photos';

/** The token rides in the fragment so it never reaches a server log or a Referer header. */
export function inviteUrl(origin: string, token: string): string {
  return `${origin}/invite#${token}`;
}

// The database raises these on purpose (P0001). They are written for parents: pass through.
const DATABASE_MESSAGES = [
  'This invite link is not valid.',
  'This invite link has expired.',
  'This invite link has already been used.',
  'This invite was cancelled.',
  'You are already in this family.',
  'You share a family with someone else. Leave it before joining another.',
  'Joining would give the family more than 6 children.',
  'A family can have at most 10 open invites.',
  'You are the only parent in this family.',
  'That student is not in your family.',
];

export function familyErrorMessage(err: unknown): string {
  const obj = typeof err === 'object' && err ? (err as { message?: unknown; code?: unknown }) : {};
  const message = typeof obj.message === 'string' ? obj.message : '';
  const known = DATABASE_MESSAGES.find((m) => message === m);
  if (known) return known;
  if (obj.code === '42501') return 'Only parents can do that.';
  return 'Something went wrong. Try again.';
}

function asRole(value: unknown): Role {
  return value === 'student' ? 'student' : 'parent';
}

async function currentUserId(): Promise<string> {
  const { data, error } = await createClient().auth.getSession();
  if (error) throw error;
  const id = data.session?.user.id;
  if (!id) throw new Error('Not signed in');
  return id;
}

export async function getMembership(): Promise<Membership> {
  const userId = await currentUserId();
  const { data, error } = await createClient()
    .from('family_members')
    .select('user_id, family_id, role, child_id')
    .eq('user_id', userId)
    .single();
  if (error) throw error;
  return { userId: data.user_id, familyId: data.family_id, role: asRole(data.role), childId: data.child_id };
}

export async function listMembers(): Promise<Member[]> {
  const { data, error } = await createClient()
    .from('family_members')
    .select('user_id, role, child_id, display_name, email, joined_at')
    .order('joined_at', { ascending: true });
  if (error) throw error;
  return data.map((r) => ({
    userId: r.user_id,
    role: asRole(r.role),
    childId: r.child_id,
    name: r.display_name,
    email: r.email,
    joinedAt: r.joined_at,
  }));
}

/**
 * Who made a change, for "Last changed … by X". The caller's own role comes from their row
 * in `members` unless `role` is given (a student's list holds only their own row, so an unknown editor there is a
 * parent). Returns null when there is nothing honest to say.
 */
export function changedByLabel(
  updatedBy: string | null,
  me: string,
  members: Member[],
  role?: Role,
): string | null {
  if (!updatedBy) return null;
  if (updatedBy === me) return 'by you';
  const who = members.find((m) => m.userId === updatedBy);
  const first = who?.name?.trim().split(/\s+/)[0];
  if (first) return `by ${first}`;
  if (who?.email) return `by ${who.email}`;
  return (role ?? members.find((m) => m.userId === me)?.role) === 'student' ? 'by a parent' : null;
}

export async function listOpenInvites(): Promise<OpenInvite[]> {
  const { data, error } = await createClient()
    .from('family_invites')
    .select('id, role, child_id, created_at, expires_at')
    .is('used_at', null)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data.map((r) => ({
    id: r.id,
    role: asRole(r.role),
    childId: r.child_id,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  }));
}

export async function createInvite(
  role: Role,
  childId?: string,
): Promise<{ id: string; url: string; expiresAt: string }> {
  const { data, error } = await createClient().rpc('create_invite', {
    p_role: role,
    ...(childId ? { p_child_id: childId } : {}),
  });
  if (error) throw error;
  const r = data as { id: string; token: string; expires_at: string };
  return { id: r.id, url: inviteUrl(window.location.origin, r.token), expiresAt: r.expires_at };
}

export async function revokeInvite(id: string): Promise<void> {
  const { error } = await createClient().rpc('revoke_invite', { p_invite_id: id });
  if (error) throw error;
}

export async function removeStudent(userId: string): Promise<void> {
  const { error } = await createClient().rpc('remove_student', { p_user_id: userId });
  if (error) throw error;
}

export async function leaveFamily(): Promise<void> {
  const { error } = await createClient().rpc('leave_family');
  if (error) throw error;
}

export async function previewInvite(token: string): Promise<InvitePreview> {
  const { data, error } = await createClient().rpc('invite_preview', { p_token: token });
  if (error) throw error;
  const r = data as {
    role: string;
    inviter_name: string | null;
    child_name: string | null;
    moves_children: number;
    status: InvitePreview['status'];
  };
  return {
    role: asRole(r.role),
    inviterName: r.inviter_name ?? null,
    childName: r.child_name ?? null,
    movesChildren: r.moves_children ?? 0,
    status: r.status,
  };
}

/**
 * Joins a family. Joining can move the caller's own children into the new family, which
 * changes their photo paths (and the old photo becomes unreadable), so the photos are
 * downloaded first and put back at the new path afterwards. A photo that can't be carried
 * over is counted in photosLost; the join itself is never retried or undone.
 */
export async function acceptInvite(token: string): Promise<JoinResult> {
  const supabase = createClient();
  const preview = await previewInvite(token);

  const blobs = new Map<string, Blob>();
  const failed = new Set<string>();
  const withPhoto = new Set<string>();
  if (preview.movesChildren > 0) {
    const children = (await listChildren()).filter((c) => c.photo_path);
    for (const c of children) {
      withPhoto.add(c.id);
      // A student can't write photos, so there is nothing to carry over for them.
      if (preview.role === 'student') continue;
      try {
        const { data, error } = await supabase.storage.from(BUCKET).download(childPhotoPath(c));
        if (error || !data) throw error ?? new Error('no photo');
        blobs.set(c.id, data);
      } catch {
        failed.add(c.id);
      }
    }
  }

  const { data, error } = await supabase.rpc('accept_invite', { p_token: token });
  if (error) throw error;
  const r = data as { family_id: string; role: string; child_id: string | null; moved_child_ids: string[] | null };
  const familyId = r.family_id;
  const moved = (r.moved_child_ids ?? []).filter((id) => withPhoto.has(id));

  let photosLost = 0;
  for (const id of moved) {
    const blob = blobs.get(id);
    if (!blob) {
      photosLost++;
      continue;
    }
    try {
      const path = childPhotoPath({ family_id: familyId, id });
      const { error: upErr } = await supabase.storage
        .from(BUCKET)
        .upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
      if (upErr) throw upErr;
      const { error: rowErr } = await supabase.from('children').update({ photo_path: path }).eq('id', id);
      if (rowErr) throw rowErr;
    } catch {
      photosLost++;
    }
  }

  return { familyId, role: asRole(r.role), childId: r.child_id ?? null, photosLost };
}
