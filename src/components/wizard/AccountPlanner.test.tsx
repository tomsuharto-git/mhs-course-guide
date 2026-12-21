// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act, within } from '@testing-library/react';
import type { Child } from '@/lib/accounts/children';
import { CATALOG_LOOKUP } from '@/lib/journey/course-lookup';

const { activeChild, childPlan, showNewChild, createChildFromPlan, saveChildPlanDiff } = vi.hoisted(() => ({
  activeChild: { current: {} as Record<string, unknown> },
  childPlan: { current: {} as Record<string, unknown> },
  showNewChild: vi.fn(async (id: string) => { void id; }),
  createChildFromPlan: vi.fn(),
  saveChildPlanDiff: vi.fn(async (...args: unknown[]) => { void args; }),
}));
vi.mock('@/lib/accounts/enrollments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/accounts/enrollments')>()),
  saveChildPlanDiff,
}));
vi.mock('@/lib/accounts/active-child', () => ({ useActiveChild: () => activeChild.current, showNewChild }));
vi.mock('@/lib/accounts/import-plan', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/accounts/import-plan')>()),
  createChildFromPlan,
}));
vi.mock('@/lib/journey/use-child-plan', () => ({ useChildPlan: () => childPlan.current }));
vi.mock('@/lib/accounts/children', () => ({
  childPhotoUrl: vi.fn(async () => null),
  childErrorMessage: () => 'Something went wrong. Try again.',
}));

import AccountPlanner from './AccountPlanner';
import { COMPLETED_NOTE, CONFIRMED_NOTE } from '@/components/shared/ConfirmedNote';
import { CoursesNotSavedError, deviceOfferKey, partialImportKey } from '@/lib/accounts/import-plan';
import { SAVE_MESSAGES } from '@/lib/accounts/enrollments';
import { IMPORT_REFUSED } from '@/components/account/NewChildFromPlan';
import { getCourseById } from '@/data/courses';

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
  showNewChild.mockClear();
  createChildFromPlan.mockReset();
});

describe('AccountPlanner', () => {
  it('plans for the active child and shows the save state', () => {
    signedIn([sam]);
    render(<AccountPlanner />);
    expect(screen.getByText(/Planning for/).textContent).toBe('Planning for Sam');
    expect(screen.getByRole('status').textContent).toBe('Saved');
  });

  it('links to the active child\'s grades', () => {
    signedIn([sam]);
    render(<AccountPlanner />);
    expect(screen.getByRole('link', { name: 'Grades' }).getAttribute('href')).toBe('/grades');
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
    confirmed: false, levelOverride: null, courseId: key, department: 'math', fulfills: [], ...over,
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
    // A freshman, so no year is Completed.
    signedIn([{ ...sam, class_of: 2030 } as Child]);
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

  it("picking a math pathway never touches a Completed year's courses", () => {
    // A sophomore: 9th grade is Completed.
    signedIn([sam]);
    const batchUpdate = vi.fn(() => true);
    childPlanWith({
      plan: { 9: ['geom-h'], 10: ['alg-2-h'], 11: [], 12: [] },
      meta: { ...meta(9, 'geom-h'), ...meta(10, 'alg-2-h') },
      batchUpdate,
    });
    render(<AccountPlanner />);
    goToStep('Math');
    fireEvent.click(screen.getByText('Algebra B Accel. or Algebra B'));
    fireEvent.click(screen.getByText('Geometry → Algebra II → Precalculus → Prob & Stats'));
    const [removes, adds] = batchUpdate.mock.calls.at(-1) as unknown as [unknown[], { grade: number }[]];
    expect(removes).toEqual([{ grade: 10, courseId: 'alg-2-h' }]);
    expect(adds.map((a) => a.grade)).toEqual([10, 11, 12]);
  });

  it('a grade choice in a Completed year changes nothing and says why', () => {
    // A senior: 9th to 11th grade are Completed.
    signedIn([{ ...sam, class_of: 2027 } as Child]);
    const batchUpdate = vi.fn(() => true);
    childPlanWith({ plan: { 9: [], 10: [], 11: ['ap-eng-lang'], 12: [] }, meta: meta(11, 'ap-eng-lang'), batchUpdate });
    render(<AccountPlanner />);
    fireEvent.click(screen.getByText('Honors → AP'));
    batchUpdate.mockClear();
    fireEvent.click(screen.getByText(getCourseById('eng-11-h')!.name));
    expect(batchUpdate).not.toHaveBeenCalled();
    expect(screen.getByText(COMPLETED_NOTE)).toBeTruthy();
    expect(screen.queryByText(CONFIRMED_NOTE)).toBeNull();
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

describe('Confirmed courses say why a control did nothing', () => {
  it('a grade choice on a grade that holds a Confirmed course shows the note and changes nothing', () => {
    signedIn([sam]);
    const batchUpdate = vi.fn(() => true);
    childPlanWith({
      plan: { 9: [], 10: [], 11: ['ap-eng-lang'], 12: [] },
      meta: meta(11, 'ap-eng-lang', { confirmed: true }),
      batchUpdate,
    });
    render(<AccountPlanner />);
    fireEvent.click(screen.getByText('Honors → AP'));
    batchUpdate.mockClear();
    expect(screen.queryByText(CONFIRMED_NOTE)).toBeNull();
    fireEvent.click(screen.getByText(getCourseById('eng-11-h')!.name));
    expect(batchUpdate).not.toHaveBeenCalled();
    expect(screen.getByText(CONFIRMED_NOTE)).toBeTruthy();
    // A choice in a grade with nothing Confirmed still works, and the note goes.
    fireEvent.click(screen.getByText(getCourseById('eng-12-h')!.name));
    expect(batchUpdate).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(CONFIRMED_NOTE)).toBeNull();
  });

  it('each remove button on Electives leaves a Confirmed course and shows the note', () => {
    signedIn([sam]);
    const removeCourse = vi.fn();
    childPlanWith({
      plan: { 9: ['art-foundations'], 10: [], 11: [], 12: [] },
      meta: meta(9, 'art-foundations', { confirmed: true }),
      removeCourse,
    });
    render(<AccountPlanner />);
    goToStep('Electives');
    // The summary, the desktop table and the mobile list each have one.
    const removes = screen.getAllByTitle('Remove');
    expect(removes).toHaveLength(3);
    for (const r of removes) {
      fireEvent.click(r);
      expect(removeCourse).not.toHaveBeenCalled();
    }
    expect(screen.getAllByText(CONFIRMED_NOTE).length).toBeGreaterThan(0);
  });

  it('an unconfirmed elective still removes in one tap', () => {
    signedIn([sam]);
    const removeCourse = vi.fn();
    childPlanWith({ plan: { 9: ['art-foundations'], 10: [], 11: [], 12: [] }, meta: meta(9, 'art-foundations'), removeCourse });
    render(<AccountPlanner />);
    goToStep('Electives');
    fireEvent.click(screen.getAllByTitle('Remove')[0]);
    expect(removeCourse).toHaveBeenCalledWith(9, 'art-foundations');
    expect(screen.queryByText(CONFIRMED_NOTE)).toBeNull();
  });
});

describe('Bringing a plan in as a new child', () => {
  const devicePlan = { 9: ['world-lit-h', 'geom-h'], 10: [], 11: [], 12: [] };
  const stored = JSON.stringify(devicePlan);
  const kid2 = { ...sam, id: 'c2', display_name: 'Alex' } as Child;

  const fillForm = async (name: string) => {
    fireEvent.change(screen.getByLabelText(/Name or nickname/), { target: { value: name } });
    fireEvent.click(screen.getAllByRole('radio')[0]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Add child' })); });
  };

  it('offers the device plan; "Not now" remembers this plan for this user and leaves it alone', () => {
    localStorage.setItem('mhs-journey-plan', stored);
    signedIn([sam]);
    const { unmount } = render(<AccountPlanner />);
    expect(screen.getByText('Add the plan on this device as a child?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText('Add the plan on this device as a child?')).toBeNull();
    expect(localStorage.getItem(deviceOfferKey('u1', devicePlan))).not.toBeNull();
    expect(localStorage.getItem('mhs-journey-plan')).toBe(stored);
    unmount();
    render(<AccountPlanner />);
    expect(screen.queryByText('Add the plan on this device as a child?')).toBeNull();
  });

  it('a changed device plan is offered again', () => {
    localStorage.setItem('mhs-journey-plan', stored);
    localStorage.setItem(deviceOfferKey('u1', devicePlan), '1');
    localStorage.setItem('mhs-journey-plan', JSON.stringify({ ...devicePlan, 10: ['eng-10-h'] }));
    signedIn([sam]);
    render(<AccountPlanner />);
    expect(screen.getByText('Add the plan on this device as a child?')).toBeTruthy();
  });

  it('no offer with an empty device plan', () => {
    signedIn([sam]);
    render(<AccountPlanner />);
    expect(screen.queryByText('Add the plan on this device as a child?')).toBeNull();
  });

  it('at 6 children it says so and only offers "Not now"', () => {
    localStorage.setItem('mhs-journey-plan', stored);
    signedIn(Array.from({ length: 6 }, (_, i) => ({ ...sam, id: `c${i}` }) as Child));
    render(<AccountPlanner />);
    expect(screen.getByText('Your family already has 6 children.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add as a new child' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
  });

  it('"Add as a new child" creates a child from the device plan, makes it active, and leaves the device plan', async () => {
    localStorage.setItem('mhs-journey-plan', stored);
    signedIn([sam]);
    createChildFromPlan.mockResolvedValue(kid2);
    render(<AccountPlanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Add as a new child' }));
    expect(screen.queryByText(/Add a photo/)).toBeNull(); // name + class only
    await fillForm('Alex');
    expect(createChildFromPlan).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Alex', plan: devicePlan }));
    expect(showNewChild).toHaveBeenCalledWith('c2');
    expect(localStorage.getItem('mhs-journey-plan')).toBe(stored);
    expect(screen.queryByText('Add the plan on this device as a child?')).toBeNull();
  });

  it('if the courses fail to save, the child stays and Try again re-sends them', async () => {
    localStorage.setItem('mhs-journey-plan', stored);
    signedIn([sam]);
    const retry = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    const err = Object.assign(Object.create(CoursesNotSavedError.prototype), {
      message: "The profile was created but the courses didn't save. Try again from the planner.",
      child: kid2,
      retry,
    });
    createChildFromPlan.mockRejectedValue(err);
    render(<AccountPlanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Add as a new child' }));
    await fillForm('Alex');
    expect(screen.getByText("The profile was created but the courses didn't save. Try again from the planner.")).toBeTruthy();
    expect(showNewChild).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(screen.getByText(/Still couldn.t save/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(retry).toHaveBeenCalledTimes(2);
    expect(showNewChild).toHaveBeenCalledWith('c2');
  });

  // A real CoursesNotSavedError, as createChildFromPlan throws it.
  const partialError = () =>
    new CoursesNotSavedError(
      kid2,
      { removes: [], moves: [], upserts: [{ id: 'e1' } as never] },
      new Error('offline'),
    );

  it('after a partial import, Close then "Add as a new child" offers Try again for the same child, never a second one', async () => {
    localStorage.setItem('mhs-journey-plan', stored);
    signedIn([sam]);
    createChildFromPlan.mockReset();
    createChildFromPlan.mockRejectedValue(partialError());
    saveChildPlanDiff.mockReset();
    const { unmount } = render(<AccountPlanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Add as a new child' }));
    await fillForm('Alex');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    // Even after a reload, the offer leads back to Try again, not the name form.
    unmount();
    render(<AccountPlanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Add as a new child' }));
    expect(screen.queryByLabelText(/Name or nickname/)).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(createChildFromPlan).toHaveBeenCalledTimes(1);
    expect(saveChildPlanDiff).toHaveBeenCalledWith('c2', { removes: [], moves: [], upserts: [{ id: 'e1' }] });
    expect(showNewChild).toHaveBeenCalledWith('c2');
    expect(localStorage.getItem(partialImportKey('u1', devicePlan))).toBeNull();
  });

  it('a Try again the server refuses says why, not "Check your connection"', async () => {
    localStorage.setItem('mhs-journey-plan', stored);
    signedIn([sam]);
    createChildFromPlan.mockReset();
    createChildFromPlan.mockRejectedValue(partialError());
    saveChildPlanDiff.mockReset();
    saveChildPlanDiff.mockRejectedValue(Object.assign(new Error('duplicate key'), { code: '23505', status: 409 }));
    render(<AccountPlanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Add as a new child' }));
    await fillForm('Alex');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(screen.getByText(IMPORT_REFUSED)).toBeTruthy();
    expect(screen.queryByText(SAVE_MESSAGES.generic)).toBeNull();
    expect(screen.queryByText(/Check your connection/)).toBeNull();
  });

  it('a share link: after a partial import, Close then "Save as a new child" offers Try again for the same child', async () => {
    signedIn([sam]);
    createChildFromPlan.mockReset();
    createChildFromPlan.mockRejectedValue(partialError());
    saveChildPlanDiff.mockReset();
    history.replaceState(null, '', '/planner#s=geom-h|||');
    render(<AccountPlanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Save as a new child' }));
    await fillForm('Alex');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save as a new child' }));
    expect(screen.queryByLabelText(/Name or nickname/)).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(createChildFromPlan).toHaveBeenCalledTimes(1);
    expect(saveChildPlanDiff).toHaveBeenCalledWith('c2', expect.anything());
    expect(showNewChild).toHaveBeenCalledWith('c2');
  });

  it('a share link, signed in: "Save as a new child" creates a child with the shared courses and closes the view', async () => {
    signedIn([sam]);
    createChildFromPlan.mockResolvedValue(kid2);
    history.replaceState(null, '', '/planner#s=geom-h|||');
    render(<AccountPlanner />);
    expect(screen.getByRole('button', { name: 'Save to this device' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save as a new child' }));
    await fillForm('Alex');
    expect(createChildFromPlan).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: 'Alex', plan: { 9: ['geom-h'], 10: [], 11: [], 12: [] } }),
    );
    expect(showNewChild).toHaveBeenCalledWith('c2');
    expect(screen.queryByText(/You're viewing a shared plan/)).toBeNull();
    expect(localStorage.getItem('mhs-journey-plan')).toBeNull();
  });
});
