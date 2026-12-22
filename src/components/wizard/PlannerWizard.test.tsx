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
    const financeRow = screen
      .getAllByText('Finance')
      .find((el) => el.nextElementSibling?.getAttribute('title') === 'Remove')!;
    fireEvent.click(financeRow.nextElementSibling!);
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
    expect(screen.getByText('Review Your Plan')).toBeTruthy();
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
    fireEvent.click(screen.getAllByRole('button', { name: '+ Add Course' })[0]);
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
  it('an empty device starts at step 1', () => {
    render(<PlannerWizard />);
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
  });

  it('a saved plan opens on Review; its English step can go on without picking again', () => {
    storage.setItem(KEY, JSON.stringify({ 9: ['world-lit-h'], 10: ['eng-10'], 11: [], 12: [] }));
    const setItem = vi.spyOn(storage, 'setItem');
    render(<PlannerWizard />);
    expect(screen.getByText('Review Your Plan')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit English' }));
    expect(screen.getByText('Already in your plan')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Next: Math' }) as HTMLButtonElement).disabled).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('Start Over asks before it erases', () => {
    storage.setItem(KEY, JSON.stringify(storedPlan));
    render(<PlannerWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Start Over' }));
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual(storedPlan);
    fireEvent.click(screen.getByRole('button', { name: 'Erase plan' }));
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual({ 9: [], 10: [], 11: [], 12: [] });
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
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
    expect(screen.getByText('Review Your Plan')).toBeTruthy();
    expect(screen.queryByText(/Planning for/)).toBeNull();
    expect(createClient).not.toHaveBeenCalled();
  });
});
