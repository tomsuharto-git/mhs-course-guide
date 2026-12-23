// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { readPdf } = vi.hoisted(() => ({ readPdf: vi.fn() }));
vi.mock('@/lib/genesis/read-pdf', () => ({ readPdf }));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));

import type { ChildPlanControls } from '@/lib/journey/child-plan-controls';
import type { Marks } from '@/lib/genesis/report-card';
import { classOfForGrade, schoolYearEnd, type Grade } from '@/lib/school-year';
import { PlannerWizard } from '../PlannerWizard';
import { AlreadyTaken } from './AlreadyTaken';

const KEY = 'mhs-journey-plan';
const store = new Map<string, string>();
const saved = () => JSON.parse(store.get(KEY) ?? '{}');

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  history.replaceState(null, '', '/planner');
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const date = (yearEnd = schoolYearEnd(new Date())) => `1/15/${yearEnd}`;
const at = (x: number, y: number, text: string) => ({ page: 1, x, y, text });
function schedule(names: string[], printed = date()) {
  return [
    at(283, 56, printed),
    at(47, 130, 'Per'), at(77, 130, 'Course'), at(307, 130, 'Sem'),
    ...names.flatMap((n, i) => [at(53, 144 + i * 14, '1'), at(77, 144 + i * 14, n), at(312, 144 + i * 14, 'S1')]),
  ];
}

function open(grade: Grade, plan = {}) {
  store.set('mhs-class-of', String(classOfForGrade(grade, new Date())));
  if (Object.keys(plan).length > 0) store.set(KEY, JSON.stringify({ 9: [], 10: [], 11: [], 12: [], ...plan }));
  render(<PlannerWizard />);
}
const choose = (label = 'Fill this in for me') => {
  // The offer explains how to get the file before it asks for one.
  const offer = screen.queryByRole('button', { name: label });
  if (offer) {
    expect(screen.queryByLabelText('Choose the PDF')).toBeNull();
    fireEvent.click(offer);
    expect(screen.getByText('Save to Files')).toBeTruthy();
  }
  fireEvent.change(screen.getByLabelText(offer ? 'Choose the PDF' : label), { target: { files: [new File(['x'], 'parents.pdf')] } });
};

describe('schedule import, signed out', () => {
  it('a 10th grader: nothing is saved until the button, then it lands in this year', async () => {
    readPdf.mockResolvedValue(schedule(['GEOMETRY H', 'US HISTORY I', 'POETRY WORKSHOP', 'HEALTH 10', 'LUNCH 10']));
    open(10);
    choose();
    fireEvent.change(await screen.findByLabelText('Version of U.S. History I'), { target: { value: 'us-hist-1-r' } });
    expect(screen.getByText('Not in our list. Left out.')).toBeTruthy();
    expect(screen.queryByText(/lunch/i)).toBeNull();
    expect(store.has(KEY)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 courses' }));
    expect(saved()[10]).toEqual(['geom-h', 'us-hist-1-r']);
    expect(saved()[9]).toEqual([]);
    expect(screen.getByRole('status').textContent).toContain('Added 2 courses to grade 10, below.');
  });

  it('the walkthrough closes without changing anything', () => {
    open(10);
    fireEvent.click(screen.getByRole('button', { name: 'Fill this in for me' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enter it by hand' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.has(KEY)).toBe(false);
  });

  it('Cancel changes nothing', async () => {
    readPdf.mockResolvedValue(schedule(['GEOMETRY H']));
    open(10);
    choose();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(store.has(KEY)).toBe(false);
    expect(screen.getByText('What have you already taken?')).toBeTruthy();
  });

  it('skips a course already there, moves one planned for later, and removes nothing', async () => {
    readPdf.mockResolvedValue(schedule(['GEOMETRY H', 'ALGEBRA II H', 'BIOLOGY H']));
    open(10, { 9: ['geom-h'], 10: ['drawing'], 11: ['alg-2-h'] });
    fireEvent.click(screen.getByRole('button', { name: 'Edit what you took' }));
    choose();
    expect(await screen.findByText('Already in grade 9')).toBeTruthy();
    expect(screen.getByText('Moves from grade 11')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 courses' }));
    expect(saved()).toEqual({ 9: ['geom-h'], 10: ['drawing', 'alg-2-h', 'bio-h'], 11: [], 12: [] });
  });

  it('refuses another school year, an unreadable file and a locked one, and takes another', async () => {
    open(10);
    readPdf.mockResolvedValue(schedule(['GEOMETRY H'], date(schoolYearEnd(new Date()) - 1)));
    choose();
    expect((await screen.findByRole('alert')).textContent).toMatch(/^This schedule is from/);
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
    readPdf.mockResolvedValue([at(10, 10, 'A recipe')]);
    choose('Choose another file');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/^We couldn't read this file/));
    readPdf.mockRejectedValue(new Error('locked'));
    choose('Choose another file');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/^We couldn't read this file/));
    expect(store.has(KEY)).toBe(false);
  });

  it("warns when it is another grade's schedule", async () => {
    readPdf.mockResolvedValue(schedule(['HEALTH 9', 'GEOMETRY H']));
    open(10);
    choose();
    expect((await screen.findByRole('alert')).textContent).toMatch(/9th grade schedule.*grade 10/);
  });

  it('a 9th grader: offered on the first step, and pathways then leave the courses alone', async () => {
    readPdf.mockResolvedValue(schedule(['ALGEBRA II H', 'FILM MAKING', 'PHYSICAL EDUCATION 9']));
    open(9);
    expect(screen.queryByText('What have you already taken?')).toBeNull();
    choose('Fill in 9th grade for me');
    fireEvent.click(await screen.findByRole('button', { name: 'Add 2 courses' }));
    expect(screen.getByText('What are you taking this year?')).toBeTruthy();
    expect(screen.queryByText('Grade 10')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(saved()[9]).toEqual(['alg-2-h', 'film-making', 'health-9', 'pe-year-9']);
    fireEvent.change(screen.getByLabelText('Go to step'), { target: { value: '1' } });
    expect(screen.getAllByText(/Algebra II Honors/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Show all pathways' }));
    fireEvent.click(screen.getByText('Algebra B Accel. or Algebra B'));
    fireEvent.click(screen.getByText(/^Geometry, Algebra II/));
    expect(saved()[9]).toContain('alg-2-h');
    expect(saved()[9]).not.toContain('geom');
  });

  it('a 9th grader who cancels and skips gets the ordinary planner', async () => {
    readPdf.mockResolvedValue(schedule(['ALGEBRA II H']));
    open(9);
    choose('Fill in 9th grade for me');
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(store.has(KEY)).toBe(false);
    expect(screen.getByRole('button', { name: 'Fill in 9th grade for me' })).toBeTruthy();
  });
});

/** A made-up report card, laid out like the MHS one. */
function card(rows: [string, Partial<Record<'MP1' | 'MP2' | 'MP3' | 'MP4' | 'Final', string>>][], { yearEnd = schoolYearEnd(new Date()), grade = 10, period = 'MP2' } = {}) {
  const x = { MP1: 259, MP2: 289, MP3: 350, MP4: 381, Final: 441 };
  return [
    at(612, 47, 'REPORT CARD'),
    at(628, 66, 'School Year:'), at(680, 67, `${yearEnd - 1}-${String(yearEnd).slice(2)}`),
    at(614, 77, 'Marking Period:'), at(680, 78, period),
    at(464, 115, 'Grade:'), at(495, 115, String(grade)),
    at(76, 139, 'Course Name'), at(194, 139, 'Teacher'),
    at(256, 139, 'MP1'), at(286, 139, 'MP2'), at(347, 139, 'MP3'), at(378, 139, 'MP4'), at(438, 134, 'Final'), at(437, 143, 'Grade'),
    ...rows.flatMap(([name, marks], i) => [
      at(35, 160 + i * 24, name),
      ...Object.entries(marks).map(([k, v]) => at(x[k as keyof typeof x], 160 + i * 24, v)),
    ]),
  ];
}

describe('report card import, signed out', () => {
  it('adds the courses and leaves the grades out', async () => {
    readPdf.mockResolvedValue(card([['GEOMETRY H', { MP1: 'A', MP2: 'B' }], ['BIOLOGY H', { MP1: 'A' }]]));
    open(10);
    choose();
    const add = await screen.findByRole('button', { name: 'Add 2 courses' });
    expect(screen.queryByText(/MP1/)).toBeNull();
    fireEvent.click(add);
    expect(saved()[10]).toEqual(['geom-h', 'bio-h']);
  });

  it("puts an earlier year's card in that year, then offers another", async () => {
    readPdf.mockResolvedValue(card([['ALGEBRA I H', { MP4: 'A' }]], { yearEnd: schoolYearEnd(new Date()) - 1, grade: 9, period: 'MP4' }));
    open(10);
    choose();
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 course' }));
    expect(saved()[9]).toHaveLength(1);
    expect(saved()[10]).toEqual([]);
    expect(screen.getByRole('status').textContent).toContain('to grade 9');
    expect(screen.getByRole('button', { name: 'Add another' })).toBeTruthy();
  });

  it('refuses a card from before high school', async () => {
    readPdf.mockResolvedValue(card([['MATH 8', { MP4: 'A' }]], { yearEnd: schoolYearEnd(new Date()) - 2, grade: 8 }));
    open(10);
    choose();
    expect((await screen.findByRole('alert')).textContent).toMatch(/before high school/);
  });
});

describe('report card import on a child’s plan', () => {
  function openChild(plan: Record<number, string[]>, existing: Record<string, Marks>) {
    const saveMarks = vi.fn();
    const addCourse = vi.fn();
    render(
      <AlreadyTaken
        plan={{ 9: [], 10: [], 11: [], 12: [], ...plan }}
        years={[9, 10]}
        finished={(g) => g === 9}
        locked={() => false}
        addCourse={addCourse}
        removeCourse={vi.fn()}
        onDone={vi.fn()}
        child={{ addCustomCourse: vi.fn(() => true), setSemester: vi.fn(), saveMarks, marks: (_g: number, key: string) => existing[key] ?? null } as unknown as ChildPlanControls}
      />,
    );
    choose();
    return { saveMarks, addCourse };
  }

  it('adds courses and grades, gym included', async () => {
    readPdf.mockResolvedValue(card([['GEOMETRY H', { MP1: 'A', MP2: 'B' }], ['PHYSICAL EDUCATION 10', { MP1: 'A' }]]));
    const { saveMarks, addCourse } = openChild({}, {});
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 course and 3 grades' }));
    expect(addCourse.mock.calls).toEqual([[10, 'geom-h'], [10, 'drivers-ed-10'], [10, 'pe-year-10']]);
    expect(saveMarks.mock.calls).toEqual([
      [10, [
        { key: 'geom-h', marks: { grades: { MP1: 'A', MP2: 'B' }, final: null } },
        { key: 'pe-year-10', marks: { grades: { MP1: 'A' }, final: null } },
      ]],
    ]);
  });

  it('keeps a typed grade that agrees, and asks about one that does not', async () => {
    readPdf.mockResolvedValue(card([['GEOMETRY H', { MP1: 'A', MP2: 'B' }]]));
    const { saveMarks, addCourse } = openChild({ 10: ['geom-h'] }, { 'geom-h': { grades: { MP1: 97, MP2: 72 }, final: null } });
    const which = await screen.findByLabelText('Which grades to keep for Geometry H');
    expect(which.textContent).toBe('Keep yours: MP2 72Use the report card: MP2 B');
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    fireEvent.change(which, { target: { value: 'card' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 grade' }));
    expect(addCourse).not.toHaveBeenCalled();
    expect(saveMarks.mock.calls).toEqual([[10, [{ key: 'geom-h', marks: { grades: { MP2: 'B' }, final: null } }]]]);
  });
});

describe('schedule import on a child’s plan', () => {
  it('adds a course we do not list once its credits are entered', async () => {
    readPdf.mockResolvedValue(schedule(['POETRY WORKSHOP H', 'CHESS']));
    const addCustomCourse = vi.fn(() => true);
    render(
      <AlreadyTaken
        plan={{ 9: [], 10: [], 11: [], 12: [] }}
        years={[9, 10]}
        finished={(g) => g === 9}
        locked={() => false}
        addCourse={vi.fn()}
        removeCourse={vi.fn()}
        onDone={vi.fn()}
        child={{ addCustomCourse } as unknown as ChildPlanControls}
      />,
    );
    choose();
    const credits = await screen.findByLabelText('Credits for Poetry Workshop H');
    fireEvent.change(credits, { target: { value: 'two' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 course' }));
    expect(screen.getByRole('alert').textContent).toMatch(/^Credits must be/);
    expect(addCustomCourse).not.toHaveBeenCalled();
    fireEvent.change(credits, { target: { value: '2.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 course' }));
    expect(addCustomCourse.mock.calls).toEqual([[10, { name: 'Poetry Workshop H', credits: 2.5, level: 'honors', term: 's1' }]]);
  });
});
