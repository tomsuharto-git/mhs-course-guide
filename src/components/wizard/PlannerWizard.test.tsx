// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ createClient }));

import { PlannerWizard } from './PlannerWizard';

/*
 * The hard rule: opening, viewing or discarding a shared link writes nothing to
 * localStorage. Only an explicit Save does. These tests mount the real planner
 * (usePlan + useSharedPlan + wizard) and count every setItem call.
 */

const KEY = 'mhs-journey-plan';
const BANNER = /You're viewing a shared plan/;
const storedPlan = { 9: ['geom-h'], 10: [], 11: [], 12: [] };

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

const LINKS = {
  's=': '#s=eng-10-h|||',
  'p=': '#p=1001H|||',
  'plan=': '#plan=' + btoa(JSON.stringify({ 9: ['eng-10-h'], 10: [], 11: [], 12: [] })),
};

let storage: Storage;
afterEach(cleanup);
beforeEach(() => {
  storage = memoryStorage();
  vi.stubGlobal('localStorage', storage);
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  history.replaceState(null, '', '/planner');
});

const openLink = (hash: string) =>
  act(() => {
    location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });

describe('PlannerWizard share links write nothing until Save', () => {
  for (const [format, hash] of Object.entries(LINKS)) {
    for (const seeded of [false, true]) {
      it(`${format} link, ${seeded ? 'with' : 'without'} a stored plan: open + Discard`, () => {
        if (seeded) storage.setItem(KEY, JSON.stringify(storedPlan));
        const before = storage.getItem(KEY);
        const setItem = vi.spyOn(storage, 'setItem');
        const removeItem = vi.spyOn(storage, 'removeItem');
        const clear = vi.spyOn(storage, 'clear');
        location.hash = hash;

        render(<PlannerWizard />);
        expect(screen.getByText(BANNER)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
        expect(screen.queryByText(BANNER)).toBeNull();

        expect(setItem).not.toHaveBeenCalled();
        expect(removeItem).not.toHaveBeenCalled();
        expect(clear).not.toHaveBeenCalled();
        expect(storage.getItem(KEY)).toBe(before);
      });
    }
  }

  it('mounting with no link writes nothing either', () => {
    storage.setItem(KEY, JSON.stringify(storedPlan));
    const setItem = vi.spyOn(storage, 'setItem');
    render(<PlannerWizard />);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('Discard does not re-run step auto-fill (Electives would re-add Finance)', () => {
    storage.setItem(KEY, JSON.stringify(storedPlan));
    render(<PlannerWizard />);
    // Go to Electives (step 7) with the phone's step menu; this auto-adds Finance once
    fireEvent.change(screen.getByLabelText('Go to step'), { target: { value: '6' } });
    expect(JSON.stringify(JSON.parse(storage.getItem(KEY)!))).toContain('finance');

    // The visitor removes Finance
    fireEvent.click(screen.getAllByRole('button', { name: /^Remove Finance from grade/ })[0]);
    const afterRemove = storage.getItem(KEY);
    expect(afterRemove).not.toContain('finance');

    const setItem = vi.spyOn(storage, 'setItem');
    openLink(LINKS['s=']);
    expect(screen.getByText(BANNER)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(setItem).not.toHaveBeenCalled();
    expect(storage.getItem(KEY)).toBe(afterRemove);
  });

  it('Save writes the shared plan once and shows it on Review', () => {
    const setItem = vi.spyOn(storage, 'setItem');
    location.hash = LINKS['s='];
    render(<PlannerWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Save to this device' }));
    expect(screen.queryByText(BANNER)).toBeNull();
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.getItem(KEY)!)[9]).toEqual(['eng-10-h']);
    expect(screen.getByText('Review your plan')).toBeTruthy();
  });

  it('asks before replacing a plan another tab saved after this one opened', () => {
    render(<PlannerWizard />); // empty device at mount
    storage.setItem(KEY, JSON.stringify(storedPlan)); // another tab saves
    openLink(LINKS['s=']);
    fireEvent.click(screen.getByRole('button', { name: 'Save to this device' }));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual(storedPlan);
  });

  it('releases the Add Course scroll lock while a shared plan is open, without closing the picker', () => {
    storage.setItem(KEY, JSON.stringify(storedPlan));
    render(<PlannerWizard />);
    // A saved plan opens on Review
    fireEvent.click(screen.getByRole('button', { name: 'Add a course, grade 9' }));
    expect(document.body.style.overflow).toBe('hidden');

    openLink(LINKS['s=']);
    expect(screen.getByText(BANNER)).toBeTruthy();
    expect(document.body.style.overflow).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(document.body.style.overflow).toBe('hidden'); // picker still open, lock back
  });

  it('survives a stored plan with a malformed grade, without rewriting it', () => {
    const bad = '{"9":[],"10":"geom-h","11":[42,"eng-10-h"],"12":null}';
    storage.setItem(KEY, bad);
    const setItem = vi.spyOn(storage, 'setItem');
    location.hash = LINKS['s='];
    render(<PlannerWizard />);
    expect(screen.getByText(BANNER)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(setItem).not.toHaveBeenCalled();
    expect(storage.getItem(KEY)).toBe(bad);
  });

  it('keeps the shared view open with an error when storage refuses the save', () => {
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    location.hash = LINKS['s='];
    render(<PlannerWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Save to this device' }));
    expect(screen.getByText(BANNER)).toBeTruthy();
    expect(
      screen.getByText("Couldn't save on this device. Your browser may be blocking storage."),
    ).toBeTruthy();
  });
});

describe('coming back to the planner', () => {
  it('an empty device asks the grade once; Skip starts at step 1 and stays skipped', () => {
    render(<PlannerWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
    cleanup();
    render(<PlannerWizard />);
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
  });

  it('a saved plan opens on Review; its English step can go on without picking again', () => {
    storage.setItem(KEY, JSON.stringify({ 9: ['world-lit-h'], 10: ['eng-10'], 11: [], 12: [] }));
    const setItem = vi.spyOn(storage, 'setItem');
    render(<PlannerWizard />);
    expect(screen.getByText('Review your plan')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit English' }));
    expect(screen.getByText('Already in your plan')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Next: Math' }) as HTMLButtonElement).disabled).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('Start Over asks before it erases', () => {
    storage.setItem(KEY, JSON.stringify(storedPlan));
    render(<PlannerWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit English' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start Over' }));
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual(storedPlan);
    fireEvent.click(screen.getByRole('button', { name: 'Erase plan' }));
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual({ 9: [], 10: [], 11: [], 12: [] });
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
  });
});

describe('a 10th to 12th grader', () => {
  const saved = () => JSON.parse(storage.getItem(KEY)!);
  const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const step = (i: number) => change('Go to step', String(i));
  const start = (grade: number) => {
    render(<PlannerWizard />);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${grade}Class of`) }));
  };
  const enterMath = () => {
    start(10);
    change('Grade 9 Mathematics', 'geom-h');
    change('Grade 10 Mathematics', 'alg-2-h');
    fireEvent.click(screen.getByRole('button', { name: /^(Next: plan|Back to)/ }));
  };

  it('a 9th grader goes straight to step 1', () => {
    start(9);
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
  });

  it('enters what was taken, health and gym included, and math follows on from it', () => {
    enterMath();
    expect(saved()).toEqual({
      9: ['geom-h', 'health-9', 'pe-year-9'], 10: ['alg-2-h', 'drivers-ed-10', 'pe-year-10'], 11: [], 12: [],
    });
    step(1);
    expect(screen.queryByText('What was your middle school math level?')).toBeNull();
    fireEvent.click(screen.getByText('Honors'));
    expect(saved()[9]).toContain('geom-h');
    expect(saved()[10]).toContain('alg-2-h');
    expect([saved()[11], saved()[12]]).toEqual([['precalc-h'], ['calc-h']]);
    const note = within(screen.getByRole('complementary', { name: 'Still possible' }));
    expect(note.getByText(/Still possible by 12th grade/).parentElement!.textContent).toMatch(/AP Calculus \(AB\)/);
  });

  it('says where the button goes, what each subject needs, and ticks only subjects planned ahead', () => {
    start(10);
    change('Grade 9 Mathematics', 'geom-h');
    change('Grade 10 Mathematics', 'alg-2-h');
    expect(screen.getByText(/one subject at a time, starting with English/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next: plan 11th and 12th grade' }));
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
    step(1);
    expect(screen.getByText('Choose Math for 11th and 12th grade.')).toBeTruthy();
    // Each path lists only the years left to choose.
    expect(screen.getByText('Honors').closest('button')!.textContent).toMatch(/^Honors11thPrecalculus/);
    const mathOption = () => screen.getByRole('option', { name: /^2\. Math/ }).textContent;
    expect(mathOption()).toBe('2. Math');
    expect(screen.getByRole('button', { name: 'Skip to Science' })).toBeTruthy();
    fireEvent.click(screen.getByText('Honors'));
    expect(mathOption()).toBe('2. Math ✓');
    expect(screen.getByRole('button', { name: 'Next: Science' })).toBeTruthy();
  });

  it('Skip leaves finished years empty through every step, and says so', () => {
    start(11);
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(screen.getByText(/Grade 9 and 10 are finished but empty/)).toBeTruthy();
    fireEvent.click(screen.getByText('Honors → AP'));
    for (const i of [5, 6]) step(i);
    expect(saved()[9]).toEqual([]);
    expect(saved()[10]).toEqual([]);
    expect(saved()[11].length).toBeGreaterThan(0);
  });

  it("this year's blank subject: a second pathway replaces the first one's suggestion", () => {
    start(10);
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    step(1);
    fireEvent.click(screen.getByText('Algebra B Accel. or Algebra B'));
    fireEvent.click(screen.getByText('Honors'));
    expect(saved()[10]).toEqual(['alg-2-h']);
    fireEvent.click(screen.getByText('Academic'));
    expect(saved()[10]).toEqual(['alg-2']);
  });

  it('courses no pathway follows: each year can be picked from what can come next', () => {
    start(11);
    change('Grade 9 Mathematics', 'alg-2-h');
    change('Grade 10 Mathematics', 'ap-precalc');
    change('Grade 11 Mathematics', 'ap-stats');
    fireEvent.click(screen.getByRole('button', { name: /^(Next: plan|Back to)/ }));
    step(1);
    expect(screen.getByText('Pick a course for each year.')).toBeTruthy();
    const list = screen.getByLabelText(/^Grade 12/) as HTMLSelectElement;
    const options = [...list.options].map((o) => o.value);
    expect(options).toContain('ap-calc-ab');
    expect(options).not.toContain('ap-calc-bc');
    fireEvent.change(list, { target: { value: 'ap-calc-ab' } });
    expect(saved()[12]).toEqual(['ap-calc-ab']);
  });

  it('backing out of Change grade keeps the grade', () => {
    storage.setItem(KEY, JSON.stringify(storedPlan));
    storage.setItem('mhs-class-of', String(new Date().getFullYear() + 2));
    const before = storage.getItem('mhs-class-of');
    render(<PlannerWizard />);
    fireEvent.click(screen.getByRole('button', { name: /^(Change|Set) grade$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(storage.getItem('mhs-class-of')).toBe(before);
    expect(screen.getByText('Review your plan')).toBeTruthy();
  });

  it('the elective list leaves out gym, which has its own box', () => {
    start(10);
    fireEvent.click(screen.getAllByRole('button', { name: 'Add an elective' })[0]);
    fireEvent.change(screen.getByPlaceholderText('Search courses...'), { target: { value: 'basketball' } });
    expect(screen.getByText('No courses match your search')).toBeTruthy();
  });

  it('a gym activity already in the year stays, and health is added next to it', () => {
    storage.setItem(KEY, JSON.stringify({ ...storedPlan, 9: ['geom-h', 'pe-yoga'] }));
    render(<PlannerWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Set grade' }));
    fireEvent.click(screen.getByRole('button', { name: /^10Class of/ }));
    fireEvent.click(screen.getByRole('button', { name: /^(Next: plan|Back to)/ }));
    expect(saved()[9]).toEqual(['geom-h', 'pe-yoga', 'health-9']);
  });

  it("this year's suggestion becomes settled once the main button is pressed", () => {
    start(10);
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    step(1);
    fireEvent.click(screen.getByText('Algebra B Accel. or Algebra B'));
    fireEvent.click(screen.getByText('Honors'));
    step(7);
    fireEvent.click(screen.getByRole('button', { name: 'Edit what you took' }));
    fireEvent.click(screen.getByRole('button', { name: /^(Next: plan|Back to)/ }));
    step(1);
    fireEvent.click(screen.getByRole('button', { name: 'Show all paths' }));
    fireEvent.click(screen.getByText('Algebra B Accel. or Algebra B'));
    fireEvent.click(screen.getByText('Academic'));
    expect(saved()[10]).toContain('alg-2-h');
    expect(saved()[10]).not.toContain('alg-2');
  });

  it('with two courses in a subject, a change stays in its own list', () => {
    start(10);
    change('Grade 9 Mathematics', 'geom-h');
    fireEvent.click(screen.getByRole('button', { name: 'Add another grade 9 Mathematics course' }));
    change('Grade 9 Mathematics, course 2', 'alg-2-h');
    change('Grade 9 Mathematics', 'geom');
    expect((screen.getByLabelText('Grade 9 Mathematics') as HTMLSelectElement).value).toBe('geom');
    expect(saved()[9].sort()).toEqual(['alg-2-h', 'geom']);
  });

  it('a course planned for later moves when it was really taken now', () => {
    storage.setItem(KEY, JSON.stringify({ 9: ['geom-h'], 10: [], 11: ['alg-2-h'], 12: [] }));
    render(<PlannerWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Set grade' }));
    fireEvent.click(screen.getByRole('button', { name: /^10Class of/ }));
    change('Grade 10 Mathematics', 'alg-2-h');
    expect([saved()[10], saved()[11]]).toEqual([['alg-2-h'], []]);
  });

  it('changing 12th grade keeps the Still possible note', () => {
    enterMath();
    step(1);
    fireEvent.click(screen.getByText('Honors'));
    fireEvent.click(screen.getByText('AP Statistics'));
    expect(saved()[12]).toEqual(['ap-stats']);
    expect(screen.getByRole('complementary', { name: 'Still possible' })).toBeTruthy();
  });

  it('a share link shows first, not the grade question', () => {
    location.hash = LINKS['s='];
    render(<PlannerWizard />);
    expect(screen.getByText(BANNER)).toBeTruthy();
    expect(screen.getByText('What grade are you in?').closest('[hidden]')).toBeTruthy();
  });

  it('a saved plan is not interrupted; the grade is set from Review', () => {
    storage.setItem(KEY, JSON.stringify(storedPlan));
    render(<PlannerWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Set grade' }));
    fireEvent.click(screen.getByRole('button', { name: /^10Class of/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(saved()).toEqual(storedPlan);
    expect(screen.getByText('Review your plan')).toBeTruthy();
    expect(screen.getByText('Finished')).toBeTruthy();
  });

  it('the grade works for the visit when storage is blocked', () => {
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    start(10);
    expect(screen.getByText('What have you already taken?')).toBeTruthy();
  });
});

describe('Add to plan from a course page', () => {
  it('asks for the year, adds once, and drops ?add= on close', () => {
    history.replaceState(null, '', '/planner?add=ap-chem');
    const setItem = vi.spyOn(storage, 'setItem');
    render(<PlannerWizard />);
    const box = within(screen.getByRole('region', { name: 'Add a course' }));
    expect(box.getByText(/B or better in Honors Chemistry/)).toBeTruthy();
    expect(setItem).not.toHaveBeenCalled();
    expect(box.queryByRole('button', { name: 'Grade 9' })).toBeNull();
    fireEvent.click(box.getByRole('button', { name: 'Grade 12' }));
    expect(JSON.parse(storage.getItem(KEY)!)[12]).toEqual(['ap-chem']);
    expect(box.getByRole('status').textContent).toBe('AP Chemistry was added to grade 12.');
    fireEvent.click(box.getByRole('button', { name: 'Close' }));
    expect(location.search).toBe('');
  });

  it('ignores a course that is not in the catalog', () => {
    history.replaceState(null, '', '/planner?add=nope');
    render(<PlannerWizard />);
    expect(screen.queryByRole('region', { name: 'Add a course' })).toBeNull();
  });
});

describe('PlannerWizard with accounts off', () => {
  it('signed-out render makes no Supabase call', () => {
    expect(process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED).not.toBe('true');
    storage.setItem(KEY, JSON.stringify(storedPlan));
    render(<PlannerWizard />);
    expect(screen.getByText('Review your plan')).toBeTruthy();
    expect(screen.queryByText(/Planning for/)).toBeNull();
    expect(createClient).not.toHaveBeenCalled();
  });
});
