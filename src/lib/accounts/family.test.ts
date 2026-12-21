// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Result = { data: unknown; error: unknown };
const fake = {
  calls: [] as string[],
  rpcs: {} as Record<string, Result>,
  tables: {} as Record<string, Result>,
  downloads: {} as Record<string, Result>,
  uploadError: null as unknown,
  filters: [] as string[],
  patches: [] as unknown[],
};

function table(name: string) {
  let op = 'select';
  const b: Record<string, unknown> = {
    select: () => b,
    eq: (c: string, v: unknown) => (fake.filters.push(`eq ${c} ${v}`), b),
    is: (c: string, v: unknown) => (fake.filters.push(`is ${c} ${v}`), b),
    gt: (c: string) => (fake.filters.push(`gt ${c}`), b),
    order: (c: string, o: { ascending: boolean }) => (fake.filters.push(`order ${c} ${o.ascending}`), b),
    update: (p: unknown) => ((op = 'update'), fake.patches.push(p), b),
    single: () => Promise.resolve(fake.tables[name]),
    then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
      fake.calls.push(`${name}.${op}`);
      return Promise.resolve(op === 'update' ? { data: null, error: null } : fake.tables[name]).then(res, rej);
    },
  };
  return b;
}

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'u1' } } }, error: null }) },
    from: (n: string) => table(n),
    rpc: (name: string, args: unknown) => {
      fake.calls.push(`rpc ${name} ${JSON.stringify(args)}`);
      return Promise.resolve(fake.rpcs[name] ?? { data: null, error: null });
    },
    storage: {
      from: () => ({
        download: (p: string) => {
          fake.calls.push(`download ${p}`);
          return Promise.resolve(fake.downloads[p] ?? { data: null, error: new Error('missing') });
        },
        upload: (p: string, _b: unknown, o: unknown) => {
          fake.calls.push(`upload ${p} ${JSON.stringify(o)}`);
          return Promise.resolve({ data: null, error: fake.uploadError });
        },
      }),
    },
  }),
}));

const f = await import('./family');

const blob = new Blob(['x']);
const child = { id: 'c1', family_id: 'old', photo_path: 'old/c1.jpg' };
const preview = (over: Record<string, unknown> = {}) => ({
  data: { role: 'parent', inviter_name: 'Pat', child_name: null, moves_children: 1, status: 'ok', ...over },
  error: null,
});

beforeEach(() => {
  fake.calls = [];
  fake.filters = [];
  fake.patches = [];
  fake.uploadError = null;
  fake.rpcs = {
    invite_preview: preview(),
    accept_invite: { data: { family_id: 'new', role: 'parent', child_id: null, moved_child_ids: ['c1'] }, error: null },
  };
  fake.tables = { children: { data: [child], error: null } };
  fake.downloads = { 'old/c1.jpg': { data: blob, error: null } };
});

describe('inviteUrl', () => {
  it('puts the token in the fragment', () => {
    expect(f.inviteUrl('https://x.test', 'ab12')).toBe('https://x.test/invite#ab12');
  });
});

describe('createInvite', () => {
  it('returns the invite id, a fragment URL and the expiry', async () => {
    fake.rpcs.create_invite = { data: { id: 'i1', token: 'tok', expires_at: '2026-12-30T00:00:00Z' }, error: null };
    const r = await f.createInvite('student', 'c1');
    expect(r).toEqual({ id: 'i1', url: `${window.location.origin}/invite#tok`, expiresAt: '2026-12-30T00:00:00Z' });
    expect(fake.calls[0]).toBe('rpc create_invite {"p_role":"student","p_child_id":"c1"}');
  });
});

describe('familyErrorMessage', () => {
  it('passes the database messages through unchanged', () => {
    for (const m of [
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
    ]) {
      expect(f.familyErrorMessage({ code: 'P0001', message: m })).toBe(m);
    }
  });
  it('maps 42501 and everything else', () => {
    expect(f.familyErrorMessage({ code: '42501', message: 'denied' })).toBe('Only parents can do that.');
    expect(f.familyErrorMessage(new Error('boom'))).toBe('Something went wrong. Try again.');
    expect(f.familyErrorMessage(null)).toBe('Something went wrong. Try again.');
  });
});

describe('reads', () => {
  it('getMembership reads the caller row', async () => {
    fake.tables.family_members = {
      data: { user_id: 'u1', family_id: 'f1', role: 'student', child_id: 'c1' },
      error: null,
    };
    expect(await f.getMembership()).toEqual({ userId: 'u1', familyId: 'f1', role: 'student', childId: 'c1' });
    expect(fake.filters).toContain('eq user_id u1');
  });
  it('listOpenInvites filters on the server, newest first', async () => {
    fake.tables.family_invites = {
      data: [{ id: 'i1', role: 'parent', child_id: null, created_at: 'a', expires_at: 'b' }],
      error: null,
    };
    expect(await f.listOpenInvites()).toEqual([
      { id: 'i1', role: 'parent', childId: null, createdAt: 'a', expiresAt: 'b' },
    ]);
    expect(fake.filters).toEqual(['is used_at null', 'is revoked_at null', 'gt expires_at', 'order created_at false']);
  });
  it('listMembers maps rows', async () => {
    fake.tables.family_members = {
      data: [{ user_id: 'u1', role: 'parent', child_id: null, display_name: 'Pat', email: 'p@x', joined_at: 'j' }],
      error: null,
    };
    expect(await f.listMembers()).toEqual([
      { userId: 'u1', role: 'parent', childId: null, name: 'Pat', email: 'p@x', joinedAt: 'j' },
    ]);
  });
});

describe('acceptInvite', () => {
  it('downloads own photos first, then re-uploads them to the new path and saves photo_path', async () => {
    const r = await f.acceptInvite('tok');
    const iDown = fake.calls.indexOf('download old/c1.jpg');
    const iRpc = fake.calls.findIndex((c) => c.startsWith('rpc accept_invite'));
    expect(iDown).toBeGreaterThan(-1);
    expect(iDown).toBeLessThan(iRpc);
    expect(fake.calls).toContain('upload new/c1.jpg {"upsert":true,"contentType":"image/jpeg"}');
    expect(fake.calls).toContain('children.update');
    expect(fake.patches).toEqual([{ photo_path: 'new/c1.jpg' }]);
    expect(r).toEqual({ familyId: 'new', role: 'parent', childId: null, photosLost: 0 });
  });

  it('counts a failed re-upload in photosLost and does not throw', async () => {
    fake.uploadError = new Error('nope');
    const r = await f.acceptInvite('tok');
    expect(r.photosLost).toBe(1);
    expect(fake.patches).toEqual([]);
  });

  it('counts a failed download in photosLost and still joins', async () => {
    fake.downloads = {};
    const r = await f.acceptInvite('tok');
    expect(r.photosLost).toBe(1);
    expect(fake.calls.some((c) => c.startsWith('rpc accept_invite'))).toBe(true);
    expect(fake.calls.some((c) => c.startsWith('upload'))).toBe(false);
  });

  it('does not download photos when nothing moves', async () => {
    fake.rpcs.invite_preview = preview({ moves_children: 0 });
    fake.rpcs.accept_invite = { data: { family_id: 'new', role: 'parent', child_id: null, moved_child_ids: [] }, error: null };
    const r = await f.acceptInvite('tok');
    expect(fake.calls.some((c) => c.startsWith('download') || c === 'children.select')).toBe(false);
    expect(r.photosLost).toBe(0);
  });

  it('for a student invite skips re-uploads and counts each moved photo as lost', async () => {
    fake.rpcs.invite_preview = preview({ role: 'student' });
    fake.rpcs.accept_invite = { data: { family_id: 'new', role: 'student', child_id: 'c9', moved_child_ids: ['c1'] }, error: null };
    const r = await f.acceptInvite('tok');
    expect(fake.calls.some((c) => c.startsWith('upload'))).toBe(false);
    expect(r).toEqual({ familyId: 'new', role: 'student', childId: 'c9', photosLost: 1 });
  });

  it('never retries the RPC when it fails', async () => {
    fake.rpcs.accept_invite = { data: null, error: { code: 'P0001', message: 'This invite link has expired.' } };
    await expect(f.acceptInvite('tok')).rejects.toMatchObject({ message: 'This invite link has expired.' });
    expect(fake.calls.filter((c) => c.startsWith('rpc accept_invite'))).toHaveLength(1);
  });
});

describe('changedByLabel', () => {
  const member = (over: Partial<import('./family').Member>): import('./family').Member => ({
    userId: 'u2', role: 'parent', childId: null, name: null, email: null, joinedAt: '2026-12-01T00:00:00Z', ...over,
  });

  it('is "by you" for the caller', () => {
    expect(f.changedByLabel('u1', 'u1', [])).toBe('by you');
  });

  it('uses the first word of a named member', () => {
    expect(f.changedByLabel('u2', 'u1', [member({ name: ' Jane  Doe ' })])).toBe('by Jane');
  });

  it('falls back to the email when there is no name', () => {
    expect(f.changedByLabel('u3', 'u1', [member({ userId: 'u3', email: 'p@x.test' })])).toBe('by p@x.test');
  });

  it('says "by a parent" for an unknown editor when the caller is a student', () => {
    const me = member({ userId: 'u1', role: 'student' });
    expect(f.changedByLabel('u9', 'u1', [me])).toBe('by a parent');
  });

  it('uses the given role when the caller is not in the list', () => {
    expect(f.changedByLabel('u9', 'u1', [], 'student')).toBe('by a parent');
    expect(f.changedByLabel('u9', 'u1', [], 'parent')).toBeNull();
  });

  it('has no label for an unknown editor when the caller is a parent', () => {
    expect(f.changedByLabel('u9', 'u1', [member({ userId: 'u1' })])).toBeNull();
    expect(f.changedByLabel('u9', 'u1', [])).toBeNull();
  });

  it('has no label when nobody is recorded', () => {
    expect(f.changedByLabel(null, 'u1', [])).toBeNull();
  });
});
