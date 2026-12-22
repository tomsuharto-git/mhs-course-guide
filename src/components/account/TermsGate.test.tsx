// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const { auth, terms, deleteAccount, afterDeleted, path } = vi.hoisted(() => ({
  auth: { getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() },
  terms: { getTermsStatus: vi.fn(), acceptTerms: vi.fn() },
  deleteAccount: vi.fn(),
  afterDeleted: vi.fn(),
  path: { value: '/planner' },
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth }) }));
vi.mock('@/lib/accounts/terms', () => terms);
vi.mock('@/lib/accounts/delete-account', () => ({ deleteAccount, deleteErrorMessage: () => 'not deleted' }));
vi.mock('@/lib/accounts/after-deleted', () => ({ afterDeleted }));
vi.mock('next/navigation', () => ({ usePathname: () => path.value }));

import { TermsGate } from './TermsGate';

const show = async () => {
  await act(async () => {
    render(<TermsGate />);
  });
};
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const click = (name: string) => act(async () => void fireEvent.click(button(name)));

beforeEach(() => {
  vi.clearAllMocks();
  path.value = '/planner';
  // jsdom may not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe() {} } } });
  auth.signOut.mockResolvedValue({ error: null });
  terms.getTermsStatus.mockResolvedValue({ accepted: false, canDelete: true });
  terms.acceptTerms.mockResolvedValue(undefined);
  deleteAccount.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('TermsGate', () => {
  it('signed out: no question, and nothing is asked of the server', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null } });
    await show();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(terms.getTermsStatus).not.toHaveBeenCalled();
  });

  it('already agreed: no question', async () => {
    terms.getTermsStatus.mockResolvedValue({ accepted: true, canDelete: false });
    await show();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Continue needs the box ticked, then saves and closes', async () => {
    await show();
    expect(button('Continue').disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    await click('Continue');
    expect(terms.acceptTerms).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays open and says so when saving fails', async () => {
    terms.acceptTerms.mockRejectedValue(new Error('x'));
    await show();
    fireEvent.click(screen.getByRole('checkbox'));
    await click('Continue');
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn't save that/);
    expect(button('Continue').disabled).toBe(false);
  });

  it('declining as a new person deletes the empty login', async () => {
    await show();
    await click('Cancel and delete my login');
    expect(deleteAccount).toHaveBeenCalledWith({ deletesFamily: true, children: [], studentLogins: 0 });
    expect(afterDeleted).toHaveBeenCalledTimes(1);
  });

  it('declining with anything saved only signs out', async () => {
    terms.getTermsStatus.mockResolvedValue({ accepted: false, canDelete: false });
    await show();
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull();
    await click('Sign out');
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it.each(['/terms', '/privacy'])('%s stays readable', async (p) => {
    path.value = p;
    await show();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks again when the check fails', async () => {
    vi.useFakeTimers();
    terms.getTermsStatus.mockRejectedValueOnce(new Error('x'));
    await show();
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
