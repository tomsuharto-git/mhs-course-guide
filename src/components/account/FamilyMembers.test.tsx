// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act, fireEvent, within } from '@testing-library/react';

const fam = vi.hoisted(() => ({
  listMembers: vi.fn(),
  listOpenInvites: vi.fn(),
  createInvite: vi.fn(),
  revokeInvite: vi.fn(async (id: string) => { void id; }),
  removeStudent: vi.fn(async (id: string) => { void id; }),
  leaveFamily: vi.fn(async () => {}),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/lib/accounts/family', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/family')>()),
  ...fam,
}));

import { FamilyMembers } from './FamilyMembers';
import { nav, type Member, type Membership, type OpenInvite } from '@/lib/accounts/family';
import type { Child } from '@/lib/accounts/children';

const me: Membership = { userId: 'u1', familyId: 'f1', role: 'parent', childId: null };
const kids = [
  { id: 'c1', family_id: 'f1', display_name: 'Sam', class_of: 2029, photo_path: null, created_at: '', updated_at: '' },
  { id: 'c2', family_id: 'f1', display_name: 'Alex', class_of: 2031, photo_path: null, created_at: '', updated_at: '' },
] as Child[];

const pat: Member = { userId: 'u1', role: 'parent', childId: null, name: 'Pat Parent', email: 'pat@example.com', joinedAt: '2026-12-01' };
const lee: Member = { userId: 'u2', role: 'parent', childId: null, name: null, email: 'lee@example.com', joinedAt: '2026-12-02' };
const sam: Member = { userId: 'u3', role: 'student', childId: 'c1', name: 'Sam S', email: 'sam@example.com', joinedAt: '2026-12-03' };

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  fam.listMembers.mockResolvedValue([pat, sam]);
  fam.listOpenInvites.mockResolvedValue([]);
  nav.go = vi.fn();
});

async function renderMembers() {
  await act(async () => { render(<FamilyMembers membership={me} kids={kids} />); });
}

function row(text: string | RegExp): HTMLElement {
  return screen.getByText(text).closest('li') as HTMLElement;
}

describe('FamilyMembers', () => {
  it('lists members with role, child and (you)', async () => {
    fam.listMembers.mockResolvedValue([pat, lee, sam]);
    await renderMembers();
    expect(screen.getByRole('heading', { name: 'Family members' })).toBeTruthy();
    const patRow = row('Pat Parent');
    expect(within(patRow).getByText('pat@example.com')).toBeTruthy();
    expect(within(patRow).getByText(/\(you\)/)).toBeTruthy();
    expect(within(patRow).getByText('Parent')).toBeTruthy();
    // No name: the email stands in, once.
    const leeRow = row('lee@example.com');
    expect(within(leeRow).getAllByText('lee@example.com')).toHaveLength(1);
    expect(within(leeRow).queryByText(/\(you\)/)).toBeNull();
    expect(within(row('Sam S')).getByText('Student · Sam')).toBeTruthy();
  });

  it('Remove appears only on student rows and asks first', async () => {
    fam.listMembers.mockResolvedValue([pat, lee, sam]);
    await renderMembers();
    expect(screen.getAllByRole('button', { name: /^Remove/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sam S' }));
    expect(screen.getByText("Remove Sam S? They lose access to Sam's profile. The profile and its data stay.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(fam.removeStudent).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Sam S' }));
    fam.listMembers.mockResolvedValue([pat, lee]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove' })); });
    expect(fam.removeStudent).toHaveBeenCalledWith('u3');
    expect(screen.queryByText('Sam S')).toBeNull();
    expect(nav.go).not.toHaveBeenCalled();
  });

  it('Invite a parent shows a copyable fragment link once', async () => {
    const url = 'http://localhost/invite#abc123';
    fam.createInvite.mockResolvedValue({ id: 'i1', url, expiresAt: '2026-12-28T12:00:00Z' });
    const writeText = vi.fn(async (text: string) => { void text; });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await renderMembers();
    fam.listOpenInvites.mockResolvedValue([
      { id: 'i1', role: 'parent', childId: null, createdAt: '2026-12-21T12:00:00Z', expiresAt: '2026-12-28T12:00:00Z' },
    ] satisfies OpenInvite[]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Invite a parent' })); });
    expect(fam.createInvite).toHaveBeenCalledWith('parent');
    const field = screen.getByLabelText('Invite link') as HTMLInputElement;
    expect(field.value).toBe(url);
    expect(field.readOnly).toBe(true);
    expect(
      screen.getByText(
        "Send this link to the person you're inviting. It works once and expires in 7 days. You won't see it again here; if it's lost, cancel it and make a new one.",
      ),
    ).toBeTruthy();
    // The new invite shows in the open list.
    expect(screen.getByText('Parent invite')).toBeTruthy();

    vi.useFakeTimers();
    try {
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy link' })); });
      expect(writeText).toHaveBeenCalledWith(url);
      expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
      await act(async () => { vi.advanceTimersByTime(2000); });
      expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed copy selects the link and keeps saying Copy link', async () => {
    fam.createInvite.mockResolvedValue({ id: 'i9', url: 'http://localhost/invite#t', expiresAt: '2026-12-28T12:00:00Z' });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn(async () => { throw new Error('denied'); }) },
      configurable: true,
    });
    await renderMembers();
    fam.listOpenInvites.mockResolvedValue([
      { id: 'i9', role: 'parent', childId: null, createdAt: '2026-12-21T12:00:00Z', expiresAt: '2026-12-28T12:00:00Z' },
    ] satisfies OpenInvite[]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Invite a parent' })); });
    const field = screen.getByLabelText('Invite link') as HTMLInputElement;
    const select = vi.spyOn(field, 'select');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy link' })); });
    expect(select).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
  });

  describe('email or share the invite', () => {
    const url = 'http://localhost/invite#abc123';
    const SUBJECT = 'Join our family on MHS Course Guide';
    const TAIL =
      'Open this link and sign in with Google:\n' + url + '\n\nIt works once and expires in 7 days.\n\nMHS Course Guide is an unofficial guide made by a parent. It is not affiliated with Montclair High School.';
    const PARENT_BODY =
      "I'd like you to join our family on MHS Course Guide, so we can plan courses and keep track of grades together.\n\n" + TAIL;
    const STUDENT_BODY =
      "I'd like you to link your MHS Course Guide login to your profile, so you can see your plan and grades.\n\n" + TAIL;

    // The open-invite list must include the new invite, or the panel treats it as cancelled.
    function listed(id: string, role: 'parent' | 'student', childId: string | null) {
      fam.listOpenInvites.mockResolvedValue([
        { id, role, childId, createdAt: '2026-12-21T12:00:00Z', expiresAt: '2026-12-28T12:00:00Z' },
      ] satisfies OpenInvite[]);
    }
    async function openParentInvite() {
      fam.createInvite.mockResolvedValue({ id: 'i1', url, expiresAt: '2026-12-28T12:00:00Z' });
      await renderMembers();
      listed('i1', 'parent', null);
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Invite a parent' })); });
    }
    function sent(): string {
      const calls = (nav.mail as unknown as ReturnType<typeof vi.fn>).mock.calls;
      return calls[calls.length - 1][0] as string;
    }
    function parts(mailto: string) {
      const [head, query] = mailto.split('?');
      const q = new URLSearchParams(query);
      return { to: decodeURIComponent(head.replace('mailto:', '')), subject: q.get('subject'), body: q.get('body') };
    }
    // Node 26 ships a broken global localStorage, so use recording in-memory ones.
    const writes: string[] = [];
    function memoryStorage(): Storage {
      const m = new Map<string, string>();
      return {
        get length() { return m.size; },
        clear: () => m.clear(),
        getItem: (k) => m.get(k) ?? null,
        key: (i) => Array.from(m.keys())[i] ?? null,
        removeItem: (k) => { m.delete(k); },
        setItem: (k, v) => { writes.push(`${k}=${v}`); m.set(k, String(v)); },
      };
    }
    beforeEach(() => {
      writes.length = 0;
      vi.stubGlobal('localStorage', memoryStorage());
      vi.stubGlobal('sessionStorage', memoryStorage());
    });
    const realMail = nav.mail;
    beforeEach(() => { nav.mail = vi.fn(); });
    afterEach(() => { nav.mail = realMail; });
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'share');
      vi.unstubAllGlobals();
    });

    it('Email it with an address opens a mailto with the encoded address, subject and body', async () => {
      await openParentInvite();
      fireEvent.change(screen.getByLabelText('Their email (optional)'), { target: { value: 'pat+mhs@example.com' } });
      fireEvent.click(screen.getByRole('button', { name: 'Email it' }));
      const mailto = sent();
      expect(mailto.startsWith('mailto:pat%2Bmhs@example.com?subject=')).toBe(true);
      expect(mailto).not.toContain(' ');
      expect(mailto).not.toContain('#abc123');
      const p = parts(mailto);
      expect(p.to).toBe('pat+mhs@example.com');
      expect(p.subject).toBe(SUBJECT);
      expect(p.body).toBe(PARENT_BODY);
    });

    it('opens the mail app with an anchor click, never location.assign', async () => {
      const { nav: real } = await vi.importActual<typeof import('@/lib/accounts/family')>('@/lib/accounts/family');
      const go = vi.spyOn(real, 'go');
      let href = '';
      let inDom = false;
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        href = this.getAttribute('href') ?? '';
        inDom = document.body.contains(this);
      });
      try {
        realMail('mailto:a@b.co?subject=x');
      } finally {
        click.mockRestore();
      }
      expect(href).toBe('mailto:a@b.co?subject=x');
      expect(inDom).toBe(true);
      expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
      expect(go).not.toHaveBeenCalled();
    });

    it('pressing Enter in the field sends the email', async () => {
      await openParentInvite();
      const field = screen.getByLabelText('Their email (optional)');
      fireEvent.change(field, { target: { value: 'a@b.co' } });
      fireEvent.submit(field.closest('form') as HTMLFormElement);
      expect(sent().startsWith('mailto:a@b.co?')).toBe(true);
    });

    it('says what to do if nothing opens', async () => {
      await openParentInvite();
      expect(screen.getByText('Nothing opened? Copy the link instead.')).toBeTruthy();
    });

    it('an empty field still opens a mailto with no recipient', async () => {
      await openParentInvite();
      fireEvent.click(screen.getByRole('button', { name: 'Email it' }));
      expect(sent().startsWith('mailto:?subject=')).toBe(true);
      expect(parts(sent()).body).toBe(PARENT_BODY);
    });

    it('a bad address shows a message and opens nothing', async () => {
      await openParentInvite();
      fireEvent.change(screen.getByLabelText('Their email (optional)'), { target: { value: 'not an email' } });
      fireEvent.click(screen.getByRole('button', { name: 'Email it' }));
      expect(screen.getByText('Check the email address.')).toBeTruthy();
      expect(nav.mail).not.toHaveBeenCalled();
      expect(nav.go).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(screen.getByLabelText('Their email (optional)'));
      expect(screen.getByLabelText('Their email (optional)').getAttribute('aria-describedby')).toBeTruthy();
    });

    it('a student invite uses the student first sentence', async () => {
      fam.createInvite.mockResolvedValue({ id: 'i2', url, expiresAt: '2026-12-28T12:00:00Z' });
      await renderMembers();
      listed('i2', 'student', 'c1');
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Link a student login' })); });
      fireEvent.click(screen.getByRole('button', { name: 'Email it' }));
      expect(parts(sent()).body).toBe(STUDENT_BODY);
    });

    it('Share is hidden when navigator.share is missing', async () => {
      await openParentInvite();
      expect(screen.queryByRole('button', { name: 'Share…' })).toBeNull();
    });

    it('Share passes the url separately and the text without the link line', async () => {
      const share = vi.fn(async (data: ShareData) => { void data; });
      Object.defineProperty(navigator, 'share', { value: share, configurable: true });
      await openParentInvite();
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Share…' })); });
      expect(share).toHaveBeenCalledTimes(1);
      const arg = share.mock.calls[0][0];
      expect(arg.url).toBe(url);
      expect(arg.title).toBe(SUBJECT);
      expect(arg.text).toBe(PARENT_BODY.replace('Open this link and sign in with Google:\n' + url + '\n\n', 'Open this link and sign in with Google.\n\n'));
      expect(arg.text).not.toContain(url);
    });

    it('cancelling the share sheet is silent; other errors say so', async () => {
      const share = vi.fn()
        .mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'AbortError' }))
        .mockRejectedValueOnce(new Error('boom'));
      Object.defineProperty(navigator, 'share', { value: share, configurable: true });
      await openParentInvite();
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Share…' })); });
      expect(screen.queryByText(/Couldn't open sharing/)).toBeNull();
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Share…' })); });
      expect(screen.getByText("Couldn't open sharing. Copy the link instead.")).toBeTruthy();
    });

    it('never stores the address', async () => {
      await openParentInvite();
      fireEvent.change(screen.getByLabelText('Their email (optional)'), { target: { value: 'secret@example.com' } });
      fireEvent.click(screen.getByRole('button', { name: 'Email it' }));
      expect(writes.join('\n')).not.toContain('secret@example.com');
      expect(localStorage.length + sessionStorage.length).toBe(0);
    });
  });

  it('Link a student login sends the chosen child', async () => {
    fam.createInvite.mockResolvedValue({ id: 'i9', url: 'http://localhost/invite#t', expiresAt: '2026-12-28T12:00:00Z' });
    await renderMembers();
    fireEvent.change(screen.getByLabelText("Student's profile"), { target: { value: 'c2' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Link a student login' })); });
    expect(fam.createInvite).toHaveBeenCalledWith('student', 'c2');
  });

  it('a refused invite says why', async () => {
    fam.createInvite.mockRejectedValue({ message: 'A family can have at most 10 open invites.', code: 'P0001' });
    await renderMembers();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Invite a parent' })); });
    expect(screen.getByRole('alert').textContent).toBe('A family can have at most 10 open invites.');
    expect(screen.queryByLabelText('Invite link')).toBeNull();
  });

  it('Cancel invite revokes and reloads the list', async () => {
    fam.listOpenInvites.mockResolvedValue([
      { id: 'i1', role: 'parent', childId: null, createdAt: '2026-12-21T12:00:00Z', expiresAt: '2026-12-28T12:00:00Z' },
      { id: 'i2', role: 'student', childId: 'c1', createdAt: '2026-12-21T12:00:00Z', expiresAt: '2026-12-28T12:00:00Z' },
    ] satisfies OpenInvite[]);
    await renderMembers();
    expect(screen.getByRole('heading', { name: 'Open invites' })).toBeTruthy();
    expect(within(row('Parent invite')).getByText('expires Dec 28')).toBeTruthy();
    const studentRow = row('Student invite · Sam');
    fam.listOpenInvites.mockResolvedValue([
      { id: 'i1', role: 'parent', childId: null, createdAt: '2026-12-21T12:00:00Z', expiresAt: '2026-12-28T12:00:00Z' },
    ]);
    await act(async () => {
      fireEvent.click(within(studentRow).getByRole('button', { name: 'Cancel invite' }));
    });
    expect(fam.revokeInvite).toHaveBeenCalledWith('i2');
    expect(screen.queryByText('Student invite · Sam')).toBeNull();
    expect(screen.getByText('Parent invite')).toBeTruthy();
  });

  it('hides Open invites when there are none', async () => {
    await renderMembers();
    expect(screen.queryByRole('heading', { name: 'Open invites' })).toBeNull();
  });

  it('Leave this family appears only with two or more parents', async () => {
    await renderMembers();
    expect(screen.queryByRole('button', { name: 'Leave this family' })).toBeNull();
    cleanup();

    fam.listMembers.mockResolvedValue([pat, lee, sam]);
    await renderMembers();
    fireEvent.click(screen.getByRole('button', { name: 'Leave this family' }));
    expect(
      screen.getByText("Leave this family? You'll lose access to these children. They stay with the family."),
    ).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Leave' })); });
    expect(fam.leaveFamily).toHaveBeenCalledTimes(1);
    expect(nav.go).toHaveBeenCalledWith('/account');
  });

  it('a refused leave says why and stays', async () => {
    fam.listMembers.mockResolvedValue([pat, lee]);
    fam.leaveFamily.mockRejectedValueOnce({ message: 'You are the only parent in this family.', code: 'P0001' });
    await renderMembers();
    fireEvent.click(screen.getByRole('button', { name: 'Leave this family' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Leave' })); });
    expect(screen.getByRole('alert').textContent).toBe('You are the only parent in this family.');
    expect(nav.go).not.toHaveBeenCalled();
  });

  it('cancelling the invite whose link is on screen clears the link', async () => {
    const old: OpenInvite = { id: 'i0', role: 'parent', childId: null, createdAt: '2026-12-20T12:00:00Z', expiresAt: '2026-12-27T12:00:00Z' };
    const fresh: OpenInvite = { id: 'i1', role: 'parent', childId: null, createdAt: '2026-12-21T12:00:00Z', expiresAt: '2026-12-28T12:00:00Z' };
    fam.listOpenInvites.mockResolvedValue([old]);
    fam.createInvite.mockResolvedValue({ id: fresh.id, url: 'http://localhost/invite#t', expiresAt: fresh.expiresAt });
    await renderMembers();
    fam.listOpenInvites.mockResolvedValue([fresh, old]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Invite a parent' })); });
    expect(screen.getByLabelText('Invite link')).toBeTruthy();

    // Cancelling a different invite keeps the link.
    fam.listOpenInvites.mockResolvedValue([fresh]);
    await act(async () => {
      fireEvent.click(within(row('expires Dec 27')).getByRole('button', { name: 'Cancel invite' }));
    });
    expect(fam.revokeInvite).toHaveBeenCalledWith('i0');
    expect(screen.getByLabelText('Invite link')).toBeTruthy();

    // Cancelling the one on screen clears it.
    fam.listOpenInvites.mockResolvedValue([]);
    await act(async () => {
      fireEvent.click(within(row('expires Dec 28')).getByRole('button', { name: 'Cancel invite' }));
    });
    expect(fam.revokeInvite).toHaveBeenCalledWith('i1');
    expect(screen.queryByLabelText('Invite link')).toBeNull();
    expect(screen.queryByText(/It works once/)).toBeNull();
  });

  it('a reload without the shown invite clears its link', async () => {
    const fresh: OpenInvite = { id: 'i1', role: 'parent', childId: null, createdAt: '2026-12-21T12:00:00Z', expiresAt: '2026-12-28T12:00:00Z' };
    const other: OpenInvite = { id: 'i2', role: 'student', childId: 'c1', createdAt: '2026-12-21T13:00:00Z', expiresAt: '2026-12-28T13:00:00Z' };
    fam.createInvite.mockResolvedValue({ id: fresh.id, url: 'http://localhost/invite#t', expiresAt: fresh.expiresAt });
    await renderMembers();
    fam.listOpenInvites.mockResolvedValue([fresh, other]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Invite a parent' })); });
    expect(screen.getByLabelText('Invite link')).toBeTruthy();
    // Someone else (another tab, the co-parent) cancelled the shown one; the next reload,
    // after cancelling a different invite here, no longer has it.
    fam.listOpenInvites.mockResolvedValue([]);
    await act(async () => {
      fireEvent.click(within(row('Student invite · Sam')).getByRole('button', { name: 'Cancel invite' }));
    });
    expect(screen.queryByLabelText('Invite link')).toBeNull();
  });

  it('tracks the shown link by its own id, not the newest invite', async () => {
    const mine: OpenInvite = { id: 'i1', role: 'parent', childId: null, createdAt: '2026-12-21T12:00:00Z', expiresAt: '2026-12-28T12:00:00Z' };
    // A co-parent's invite, made a moment later, sorts first.
    const theirs: OpenInvite = { id: 'i2', role: 'student', childId: 'c1', createdAt: '2026-12-21T12:00:05Z', expiresAt: '2026-12-28T12:00:05Z' };
    fam.createInvite.mockResolvedValue({ id: 'i1', url: 'http://localhost/invite#t', expiresAt: mine.expiresAt });
    await renderMembers();
    fam.listOpenInvites.mockResolvedValue([theirs, mine]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Invite a parent' })); });
    fam.listOpenInvites.mockResolvedValue([mine]);
    await act(async () => {
      fireEvent.click(within(row('Student invite · Sam')).getByRole('button', { name: 'Cancel invite' }));
    });
    expect(screen.getByLabelText('Invite link')).toBeTruthy();
  });
});
