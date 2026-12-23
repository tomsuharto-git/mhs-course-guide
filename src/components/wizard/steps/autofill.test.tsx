// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { ChildPlanControls } from '@/lib/journey/child-plan-controls';
import type { YearState } from '@/lib/journey/year-state';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { INITIAL_WIZARD_STATE } from '@/data/wizard/types';
import { AutoFillStep } from './AutoFillStep';
import { ElectiveBrowseStep } from './ElectiveBrowseStep';

// The two mount-time autofills (Finance on Electives, Health & PE) must leave a child's
// Completed years alone. Signed out they behave exactly as before.

afterEach(cleanup);

const empty = (): CoursePlan => ({ 9: [], 10: [], 11: [], 12: [] });

function controls(states: Record<number, YearState>): ChildPlanControls {
  return {
    yearState: (g) => states[g],
    isConfirmed: () => false,
    setConfirmed: vi.fn(),
    levelOverride: () => null,
    setLevelOverride: vi.fn(),
    removeConfirmed: vi.fn(),
    addCustomCourse: vi.fn(() => true),
  };
}

const sophomore = controls({ 9: 'completed', 10: 'in-progress', 11: 'planning', 12: 'planning' });
const graduated = controls({ 9: 'completed', 10: 'completed', 11: 'completed', 12: 'completed' });

function renderElectives(plan: CoursePlan, child?: ChildPlanControls) {
  const addCourse = vi.fn();
  render(
    <ElectiveBrowseStep
      stepIndex={6}
      wizard={INITIAL_WIZARD_STATE}
      plan={plan}
      addCourse={addCourse}
      removeCourse={vi.fn()}
      goNext={vi.fn()}
      goBack={vi.fn()}
      child={child}
    />,
  );
  return addCourse;
}

function renderHealth(plan: CoursePlan, child?: ChildPlanControls) {
  const addCourse = vi.fn();
  render(
    <AutoFillStep
      stepIndex={5}
      wizard={INITIAL_WIZARD_STATE}
      plan={plan}
      addCourse={addCourse}
      goNext={vi.fn()}
      goBack={vi.fn()}
      child={child}
    />,
  );
  return addCourse;
}

describe('Finance autofill', () => {
  it('signed out: adds Finance to 9th grade, as before', () => {
    expect(renderElectives(empty()).mock.calls).toEqual([[9, 'finance']]);
  });

  it("never a finished year or this one, whose schedule is set: Finance goes to next year", () => {
    const freshman = controls({ 9: 'in-progress', 10: 'planning', 11: 'planning', 12: 'planning' });
    const senior = controls({ 9: 'completed', 10: 'completed', 11: 'completed', 12: 'in-progress' });
    expect(renderElectives(empty(), freshman).mock.calls).toEqual([[10, 'finance']]);
    cleanup();
    expect(renderElectives(empty(), sophomore).mock.calls).toEqual([[11, 'finance']]);
    cleanup();
    expect(renderElectives(empty(), senior)).not.toHaveBeenCalled();
  });

  it('a graduated child: adds nothing', () => {
    expect(renderElectives(empty(), graduated)).not.toHaveBeenCalled();
  });
});

describe('Health & PE autofill', () => {
  it('signed out: fills every grade that lacks its course, and a year of PE each', () => {
    expect(renderHealth(empty()).mock.calls).toEqual([
      [9, 'health-9'], [10, 'drivers-ed-10'], [11, 'health-11'], [12, 'health-12'],
      [9, 'pe-year-9'], [10, 'pe-year-10'], [11, 'pe-year-11'], [12, 'pe-year-12'],
    ]);
  });

  it('a year with dance or a PE activity gets no PE year', () => {
    const plan = { ...empty(), 9: ['intro-dance'], 10: ['pe-yoga'] };
    expect(renderHealth(plan).mock.calls.filter(([, id]) => id.startsWith('pe-year'))).toEqual([
      [11, 'pe-year-11'], [12, 'pe-year-12'],
    ]);
  });

  it('a sophomore: skips the Completed 9th grade', () => {
    expect(renderHealth(empty(), sophomore).mock.calls).toEqual([
      [10, 'drivers-ed-10'], [11, 'health-11'], [12, 'health-12'],
      [10, 'pe-year-10'], [11, 'pe-year-11'], [12, 'pe-year-12'],
    ]);
  });

  it('a graduated child: adds nothing', () => {
    expect(renderHealth(empty(), graduated)).not.toHaveBeenCalled();
  });
});
