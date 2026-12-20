import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, createClient } = vi.hoisted(() => {
  const rpc = vi.fn();
  return { rpc, createClient: vi.fn(() => ({ rpc })) };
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

  it('returns 200 "ok" after calling the keepalive function', async () => {
    rpc.mockResolvedValue({ data: 1, error: null });
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
    expect(rpc).toHaveBeenCalledWith('keepalive');
  });

  it('returns 503 and logs only the message on error', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom', details: 'secret' } });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET();
    expect(res.status).toBe(503);
    expect(log).toHaveBeenCalledWith('keepalive failed:', 'boom');
    log.mockRestore();
  });
});
