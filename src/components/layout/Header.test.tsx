// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next/navigation', () => ({ usePathname: () => '/account' }));
vi.mock('@/components/account/AccountButton', () => ({
  AccountButton: ({ variant }: { variant?: string }) =>
    variant === 'mobile' ? (
      <>
        <a href="#family">Manage family</a>
        <button type="button">Account menu</button>
      </>
    ) : null,
}));

import { Header } from './Header';

afterEach(cleanup);

it('the phone menu closes on any link, account ones included, and shows the page from the top', async () => {
  const scrollTo = vi.fn();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  render(<Header />);
  const toggle = screen.getByRole('button', { name: 'Toggle menu' });
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByText('Manage family'));
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText('Manage family')).toBeNull();
  await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 0));
});
