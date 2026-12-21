import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fake browser client: the RPCs, the children read and getUser are all scripted per test.
const { client, removePhotoObject } = vi.hoisted(() => {
  const client = {
    rpc: vi.fn(),
    from: vi.fn(),
    in: vi.fn(),
    auth: { getUser: vi.fn() },
  };
  return { client, removePhotoObject: vi.fn<(s: unknown, c: { id: string }) => Promise<void>>(async () => {}) };
});
vi.mock('@/lib/supabase/client', () => ({ createClient: () => client }));
vi.mock('./children', async (orig) => ({
  ...(await orig<typeof import('./children')>()),
  removePhotoObject,
}));

import {
  DeleteAccountError,
  FAMILY_CHANGED,
  deleteAccount,
  deleteErrorMessage,
  joinNames,
  previewDeletion,
  timing,
  type DeletionPreview,
} from './delete-account';

const SERVER_CHANGED = { message: 'Your family changed. Reload the page.', code: 'P0001' };
const DEADLOCK = { message: 'deadlock detected', code: '40P01' };
const NETWORK = { message: 'TypeError: Failed to fetch', code: '' };

const kids = [
  { id: 'c2', name: 'Maya' },
  { id: 'c1', name: 'Zavien' },
];
const lastParent: DeletionPreview = { deletesFamily: true, children: kids, studentLogins: 0 };
const coParent: DeletionPreview = { deletesFamily: false, children: [], studentLogins: 0 };
const serverPreview = (p: DeletionPreview) => ({
  data: { deletes_family: p.deletesFamily, children: p.children, student_logins: p.studentLogins },
  error: null,
  status: 200,
});
const rows = [
  { id: 'c2', family_id: 'f1', photo_path: 'f1/c2.jpg' },
  { id: 'c1', family_id: 'f1', photo_path: null },
];

/** Scripts the RPCs: the preview answers `preview`, delete_account answers each of `deletes` in turn. */
function script(preview: DeletionPreview, deletes: { error: unknown; status?: number }[] = [{ error: null }]) {
  const queue = [...deletes];
  client.rpc.mockImplementation(async (name: string) => {
    if (name === 'delete_account_preview') return serverPreview(preview);
    const next = queue.shift() ?? { error: null };
    return { data: null, error: next.error, status: next.status ?? (next.error ? 400 : 204) };
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  timing.retryMs = 0;
  client.from.mockReturnValue({ select: () => ({ in: client.in }) });
  client.in.mockResolvedValue({ data: rows, error: null });
  client.auth.getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
});

const deleteCalls = () => client.rpc.mock.calls.filter(([n]) => n === 'delete_account');

describe('joinNames', () => {
  it('joins one, two and three names', () => {
    expect(joinNames(['Zavien'])).toBe('Zavien');
    expect(joinNames(['Zavien', 'Maya'])).toBe('Zavien and Maya');
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C');
    expect(joinNames([])).toBe('');
  });
});

describe('previewDeletion', () => {
  it('reads the server preview into camel case', async () => {
    script({ deletesFamily: true, children: kids, studentLogins: 2 });
    await expect(previewDeletion()).resolves.toEqual({ deletesFamily: true, children: kids, studentLogins: 2 });
  });

  it('throws when the server fails', async () => {
    client.rpc.mockResolvedValue({ data: null, error: { message: 'boom', code: 'XX000' }, status: 500 });
    await expect(previewDeletion()).rejects.toBeTruthy();
  });
});

describe('deleteAccount', () => {
  it('photos go first, then the RPC with the ids shown', async () => {
    script(lastParent);
    const order: string[] = [];
    removePhotoObject.mockImplementation(async (_s: unknown, c: { id: string }) => {
      order.push(`photo:${c.id}`);
    });
    const rpc = client.rpc.getMockImplementation()!;
    client.rpc.mockImplementation(async (name: string, args?: unknown) => {
      order.push(name);
      return rpc(name, args);
    });
    await deleteAccount(lastParent);
    expect(order).toEqual(['delete_account_preview', 'photo:c2', 'photo:c1', 'delete_account']);
    expect(client.in).toHaveBeenCalledWith('id', ['c2', 'c1']);
    expect(deleteCalls()[0][1]).toEqual({ p_child_ids: ['c2', 'c1'] });
  });

  it('removes no photo when the family stays', async () => {
    script(coParent);
    await deleteAccount(coParent);
    expect(removePhotoObject).not.toHaveBeenCalled();
    expect(client.from).not.toHaveBeenCalled();
    expect(deleteCalls()[0][1]).toEqual({ p_child_ids: [] });
  });

  it('a failed photo removal stops before the RPC', async () => {
    script(lastParent);
    removePhotoObject.mockRejectedValueOnce(new Error('storage down'));
    const err = await deleteAccount(lastParent).catch((e) => e);
    expect(err).toBeInstanceOf(DeleteAccountError);
    expect(deleteCalls()).toHaveLength(0);
    expect(deleteErrorMessage(err)).toBe(
      "Your account wasn't deleted, but some photos may have been removed. Try again.",
    );
  });

  it('a family that changed since the dialog opened removes nothing', async () => {
    script({ ...lastParent, children: [...kids, { id: 'c3', name: 'New' }] });
    const err = await deleteAccount(lastParent).catch((e) => e);
    expect(deleteErrorMessage(err)).toBe(FAMILY_CHANGED);
    expect(removePhotoObject).not.toHaveBeenCalled();
    expect(deleteCalls()).toHaveLength(0);
  });

  it('a co-parent who left since the dialog opened removes nothing', async () => {
    script(lastParent);
    const err = await deleteAccount({ ...coParent }).catch((e) => e);
    expect(deleteErrorMessage(err)).toBe(FAMILY_CHANGED);
    expect(removePhotoObject).not.toHaveBeenCalled();
  });

  it('a new student login does not block the delete', async () => {
    script({ ...lastParent, studentLogins: 1 });
    await expect(deleteAccount(lastParent)).resolves.toBeUndefined();
  });

  it('a changed family shows the reload message', async () => {
    script(coParent, [{ error: SERVER_CHANGED }]);
    const err = await deleteAccount(coParent).catch((e) => e);
    expect(deleteErrorMessage(err)).toBe(FAMILY_CHANGED);
    expect(client.auth.getUser).not.toHaveBeenCalled();
  });

  it('retries a deadlock twice, without removing photos again', async () => {
    script(lastParent, [{ error: DEADLOCK }, { error: { ...DEADLOCK, code: '40001' } }, { error: null }]);
    await deleteAccount(lastParent);
    expect(deleteCalls()).toHaveLength(3);
    expect(removePhotoObject).toHaveBeenCalledTimes(2);
  });

  it('gives up after three tries', async () => {
    script(coParent, [{ error: DEADLOCK }, { error: DEADLOCK }, { error: DEADLOCK }, { error: null }]);
    const err = await deleteAccount(coParent).catch((e) => e);
    expect(deleteCalls()).toHaveLength(3);
    expect(deleteErrorMessage(err)).toBe("Your account wasn't deleted. Try again.");
  });

  it('a lost reply after a successful delete counts as success', async () => {
    script(lastParent, [{ error: NETWORK, status: 0 }, { error: SERVER_CHANGED }]);
    client.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: { message: 'User from sub claim in JWT does not exist', code: 'user_not_found', status: 403 },
    });
    await expect(deleteAccount(lastParent)).resolves.toBeUndefined();
    expect(deleteCalls()).toHaveLength(2);
  });

  it('a lost reply while the user still exists is an error', async () => {
    script(coParent, [{ error: NETWORK, status: 0 }, { error: SERVER_CHANGED }]);
    const err = await deleteAccount(coParent).catch((e) => e);
    expect(client.auth.getUser).toHaveBeenCalled();
    expect(deleteErrorMessage(err)).toBe(FAMILY_CHANGED);
  });

  it('other failures say the account was not deleted, after checking the user still exists', async () => {
    script(coParent, [{ error: { message: 'boom', code: 'XX000' } }]);
    const err = await deleteAccount(coParent).catch((e) => e);
    expect(client.auth.getUser).toHaveBeenCalled();
    expect(deleteErrorMessage(err)).toBe("Your account wasn't deleted. Try again.");
  });

  it('a 502 after the delete went through counts as success', async () => {
    script(lastParent, [{ error: { message: 'Bad Gateway', code: '' }, status: 502 }]);
    client.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: { message: 'User from sub claim in JWT does not exist', code: 'user_not_found', status: 403 },
    });
    await expect(deleteAccount(lastParent)).resolves.toBeUndefined();
    expect(deleteCalls()).toHaveLength(1);
  });

  it('a 502 while the user still exists is an error', async () => {
    script(lastParent, [{ error: { message: 'Bad Gateway', code: '' }, status: 502 }]);
    const err = await deleteAccount(lastParent).catch((e) => e);
    expect(deleteErrorMessage(err)).toBe(
      "Your account wasn't deleted, but some photos may have been removed. Try again.",
    );
  });

  it('a family that changed after photos were removed says the photos may be gone', async () => {
    script(lastParent, [{ error: SERVER_CHANGED }]);
    const err = await deleteAccount(lastParent).catch((e) => e);
    expect(removePhotoObject).toHaveBeenCalled();
    expect(deleteErrorMessage(err)).toBe(
      'Your family changed since you opened this, and some photos may have been removed. Reload the page and check again.',
    );
  });

  it('a failed preview check removes nothing', async () => {
    client.rpc.mockResolvedValue({ data: null, error: NETWORK, status: 0 });
    const err = await deleteAccount(lastParent).catch((e) => e);
    expect(deleteErrorMessage(err)).toBe("Your account wasn't deleted. Try again.");
    expect(removePhotoObject).not.toHaveBeenCalled();
  });
});
