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

import { FamilyPage } from './FamilyPage';

const session = { user: { id: 'u1', email: 'parent@example.com', user_metadata: {} } };
const child = {
  id: 'c1', family_id: 'f1', display_name: 'Sam', class_of: 2029, photo_path: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
};

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ data: { session } });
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
    expect(screen.getByText('Sam')).toBeTruthy();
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
    expect(screen.queryByText('Sam')).toBeNull();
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
});
