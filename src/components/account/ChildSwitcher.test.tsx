// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import type { Child } from '@/lib/accounts/children';

const sam = {
  id: 'c1', family_id: 'f1', display_name: 'Sam', class_of: 2029, photo_path: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
} as Child;
vi.mock('@/lib/accounts/active-child', () => ({
  useActiveChild: () => ({ children: [sam], active: sam, setActive: vi.fn(), refresh: vi.fn(async () => {}) }),
}));
vi.mock('@/lib/accounts/children', () => ({ childPhotoUrl: vi.fn(async () => null) }));

import { ChildSwitcher } from './ChildSwitcher';

afterEach(cleanup);

describe('ChildSwitcher', () => {
  it('links a parent to Manage family', () => {
    render(<ChildSwitcher variant="mobile" />);
    expect(screen.getByRole('link', { name: 'Manage family' }).getAttribute('href')).toBe('/account');
  });

  it("a student's link reads Your profile", () => {
    render(<ChildSwitcher student />);
    fireEvent.click(screen.getByRole('button', { name: /Planning for Sam/ }));
    expect(screen.getByRole('link', { name: 'Your profile' }).getAttribute('href')).toBe('/account');
    expect(screen.queryByRole('link', { name: 'Manage family' })).toBeNull();
  });
});
