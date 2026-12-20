import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Child } from './children';

// A fake browser client that records the order of storage and table calls.
type Fake = {
  calls: string[];
  row: Partial<Child> | null;
  removeResult: { data: unknown[] | null; error: Error | null };
  deleteRows: unknown[];
  updateRows: number;
  signOptions: unknown;
  exists: boolean;
};
const fake: Fake = {
  calls: [],
  row: null,
  removeResult: { data: [], error: null },
  deleteRows: [],
  updateRows: 1,
  signOptions: undefined,
  exists: true,
};

function table(name: string) {
  let op: 'select' | 'delete' | 'update' = 'select';
  let patch: Record<string, unknown> = {};
  const result = () => {
    fake.calls.push(`${name}.${op}`);
    if (op === 'delete') return { data: fake.deleteRows, error: null };
    if (op === 'update') {
      return fake.updateRows === 0
        ? { data: null, error: { code: 'PGRST116', message: 'no rows' } }
        : { data: { ...fake.row, ...patch }, error: null };
    }
    return fake.row
      ? { data: fake.row, error: null }
      : { data: null, error: { code: 'PGRST116', message: 'no rows' } };
  };
  const b = {
    select: () => b,
    eq: () => b,
    order: () => b,
    delete: () => ((op = 'delete'), b),
    update: (p: Record<string, unknown>) => ((op = 'update'), (patch = p), b),
    single: () => Promise.resolve(result()),
    then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
      Promise.resolve(result()).then(res, rej),
  };
  return b;
}

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: (name: string) => table(name),
    rpc: () => Promise.resolve({ data: 'fam', error: null }),
    storage: {
      from: () => ({
        remove: (paths: string[]) => {
          fake.calls.push(`storage.remove ${paths.join(',')}`);
          return Promise.resolve(fake.removeResult);
        },
        exists: (path: string) => {
          fake.calls.push(`storage.exists ${path}`);
          return Promise.resolve({ data: fake.exists, error: null });
        },
        upload: (path: string) => {
          fake.calls.push(`storage.upload ${path}`);
          return Promise.resolve({ data: { path }, error: null });
        },
        createSignedUrl: (_path: string, _secs: number, options: unknown) => {
          fake.signOptions = options;
          return Promise.resolve({ data: { signedUrl: 'http://x/sign?token=t' }, error: null });
        },
      }),
    },
  }),
}));

const {
  childErrorMessage,
  childPhotoPath,
  childPhotoUrl,
  deleteChild,
  removeChildPhoto,
  setChildPhoto,
  updateChild,
} = await import('./children');

const base: Child = {
  id: 'c1',
  family_id: 'f1',
  display_name: 'Sam',
  class_of: 2029,
  photo_path: 'f1/c1.jpg',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-20T10:00:00Z',
};

beforeEach(() => {
  fake.calls = [];
  fake.row = { ...base };
  fake.removeResult = { data: [{ name: 'f1/c1.jpg' }], error: null };
  fake.deleteRows = [{ id: 'c1' }];
  fake.updateRows = 1;
  fake.signOptions = undefined;
  fake.exists = true;
});

describe('childPhotoPath', () => {
  it('is exactly {family_id}/{child_id}.jpg', () => {
    expect(childPhotoPath({ family_id: 'f1', id: 'c1' })).toBe('f1/c1.jpg');
  });
});

describe('deleteChild', () => {
  it('removes the photo before deleting the row', async () => {
    await deleteChild('c1');
    expect(fake.calls).toEqual(['children.select', 'storage.remove f1/c1.jpg', 'children.delete']);
  });

  it('still tries to remove the photo when photo_path is null', async () => {
    // A photo can be uploaded and then the row update fail, leaving photo_path null.
    fake.row = { ...base, photo_path: null };
    fake.removeResult = { data: [], error: null };
    await deleteChild('c1');
    expect(fake.calls).toEqual(['children.select', 'storage.remove f1/c1.jpg', 'children.delete']);
  });

  it('does not delete the row when photo removal errors', async () => {
    fake.removeResult = { data: null, error: new Error('storage down') };
    await expect(deleteChild('c1')).rejects.toThrow();
    expect(fake.calls).not.toContain('children.delete');
  });

  it('does not delete the row when an expected photo was not removed and is still there (RLS refusal)', async () => {
    fake.removeResult = { data: [], error: null };
    fake.exists = true;
    await expect(deleteChild('c1')).rejects.toThrow();
    expect(fake.calls).toContain('storage.exists f1/c1.jpg');
    expect(fake.calls).not.toContain('children.delete');
  });

  it('deletes the row when the expected photo is already gone', async () => {
    // An interrupted earlier delete, or the file removed in Studio: same empty list.
    fake.removeResult = { data: [], error: null };
    fake.exists = false;
    await deleteChild('c1');
    expect(fake.calls).toEqual([
      'children.select',
      'storage.remove f1/c1.jpg',
      'storage.exists f1/c1.jpg',
      'children.delete',
    ]);
  });

  it('fails when the row is already gone', async () => {
    fake.row = null;
    await expect(deleteChild('c1')).rejects.toBeTruthy();
    expect(fake.calls).toEqual(['children.select']);
  });

  it('fails when the delete touched no rows', async () => {
    fake.deleteRows = [];
    await expect(deleteChild('c1')).rejects.toBeTruthy();
  });
});

describe('removeChildPhoto', () => {
  it('fails without clearing photo_path when the removal was refused', async () => {
    fake.removeResult = { data: [], error: null };
    fake.exists = true;
    await expect(removeChildPhoto(base)).rejects.toThrow();
    expect(fake.calls).not.toContain('children.update');
  });

  it('clears photo_path when the photo is already gone', async () => {
    fake.removeResult = { data: [], error: null };
    fake.exists = false;
    const child = await removeChildPhoto(base);
    expect(fake.calls).toEqual(['storage.remove f1/c1.jpg', 'storage.exists f1/c1.jpg', 'children.update']);
    expect(child.photo_path).toBeNull();
  });

  it('removes the object, then clears photo_path', async () => {
    const child = await removeChildPhoto(base);
    expect(fake.calls).toEqual(['storage.remove f1/c1.jpg', 'children.update']);
    expect(child.photo_path).toBeNull();
  });
});

describe('updateChild', () => {
  it('fails when no row was updated', async () => {
    fake.updateRows = 0;
    const err = await updateChild('c1', { displayName: 'X' }).catch((e) => e);
    expect(childErrorMessage(err)).toBe('That profile was changed or removed elsewhere. Reload the page.');
  });
});

describe('setChildPhoto', () => {
  it('uploads an already-resized JPEG blob as-is', async () => {
    const jpeg = new Blob([new Uint8Array(10)], { type: 'image/jpeg' });
    const child = await setChildPhoto(base, jpeg);
    expect(fake.calls).toEqual(['storage.upload f1/c1.jpg', 'children.update']);
    expect(child.photo_path).toBe('f1/c1.jpg');
  });
});

describe('childPhotoUrl', () => {
  it('signs for an hour with updated_at as the cache nonce', async () => {
    await childPhotoUrl(base);
    expect(fake.signOptions).toEqual({ cacheNonce: base.updated_at });
  });
  it('is null without a photo', async () => {
    expect(await childPhotoUrl({ ...base, photo_path: null })).toBeNull();
  });
});

describe('childErrorMessage', () => {
  it('names the 6-child limit', () => {
    expect(childErrorMessage({ message: 'A family can have at most 6 children' })).toBe(
      'A family can have up to 6 children.',
    );
  });
  it('falls back to a generic line', () => {
    expect(childErrorMessage(new Error('boom'))).toBe('Something went wrong. Try again.');
  });
});
