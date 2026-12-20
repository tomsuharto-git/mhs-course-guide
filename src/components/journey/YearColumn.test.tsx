// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import type { ChildPlanControls } from '@/lib/journey/child-plan-controls';
import type { YearState } from '@/lib/journey/year-state';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { YearColumn } from './YearColumn';

afterEach(cleanup);

// 40 cr in one year: over a 7-period schedule, so the column warns
const heavy: CoursePlan = {
  9: ['world-lit-h', 'geom-h', 'bio-h', 'global-studies-h', 'alg-2-h', 'precalc-h', 'art-foundations', 'drawing', 'painting-1', 'painting-2'],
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

describe('YearColumn on a child plan', () => {
  it('signed out: no state label, no locks, no custom-course link, warnings as before', () => {
    render(<YearColumn grade={9} plan={heavy} onAdd={() => {}} onRemove={() => {}} />);
    for (const label of ['Completed', 'In progress', 'Planning']) expect(screen.queryByText(label)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Confirmed/ })).toBeNull();
    expect(screen.queryByText("Add a course that isn't listed")).toBeNull();
    expect(screen.queryByText('Taking it at Honors level')).toBeNull();
    expect(screen.getByText(/Exceeds a 7-period schedule/)).toBeTruthy();
  });

  it('a completed year says so, reports credits earned and gives no credit warning', () => {
    render(<YearColumn grade={9} plan={heavy} onAdd={() => {}} onRemove={() => {}} child={controls('completed')} />);
    expect(screen.getByText('Completed')).toBeTruthy();
    expect(screen.getByText(/cr earned$/)).toBeTruthy();
    expect(screen.queryByText(/Exceeds a 7-period schedule/)).toBeNull();
    // Still editable
    expect(screen.getAllByRole('button', { name: /^Remove / }).length).toBe(heavy[9].length);
  });

  it('in-progress and planning years keep their warnings', () => {
    for (const [state, label] of [['in-progress', 'In progress'], ['planning', 'Planning']] as const) {
      render(<YearColumn grade={9} plan={heavy} onAdd={() => {}} child={controls(state)} />);
      expect(screen.getByText(label)).toBeTruthy();
      expect(screen.getByText(/Exceeds a 7-period schedule/)).toBeTruthy();
      cleanup();
    }
  });

  it('each slot has a Confirmed lock that toggles through the plan', () => {
    const c = controls('planning', { isConfirmed: (_g, key) => key === 'geom-h' });
    render(<YearColumn grade={9} plan={{ 9: ['geom-h', 'world-lit-h'], 10: [], 11: [], 12: [] }} child={c} />);
    const locks = screen.getAllByRole('button', { name: /^Confirmed/ });
    expect(locks.map((l) => l.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    fireEvent.click(locks[0]);
    expect(c.setConfirmed).toHaveBeenCalledWith(9, 'geom-h', false);
    fireEvent.click(locks[1]);
    expect(c.setConfirmed).toHaveBeenCalledWith(9, 'world-lit-h', true);
  });

  it('Honors by contract only for an Academic contract-Honors course', () => {
    const c = controls('planning', { levelOverride: (_g, key) => (key === 'drawing' ? 'honors' : null) });
    render(<YearColumn grade={9} plan={{ 9: ['geom-h', 'art-foundations', 'drawing'], 10: [], 11: [], 12: [] }} child={c} />);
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
    render(<YearColumn grade={11} plan={{ 9: [], 10: [], 11: [], 12: [] }} onAdd={() => {}} child={c} />);
    fireEvent.click(screen.getByRole('button', { name: "Add a course that isn't listed" }));
    fireEvent.change(screen.getByLabelText('Course name'), { target: { value: 'Freshman Writing' } });
    fireEvent.change(screen.getByLabelText('Credits'), { target: { value: '2.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add course' }));
    expect(c.addCustomCourse).toHaveBeenCalledWith(11, { name: 'Freshman Writing', credits: 2.5, level: 'academic', term: 'full-year' });
    expect(screen.queryByLabelText('Course name')).toBeNull();
  });
});
