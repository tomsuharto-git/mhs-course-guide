// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';

const { auth } = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: () => {} } } })),
    signOut: vi.fn(),
  },
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth }) }));

import AccountMenu from './AccountMenu';

const session = { user: { email: 'parent@example.com', user_metadata: { full_name: 'Pat Parent' } } };

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ data: { session } });
});

async function openMenu() {
  await act(async () => { render(<AccountMenu />); });
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
}

describe('AccountMenu sign-out', () => {
  it('signs out of this browser only and closes the menu', async () => {
    auth.signOut.mockResolvedValue({ error: null });
    await openMenu();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sign out' })); });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the menu open with an error when sign-out fails', async () => {
    auth.signOut.mockResolvedValue({ error: { message: 'boom' } });
    await openMenu();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sign out' })); });
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn.t sign out/);
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });
});
