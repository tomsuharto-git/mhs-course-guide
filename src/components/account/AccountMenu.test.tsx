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
const { sync } = vi.hoisted(() => ({
  sync: { anyUnsaved: vi.fn(() => false), resetChildPlanSyncs: vi.fn(), useAnyUnsaved: vi.fn(() => false) },
}));
vi.mock('@/lib/journey/use-child-plan', () => sync);
vi.mock('./ChildSwitcher', () => ({ ChildSwitcher: () => null }));

import AccountMenu from './AccountMenu';

const session = { user: { email: 'parent@example.com', user_metadata: { full_name: 'Pat Parent' } } };

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  sync.anyUnsaved.mockReturnValue(false);
  sync.useAnyUnsaved.mockReturnValue(false);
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

  it('stops every child sync after signing out', async () => {
    auth.signOut.mockResolvedValue({ error: null });
    await openMenu();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sign out' })); });
    expect(sync.resetChildPlanSyncs).toHaveBeenCalledTimes(1);
  });

  it('asks first while a child plan has unsaved changes', async () => {
    auth.signOut.mockResolvedValue({ error: null });
    sync.anyUnsaved.mockReturnValue(true);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await openMenu();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sign out' })); });
    expect(confirm).toHaveBeenCalledWith("Some changes haven't saved yet. Sign out anyway?");
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(sync.resetChildPlanSyncs).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sign out' })); });
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(sync.resetChildPlanSyncs).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('warns before leaving the page while anything is unsaved', async () => {
    sync.useAnyUnsaved.mockReturnValue(true);
    await act(async () => { render(<AccountMenu />); });
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });
});
