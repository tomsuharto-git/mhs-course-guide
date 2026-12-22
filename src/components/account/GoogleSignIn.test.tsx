// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';

const { signInWithOAuth } = vi.hoisted(() => ({
  signInWithOAuth: vi.fn<(args: { options: { redirectTo: string } }) => Promise<{ error: null }>>(
    async () => ({ error: null }),
  ),
}));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { signInWithOAuth } }),
}));

import { GoogleSignIn } from './GoogleSignIn';
import { PlannerWizard } from '@/components/wizard/PlannerWizard';

const KEY = 'mhs-journey-plan';
const BANNER = /You're viewing a shared plan/;

// Node 26 ships its own (broken) global localStorage that shadows jsdom's, so use an in-memory one.
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

let storage: Storage;
afterEach(cleanup);
beforeEach(() => {
  signInWithOAuth.mockClear();
  storage = memoryStorage();
  vi.stubGlobal('localStorage', storage);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  history.replaceState(null, '', '/planner');
});

async function nextAfterSignIn(): Promise<string> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/ }));
  });
  expect(signInWithOAuth).toHaveBeenCalledTimes(1);
  const redirectTo = new URL(signInWithOAuth.mock.calls[0][0].options.redirectTo);
  return redirectTo.searchParams.get('next') ?? '';
}

describe('GoogleSignIn keeps an open shared plan through sign-in', () => {
  it('carries the share hash in next, though the address bar no longer shows it', async () => {
    const setItem = vi.spyOn(storage, 'setItem');
    location.hash = '#p=1001H|||';
    render(<><PlannerWizard /><GoogleSignIn /></>);
    expect(screen.getByText(BANNER)).toBeTruthy();
    expect(location.hash).toBe('');

    expect(await nextAfterSignIn()).toBe('/planner#p=1001H|||');
    expect(setItem).not.toHaveBeenCalled();
    expect(storage.getItem(KEY)).toBeNull();
  });

  it('the returned next reopens the shared view, still without saving', async () => {
    location.hash = '#p=1001H|||';
    const first = render(<><PlannerWizard /><GoogleSignIn /></>);
    const next = await nextAfterSignIn();
    first.unmount();

    // Back from Google: the callback redirects to `next`.
    const setItem = vi.spyOn(storage, 'setItem');
    history.replaceState(null, '', next);
    render(<PlannerWizard />);
    expect(screen.getByText(BANNER)).toBeTruthy();
    expect(location.hash).toBe('');
    expect(setItem).not.toHaveBeenCalled();
  });

  it('drops the hash once the preview is discarded', async () => {
    location.hash = '#p=1001H|||';
    render(<><PlannerWizard /><GoogleSignIn /></>);
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(await nextAfterSignIn()).toBe('/planner');
  });

  it('drops the hash once the planner is gone', async () => {
    location.hash = '#p=1001H|||';
    const planner = render(<PlannerWizard />);
    planner.unmount();
    history.replaceState(null, '', '/courses');
    render(<GoogleSignIn />);
    expect(await nextAfterSignIn()).toBe('/courses');
  });
});

describe('GoogleSignIn note', () => {
  it('the sign-in panel links to the privacy policy and the terms', () => {
    render(<GoogleSignIn />);
    expect(screen.getByText(/For MHS families, ages 13 and up\./)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'privacy policy' });
    expect(link.getAttribute('href')).toBe('/privacy');
    expect(screen.getByRole('link', { name: 'terms' }).getAttribute('href')).toBe('/terms');
  });
});
