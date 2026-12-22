"use client";

import { useState, useCallback } from 'react';
import { CoursePlan } from '@/lib/journey/plan-state';
import { CATALOG_LOOKUP, CourseLookup } from '@/lib/journey/course-lookup';
import { getDependentCourses } from '@/lib/journey/prerequisite-engine';
import { calculateProgress } from '@/lib/journey/credit-calculator';
import { graduationRequirements } from '@/data/graduation-requirements';
import { entryRules } from '@/lib/journey/entry-rules';
import { joinWithOr } from '@/lib/journey/share-link';
import { WIZARD_STEPS } from '@/data/wizard/steps';
import { YearColumn } from '@/components/journey/YearColumn';
import { CoursePicker } from '@/components/journey/CoursePicker';
import { GraduationProgress } from '@/components/journey/GraduationProgress';
import { PlanActions } from '@/components/journey/PlanActions';
import type { YearState } from '@/lib/journey/year-state';
import type { ChildPlanControls, RemoveOptions } from '@/lib/journey/child-plan-controls';

const GRADES = [9, 10, 11, 12] as const;

interface ReviewStepProps {
  plan: CoursePlan;
  addCourse: (grade: number, courseId: string) => void;
  removeCourse: (grade: number, courseId: string, opts?: RemoveOptions) => void;
  clearAll: () => void;
  shareUrl: () => string;
  goToStep: (step: number) => void;
  completedSteps: Set<number>;
  /** True while the wizard is hidden under a shared-plan view. */
  suspended?: boolean;
  /** Resolves plan keys to courses; defaults to the catalog. */
  lookup?: CourseLookup;
  /** A child's plan (signed in): year states, Confirmed, custom courses. */
  child?: ChildPlanControls;
  /** Signed out, once the student's grade is set. */
  yearState?: (grade: number) => YearState;
  /** Signed out: asks the grade again. */
  onSetGrade?: () => void;
  /** 10th to 12th grade: opens "What have you already taken?". */
  onEditTaken?: () => void;
}

export function ReviewStep({
  plan,
  addCourse,
  removeCourse,
  clearAll,
  shareUrl,
  goToStep,
  completedSteps,
  suspended = false,
  lookup = CATALOG_LOOKUP,
  child,
  yearState = child?.yearState,
  onSetGrade,
  onEditTaken,
}: ReviewStepProps) {
  const [pickerGrade, setPickerGrade] = useState<number | null>(null);
  const isEmpty = GRADES.every((g) => (plan[g]?.length ?? 0) === 0);

  const progress = calculateProgress(plan, lookup, graduationRequirements);
  const unmet = progress.filter((p) => !p.met);
  const rules = entryRules(plan, lookup, (g) => yearState?.(g) === 'completed');
  const outOfOrder = rules.filter((r) => r.missing.length > 0);
  const toCheck = rules.filter((r) => r.rule);

  const handleRemove = useCallback(
    (grade: number, courseId: string, opts?: RemoveOptions) => {
      const dependents = getDependentCourses(plan, courseId, grade, lookup);
      if (dependents.length > 0) {
        const names = dependents.map((c) => c.name).join(', ');
        if (!window.confirm(`Removing this course may affect prerequisites for: ${names}. Continue?`)) {
          return;
        }
      }
      // A Confirmed course reaches here only on the slot's second tap.
      // `opts.withGrades`: the parent agreed to lose the course's grades.
      if (child?.isConfirmed(grade, courseId)) child.removeConfirmed(grade, courseId, opts);
      else removeCourse(grade, courseId, opts);
    },
    [plan, removeCourse, lookup, child]
  );

  return (
    <div>
      {/* Print only: the page's own header is hidden */}
      <p className="hidden print:block mb-2 text-xs text-text-muted">
        MHS Course Guide. Unofficial, parent-built. Confirm courses and requirements with your school counselor.
      </p>
      {/* Header */}
      <div className="mb-6">
        <div className="h-1 w-12 rounded-full mb-3 bg-mountie-blue" />
        <h2 className="text-2xl font-[family-name:var(--font-heading)] text-text tracking-wide">
          Review Your Plan
        </h2>
        <p className="text-sm text-text-muted mt-1">
          Your complete 4-year schedule. Make any final adjustments.
        </p>
      </div>

      {/* Unmet requirements warning */}
      {unmet.length > 0 && !isEmpty && (
        <div className="mb-5 p-3 bg-amber-50 border border-amber-200 rounded-lg">
          <div className="text-sm font-medium text-amber-800 mb-1">
            {unmet.length} graduation requirement{unmet.length !== 1 ? 's' : ''} not yet met
          </div>
          <div className="text-xs text-amber-700 space-y-0.5">
            {unmet.map((req) => (
              <div key={req.area}>
                {req.area}: {req.earned}/{req.required} credits
              </div>
            ))}
          </div>
        </div>
      )}

      {outOfOrder.length > 0 && (
        <div className="mb-5 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
          <p className="text-sm font-medium mb-1">Missing an earlier course</p>
          <ul className="space-y-0.5">
            {outOfOrder.map((r) => (
              <li key={`${r.grade}:${r.courseId}`}>
                {r.name} (grade {r.grade}) comes after {joinWithOr(r.missing)}.
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Edit department shortcuts */}
      <div className="print:hidden flex flex-wrap gap-2 mb-5">
        {onSetGrade && (
          <button
            type="button"
            onClick={onSetGrade}
            className="text-[11px] px-2.5 py-1 rounded-full border border-mountie-blue text-mountie-blue hover:bg-mountie-blue/5 transition-colors"
          >
            {yearState ? 'Change grade' : 'Set grade'}
          </button>
        )}
        {onEditTaken && (
          <button
            type="button"
            onClick={onEditTaken}
            className="text-[11px] px-2.5 py-1 rounded-full border border-mountie-blue text-mountie-blue hover:bg-mountie-blue/5 transition-colors"
          >
            Edit what you took
          </button>
        )}
        {WIZARD_STEPS.slice(0, -1).map((step, i) => (
          <button
            key={step.id}
            onClick={() => goToStep(i)}
            className="text-[11px] px-2.5 py-1 rounded-full border border-border text-text-muted hover:border-mountie-blue hover:text-mountie-blue transition-colors"
          >
            Edit {step.label}
          </button>
        ))}
      </div>

      {/* 4-year grid (reuses existing YearColumn) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4 gap-4 print:gap-2 mb-6">
        {GRADES.map((grade) => (
          <YearColumn
            key={grade}
            grade={grade}
            plan={plan}
            onAdd={() => setPickerGrade(grade)}
            onRemove={(courseId, opts) => handleRemove(grade, courseId, opts)}
            lookup={lookup}
            child={child}
            yearState={yearState}
          />
        ))}
      </div>

      {toCheck.length > 0 && (
        <details className="mb-6 rounded-xl border border-border bg-white p-4 print:hidden">
          <summary className="cursor-pointer text-sm font-medium text-text">
            {toCheck.length} course{toCheck.length === 1 ? ' has' : 's have'} an entry rule to check
          </summary>
          <p className="mt-2 text-xs text-text-muted">
            We can&apos;t see grades or teacher recommendations here. Ask your counselor about these.
          </p>
          <ul className="mt-3 space-y-2 text-xs text-text-muted">
            {toCheck.map((r) => (
              <li key={`${r.grade}:${r.courseId}`}>
                <span className="font-medium text-text">
                  {r.name} (grade {r.grade}):
                </span>{' '}
                {r.rule}
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* Actions (desktop only in review — sidebar has them on other steps) */}
      <div className="lg:hidden print:block">
        <GraduationProgress plan={plan} lookup={lookup} />
        <div className="mt-4 print:hidden">
          <PlanActions
            plan={plan}
            onShareUrl={shareUrl}
            onClearAll={clearAll}
            isEmpty={isEmpty}
            lookup={lookup}
          />
        </div>
      </div>

      <div className="hidden lg:block print:hidden">
        <PlanActions
          plan={plan}
          onShareUrl={shareUrl}
          onClearAll={clearAll}
          isEmpty={isEmpty}
          lookup={lookup}
        />
      </div>

      {/* Course picker modal */}
      {pickerGrade !== null && (
        <CoursePicker
          initialGrade={pickerGrade}
          plan={plan}
          onAdd={addCourse}
          onClose={() => setPickerGrade(null)}
          suspended={suspended}
          lookup={lookup}
          showAll={(g) => yearState !== undefined && yearState(g) !== 'planning'}
        />
      )}
    </div>
  );
}
