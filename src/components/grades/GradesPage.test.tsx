// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, within, waitFor } from '@testing-library/react';
import type { Child } from '@/lib/accounts/children';
import type { ChildGrades } from '@/lib/accounts/grades';
import { GPA_HOW, GPA_NOTE } from '@/lib/grades/grade-math';

const { membersFail, activeChild, childPlan, childGrades, membership, members } = vi.hoisted(() => ({
  membersFail: { current: false },
  membership: { current: { userId: 'u1', familyId: 'f1', role: 'parent', childId: null } as Record<string, unknown> | null },
  members: { current: [] as Record<string, unknown>[] },
  activeChild: { current: {} as Record<string, unknown> },
  childPlan: { current: {} as Record<string, unknown> },
  childGrades: { current: {} as Record<string, unknown> },
}));
vi.mock('@/lib/accounts/active-child', () => ({ useActiveChild: () => activeChild.current }));
vi.mock('@/lib/journey/use-child-plan', () => ({ useChildPlan: () => childPlan.current }));
vi.mock('@/lib/grades/use-child-grades', () => ({ useChildGrades: () => childGrades.current }));
vi.mock('@/lib/accounts/use-membership', () => ({
  useMembership: () => ({ membership: membership.current, loading: false, error: false, reload: vi.fn() }),
}));
vi.mock('@/lib/accounts/family', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/family')>()),
  listMembers: vi.fn(async () => {
    if (membersFail.current) throw new Error('down');
    return members.current;
  }),
}));
vi.mock('@/lib/accounts/children', () => ({ childPhotoUrl: vi.fn(async () => null) }));

import { GradesPage } from './GradesPage';

function child(classOf: number): Child {
  return {
    id: 'c1', family_id: 'f1', display_name: 'Sam', class_of: classOf, photo_path: null,
    created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
  } as Child;
}

function signedIn(c: Child | null) {
  activeChild.current = {
    ready: true, userId: 'u1', children: c ? [c] : [], active: c, error: false,
    setActive: vi.fn(), refresh: vi.fn(async () => {}),
  };
}

const entry = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, name, credits: 5, level: 'academic', term: 'full-year', confirmed: false, levelOverride: null,
  courseId: null, department: 'custom', fulfills: [], ...over,
});

function planWith(plan: Record<number, string[]>, meta: Record<string, unknown>) {
  childPlan.current = {
    plan: { 9: [], 10: [], 11: [], 12: [], ...plan }, meta, loaded: true, loadFailed: false,
    status: 'saved', hasUnsaved: false, error: null, retryLoad: vi.fn(), reload: vi.fn(async () => {}),
  };
}

function gradesWith(data: Partial<ChildGrades> = {}) {
  childGrades.current = {
    data: { grades: new Map(), grading: new Map(), updatedAt: new Map(), updatedBy: new Map(), ...data },
    status: 'saved', error: null, hasUnsaved: false, loadFailed: false,
    setGrade: vi.fn(), setGrading: vi.fn(), reload: vi.fn(async () => {}),
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
beforeEach(() => {
  membership.current = { userId: 'u1', familyId: 'f1', role: 'parent', childId: null };
  members.current = [];
  membersFail.current = false;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T12:00:00-05:00'));
  planWith(
    { 9: ['a', 'b'], 10: ['c'], 11: ['d'], 12: ['e'] },
    {
      '9:a': entry('e-a', 'English I'),
      '9:b': entry('e-b', 'Algebra I'),
      '10:c': entry('e-c', 'English II H', { level: 'honors' }),
      '11:d': entry('e-d', 'English III'),
      '12:e': entry('e-e', 'English IV'),
    },
  );
  gradesWith();
});

describe('GradesPage', () => {
  it('a 10th grader (class of 2029) sees 10th then 9th grade, not 11th or 12th', () => {
    signedIn(child(2029));
    render(<GradesPage />);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['10th Grade · In progress', '9th Grade · Completed']);
    expect(screen.getByText('English II H')).toBeTruthy();
    expect(screen.getByText('English I')).toBeTruthy();
    expect(screen.queryByText('English III')).toBeNull();
    expect(screen.queryByText('English IV')).toBeNull();
  });

  it('the GPA card carries the note', () => {
    signedIn(child(2029));
    render(<GradesPage />);
    expect(screen.getByText(GPA_NOTE)).toBeTruthy();
  });

  it("the GPA card says how it's worked out", () => {
    signedIn(child(2029));
    render(<GradesPage />);
    const card = screen.getByRole('region', { name: 'GPA' });
    expect(within(card).getByText("How it's worked out")).toBeTruthy();
    expect(within(card).getByText(GPA_HOW)).toBeTruthy();
  });

  it('no grades: both GPAs say "No grades yet"', () => {
    signedIn(child(2029));
    render(<GradesPage />);
    const card = screen.getByRole('region', { name: 'GPA' });
    expect(within(card).getByText('Projected GPA').nextElementSibling?.textContent).toBe('No grades yet');
    expect(within(card).getByText('GPA of finished courses').nextElementSibling?.textContent).toBe('No grades yet');
  });

  it('grades give a projected GPA, and a Completed year counts as finished', () => {
    signedIn(child(2029));
    gradesWith({
      grades: new Map([
        ['e-a', { MP1: 95, MP2: 95, MP3: 95, MP4: 95 }],
        ['e-b', { MP1: 85, MP2: 85, MP3: 85, MP4: 85 }],
        ['e-c', { MP1: 95 }],
      ]),
    });
    render(<GradesPage />);
    const card = screen.getByRole('region', { name: 'GPA' });
    // 9th: A (4.00) and B (3.00) academic → 3.50; 10th: honors A, 4.50 → projected (3.5*10 + 4.5*5)/15
    expect(within(card).getByText('Projected GPA').nextElementSibling?.textContent).toBe('3.83');
    expect(within(card).getByText('GPA of finished courses').nextElementSibling?.textContent).toBe('3.50');
  });

  it('a child not yet at MHS sees the empty state with a planner link', () => {
    signedIn(child(2031));
    render(<GradesPage />);
    expect(
      screen.getByText("Grades start once your child is at MHS and has courses in this year's plan."),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: /planner/i }).getAttribute('href')).toBe('/planner');
    expect(screen.queryByRole('region', { name: 'GPA' })).toBeNull();
  });

  it('a child with no courses in those years sees the empty state', () => {
    signedIn(child(2029));
    planWith({ 11: ['d'] }, { '11:d': entry('e-d', 'English III') });
    render(<GradesPage />);
    expect(
      screen.getByText("Grades start once your child is at MHS and has courses in this year's plan."),
    ).toBeTruthy();
  });

  it('shows the grades save state', () => {
    signedIn(child(2029));
    childGrades.current = { ...childGrades.current, status: 'retrying', hasUnsaved: true };
    render(<GradesPage />);
    expect(screen.getByRole('status').textContent).toBe('Not saved — retrying');
  });

  it('names who changed the newest grade, from the family list', async () => {
    signedIn(child(2029));
    members.current = [{ userId: 'u2', role: 'parent', childId: null, name: 'Jane Doe', email: null, joinedAt: 't' }];
    gradesWith({
      grades: new Map([['e-a', { MP1: 90 }]]),
      updatedAt: new Map([['e-a:MP1', '2026-12-20T11:59:30-05:00']]),
      updatedBy: new Map([['e-a:MP1', 'u2']]),
    });
    render(<GradesPage />);
    await waitFor(() => expect(screen.getByText('Last changed just now by Jane')).toBeTruthy());
  });

  it('with no member list, a grade by someone else shows no name', async () => {
    signedIn(child(2029));
    gradesWith({
      grades: new Map([['e-a', { MP1: 90 }]]),
      updatedAt: new Map([['e-a:MP1', '2026-12-20T11:59:30-05:00']]),
      updatedBy: new Map([['e-a:MP1', 'u2']]),
    });
    render(<GradesPage />);
    expect(screen.getByText('Last changed just now')).toBeTruthy();
  });

  it("a grade with no recorded editor yet (just saved here) reads as the signed-in user's", () => {
    signedIn(child(2029));
    gradesWith({
      grades: new Map([['e-a', { MP1: 90 }]]),
      updatedAt: new Map([['e-a:MP1', '2026-12-20T11:59:30-05:00']]),
    });
    render(<GradesPage />);
    expect(screen.getByText('Last changed just now by you')).toBeTruthy();
  });

  it("a student whose member list failed to load still sees a parent's change as \"by a parent\"", async () => {
    signedIn(child(2029));
    membership.current = { userId: 'u1', familyId: 'f1', role: 'student', childId: 'c1' };
    membersFail.current = true;
    gradesWith({
      grades: new Map([['e-a', { MP1: 90 }]]),
      updatedAt: new Map([['e-a:MP1', '2026-12-20T11:59:30-05:00']]),
      updatedBy: new Map([['e-a:MP1', 'u2']]),
    });
    render(<GradesPage />);
    expect(screen.getByText('Last changed just now by a parent')).toBeTruthy();
  });
});
