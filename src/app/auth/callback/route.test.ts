import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/accounts-enabled', () => ({ accountsEnabled: true }));

const auth = {
  exchangeCodeForSession: vi.fn(),
  signOut: vi.fn(),
};
const rpc = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth, rpc }),
}));

const { GET } = await import('./route');

const call = (qs: string) => GET(new Request(`http://localhost:3000/auth/callback${qs}`));

describe('/auth/callback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    auth.signOut.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ data: 'fam', error: null });
  });

  it('redirects to a safe next after sign-in and family setup', async () => {
    const res = await call('?code=abc&next=%2Fplanner%3Fx%3D1%23s%3Da%7Cb');
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://localhost:3000/planner?x=1#s=a|b');
    expect(rpc).toHaveBeenCalledWith('ensure_family');
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('signs out locally and shows the error page when family setup fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const res = await call('?code=abc&next=%2Fcourses');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(res.headers.get('location')).toBe('http://localhost:3000/auth/error');
  });

  it('still reaches the error page when signOut throws', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    auth.signOut.mockRejectedValue(new Error('network down'));
    const res = await call('?code=abc');
    expect(res.headers.get('location')).toBe('http://localhost:3000/auth/error');
  });

  it('shows the error page when the code exchange fails or there is no code', async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: { message: 'bad code' } });
    expect((await call('?code=abc')).headers.get('location')).toBe('http://localhost:3000/auth/error');
    expect((await call('')).headers.get('location')).toBe('http://localhost:3000/auth/error');
    expect(rpc).not.toHaveBeenCalled();
  });
});
