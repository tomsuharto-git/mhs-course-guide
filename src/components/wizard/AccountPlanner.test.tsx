// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act, within } from '@testing-library/react';
import type { Child } from '@/lib/accounts/children';
import { CATALOG_LOOKUP } from '@/lib/journey/course-lookup';

const { activeChild, childPlan, childPlanOptions, gradedEnrollmentIds, showNewChild, createChildFromPlan, saveChildPlanDiff } = vi.hoisted(() => ({
  activeChild: { current: {} as Record<string, unknown> },
  childPlan: { current: {} as Record<string, unknown> },
  childPlanOptions: { current: {} as { graded?: (id: string, grade: number) => boolean } },
  gradedEnrollmentIds: vi.fn(async (childId: string): Promise<Set<string>> => { void childId; return new Set(); }),
  showNewChild: vi.fn(async (id: string) => { void id; }),
  createChildFromPlan: vi.fn(),
  saveChildPlanDiff: vi.fn(async (...args: unknown[]) => { void args; }),
}));
// For the real gradedEnrollmentIds: rows per table, by any filter.
const tables = vi.hoisted(() => ({ current: {} as Record<string, unknown[]> }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order']) b[m] = () => b;
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve({ data: tables.current[table] ?? [], error: null }).then(res, rej);
      return b;
    },
  }),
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
vi.mock('@/lib/journey/use-child-plan', () => ({
  useChildPlan: (_id: string, options: { graded?: (id: string, grade: number) => boolean } = {}) => {
    childPlanOptions.current = options;
    return childPlan.current;
  },
}));
vi.mock('@/lib/accounts/grades', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/accounts/grades')>()),
  gradedEnrollmentIds,
}));
vi.mock('@/lib/grades/use-child-grades', () => ({ useChildGrades: () => ({ data: null, saveMarks: vi.fn() }) }));
vi.mock('@/lib/accounts/children', () => ({
  childPhotoUrl: vi.fn(async () => null),
  childErrorMessage: () => 'Something went wrong. Try again.',
}));

const membershipState = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('@/lib/accounts/use-membership', () => ({ useMembership: () => membershipState.current }));
function asRole(role: 'parent' | 'student' | null, loading = false) {
  membershipState.current = {
    membership: role ? { userId: 'u1', familyId: 'f1', role, childId: role === 'student' ? 'c1' : null } : null,
    loading, error: false, reload: vi.fn(async () => {}),
  };
}

import AccountPlanner from './AccountPlanner';
import { CONFIRMED_NOTE, GRADED_NOTE } from '@/components/shared/ConfirmedNote';
import { GRADED_REMOVE_QUESTION } from '@/components/journey/CourseSlot';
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
  asRole('parent');
  childPlanWith();
  showNewChild.mockClear();
  createChildFromPlan.mockReset();
  gradedEnrollmentIds.mockReset();
  gradedEnrollmentIds.mockImplementation(async () => new Set());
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
    goToStep('English');
    fireEvent.click(screen.getByRole('button', { name: 'Start Over' }));
    // Asks first, and says what stays on a child's plan.
    expect(childPlan.current.clearAll).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog').textContent).toContain('Confirmed courses, courses with grades and finished years stay.');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(childPlan.current.clearAll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Start Over' }));
    fireEvent.click(screen.getByRole('button', { name: 'Erase plan' }));
    expect(childPlan.current.clearAll).toHaveBeenCalledTimes(1);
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
    expect(screen.getByText('What grade are you in?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
  });

  it('a refused add (over 60 courses) says why', () => {
    signedIn([sam]);
    childPlanWith({ plan: { 9: [], 10: [], 11: [], 12: [] }, addCourse: vi.fn(() => false), lastRefusal: 'limit' });
    render(<AccountPlanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    // Health & PE (step 6) auto-adds its courses on mount; each add is refused
    goToStep('Health & PE');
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
  const menu = screen.getByLabelText('Go to step') as HTMLSelectElement;
  const option = [...menu.options].find((o) => o.text.includes(`. ${label}`))!;
  fireEvent.change(menu, { target: { value: option.value } });
}

const meta = (grade: number, key: string, over: Record<string, unknown> = {}) => ({
  [`${grade}:${key}`]: {
    id: `${grade}-${key}`, name: key, credits: 5, level: 'honors', term: 'full-year',
    confirmed: false, levelOverride: null, courseId: key, department: 'math', fulfills: [], ...over,
  },
});

/** Lets the graded-courses load settle (until it does, past and current years count as graded). */
const settleGrades = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });

describe('AccountPlanner on a child plan', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // A junior: class of 2028 in December 2026
    vi.setSystemTime(new Date('2026-12-20T12:00:00-05:00'));
  });
  afterEach(() => vi.useRealTimers());

  it("a junior's 9th and 10th grades are Completed, with no credit warnings there", () => {
    signedIn([{ ...sam, class_of: 2028 } as Child]);
    // More than 40 cr in grades 9 and 11
    const full = ['world-lit-h', 'geom-h', 'bio-h', 'global-studies-h', 'alg-2-h', 'precalc-h', 'art-foundations', 'drawing', 'painting-1', 'painting-2', 'acting-1'];
    childPlanWith({ plan: { 9: full, 10: [], 11: full, 12: [] } });
    const { container } = render(<AccountPlanner />);
    goToStep('Review');
    const states = [...container.querySelectorAll('[data-year-state]')].map((el) => el.getAttribute('data-year-state'));
    expect(states).toEqual(['completed', 'completed', 'in-progress', 'planning']);
    expect(screen.getAllByText('Finished')).toHaveLength(2);
    expect(screen.getAllByText(/Heavy load/)).toHaveLength(1);
  });

  it('picking a math pathway keeps a Confirmed grade-10 course and skips that grade', async () => {
    // A freshman, so no year is Completed.
    signedIn([{ ...sam, class_of: 2030 } as Child]);
    const batchUpdate = vi.fn(() => true);
    childPlanWith({
      plan: { 9: ['geom-h'], 10: ['alg-2-h'], 11: [], 12: [] },
      meta: { ...meta(9, 'geom-h'), ...meta(10, 'alg-2-h', { confirmed: true }) },
      batchUpdate,
    });
    render(<AccountPlanner />);
    await settleGrades();
    goToStep('Math');
    fireEvent.click(screen.getByText('Algebra B Accel. or Algebra B'));
    fireEvent.click(screen.getByText(/^Geometry, Algebra II/));
    const [removes, adds] = batchUpdate.mock.calls.at(-1) as unknown as [unknown[], { grade: number }[]];
    expect(removes).toEqual([{ grade: 9, courseId: 'geom-h' }]);
    expect(adds.map((a) => a.grade)).toEqual([9, 11, 12]);
  });

  it('a pathway leaves finished years and this year alone, and fills only what is left', async () => {
    // A sophomore: 9th grade is Completed, 10th is this year.
    signedIn([sam]);
    const batchUpdate = vi.fn(() => true);
    childPlanWith({
      plan: { 9: ['geom-h'], 10: ['alg-2-h'], 11: ['precalc-h'], 12: [] },
      meta: { ...meta(9, 'geom-h'), ...meta(10, 'alg-2-h'), ...meta(11, 'precalc-h') },
      batchUpdate,
    });
    render(<AccountPlanner />);
    await settleGrades();
    goToStep('Math');
    fireEvent.click(screen.getByRole('button', { name: 'Show pathways that fit' }));
    // Only the pathway through both courses is offered.
    expect(screen.queryByText('Geometry → Algebra II → Precalculus → Prob & Stats')).toBeNull();
    fireEvent.click(screen.getByText(/^Geometry Honors, Algebra II Honors[ ,]/));
    const [removes, adds] = batchUpdate.mock.calls.at(-1) as unknown as [unknown[], { grade: number }[]];
    expect(removes).toEqual([{ grade: 11, courseId: 'precalc-h' }]);
    expect(adds.map((a) => a.grade)).toEqual([11, 12]);
  });

  it('a finished year shows what was taken, not a choice', () => {
    // A senior: 9th to 11th grade are Completed.
    signedIn([{ ...sam, class_of: 2027 } as Child]);
    childPlanWith({ plan: { 9: [], 10: [], 11: ['ap-eng-lang'], 12: [] }, meta: meta(11, 'ap-eng-lang') });
    render(<AccountPlanner />);
    goToStep('English');
    expect(screen.getByText('Grade 11:').parentElement!.textContent).toContain(getCourseById('ap-eng-lang')!.name);
    expect(screen.queryByText(getCourseById('eng-11-h')!.name)).toBeNull();
  });

  it('removing a Confirmed course on Review takes a second tap, then unconfirms and removes it', async () => {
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
    await settleGrades();
    goToStep('Review');
    const remove = () => fireEvent.click(screen.getByRole('button', { name: 'Remove Geometry Honors' }));
    remove();
    expect(screen.getByText('Confirmed. Tap again to remove.')).toBeTruthy();
    expect(removeCourse).not.toHaveBeenCalled();
    remove();
    expect(setConfirmed).toHaveBeenCalledWith(9, 'geom-h', false);
    // No third argument's withGrades: a plain remove, not one confirmed with grades.
    expect(removeCourse).toHaveBeenCalledWith(9, 'geom-h', undefined);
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
    goToStep('English');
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

  it('each remove button on Electives leaves a Confirmed course and shows the note', async () => {
    signedIn([sam]);
    const removeCourse = vi.fn();
    childPlanWith({
      plan: { 9: ['art-foundations'], 10: [], 11: [], 12: [] },
      meta: meta(9, 'art-foundations', { confirmed: true }),
      removeCourse,
    });
    render(<AccountPlanner />);
    await settleGrades();
    goToStep('Electives');
    // The summary, the desktop table and the mobile list each have one.
    const removes = screen.getAllByRole('button', { name: /^Remove / });
    expect(removes).toHaveLength(3);
    for (const r of removes) {
      fireEvent.click(r);
      expect(removeCourse).not.toHaveBeenCalled();
    }
    expect(screen.getAllByText(CONFIRMED_NOTE).length).toBeGreaterThan(0);
  });

  it('an unconfirmed elective still removes in one tap', async () => {
    signedIn([sam]);
    const removeCourse = vi.fn();
    childPlanWith({ plan: { 9: ['art-foundations'], 10: [], 11: [], 12: [] }, meta: meta(9, 'art-foundations'), removeCourse });
    render(<AccountPlanner />);
    await settleGrades();
    goToStep('Electives');
    fireEvent.click(screen.getAllByRole('button', { name: /^Remove / })[0]);
    expect(removeCourse).toHaveBeenCalledWith(9, 'art-foundations');
    expect(screen.queryByText(CONFIRMED_NOTE)).toBeNull();
  });
});

describe('Courses with grades', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T12:00:00-05:00'));
  });
  afterEach(() => vi.useRealTimers());

  // Sam is class of 2029: a sophomore, so grade 10 is In progress.
  const flush = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });

  it("loads which of the child's courses have grades and hands that to the plan's keep rule", async () => {
    signedIn([sam]);
    gradedEnrollmentIds.mockResolvedValue(new Set(['10-alg-2-h']));
    childPlanWith({ plan: { 9: [], 10: ['alg-2-h'], 11: [], 12: [] }, meta: meta(10, 'alg-2-h') });
    render(<AccountPlanner />);
    await flush();
    expect(gradedEnrollmentIds).toHaveBeenCalledWith('c1');
    expect(childPlanOptions.current.graded?.('10-alg-2-h', 10)).toBe(true);
    expect(childPlanOptions.current.graded?.('10-other', 10)).toBe(false);
  });

  it('reloads the graded set when the page becomes visible again', async () => {
    signedIn([sam]);
    childPlanWith({ plan: { 9: [], 10: ['alg-2-h'], 11: [], 12: [] }, meta: meta(10, 'alg-2-h') });
    render(<AccountPlanner />);
    await flush();
    expect(childPlanOptions.current.graded?.('10-alg-2-h', 10)).toBe(false);
    gradedEnrollmentIds.mockResolvedValue(new Set(['10-alg-2-h']));
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await flush();
    expect(gradedEnrollmentIds).toHaveBeenCalledTimes(2);
    expect(childPlanOptions.current.graded?.('10-alg-2-h', 10)).toBe(true);
  });

  it('removing a graded course on Review asks; Keep keeps it, Remove removes it', async () => {
    signedIn([sam]);
    gradedEnrollmentIds.mockResolvedValue(new Set(['10-alg-2-h']));
    const removeCourse = vi.fn();
    childPlanWith({ plan: { 9: [], 10: ['alg-2-h'], 11: [], 12: [] }, meta: meta(10, 'alg-2-h'), removeCourse });
    render(<AccountPlanner />);
    await flush();
    goToStep('Review');
    const name = getCourseById('alg-2-h')!.name;
    fireEvent.click(screen.getByRole('button', { name: `Remove ${name}` }));
    expect(screen.getByText(GRADED_REMOVE_QUESTION)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(removeCourse).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: `Remove ${name}` }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }));
    expect(removeCourse).toHaveBeenCalledWith(10, 'alg-2-h', { withGrades: true });
  });

  it('a course whose only grade is a final typed from Genesis counts as graded: bulk edits keep it, removing it asks', async () => {
    signedIn([sam]);
    const actual = await vi.importActual<typeof import('@/lib/accounts/grades')>('@/lib/accounts/grades');
    gradedEnrollmentIds.mockImplementation(actual.gradedEnrollmentIds);
    tables.current = { enrollments: [{ id: '10-alg-2-h', final_override: '91.00' }], grades: [] };
    const removeCourse = vi.fn();
    childPlanWith({ plan: { 9: [], 10: ['alg-2-h'], 11: [], 12: [] }, meta: meta(10, 'alg-2-h'), removeCourse });
    render(<AccountPlanner />);
    await flush();
    // Clear all, Start over and the wizard's batch edits keep what this says is graded.
    expect(childPlanOptions.current.graded?.('10-alg-2-h', 10)).toBe(true);
    goToStep('Review');
    const name = getCourseById('alg-2-h')!.name;
    fireEvent.click(screen.getByRole('button', { name: `Remove ${name}` }));
    expect(removeCourse).not.toHaveBeenCalled();
    expect(screen.getByText(GRADED_REMOVE_QUESTION)).toBeTruthy();
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }));
    expect(removeCourse).toHaveBeenCalledWith(10, 'alg-2-h', { withGrades: true });
    tables.current = {};
  });

  it('a save refused because a removed course has grades reloads the graded set and says so', async () => {
    signedIn([sam]);
    childPlanWith({ plan: { 9: [], 10: ['alg-2-h'], 11: [], 12: [] }, meta: meta(10, 'alg-2-h'), gradedRefusals: 0 });
    const { rerender } = render(<AccountPlanner />);
    await flush();
    expect(gradedEnrollmentIds).toHaveBeenCalledTimes(1);
    childPlanWith({
      plan: { 9: [], 10: ['alg-2-h'], 11: [], 12: [] }, meta: meta(10, 'alg-2-h'),
      gradedRefusals: 1, notice: SAVE_MESSAGES.gradedReloaded,
    });
    rerender(<AccountPlanner />);
    await flush();
    expect(gradedEnrollmentIds).toHaveBeenCalledTimes(2);
    expect(screen.getByText(SAVE_MESSAGES.gradedReloaded)).toBeTruthy();
  });

  it('an ungraded course on Review still removes in one tap', async () => {
    signedIn([sam]);
    const removeCourse = vi.fn();
    childPlanWith({ plan: { 9: [], 10: ['alg-2-h'], 11: [], 12: [] }, meta: meta(10, 'alg-2-h'), removeCourse });
    render(<AccountPlanner />);
    await flush();
    goToStep('Review');
    fireEvent.click(screen.getByRole('button', { name: `Remove ${getCourseById('alg-2-h')!.name}` }));
    expect(removeCourse).toHaveBeenCalledWith(10, 'alg-2-h', undefined);
  });

  it('a math pathway keeps a graded course and skips that grade', async () => {
    signedIn([{ ...sam, class_of: 2030 } as Child]);
    gradedEnrollmentIds.mockResolvedValue(new Set(['10-alg-2-h']));
    const batchUpdate = vi.fn(() => true);
    childPlanWith({
      plan: { 9: [], 10: ['alg-2-h'], 11: ['precalc-h'], 12: [] },
      meta: { ...meta(10, 'alg-2-h'), ...meta(11, 'precalc-h') },
      batchUpdate,
    });
    render(<AccountPlanner />);
    await flush();
    goToStep('Math');
    fireEvent.click(screen.getByText('Algebra B Accel. or Algebra B'));
    fireEvent.click(screen.getByText(/^Geometry, Algebra II/));
    const [removes, adds] = batchUpdate.mock.calls.at(-1) as unknown as [unknown[], { grade: number }[]];
    // The ungraded grade-11 neighbour is still swapped; grade 10 gets nothing new.
    expect(removes).toEqual([{ grade: 11, courseId: 'precalc-h' }]);
    expect(adds.map((a) => a.grade)).toEqual([9, 11, 12]);
  });

  it('a grade choice on a grade held by a graded course changes nothing and says why', async () => {
    signedIn([{ ...sam, class_of: 2030 } as Child]);
    gradedEnrollmentIds.mockResolvedValue(new Set(['11-ap-eng-lang']));
    const batchUpdate = vi.fn(() => true);
    childPlanWith({ plan: { 9: [], 10: [], 11: ['ap-eng-lang'], 12: [] }, meta: meta(11, 'ap-eng-lang'), batchUpdate });
    render(<AccountPlanner />);
    await flush();
    goToStep('English');
    fireEvent.click(screen.getByText('Honors → AP'));
    batchUpdate.mockClear();
    fireEvent.click(screen.getByText(getCourseById('eng-11-h')!.name));
    expect(batchUpdate).not.toHaveBeenCalled();
    expect(screen.getByText(GRADED_NOTE)).toBeTruthy();
  });

  it('a choice blocked by a Confirmed course says Confirmed, even with a graded course of another department in that grade', async () => {
    signedIn([{ ...sam, class_of: 2030 } as Child]);
    gradedEnrollmentIds.mockResolvedValue(new Set(['11-precalc-h']));
    const batchUpdate = vi.fn(() => true);
    childPlanWith({
      plan: { 9: [], 10: [], 11: ['ap-eng-lang', 'precalc-h'], 12: [] },
      meta: { ...meta(11, 'ap-eng-lang', { confirmed: true }), ...meta(11, 'precalc-h') },
      batchUpdate,
    });
    render(<AccountPlanner />);
    await flush();
    goToStep('English');
    fireEvent.click(screen.getByText('Honors → AP'));
    batchUpdate.mockClear();
    fireEvent.click(screen.getByText(getCourseById('eng-11-h')!.name));
    expect(batchUpdate).not.toHaveBeenCalled();
    expect(screen.getByText(CONFIRMED_NOTE)).toBeTruthy();
    expect(screen.queryByText(GRADED_NOTE)).toBeNull();
  });

  it('while the graded set is unknown, a Confirmed block still says Confirmed', async () => {
    signedIn([{ ...sam, class_of: 2030 } as Child]);
    gradedEnrollmentIds.mockReturnValue(new Promise(() => {}));
    const batchUpdate = vi.fn(() => true);
    childPlanWith({ plan: { 9: [], 10: [], 11: ['ap-eng-lang'], 12: [] }, meta: meta(11, 'ap-eng-lang', { confirmed: true }), batchUpdate });
    render(<AccountPlanner />);
    goToStep('English');
    fireEvent.click(screen.getByText('Honors → AP'));
    batchUpdate.mockClear();
    fireEvent.click(screen.getByText(getCourseById('eng-11-h')!.name));
    expect(batchUpdate).not.toHaveBeenCalled();
    expect(screen.getByText(CONFIRMED_NOTE)).toBeTruthy();
  });

  it('Reload reloads the graded set even when the plan reload fails', async () => {
    signedIn([sam]);
    const reload = vi.fn(async () => { throw new Error('offline'); });
    childPlanWith({ status: 'failed', hasUnsaved: true, error: 'x', reload });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<AccountPlanner />);
    await flush();
    expect(gradedEnrollmentIds).toHaveBeenCalledTimes(1);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reload' })); });
    await flush();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(gradedEnrollmentIds).toHaveBeenCalledTimes(2);
    confirm.mockRestore();
  });

  it('the remove buttons on Electives leave a graded course and say why', async () => {
    signedIn([sam]);
    gradedEnrollmentIds.mockResolvedValue(new Set(['10-art-foundations']));
    const removeCourse = vi.fn();
    childPlanWith({ plan: { 9: [], 10: ['art-foundations'], 11: [], 12: [] }, meta: meta(10, 'art-foundations'), removeCourse });
    render(<AccountPlanner />);
    await flush();
    goToStep('Electives');
    for (const r of screen.getAllByRole('button', { name: /^Remove / })) fireEvent.click(r);
    expect(removeCourse).not.toHaveBeenCalled();
    expect(screen.getAllByText(GRADED_NOTE).length).toBeGreaterThan(0);
  });

  it("until the graded set is known, an In progress or Completed year's courses count as graded", async () => {
    signedIn([sam]);
    gradedEnrollmentIds.mockRejectedValue(new Error('network down'));
    childPlanWith({
      plan: { 9: ['geom-h'], 10: ['alg-2-h'], 11: ['precalc-h'], 12: [] },
      meta: { ...meta(9, 'geom-h'), ...meta(10, 'alg-2-h'), ...meta(11, 'precalc-h') },
    });
    render(<AccountPlanner />);
    await flush();
    expect(childPlanOptions.current.graded?.('9-geom-h', 9)).toBe(true);
    expect(childPlanOptions.current.graded?.('10-alg-2-h', 10)).toBe(true);
    expect(childPlanOptions.current.graded?.('11-precalc-h', 11)).toBe(false);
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

  it('the planner shows no new-child offers to a student', () => {
    localStorage.setItem('mhs-journey-plan', stored);
    asRole('student');
    signedIn([sam]);
    render(<AccountPlanner />);
    expect(screen.queryByText('Add the plan on this device as a child?')).toBeNull();
    cleanup();
    history.replaceState(null, '', '/planner#s=geom-h|||');
    render(<AccountPlanner />);
    expect(screen.getByRole('button', { name: 'Save to this device' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save as a new child' })).toBeNull();
    cleanup();
    signedIn([]);
    render(<AccountPlanner />);
    expect(screen.queryByText(/Add a child/)).toBeNull();
  });

  it('while the role is loading, no new-child offers show', () => {
    localStorage.setItem('mhs-journey-plan', stored);
    asRole(null, true);
    signedIn([]);
    render(<AccountPlanner />);
    expect(screen.queryByText('Add the plan on this device as a child?')).toBeNull();
    expect(screen.queryByText(/Add a child/)).toBeNull();
  });
});
