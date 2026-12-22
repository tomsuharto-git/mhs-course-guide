// Tries to break 20261225000001_terms_acceptance.sql.
// Needs the local stack: run `supabase start`, then `npm run test:db`.
import { afterAll, describe, expect, test } from 'vitest';
import { anonClient, cleanupTestUsers, createTestUser, serviceClient, uniqueEmail } from './test-helpers';

afterAll(cleanupTestUsers);

const user = (label: string) => createTestUser(uniqueEmail(label));
const rowsOf = async (userId: string) =>
  (await serviceClient().from('terms_acceptances').select('*').eq('user_id', userId)).data ?? [];

describe('terms_acceptances', () => {
  test('agreeing records who, which version and when; twice keeps the first date', async () => {
    const A = await user('terms-a');
    expect((await A.client.rpc('accept_terms', { p_version: 1 })).error).toBeNull();
    const first = await rowsOf(A.userId);
    expect(first).toHaveLength(1);
    expect(first[0].terms_version).toBe(1);
    expect(Math.abs(Date.now() - Date.parse(first[0].accepted_at))).toBeLessThan(60_000);
    expect((await A.client.rpc('accept_terms', { p_version: 1 })).error).toBeNull();
    expect(await rowsOf(A.userId)).toEqual(first);
    expect((await A.client.rpc('accept_terms', { p_version: 2 })).error).toBeNull();
    expect(await rowsOf(A.userId)).toHaveLength(2);
  });

  test('people read only their own, and nobody writes the table directly', async () => {
    const A = await user('terms-own');
    const B = await user('terms-other');
    await A.client.rpc('accept_terms', { p_version: 1 });
    expect((await A.client.from('terms_acceptances').select('*')).data).toHaveLength(1);
    expect((await B.client.from('terms_acceptances').select('*')).data).toEqual([]);
    for (const client of [anonClient(), A.client]) {
      const t = () => client.from('terms_acceptances');
      expect((await t().insert({ user_id: B.userId, terms_version: 1 })).error?.code).toBe('42501');
      expect((await t().update({ terms_version: 5 }).eq('user_id', A.userId)).error?.code).toBe('42501');
      expect((await t().delete().eq('user_id', A.userId)).error?.code).toBe('42501');
    }
    expect((await anonClient().from('terms_acceptances').select('*')).error?.code).toBe('42501');
    expect((await anonClient().rpc('accept_terms', { p_version: 1 })).error?.code).toBe('42501');
    expect((await A.client.rpc('accept_terms', { p_version: 0 })).error?.code).toBe('23514');
  });

  test('it goes when the account is deleted', async () => {
    const A = await user('terms-del');
    await A.client.rpc('ensure_family');
    await A.client.rpc('accept_terms', { p_version: 1 });
    expect((await A.client.rpc('delete_account', { p_child_ids: [] })).error).toBeNull();
    expect(await rowsOf(A.userId)).toEqual([]);
  });
});
