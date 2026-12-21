// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';

const { auth, listChildren, deleteChild, forgetChildPlan, forgetChildGrades } = vi.hoisted(() => ({
  deleteChild: vi.fn(async () => {}),
  forgetChildPlan: vi.fn(),
  forgetChildGrades: vi.fn(),
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: () => {} } } })),
  },
  listChildren: vi.fn(),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth }) }));
vi.mock('@/lib/accounts/children', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/children')>()),
  listChildren,
  deleteChild,
  childPhotoUrl: vi.fn(async () => null),
}));
vi.mock('@/lib/journey/use-child-plan', () => ({ forgetChildPlan }));
vi.mock('@/lib/grades/use-child-grades', () => ({ forgetChildGrades }));
vi.mock('@/lib/accounts/active-child', () => ({ refreshActiveChildren: vi.fn(async () => {}) }));
const { membershipState, fam } = vi.hoisted(() => ({
  membershipState: { current: {} as Record<string, unknown> },
  fam: {
    listMembers: vi.fn(async () => [] as unknown[]),
    listOpenInvites: vi.fn(async () => [] as unknown[]),
    leaveFamily: vi.fn(async () => {}),
  },
}));
vi.mock('@/lib/accounts/use-membership', () => ({ useMembership: () => membershipState.current }));
vi.mock('@/lib/accounts/family', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/family')>()),
  ...fam,
}));

import { FamilyPage } from './FamilyPage';
import { JOIN_NOTICE_KEY, nav } from '@/lib/accounts/family';

const parent = { userId: 'u1', familyId: 'f1', role: 'parent', childId: null };
const student = { userId: 'u1', familyId: 'f1', role: 'student', childId: 'c1' };
function asMember(m: Record<string, unknown> | null, over: Record<string, unknown> = {}) {
  membershipState.current = { membership: m, loading: false, error: false, reload: vi.fn(async () => {}), ...over };
}

const session = { user: { id: 'u1', email: 'parent@example.com', user_metadata: {} } };
const child = {
  id: 'c1', family_id: 'f1', display_name: 'Sam', class_of: 2029, photo_path: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
};

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ data: { session } });
  asMember(parent);
  sessionStorage.clear();
  nav.go = vi.fn();
});

async function renderPage() {
  await act(async () => { render(<FamilyPage />); });
}

describe('FamilyPage', () => {
  it('opens "Add your first child" when the family has no children', async () => {
    listChildren.mockResolvedValue([]);
    await renderPage();
    expect(screen.getByRole('heading', { name: 'Add your first child' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a child' })).toBeNull();
  });

  it('lists children and keeps the form closed when there are some', async () => {
    listChildren.mockResolvedValue([child]);
    await renderPage();
    expect(screen.getByText('Sam', { selector: 'p' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a child' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Add your first child|Add a child/ })).toBeNull();
  });

  it("deleting a child forgets its plan's unsaved edits", async () => {
    listChildren.mockResolvedValue([child]);
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Sam' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete profile' })); });
    expect(deleteChild).toHaveBeenCalledWith('c1');
    expect(forgetChildPlan).toHaveBeenCalledWith('c1');
    expect(forgetChildGrades).toHaveBeenCalledWith('c1');
    expect(screen.queryByText('Sam', { selector: 'p' })).toBeNull();
  });

  it('a failed delete keeps the plan sync', async () => {
    listChildren.mockResolvedValue([child]);
    deleteChild.mockRejectedValueOnce(new Error('offline'));
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Sam' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete profile' })); });
    expect(forgetChildPlan).not.toHaveBeenCalled();
    expect(forgetChildGrades).not.toHaveBeenCalled();
  });

  it('a parent sees the members and invite sections', async () => {
    listChildren.mockResolvedValue([child]);
    await renderPage();
    expect(screen.getByRole('heading', { name: 'Your family' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Family members' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Invite a parent' })).toBeTruthy();
  });

  it('a student sees only their child and no parent controls', async () => {
    asMember(student);
    listChildren.mockResolvedValue([child]);
    await renderPage();
    expect(screen.getByRole('heading', { name: 'Your profile' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Your family' })).toBeNull();
    expect(screen.getByText('Sam')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a child' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit Sam' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete Sam' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Family members' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Invite a parent' })).toBeNull();
    expect(fam.listMembers).not.toHaveBeenCalled();
    expect(fam.listOpenInvites).not.toHaveBeenCalled();
  });

  it('a student with no children never gets the add form', async () => {
    asMember(student);
    listChildren.mockResolvedValue([]);
    await renderPage();
    expect(screen.queryByRole('heading', { name: 'Add your first child' })).toBeNull();
  });

  it('a student can unlink their login after confirming', async () => {
    asMember(student);
    listChildren.mockResolvedValue([child]);
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Unlink my login' }));
    expect(
      screen.getByText("Unlink your login from Sam's profile? You'll lose access to it. The profile and its data stay with your family."),
    ).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Unlink' })); });
    expect(fam.leaveFamily).toHaveBeenCalledTimes(1);
    expect(nav.go).toHaveBeenCalledWith('/account');
  });

  it('a parent has no Unlink button', async () => {
    listChildren.mockResolvedValue([child]);
    await renderPage();
    expect(screen.queryByRole('button', { name: 'Unlink my login' })).toBeNull();
  });

  it('shows nothing but Loading while the role is loading', async () => {
    asMember(null, { loading: true });
    listChildren.mockResolvedValue([child]);
    await renderPage();
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a child' })).toBeNull();
  });

  it('a failed role load offers Try again', async () => {
    const reload = vi.fn(async () => {});
    asMember(null, { error: true, reload });
    listChildren.mockResolvedValue([child]);
    await renderPage();
    expect(screen.getByRole('alert')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(reload).toHaveBeenCalled();
  });

  it('the join notice shows once and is cleared', async () => {
    sessionStorage.setItem(JOIN_NOTICE_KEY, "1 photo couldn't be moved. Add them again from Your family.");
    listChildren.mockResolvedValue([child]);
    await renderPage();
    expect(screen.getByRole('status').textContent).toBe("1 photo couldn't be moved. Add them again from Your family.");
    expect(sessionStorage.getItem(JOIN_NOTICE_KEY)).toBeNull();
    cleanup();
    await renderPage();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('FamilyPage your data', () => {
  it('shows Your data with a download button to parents and students', async () => {
    listChildren.mockResolvedValue([child]);
    await renderPage();
    expect(screen.getByRole('heading', { name: 'Your data' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download my data' })).toBeTruthy();
    cleanup();
    asMember(student);
    await renderPage();
    expect(screen.getByRole('button', { name: 'Download my data' })).toBeTruthy();
  });

  it('offers Delete my account under Your data, to parents and students', async () => {
    listChildren.mockResolvedValue([child]);
    for (const m of [parent, student]) {
      asMember(m);
      await renderPage();
      const section = screen.getByRole('heading', { name: 'Your data' }).closest('section')!;
      const button = screen.getByRole('button', { name: 'Delete my account' });
      expect(section.contains(button)).toBe(true);
      cleanup();
    }
  });
});
