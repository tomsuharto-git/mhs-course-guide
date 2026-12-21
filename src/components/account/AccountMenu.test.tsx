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
const { grades } = vi.hoisted(() => ({ grades: { resetChildGradesSyncs: vi.fn() } }));
vi.mock('@/lib/grades/use-child-grades', () => grades);
vi.mock('./ChildSwitcher', () => ({
  ChildSwitcher: ({ student }: { student?: boolean }) => (student ? <span>switcher for a student</span> : null),
}));
const { getMembership } = vi.hoisted(() => ({ getMembership: vi.fn() }));
vi.mock('@/lib/accounts/family', () => ({ getMembership }));

import AccountMenu from './AccountMenu';

const session = { user: { id: 'u1', email: 'parent@example.com', user_metadata: { full_name: 'Pat Parent' } } };

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  sync.anyUnsaved.mockReturnValue(false);
  sync.useAnyUnsaved.mockReturnValue(false);
  auth.getSession.mockResolvedValue({ data: { session } });
  getMembership.mockResolvedValue({ userId: 'u1', familyId: 'f1', role: 'parent', childId: null });
});

async function openMenu() {
  await act(async () => { render(<AccountMenu />); });
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
}

describe('AccountMenu sign-out', () => {
  it('links to the family page and Grades', async () => {
    await openMenu();
    expect(screen.getByRole('link', { name: 'Your family' }).getAttribute('href')).toBe('/account');
    expect(screen.getByRole('link', { name: 'Grades' }).getAttribute('href')).toBe('/grades');
  });

  it("a student's menu says Your profile", async () => {
    getMembership.mockResolvedValue({ userId: 'u1', familyId: 'f1', role: 'student', childId: 'c1' });
    await openMenu();
    expect(screen.getByRole('link', { name: 'Your profile' }).getAttribute('href')).toBe('/account');
    expect(screen.queryByRole('link', { name: 'Your family' })).toBeNull();
    expect(screen.getByText('switcher for a student')).toBeTruthy();
  });

  it('signed out, it never asks for a role', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null } });
    await act(async () => { render(<AccountMenu />); });
    expect(getMembership).not.toHaveBeenCalled();
  });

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
    expect(grades.resetChildGradesSyncs).toHaveBeenCalledTimes(1);
  });

  it('forgets remembered half-finished imports on sign-out, and nothing else', async () => {
    const store = new Map<string, string>([
      ['mhs-import-partial:u1:abc', '{"child":{"id":"c2","display_name":"Alex"}}'],
      ['mhs-import-partial:u2:def', '{}'],
      ['mhs-journey-plan', '{"9":[]}'],
    ]);
    vi.stubGlobal('localStorage', {
      get length() { return store.size; },
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    });
    auth.signOut.mockResolvedValue({ error: null });
    await openMenu();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sign out' })); });
    expect([...store.keys()]).toEqual(['mhs-journey-plan']);
    vi.unstubAllGlobals();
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
    expect(grades.resetChildGradesSyncs).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sign out' })); });
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(sync.resetChildPlanSyncs).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('warns before leaving the page while anything is unsaved', async () => {
    sync.useAnyUnsaved.mockReturnValue(true);
    sync.anyUnsaved.mockReturnValue(true);
    await act(async () => { render(<AccountMenu />); });
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });

  it('asks the stores when the page is left, not what the header last rendered', async () => {
    // Rendered while unsaved; the syncs were reset since, but the header hasn't re-rendered.
    sync.useAnyUnsaved.mockReturnValue(true);
    sync.anyUnsaved.mockReturnValue(false);
    await act(async () => { render(<AccountMenu />); });
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  it('warns when an edit went unsaved since the header last rendered', async () => {
    await act(async () => { render(<AccountMenu />); });
    sync.anyUnsaved.mockReturnValue(true);
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });
});
