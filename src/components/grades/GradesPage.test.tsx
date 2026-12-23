// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import type { Child } from '@/lib/accounts/children';
import type { ChildGrades } from '@/lib/accounts/grades';
import { GPA_HOW, GPA_NOTE, type GradeMap } from '@/lib/grades/grade-math';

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

const { readPdf } = vi.hoisted(() => ({ readPdf: vi.fn() }));
vi.mock('@/lib/genesis/read-pdf', () => ({ readPdf }));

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

const openBoxes = () => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  fireEvent.click(screen.getByRole('button', { name: 'Edit grades' }));
};

describe('GradesPage', () => {
  it('a 10th grader (class of 2029) sees 10th then 9th grade, not 11th or 12th', () => {
    signedIn(child(2029));
    render(<GradesPage />);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Grade 10', 'Grade 9']);
    expect(screen.getByText('English II H')).toBeTruthy();
    expect(screen.getByText('English I')).toBeTruthy();
    expect(screen.queryByText('English III')).toBeNull();
    expect(screen.queryByText('English IV')).toBeNull();
  });

  it('carries the estimate note, says how it is worked out, and that it is not a transcript', () => {
    signedIn(child(2029));
    render(<GradesPage />);
    expect(screen.getByText(GPA_NOTE)).toBeTruthy();
    expect(screen.getByText(GPA_HOW)).toBeTruthy();
    expect(screen.getByText(/unofficial.*not a transcript/)).toBeTruthy();
  });

  it('no grades: no GPA, and the page opens on the boxes', () => {
    signedIn(child(2029));
    render(<GradesPage />);
    expect(screen.queryByRole('region', { name: 'GPA' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'MP1 grade for English I' })).toBeTruthy();
  });

  const some = () =>
    gradesWith({
      grades: new Map<string, GradeMap>([
        ['e-a', { MP1: 95, MP2: 95, MP3: 95, MP4: 95 }],
        ['e-b', { MP1: 85, MP2: 85, MP3: 85, MP4: 85 }],
        ['e-c', { MP1: 97.1, MP2: 87.5 }],
      ]),
      grading: new Map([['e-c', { countsInGpa: true, finalOverride: null, finished: false, quarterPeriod: null }]]),
    });
  const cells = (name: string | RegExp) =>
    [...screen.getByRole('rowheader', { name }).closest('tr')!.querySelectorAll('td')].map((td) =>
      td.textContent!.replace('–No grade yet', '–'),
    );

  it('with grades: a table per year to read, and both GPAs', () => {
    signedIn(child(2029));
    some();
    render(<GradesPage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sam’s grades');
    expect(screen.getByText(/^Grade 10, (after marking period 2|in marking period 2 until February 1)$/)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(cells('English II H')).toEqual(['97', '88', '–', '–', '93 A']);
    expect(cells('Algebra I')).toEqual(['5', '85 B']);
    // 9th: A (4.00) and B (3.00) academic, 3.50; 10th: honors A, 4.50; all: (3.5*10 + 4.5*5)/15
    const gpa = screen.getByRole('region', { name: 'GPA' });
    expect(within(gpa).getByText('GPA this year so far').previousElementSibling?.textContent).toBe('4.50');
    expect(within(gpa).getByText('GPA, all of high school').previousElementSibling?.textContent).toBe('3.83');
    expect(screen.getByText('3.50')).toBeTruthy();
  });

  it('letters, a one-semester course, a quarter course and a course out of the GPA read right', () => {
    signedIn(child(2029));
    planWith(
      { 10: ['h', 's', 'l'] },
      {
        '10:h': entry('e-h', 'Health', { term: 'quarter', department: 'health-pe' }),
        '10:s': entry('e-s', 'Photography', { term: 's1', department: 'visual-performing-arts' }),
        '10:l': entry('e-l', 'Spanish II H', { department: 'world-languages' }),
      },
    );
    gradesWith({
      grades: new Map<string, GradeMap>([['e-h', { MP2: 'A' }], ['e-l', { MP1: 'A', MP2: 'B', MP3: 80 }]]),
      grading: new Map([
        ['e-h', { countsInGpa: false, finalOverride: null, finished: false, quarterPeriod: 'MP2' }],
        ['e-l', { countsInGpa: true, finalOverride: 88.5, finished: false, quarterPeriod: null }],
      ]),
    });
    render(<GradesPage />);
    // Same subject order as the planner, whatever order they were added in.
    expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Spanish II H', 'Photography', 'HealthNot in GPA']);
    expect(cells('Spanish II H')).toEqual(['A', 'B', '80', '–', '88.5 B']);
    expect(cells('Photography')).toEqual(['–', '–', '', '', '–']);
    expect(cells(/^Health/)).toEqual(['', 'A', '', '', 'A']);
  });

  it('Edit grades opens the boxes and Done closes them, unless a value could not be saved', () => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    signedIn(child(2029));
    some();
    render(<GradesPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit grades' }));
    const box = screen.getByRole('textbox', { name: 'MP3 grade for English II H' });
    fireEvent.change(box, { target: { value: 'A-' } });
    fireEvent.blur(box);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(document.activeElement).toBe(box);
    fireEvent.change(box, { target: { value: 'A' } });
    fireEvent.blur(box);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(childGrades.current.setGrade).toHaveBeenCalledWith('e-c', 'MP3', 'A');
  });

  it('a 9th grader sees one GPA, and prints one year', () => {
    signedIn(child(2030));
    gradesWith({ grades: new Map([['e-a', { MP1: 95 }]]) });
    render(<GradesPage />);
    expect(within(screen.getByRole('region', { name: 'GPA' })).getAllByText(/^GPA/)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Print' })).toBeTruthy();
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
    openBoxes();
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
    openBoxes();
    expect(screen.getByText('Last changed just now')).toBeTruthy();
  });

  it("a grade with no recorded editor yet (just saved here) reads as the signed-in user's", () => {
    signedIn(child(2029));
    gradesWith({
      grades: new Map([['e-a', { MP1: 90 }]]),
      updatedAt: new Map([['e-a:MP1', '2026-12-20T11:59:30-05:00']]),
    });
    render(<GradesPage />);
    openBoxes();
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
    openBoxes();
    expect(screen.getByText('Last changed just now by a parent')).toBeTruthy();
  });
});

describe('from a report card', () => {
  it('adds missing courses with their grades and fills in the rest', async () => {
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    signedIn(child(2029));
    planWith({ 10: ['geom-h'] }, { '10:geom-h': entry('e-g', 'Geometry Honors', { courseId: 'geom-h', department: 'math' }) });
    Object.assign(childPlan.current, { addCourse: vi.fn(), removeCourse: vi.fn(), addCustomCourse: vi.fn(), setSemester: vi.fn() });
    gradesWith({ grades: new Map([['e-g', { MP1: 97 }]]) });
    const saveMarks = vi.fn();
    Object.assign(childGrades.current, { saveMarks });
    const at = (x: number, y: number, text: string) => ({ page: 1, x, y, text });
    readPdf.mockResolvedValue([
      at(612, 47, 'REPORT CARD'), at(628, 66, 'School Year:'), at(680, 67, '2026-27'),
      at(76, 139, 'Course Name'), at(194, 139, 'Teacher'), at(256, 139, 'MP1'), at(286, 139, 'MP2'),
      at(35, 160, 'GEOMETRY H'), at(259, 160, 'A'), at(289, 160, 'B'),
      at(35, 184, 'BIOLOGY H'), at(259, 184, 'A'),
    ]);
    render(<GradesPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Add the Grade Summary from Genesis' }));
    fireEvent.change(screen.getByLabelText('Choose the PDF'), { target: { files: [new File(['x'], 'parents.pdf')] } });
    await screen.findByRole('button', { name: 'Add 1 course and 2 grades' });
    // The typed 97 agrees with the printed A, so it stays and nobody is asked.
    expect(screen.queryByLabelText('Which grades to keep for Geometry H')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 course and 2 grades' }));
    expect((childPlan.current.addCourse as ReturnType<typeof vi.fn>).mock.calls).toEqual([[10, 'bio-h']]);
    expect(saveMarks.mock.calls).toEqual([[10, [
      { key: 'geom-h', marks: { grades: { MP2: 'B' }, final: null } },
      { key: 'bio-h', marks: { grades: { MP1: 'A' }, final: null } },
    ]]]);
    expect(screen.getByRole('status').textContent).toBe('Added from Genesis.');
  });

  it('asks before replacing a typed grade that differs', async () => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    signedIn(child(2029));
    planWith({ 10: ['geom-h'] }, { '10:geom-h': entry('e-g', 'Geometry Honors', { courseId: 'geom-h', department: 'math' }) });
    gradesWith({ grades: new Map([['e-g', { MP1: 72 }]]) });
    const saveMarks = vi.fn();
    Object.assign(childGrades.current, { saveMarks });
    const at = (x: number, y: number, text: string) => ({ page: 1, x, y, text });
    readPdf.mockResolvedValue([
      at(612, 47, 'REPORT CARD'), at(628, 66, 'School Year:'), at(680, 67, '2026-27'),
      at(76, 139, 'Course Name'), at(194, 139, 'Teacher'), at(256, 139, 'MP1'), at(35, 160, 'GEOMETRY H'), at(259, 160, 'B'),
    ]);
    render(<GradesPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Add the Grade Summary from Genesis' }));
    fireEvent.change(screen.getByLabelText('Choose the PDF'), { target: { files: [new File(['x'], 'parents.pdf')] } });
    const which = await screen.findByLabelText('Which grades to keep for Geometry H');
    expect(which.textContent).toBe('Keep yours: MP1 72Use the one from Genesis: MP1 B');
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    fireEvent.change(which, { target: { value: 'file' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 grade' }));
    expect(saveMarks.mock.calls).toEqual([[10, [{ key: 'geom-h', marks: { grades: { MP1: 'B' }, final: null } }]]]);
  });

  it('says the page is optional until there are grades', () => {
    signedIn(child(2029));
    gradesWith();
    const { unmount } = render(<GradesPage />);
    expect(screen.getByText('This page is optional.')).toBeTruthy();
    unmount();
    gradesWith({ grades: new Map([['e-c', { MP1: 90 }]]) });
    render(<GradesPage />);
    expect(screen.queryByText('This page is optional.')).toBeNull();
  });
});
