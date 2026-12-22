import { beforeEach, describe, expect, it, vi } from 'vitest';

const { client, previewDeletion } = vi.hoisted(() => ({
  client: { from: vi.fn(), rpc: vi.fn() },
  previewDeletion: vi.fn(),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => client }));
vi.mock('./delete-account', () => ({ previewDeletion }));

import { TERMS_VERSION } from '@/components/legal/dates';
import { acceptTerms, getTermsStatus } from './terms';

const accepted = (...versions: number[]) =>
  client.from.mockReturnValue({
    select: async () => ({ data: versions.map((terms_version) => ({ terms_version })), error: null }),
  });
const empty = { deletesFamily: true, children: [], studentLogins: 0 };

beforeEach(() => {
  vi.clearAllMocks();
  previewDeletion.mockResolvedValue(empty);
});

describe('getTermsStatus', () => {
  it('accepted at the current version', async () => {
    accepted(TERMS_VERSION);
    expect(await getTermsStatus()).toEqual({ accepted: true, canDelete: false });
  });

  it('a new, empty account may be deleted on declining', async () => {
    accepted();
    expect(await getTermsStatus()).toEqual({ accepted: false, canDelete: true });
  });

  it.each([
    ['has children', { ...empty, children: [{ id: 'c', name: 'Maya' }] }],
    ['has linked students', { ...empty, studentLogins: 1 }],
    ['is a co-parent or student', { ...empty, deletesFamily: false }],
  ])('never offers to delete an account that %s', async (_label, preview) => {
    accepted();
    previewDeletion.mockResolvedValue(preview);
    expect(await getTermsStatus()).toEqual({ accepted: false, canDelete: false });
  });

  it('someone asked again after agreeing to an older version is never deleted', async () => {
    accepted(TERMS_VERSION - 1);
    expect(await getTermsStatus()).toEqual({ accepted: false, canDelete: false });
  });

  it("doesn't offer to delete when it can't check what would go", async () => {
    accepted();
    previewDeletion.mockRejectedValue(new Error('x'));
    expect(await getTermsStatus()).toEqual({ accepted: false, canDelete: false });
  });

  it('throws when the agreement cannot be read', async () => {
    client.from.mockReturnValue({ select: async () => ({ data: null, error: new Error('down') }) });
    await expect(getTermsStatus()).rejects.toThrow('down');
  });
});

it('acceptTerms sends the current version', async () => {
  client.rpc.mockResolvedValue({ error: null });
  await acceptTerms();
  expect(client.rpc).toHaveBeenCalledWith('accept_terms', { p_version: TERMS_VERSION });
});
