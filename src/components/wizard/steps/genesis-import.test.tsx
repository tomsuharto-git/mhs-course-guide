// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { readPdf } = vi.hoisted(() => ({ readPdf: vi.fn() }));
vi.mock('@/lib/genesis/read-pdf', () => ({ readPdf }));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));

import type { ChildPlanControls } from '@/lib/journey/child-plan-controls';
import { classOfForGrade, schoolYearEnd, type Grade } from '@/lib/school-year';
import { PlannerWizard } from '../PlannerWizard';
import { gradebookPages } from '@/lib/genesis/sample-gradebook';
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
const SCHEDULE = 'Add the Grade Summary from Genesis';
const HISTORY = 'Add course history from Genesis';
const pick = (label: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files: [new File(['x'], 'parents.pdf')] } });
/** Opens a step's walkthrough and chooses a file at the end of it. */
const choose = (step = SCHEDULE) => {
  expect(screen.queryByLabelText('Choose the PDF')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: step }));
  expect(screen.getByText('Save to Files')).toBeTruthy();
  pick('Choose the PDF');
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
    expect(screen.getByRole('status').textContent).toBe('Added 2 courses for 10th grade.');
  });

  it('the walkthrough closes without changing anything', () => {
    open(10);
    fireEvent.click(screen.getByRole('button', { name: SCHEDULE }));
    fireEvent.click(screen.getByRole('button', { name: 'Enter it by hand' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.has(KEY)).toBe(false);
  });

  it('says which half of the year a semester course is in', async () => {
    readPdf.mockResolvedValue([
      at(47, 130, 'Per'), at(77, 130, 'Course'), at(307, 130, 'Sem'),
      at(53, 144, '1'), at(77, 144, 'ART I H'), at(312, 144, 'FY'),
      at(53, 158, '6'), at(77, 158, 'FILM MAKING'), at(312, 158, 'S2'),
    ]);
    open(10);
    choose();
    expect((await screen.findByText('Film Making')).closest('li')!.textContent).toBe('Film MakingSecond semester');
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 courses' }));
    expect(screen.getByRole('button', { name: 'Remove Film Making' }).closest('li')!.textContent).toContain('Second semester');
    // Choosing it again adds nothing, and still knows the half.
    choose('Add the Grade Summary again');
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(screen.getByRole('status').textContent).toBe('Nothing new to add.');
    expect(screen.getByRole('button', { name: 'Remove Film Making' }).closest('li')!.textContent).toContain('Second semester');
    expect(screen.getByRole('button', { name: /^Remove Art I/ }).closest('li')!.textContent).not.toMatch(/semester|Half/);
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
    pick('Choose another file');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/^We couldn't read this file/));
    readPdf.mockRejectedValue(new Error('locked'));
    pick('Choose another file');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/^We couldn't read this file/));
    expect(store.has(KEY)).toBe(false);
  });

  it("warns when it is another grade's schedule", async () => {
    readPdf.mockResolvedValue(schedule(['HEALTH 9', 'GEOMETRY H']));
    open(10);
    choose();
    expect((await screen.findByRole('alert')).textContent).toMatch(/9th grade file.*grade 10/);
  });

  it('a 9th grader: offered on the first step, and pathways then leave the courses alone', async () => {
    readPdf.mockResolvedValue(schedule(['ALGEBRA II H', 'FILM MAKING', 'PHYSICAL EDUCATION 9']));
    open(9);
    expect(screen.queryByText('What have you already taken?')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Add this year.s courses/ }));
    expect(screen.queryByRole('button', { name: HISTORY })).toBeNull();
    choose();
    fireEvent.click(await screen.findByRole('button', { name: 'Add 2 courses' }));
    expect(screen.getByText('What are you taking this year?')).toBeTruthy();
    expect(screen.queryByText('Grade 10')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^(Next: plan|Back to)/ }));
    expect(saved()[9]).toEqual(['alg-2-h', 'film-making', 'health-9', 'pe-year-9']);
    fireEvent.change(screen.getByLabelText('Go to step'), { target: { value: '1' } });
    expect(screen.getAllByText(/Algebra II Honors/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Show all paths' }));
    fireEvent.click(screen.getByText('Algebra B Accel. or Algebra B'));
    fireEvent.click(screen.getByText('Academic'));
    expect(saved()[9]).toContain('alg-2-h');
    expect(saved()[9]).not.toContain('geom');
  });

  it('a 9th grader who cancels and skips gets the ordinary planner', async () => {
    readPdf.mockResolvedValue(schedule(['ALGEBRA II H']));
    open(9);
    fireEvent.click(screen.getByRole('button', { name: /Add this year.s courses/ }));
    choose();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(store.has(KEY)).toBe(false);
    expect(screen.getByRole('button', { name: /Add this year.s courses/ })).toBeTruthy();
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

/** A made-up course history, laid out like the printed Genesis page. */
function historyPage(rows: [grade: number, name: string, final: string, earned?: string][]) {
  return rows.flatMap(([grade, name, final, earned = '5.00'], i) => {
    const y = 100 + i * 83;
    return [
      at(31, y, `Grade ${String(grade).padStart(2, '0')}`), at(35, y + 14, '2025-26'),
      at(123, y - 1, 'Montclair High School'), at(127, y + 13, name), at(459, y + 7, final),
      at(525, y - 14, 'Attempted'), at(537, y - 2, '5.00'), at(532, y + 13, 'Earned'), at(538, y + 25, earned),
    ];
  });
}

describe('course history import', () => {
  it('fills in every finished year from one file, a repeated course included', async () => {
    readPdf.mockResolvedValue(historyPage([
      [9, 'GEOMETRY H', '94'], [9, 'CHOIR', '99'], [9, 'PHYSICAL EDUCATION/HEALTH 9', '98'],
      [10, 'ALGEBRA II H', '91'], [10, 'CHESS', '90'], [10, 'BIOLOGY H', '50', '0.00'], [8, 'SCIENCE 8', '95'],
    ]));
    open(11);
    choose(HISTORY);
    expect(await screen.findByRole('heading', { name: 'From the course history' })).toBeTruthy();
    expect(screen.getByText('No credit earned. Left out.')).toBeTruthy();
    expect(screen.queryByText(/Science 8|94/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Add \d courses$/ }));
    expect(saved()[9]).toContain('geom-h');
    expect(saved()[10]).toEqual(['alg-2-h']);
    expect(saved()[11]).toEqual([]);
    expect(screen.getByRole('status').textContent).toMatch(/for 9th and 10th grade\.$/);
  });

  it('says so when there are no high school years yet', async () => {
    readPdf.mockResolvedValue(historyPage([[8, 'SCIENCE 8', '95', '0.00']]));
    open(10);
    choose(HISTORY);
    expect((await screen.findByRole('alert')).textContent).toBe('This course history has no high school courses yet.');
  });

  it('takes only its own file, and names the one it got', async () => {
    readPdf.mockResolvedValue(schedule(['GEOMETRY H']));
    open(10);
    choose(HISTORY);
    expect((await screen.findByRole('alert')).textContent).toBe('This is the schedule. This step needs the course history.');
  });

  it('names the page it needs when it gets the wrong one', async () => {
    readPdf.mockResolvedValue(historyPage([[9, 'GEOMETRY H', '94']]));
    open(10);
    choose();
    expect((await screen.findByRole('alert')).textContent).toBe('This is the course history. This step needs the Grade Summary, from Gradebook.');
  });
});

describe('grades on a child’s plan', () => {
  function openChild(marks: ChildPlanControls['marks'] = () => null) {
    const saveMarks = vi.fn();
    const addCourse = vi.fn();
    render(
      <AlreadyTaken
        plan={{ 9: [], 10: [], 11: [], 12: [] }}
        years={[9, 10]}
        finished={(g) => g === 9}
        locked={() => false}
        addCourse={addCourse}
        removeCourse={vi.fn()}
        next={{ label: 'Continue' }}
        onDone={vi.fn()}
        child={{ name: 'Sam', addCustomCourse: vi.fn(() => true), setSemester: vi.fn(), saveMarks, marks } as unknown as ChildPlanControls}
      />,
    );
    return { saveMarks, addCourse };
  }

  it('course history leaves the final grades out unless asked', async () => {
    readPdf.mockResolvedValue(historyPage([[9, 'GEOMETRY H', '94']]));
    const { saveMarks } = openChild();
    choose(HISTORY);
    await screen.findByRole('button', { name: 'Add 1 course' });
    expect(screen.queryByText('Final 94')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /Keep the final grades too/ }));
    expect(screen.getByText('Final 94')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 course and 1 grade' }));
    expect(saveMarks.mock.calls).toEqual([[9, [{ key: 'geom-h', marks: { grades: {}, final: 94 } }]]]);
    expect(screen.getByRole('status').textContent).toBe('Added 1 course and grades for 9th grade.');
  });

  it('the Grade Summary keeps grades only when asked, and newer numbers replace older ones', async () => {
    readPdf.mockResolvedValue(gradebookPages([['FY', 'GEOMETRY H', { MP1: '97.70 (A)', MP2: '88.00 (B)' }], ['Q2', 'HEALTH 10', { MP2: '96.70 (A)' }]]));
    const { saveMarks } = openChild((_, id) => (id === 'geom-h' ? { grades: { MP1: 'A', MP2: 85 }, final: null } : null));
    choose();
    await screen.findByRole('button', { name: 'Add 1 course' });
    expect(screen.getByText(/Check that these are Sam.s courses/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /Keep the grades too/ }));
    expect(screen.getByText('MP1 97.7, MP2 88')).toBeTruthy();
    expect(screen.getByText('Replaces MP2 85')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 course and 3 grades' }));
    expect(saveMarks.mock.calls[0][1]).toEqual([
      { key: 'geom-h', marks: { grades: { MP1: 97.7, MP2: 88 }, final: null } },
      { key: 'drivers-ed-10', marks: { grades: { MP2: 96.7 }, final: null } },
    ]);
  });

  it('a report card adds this year’s grades, gym included', async () => {
    readPdf.mockResolvedValue(card([['GEOMETRY H', { MP1: 'A', MP2: 'B' }], ['PHYSICAL EDUCATION 10', { MP1: 'A' }]]));
    const { saveMarks, addCourse } = openChild();
    choose();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Keep the grades too/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 course and 3 grades' }));
    expect(addCourse.mock.calls).toEqual([[10, 'geom-h'], [10, 'drivers-ed-10'], [10, 'pe-year-10']]);
    expect(saveMarks.mock.calls[0][1]).toHaveLength(2);
  });
});

describe('the Grade Summary', () => {
  it('signed out: adds the courses, second semester included, and shows no grades', async () => {
    readPdf.mockResolvedValue(gradebookPages([['FY', 'GEOMETRY H', { MP1: '97.70 (A)' }], ['S2', 'FILM MAKING', {}], ['Q2', 'HEALTH 10', { MP2: '96.70 (A)' }]]));
    open(10);
    choose();
    expect((await screen.findByText('Film Making')).closest('li')!.textContent).toBe('Film MakingSecond semester');
    expect(screen.queryByText(/97/)).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /Keep/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 courses' }));
    expect(saved()[10]).toEqual(['geom-h', 'film-making']);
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
        next={{ label: 'Continue' }}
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
