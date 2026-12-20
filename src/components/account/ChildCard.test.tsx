// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent } from '@testing-library/react';

const { childPhotoUrl } = vi.hoisted(() => ({ childPhotoUrl: vi.fn() }));
vi.mock('@/lib/accounts/children', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/children')>()),
  childPhotoUrl,
}));

import { ChildCard } from './ChildCard';

const child = {
  id: 'c1', family_id: 'f1', display_name: 'Sam', class_of: 2029, photo_path: 'f1/c1.jpg',
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
};

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

async function renderCard() {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(
      <ul><ChildCard child={child} today={new Date('2026-12-20')} onEdit={() => {}} onDeleted={() => {}} /></ul>,
    );
  });
  return view.container;
}

describe('ChildCard photo', () => {
  it('signs the URL again once when the image fails to load', async () => {
    childPhotoUrl.mockResolvedValueOnce('https://x/old').mockResolvedValueOnce('https://x/new');
    const root = await renderCard();
    expect(root.querySelector('img')?.getAttribute('src')).toBe('https://x/old');
    await act(async () => { fireEvent.error(root.querySelector('img')!); });
    expect(childPhotoUrl).toHaveBeenCalledTimes(2);
    expect(root.querySelector('img')?.getAttribute('src')).toBe('https://x/new');
  });

  it('falls back to the initial if the fresh URL fails too', async () => {
    childPhotoUrl.mockResolvedValueOnce('https://x/old').mockResolvedValueOnce('https://x/new');
    const root = await renderCard();
    await act(async () => { fireEvent.error(root.querySelector('img')!); });
    await act(async () => { fireEvent.error(root.querySelector('img')!); });
    expect(childPhotoUrl).toHaveBeenCalledTimes(2);
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain('S');
  });
});
