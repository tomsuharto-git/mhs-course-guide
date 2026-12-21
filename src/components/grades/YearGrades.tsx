"use client";

import type { ChildGrades, GradingFields } from '@/lib/accounts/grades';
import { PERIODS, type Period } from '@/lib/grades/grade-math';
import { YEAR_STATE_LABELS, type YearState } from '@/lib/journey/year-state';
import { CourseGradeRow, GRADE_GRID, type GradeRowCourse } from './CourseGradeRow';

// One school year's courses on the Grades page. Pure props, no account code.

const ORDINAL: Record<number, string> = { 9: '9th', 10: '10th', 11: '11th', 12: '12th' };

export const DEFAULT_GRADING: GradingFields = {
  countsInGpa: true,
  finalOverride: null,
  finished: false,
  quarterPeriod: null,
};

function newest(data: ChildGrades, enrollmentId: string): string | null {
  let best: string | null = null;
  for (const p of PERIODS) {
    const at = data.updatedAt.get(`${enrollmentId}:${p}`);
    if (at && (!best || at > best)) best = at;
  }
  return best;
}

export function YearGrades({
  grade,
  state,
  courses,
  data,
  disabled,
  setGrade,
  setGrading,
}: {
  grade: number;
  state: Exclude<YearState, 'planning'>;
  courses: GradeRowCourse[];
  data: ChildGrades;
  disabled: boolean;
  setGrade(enrollmentId: string, period: Period, percent: number | null): void;
  setGrading(enrollmentId: string, patch: Partial<GradingFields>): void;
}) {
  return (
    <section className="mb-8">
      <h2 className="mb-2 text-2xl font-[family-name:var(--font-heading)] text-text tracking-wide">
        {ORDINAL[grade]} Grade · <span className="text-text-muted">{YEAR_STATE_LABELS[state]}</span>
      </h2>
      <div className="px-4 py-2 rounded-xl border border-border bg-white shadow-sm">
        <div
          aria-hidden
          className={`${GRADE_GRID} hidden sm:grid py-2 text-[11px] font-medium text-text-muted uppercase tracking-wider`}
        >
          <span>Course</span>
          <span>Level</span>
          <span className="col-span-4 grid grid-cols-4 gap-x-3">
            {PERIODS.map((p) => <span key={p}>{p}</span>)}
          </span>
          <span>Final</span>
          {/* TODO(ui): the header says "GPA" but each row's switch says "Counts toward GPA"; pick one. */}
          <span>GPA</span>
        </div>
        {courses.length === 0 ? (
          <p className="py-3 text-sm text-text-muted">No courses in this year&apos;s plan.</p>
        ) : (
          <ul>
            {courses.map((c) => {
              // A course added in the planner after the grades loaded has no row here yet.
              // TODO(ui): pick up new courses without a visit away (reload grades after a planner save).
              const known = data.grading.has(c.id);
              return (
                <CourseGradeRow
                  key={c.id}
                  course={c}
                  grades={data.grades.get(c.id) ?? {}}
                  grading={data.grading.get(c.id) ?? DEFAULT_GRADING}
                  lastChanged={newest(data, c.id)}
                  inProgress={state === 'in-progress'}
                  disabled={disabled || !known}
                  setGrade={setGrade}
                  setGrading={setGrading}
                />
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
