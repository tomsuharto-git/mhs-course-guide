import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { select, from, createClient } = vi.hoisted(() => {
  const select = vi.fn();
  const from = vi.fn(() => ({ select }));
  return { select, from, createClient: vi.fn(() => ({ from })) };
});
vi.mock('@supabase/supabase-js', () => ({ createClient }));

import { GET } from './route';

describe('GET /api/keepalive', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost:54321');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('returns 204 and does nothing when the env is missing', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const res = await GET();
    expect(res.status).toBe(204);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('returns 204 after a head-only count on families', async () => {
    select.mockResolvedValue({ error: null });
    const res = await GET();
    expect(res.status).toBe(204);
    expect(from).toHaveBeenCalledWith('families');
    expect(select).toHaveBeenCalledWith('*', { count: 'exact', head: true });
  });

  it('returns 503 and logs only the message on error', async () => {
    select.mockResolvedValue({ error: { message: 'boom', details: 'secret' } });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET();
    expect(res.status).toBe(503);
    expect(log).toHaveBeenCalledWith('keepalive failed:', 'boom');
    log.mockRestore();
  });
});
