// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { readPdf } = vi.hoisted(() => ({ readPdf: vi.fn() }));
vi.mock('@/lib/genesis/read-pdf', () => ({ readPdf }));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));

import type { ChildPlanControls } from '@/lib/journey/child-plan-controls';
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
const choose = (label = 'Fill this in for me') =>
  fireEvent.change(screen.getByLabelText(label), { target: { files: [new File(['x'], 'parents.pdf')] } });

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

  it('refuses another school year, a report card and an unreadable file, and takes another', async () => {
    open(10);
    readPdf.mockResolvedValue(schedule(['GEOMETRY H'], date(schoolYearEnd(new Date()) - 1)));
    choose();
    expect((await screen.findByRole('alert')).textContent).toMatch(/^This schedule is from/);
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
    readPdf.mockResolvedValue([at(10, 10, 'REPORT CARD')]);
    choose('Choose another file');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('This is a report card. Choose the schedule PDF.'));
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
    expect(screen.getByLabelText('Fill in 9th grade for me')).toBeTruthy();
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
