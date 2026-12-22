// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import type { ChildPlanControls } from '@/lib/journey/child-plan-controls';
import type { YearState } from '@/lib/journey/year-state';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { getCourseById } from '@/data/courses';
import { toLookup } from '@/lib/journey/course-lookup';
import { PlanTable } from './PlanTable';

afterEach(cleanup);

// Over 40 cr in one year: more than most students take, so the column warns
const heavy: CoursePlan = {
  9: ['world-lit-h', 'geom-h', 'bio-h', 'global-studies-h', 'alg-2-h', 'precalc-h', 'art-foundations', 'drawing', 'painting-1', 'painting-2', 'acting-1'],
  10: [], 11: [], 12: [],
};

function controls(state: YearState, over: Partial<ChildPlanControls> = {}): ChildPlanControls {
  return {
    yearState: () => state,
    isConfirmed: () => false,
    setConfirmed: vi.fn(),
    levelOverride: () => null,
    setLevelOverride: vi.fn(),
    removeConfirmed: vi.fn(),
    addCustomCourse: vi.fn(() => true),
    ...over,
  };
}

describe('PlanTable on a child plan', () => {
  it('signed out: no state label, no locks, no custom-course link, warnings as before', () => {
    render(<PlanTable plan={heavy} onAdd={() => {}} onRemove={() => {}} />);
    for (const label of ['Finished', 'This year', 'Planned']) expect(screen.queryByText(label)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Confirmed/ })).toBeNull();
    expect(screen.queryByText("Add a course that isn't listed")).toBeNull();
    expect(screen.queryByText('Taking it at Honors level')).toBeNull();
    expect(screen.getByText(/Heavy load/)).toBeTruthy();
  });

  it('a completed year says so, reports credits earned and gives no credit warning', () => {
    render(<PlanTable plan={heavy} onAdd={() => {}} onRemove={() => {}} child={controls('completed')} />);
    expect(screen.getAllByText('Finished')[0]).toBeTruthy();
    expect(document.querySelector('[data-year-state="completed"]')!.textContent).toMatch(/\d+ credits earned$/);
    expect(screen.queryByText(/Heavy load/)).toBeNull();
    // Still editable
    expect(screen.getAllByRole('button', { name: /^Remove / }).length).toBe(heavy[9].length);
  });

  it('in-progress and planning years keep their warnings', () => {
    for (const [state, label] of [['in-progress', 'This year'], ['planning', 'Planned']] as const) {
      render(<PlanTable plan={heavy} onAdd={() => {}} child={controls(state)} />);
      expect(screen.getAllByText(label)[0]).toBeTruthy();
      expect(screen.getByText(/Heavy load/)).toBeTruthy();
      cleanup();
    }
  });

  it('each slot has a Confirmed lock that toggles through the plan', () => {
    const c = controls('planning', { isConfirmed: (_g, key) => key === 'geom-h' });
    render(<PlanTable plan={{ 9: ['geom-h', 'world-lit-h'], 10: [], 11: [], 12: [] }} child={c} />);
    // By subject: English, then Math.
    const locks = screen.getAllByRole('button', { name: /^Confirmed/ }).reverse();
    expect(locks.map((l) => l.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    fireEvent.click(locks[0]);
    expect(c.setConfirmed).toHaveBeenCalledWith(9, 'geom-h', false);
    fireEvent.click(locks[1]);
    expect(c.setConfirmed).toHaveBeenCalledWith(9, 'world-lit-h', true);
  });

  it('Honors by contract only for an Academic contract-Honors course', () => {
    const c = controls('planning', { levelOverride: (_g, key) => (key === 'drawing' ? 'honors' : null) });
    render(<PlanTable plan={{ 9: ['geom-h', 'art-foundations', 'drawing'], 10: [], 11: [], 12: [] }} child={c} />);
    const boxes = screen.getAllByLabelText('Taking it at Honors level') as HTMLInputElement[];
    expect(boxes).toHaveLength(2);
    expect(boxes.map((b) => b.checked)).toEqual([false, true]);
    expect(screen.getAllByText('Honors (contract)')).toHaveLength(1);
    fireEvent.click(boxes[0]);
    expect(c.setLevelOverride).toHaveBeenCalledWith(9, 'art-foundations', 'honors');
    fireEvent.click(boxes[1]);
    expect(c.setLevelOverride).toHaveBeenCalledWith(9, 'drawing', null);
  });

  it('"Add a course that isn\'t listed" opens the form and adds to this year', () => {
    const c = controls('planning');
    render(<PlanTable plan={{ 9: [], 10: [], 11: [], 12: [] }} onAdd={() => {}} child={c} />);
    fireEvent.click(screen.getAllByRole('button', { name: "Add a course that isn't listed" })[2]);
    fireEvent.change(screen.getByLabelText('Course name'), { target: { value: 'Freshman Writing' } });
    fireEvent.change(screen.getByLabelText('Credits'), { target: { value: '2.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add course' }));
    expect(c.addCustomCourse).toHaveBeenCalledWith(11, { name: 'Freshman Writing', credits: 2.5, level: 'academic', term: 'full-year' });
    expect(screen.queryByLabelText('Course name')).toBeNull();
  });
});

describe('PlanTable', () => {
  const plan: CoursePlan = { 9: ['geom-h', 'painting-1'], 10: ['alg-2-h'], 11: [], 12: [] };

  it('says what each subject has and still needs', () => {
    render(<PlanTable plan={plan} />);
    expect(screen.getByText('10 of 15')).toBeTruthy(); // Math
    expect(screen.getByText('2.5 of 5')).toBeTruthy(); // Arts
    expect(screen.getByText('12.5 of 122')).toBeTruthy();
  });

  it('an empty cell in an unmet subject offers that subject, except in a finished year', () => {
    const onAdd = vi.fn();
    render(<PlanTable plan={plan} onAdd={onAdd} yearState={(g) => (g === 9 ? 'completed' : 'planning')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Mathematics, grade 11' }));
    expect(onAdd).toHaveBeenCalledWith(11, 'math');
    expect(screen.queryByRole('button', { name: 'Add English, grade 9' })).toBeNull();
  });

  it('puts a course-order problem beside the course', () => {
    render(<PlanTable plan={plan} problems={new Map([['10:alg-2-h', 'Algebra II Honors comes after Geometry.']])} />);
    expect(screen.getByText('Algebra II Honors comes after Geometry.')).toBeTruthy();
  });

  it('read only: nothing to add, remove or edit', () => {
    render(<PlanTable plan={heavy} readOnly onAdd={() => {}} onRemove={() => {}} />);
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByText(/Heavy load/)).toBeNull();
  });

  it('a course from a department the site no longer has still shows', () => {
    const odd = { ...getCourseById('geom-h')!, id: 'custom:1', name: 'Robotics Club', department: 'gone' as never };
    render(<PlanTable plan={{ 9: ['custom:1'], 10: [], 11: [], 12: [] }} lookup={toLookup([odd])} />);
    expect(screen.getByText('Robotics Club')).toBeTruthy();
  });
});
