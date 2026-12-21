// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';

const { auth, previewInvite, acceptInvite } = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: () => {} } } })),
  },
  previewInvite: vi.fn(),
  acceptInvite: vi.fn(),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth }) }));
vi.mock('@/lib/accounts/family', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/family')>()),
  previewInvite,
  acceptInvite,
}));
// The real button reads location at click time; here it only has to render.
vi.mock('./GoogleSignIn', () => ({
  GoogleSignIn: () => <button type="button">Continue with Google</button>,
}));

import { InvitePage, nav } from './InvitePage';
import { INVITE_TOKEN_KEY } from '@/lib/accounts/family';

const TOKEN = 'ab'.repeat(32);
const session = { user: { id: 'u1' } };
const ok = { role: 'parent', inviterName: 'Alex', childName: null, movesChildren: 0, status: 'ok' };

let go: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  history.replaceState(null, '', '/invite');
  auth.getSession.mockResolvedValue({ data: { session } });
  previewInvite.mockResolvedValue(ok);
  go = vi.spyOn(nav, 'go').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  go.mockRestore();
});

async function renderPage(hash = `#${TOKEN}`) {
  location.hash = hash;
  await act(async () => { render(<InvitePage />); });
}

describe('InvitePage', () => {
  it('moves the token from the hash into session storage and clears the address bar before rendering', async () => {
    const replace = vi.spyOn(history, 'replaceState');
    await renderPage();
    expect(sessionStorage.getItem(INVITE_TOKEN_KEY)).toBe(TOKEN);
    expect(replace).toHaveBeenCalledWith(null, '', '/invite');
    expect(location.hash).toBe('');
    replace.mockRestore();
  });

  it('with no token anywhere, says the link is not complete', async () => {
    await renderPage('');
    expect(screen.getByRole('heading', { name: "This link isn't complete" })).toBeTruthy();
    expect(screen.getByText('Ask the person who invited you to send the whole link again.')).toBeTruthy();
  });

  it('uses a token already parked in session storage (back from sign-in)', async () => {
    sessionStorage.setItem(INVITE_TOKEN_KEY, TOKEN);
    await renderPage('');
    expect(previewInvite).toHaveBeenCalledWith(TOKEN);
    expect(screen.getByRole('heading', { name: "Join Alex's family" })).toBeTruthy();
  });

  it('signed out: shows the sign-in button and the token is not in the address bar', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null } });
    await renderPage();
    expect(screen.getByRole('heading', { name: "You've been invited" })).toBeTruthy();
    expect(screen.getByText('Sign in with Google to see the invite.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy();
    expect(location.hash).toBe('');
    expect(location.href).not.toContain(TOKEN);
    expect(previewInvite).not.toHaveBeenCalled();
  });

  it('a parent invite shows the inviter name and Join', async () => {
    await renderPage();
    expect(screen.getByRole('heading', { name: "Join Alex's family" })).toBeTruthy();
    expect(screen.getByText("You'll see and edit the same children's plans and grades.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Join' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
  });

  it('a parent invite without an inviter name says "this family"', async () => {
    previewInvite.mockResolvedValue({ ...ok, inviterName: null });
    await renderPage();
    expect(screen.getByRole('heading', { name: 'Join this family' })).toBeTruthy();
  });

  it('a student invite names the child', async () => {
    previewInvite.mockResolvedValue({ ...ok, role: 'student', childName: 'Sam' });
    await renderPage();
    expect(screen.getByRole('heading', { name: "Link your login to Sam's profile" })).toBeTruthy();
    expect(screen.getByText(/You'll see your own plan, grades and GPA, and can edit them\. Alex and other parents/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Link my login' })).toBeTruthy();
  });

  it('a student invite with no child name says "your profile"', async () => {
    previewInvite.mockResolvedValue({ ...ok, role: 'student', childName: null });
    await renderPage();
    expect(screen.getByRole('heading', { name: 'Link your login to your profile' })).toBeTruthy();
  });

  it('a student invite with no inviter name says "Parents in the family"', async () => {
    previewInvite.mockResolvedValue({ ...ok, role: 'student', childName: 'Sam', inviterName: null });
    await renderPage();
    expect(screen.getByText(/can edit them\. Parents in the family will see your changes\.$/)).toBeTruthy();
  });

  it('parent: says how many profiles will move when movesChildren > 0', async () => {
    previewInvite.mockResolvedValue({ ...ok, role: 'parent', movesChildren: 2 });
    await renderPage();
    expect(
      screen.getByText('The 2 profiles you made will move into this family, with their plans and grades. Nothing is deleted.'),
    ).toBeTruthy();
    cleanup();
    previewInvite.mockResolvedValue({ ...ok, role: 'parent', movesChildren: 1 });
    await renderPage();
    expect(
      screen.getByText('The 1 profile you made will move into this family, with its plans and grades. Nothing is deleted.'),
    ).toBeTruthy();
  });

  it('student: says the profiles move away and photos do not carry over', async () => {
    previewInvite.mockResolvedValue({ ...ok, role: 'student', movesChildren: 1 });
    await renderPage();
    expect(
      screen.getByText(
        "The profile you made moves to this family for the parents to keep or delete. You won't see it after you link your login, and its photo won't carry over.",
      ),
    ).toBeTruthy();
    cleanup();
    previewInvite.mockResolvedValue({ ...ok, role: 'student', movesChildren: 2 });
    await renderPage();
    expect(
      screen.getByText(
        "The 2 profiles you made move to this family for the parents to keep or delete. You won't see them after you link your login, and their photos won't carry over.",
      ),
    ).toBeTruthy();
  });

  it.each([
    ['expired', 'This invite link has expired.'],
    ['used', 'This invite link has already been used.'],
    ['revoked', 'This invite was cancelled.'],
    ['invalid', 'This invite link is not valid.'],
  ])('%s shows its message, asks for a new link, and clears the token', async (status, message) => {
    previewInvite.mockResolvedValue({ ...ok, status });
    await renderPage();
    expect(screen.getByRole('heading', { name: "This invite can't be used" })).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.getByText('Ask for a new link.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
    expect(sessionStorage.getItem(INVITE_TOKEN_KEY)).toBeNull();
  });

  it.each([
    ['shared_family', 'You share a family with someone else. Leave it before joining another.'],
    ['too_many_children', 'Joining would give the family more than 6 children.'],
  ])('%s shows its message and no Join button', async (status, message) => {
    previewInvite.mockResolvedValue({ ...ok, status });
    await renderPage();
    expect(screen.getByRole('heading', { name: "You can't join yet" })).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Go to your family' }).getAttribute('href')).toBe('/account');
  });

  it('already a member links to the family page', async () => {
    previewInvite.mockResolvedValue({ ...ok, status: 'already_member' });
    await renderPage();
    expect(screen.getByRole('heading', { name: "You're already in this family" })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to your family' }).getAttribute('href')).toBe('/account');
    expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
    expect(sessionStorage.getItem(INVITE_TOKEN_KEY)).toBeNull();
  });

  it('Join calls acceptInvite once, clears the token and navigates by role', async () => {
    acceptInvite.mockResolvedValue({ familyId: 'f', role: 'parent', childId: null, photosLost: 0 });
    await renderPage();
    const join = screen.getByRole('button', { name: 'Join' });
    await act(async () => {
      fireEvent.click(join);
      fireEvent.click(join);
    });
    expect(acceptInvite).toHaveBeenCalledTimes(1);
    expect(acceptInvite).toHaveBeenCalledWith(TOKEN);
    expect(sessionStorage.getItem(INVITE_TOKEN_KEY)).toBeNull();
    expect(go).toHaveBeenCalledWith('/account');
  });

  it('a student goes to the planner after joining', async () => {
    previewInvite.mockResolvedValue({ ...ok, role: 'student', childName: 'Sam' });
    acceptInvite.mockResolvedValue({ familyId: 'f', role: 'student', childId: 'c', photosLost: 0 });
    await renderPage();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Link my login' })); });
    expect(go).toHaveBeenCalledWith('/planner');
  });

  it('a lost photo leaves the join notice for /account', async () => {
    acceptInvite.mockResolvedValue({ familyId: 'f', role: 'parent', childId: null, photosLost: 2 });
    await renderPage();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Join' })); });
    expect(sessionStorage.getItem('mhs-join-notice')).toBe("2 photos couldn't be moved. Add them again from Your family.");
    cleanup();
    sessionStorage.clear();
    acceptInvite.mockResolvedValue({ familyId: 'f', role: 'parent', childId: null, photosLost: 1 });
    await renderPage();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Join' })); });
    expect(sessionStorage.getItem('mhs-join-notice')).toBe("1 photo couldn't be moved. Add them again from Your family.");
  });

  it('a student join with lost photos leaves no notice', async () => {
    previewInvite.mockResolvedValue({ ...ok, role: 'student', movesChildren: 1 });
    acceptInvite.mockResolvedValue({ familyId: 'f', role: 'student', childId: 'c', photosLost: 1 });
    await renderPage();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Link my login' })); });
    expect(sessionStorage.getItem('mhs-join-notice')).toBeNull();
    expect(go).toHaveBeenCalledWith('/planner');
  });

  it('a failed accept shows the message, keeps the buttons and the token', async () => {
    acceptInvite.mockRejectedValue({ message: 'This invite link has already been used.' });
    await renderPage();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Join' })); });
    expect(screen.getByRole('alert').textContent).toBe('This invite link has already been used.');
    expect(screen.getByRole('button', { name: 'Join' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
    expect(go).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(INVITE_TOKEN_KEY)).toBe(TOKEN);
  });

  it('Not now clears the token and goes home', async () => {
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(sessionStorage.getItem(INVITE_TOKEN_KEY)).toBeNull();
    expect(go).toHaveBeenCalledWith('/');
  });
});
