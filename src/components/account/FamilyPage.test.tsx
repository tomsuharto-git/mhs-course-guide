// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';

const { auth, listChildren } = vi.hoisted(() => ({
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
  childPhotoUrl: vi.fn(async () => null),
}));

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
});
