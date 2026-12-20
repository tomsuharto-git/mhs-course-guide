// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act, within } from '@testing-library/react';
import type { Child } from '@/lib/accounts/children';
import { CATALOG_LOOKUP } from '@/lib/journey/course-lookup';

const { activeChild, childPlan } = vi.hoisted(() => ({
  activeChild: { current: {} as Record<string, unknown> },
  childPlan: { current: {} as Record<string, unknown> },
}));
vi.mock('@/lib/accounts/active-child', () => ({ useActiveChild: () => activeChild.current }));
vi.mock('@/lib/journey/use-child-plan', () => ({ useChildPlan: () => childPlan.current }));
vi.mock('@/lib/accounts/children', () => ({ childPhotoUrl: vi.fn(async () => null) }));

import AccountPlanner from './AccountPlanner';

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

const sam = {
  id: 'c1', family_id: 'f1', display_name: 'Sam', class_of: 2029, photo_path: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
} as Child;

function signedIn(children: Child[]) {
  activeChild.current = {
    ready: true, userId: 'u1', children, active: children[0] ?? null, error: false,
    setActive: vi.fn(), refresh: vi.fn(async () => {}),
  };
}

function childPlanWith(over: Record<string, unknown> = {}) {
  childPlan.current = {
    plan: { 9: ['geom-h'], 10: [], 11: [], 12: [] },
    meta: {},
    lookup: CATALOG_LOOKUP,
    loaded: true,
    status: 'saved',
    hasUnsaved: false,
    error: null,
    lastRefusal: null,
    addCourse: vi.fn(() => true),
    removeCourse: vi.fn(),
    clearGrade: vi.fn(),
    clearAll: vi.fn(),
    batchUpdate: vi.fn(() => true),
    setConfirmed: vi.fn(),
    setLevelOverride: vi.fn(),
    addCustomCourse: vi.fn(() => true),
    reload: vi.fn(async () => {}),
    loadFailed: false,
    retryLoad: vi.fn(),
    ...over,
  };
}

afterEach(cleanup);
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  history.replaceState(null, '', '/planner');
  childPlanWith();
});

describe('AccountPlanner', () => {
  it('plans for the active child and shows the save state', () => {
    signedIn([sam]);
    render(<AccountPlanner />);
    expect(screen.getByText(/Planning for/).textContent).toBe('Planning for Sam');
    expect(screen.getByRole('status').textContent).toBe('Saved');
  });

  it('says when an edit is not saved yet', () => {
    signedIn([sam]);
    childPlanWith({ status: 'retrying', hasUnsaved: true });
    render(<AccountPlanner />);
    expect(screen.getByRole('status').textContent).toBe('Not saved — retrying');
  });

  it('a permanent failure shows the reason and a Reload that asks first', async () => {
    signedIn([sam]);
    const reload = vi.fn(async () => {});
    childPlanWith({ status: 'failed', hasUnsaved: true, error: 'That course is already in this year.', reload });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<AccountPlanner />);
    expect(screen.getByText('That course is already in this year.')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reload' })); });
    expect(confirm).toHaveBeenCalledWith("Reloading drops the changes that didn't save. Reload anyway?");
    expect(reload).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reload' })); });
    expect(reload).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('Start over clears through the child plan (which keeps Confirmed courses)', () => {
    signedIn([sam]);
    render(<AccountPlanner />);
    fireEvent.click(screen.getAllByRole('button', { name: /Start over/i })[0]);
    expect(childPlan.current.clearAll).toHaveBeenCalled();
  });

  it('signed in with no children: the device plan, with an add-a-child bar', () => {
    signedIn([]);
    render(<AccountPlanner />);
    const link = screen.getByRole('link', { name: 'Add a child to save this plan to your account' });
    expect(link.getAttribute('href')).toBe('/account');
    expect(screen.queryByText(/Planning for/)).toBeNull();
  });

  it('signed out: the device planner, no child bar', () => {
    activeChild.current = {
      ready: true, userId: null, children: null, active: null, error: false,
      setActive: vi.fn(), refresh: vi.fn(async () => {}),
    };
    render(<AccountPlanner />);
    expect(screen.queryByText(/Planning for/)).toBeNull();
    expect(screen.queryByText(/Add a child/)).toBeNull();
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
  });

  it('a refused add (over 60 courses) says why', () => {
    signedIn([sam]);
    childPlanWith({ plan: { 9: [], 10: [], 11: [], 12: [] }, addCourse: vi.fn(() => false), lastRefusal: 'limit' });
    const { container } = render(<AccountPlanner />);
    // Health & PE (step 6) auto-adds its courses on mount; each add is refused
    fireEvent.click(container.querySelectorAll('.lg\\:hidden button')[5]);
    expect(screen.getByRole('alert').textContent).toContain('A child can have up to 60 courses.');
  });

  it("a plan that won't load says so and offers Retry, instead of spinning", () => {
    signedIn([sam]);
    const retryLoad = vi.fn();
    childPlanWith({ loaded: false, loadFailed: true, retryLoad });
    render(<AccountPlanner />);
    expect(screen.getByRole('alert').textContent).toContain("Couldn't load this plan.");
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retryLoad).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Planning for/)).toBeTruthy();
  });
});

/** Clicks a wizard step in the sidebar by its name. */
function goToStep(label: string) {
  const nav = screen.getAllByRole('navigation').find((n) => within(n).queryByText(label));
  fireEvent.click(within(nav!).getByText(label).closest('button')!);
}

const meta = (grade: number, key: string, over: Record<string, unknown> = {}) => ({
  [`${grade}:${key}`]: {
    id: `${grade}-${key}`, name: key, credits: 5, level: 'honors', term: 'full-year',
    confirmed: false, levelOverride: null, courseId: key, ...over,
  },
});

describe('AccountPlanner on a child plan', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // A junior: class of 2028 in December 2026
    vi.setSystemTime(new Date('2026-12-20T12:00:00-05:00'));
  });
  afterEach(() => vi.useRealTimers());

  it("a junior's 9th and 10th grades are Completed, with no credit warnings there", () => {
    signedIn([{ ...sam, class_of: 2028 } as Child]);
    // 40 cr in grades 9 and 11: over a 7-period schedule
    const full = ['world-lit-h', 'geom-h', 'bio-h', 'global-studies-h', 'alg-2-h', 'precalc-h', 'art-foundations', 'drawing', 'painting-1', 'painting-2'];
    childPlanWith({ plan: { 9: full, 10: [], 11: full, 12: [] } });
    const { container } = render(<AccountPlanner />);
    goToStep('Review');
    const states = [...container.querySelectorAll('[data-year-state]')].map((el) => el.getAttribute('data-year-state'));
    expect(states).toEqual(['completed', 'completed', 'in-progress', 'planning']);
    expect(screen.getAllByText('Completed')).toHaveLength(2);
    expect(screen.getAllByText(/Exceeds a 7-period schedule/)).toHaveLength(1);
  });

  it('picking a math pathway keeps a Confirmed grade-10 course and skips that grade', () => {
    signedIn([sam]);
    const batchUpdate = vi.fn(() => true);
    childPlanWith({
      plan: { 9: ['geom-h'], 10: ['alg-2-h'], 11: [], 12: [] },
      meta: { ...meta(9, 'geom-h'), ...meta(10, 'alg-2-h', { confirmed: true }) },
      batchUpdate,
    });
    render(<AccountPlanner />);
    goToStep('Math');
    fireEvent.click(screen.getByText('Algebra B Accel. or Algebra B'));
    fireEvent.click(screen.getByText('Geometry → Algebra II → Precalculus → Prob & Stats'));
    const [removes, adds] = batchUpdate.mock.calls.at(-1) as unknown as [unknown[], { grade: number }[]];
    expect(removes).toEqual([{ grade: 9, courseId: 'geom-h' }]);
    expect(adds.map((a) => a.grade)).toEqual([9, 11, 12]);
  });

  it('removing a Confirmed course on Review takes a second tap, then unconfirms and removes it', () => {
    signedIn([sam]);
    const setConfirmed = vi.fn();
    const removeCourse = vi.fn();
    childPlanWith({
      plan: { 9: ['geom-h'], 10: [], 11: [], 12: [] },
      meta: meta(9, 'geom-h', { confirmed: true }),
      setConfirmed,
      removeCourse,
    });
    render(<AccountPlanner />);
    goToStep('Review');
    const remove = () => fireEvent.click(screen.getByRole('button', { name: 'Remove Geometry Honors' }));
    remove();
    expect(screen.getByText('Confirmed. Tap again to remove.')).toBeTruthy();
    expect(removeCourse).not.toHaveBeenCalled();
    remove();
    expect(setConfirmed).toHaveBeenCalledWith(9, 'geom-h', false);
    expect(removeCourse).toHaveBeenCalledWith(9, 'geom-h');
  });
});
