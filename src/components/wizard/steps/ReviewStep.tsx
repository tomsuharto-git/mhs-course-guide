"use client";

import { useState, useCallback } from 'react';
import { CoursePlan } from '@/lib/journey/plan-state';
import { CATALOG_LOOKUP, CourseLookup } from '@/lib/journey/course-lookup';
import { getAvailableCourses, getDependentCourses } from '@/lib/journey/prerequisite-engine';
import { calculateProgress, countsToward, creditsForGrade, totalCredits, type RequirementProgress } from '@/lib/journey/credit-calculator';
import { graduationRequirements, totalCreditsRequired } from '@/data/graduation-requirements';
import { entryRules } from '@/lib/journey/entry-rules';
import { watchList } from '@/lib/journey/watch-list';
import type { Department } from '@/data/types';
import { PlanTable, slotKey } from '@/components/journey/PlanTable';
import { CoursePicker } from '@/components/journey/CoursePicker';
import { WatchList } from '@/components/journey/WatchList';
import { ClearAll, PlanActions } from '@/components/journey/PlanActions';
import type { YearState } from '@/lib/journey/year-state';
import type { ChildPlanControls, RemoveOptions } from '@/lib/journey/child-plan-controls';

const GRADES = [9, 10, 11, 12] as const;

/** Plainer names for the requirements the state names oddly. */
const AREA_WORDS: Record<string, string> = {
  '21st Century Life & Careers / CTE': 'career and technical courses',
  'Financial Literacy': 'financial literacy',
};

interface ReviewStepProps {
  plan: CoursePlan;
  addCourse: (grade: number, courseId: string) => void;
  removeCourse: (grade: number, courseId: string, opts?: RemoveOptions) => void;
  clearAll: () => void;
  shareUrl: () => string;
  goToStep: (step: number) => void;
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
  /** Once the grade is known: opens the courses taken, or a 9th grader's this year. */
  onEditTaken?: () => void;
  editTakenLabel?: string;
}

export function ReviewStep({
  plan,
  addCourse,
  removeCourse,
  clearAll,
  shareUrl,
  goToStep,
  suspended = false,
  lookup = CATALOG_LOOKUP,
  child,
  yearState = child?.yearState,
  onSetGrade,
  onEditTaken,
  editTakenLabel = 'Edit what you took',
}: ReviewStepProps) {
  const [picker, setPicker] = useState<{ grade: number; department?: Department; toward?: { area: string; label: string } } | null>(null);
  const isEmpty = GRADES.every((g) => (plan[g]?.length ?? 0) === 0);

  const progress = calculateProgress(plan, lookup, graduationRequirements);
  const unmet = progress.filter((p) => !p.met);
  const finLit = unmet.find((r) => r.area === 'Financial Literacy');
  const rules = entryRules(plan, lookup, (g) => yearState?.(g) === 'completed');
  const problems = new Map(rules.flatMap((r) => (r.problem ? [[slotKey(r.grade, r.courseId), r.problem] as const] : [])));
  const watch = watchList(plan, {
    lookup,
    settled: (g) => yearState !== undefined && yearState(g) !== 'planning',
    marks: child?.marks,
  })
    // A finished year whose grades were all enough needs nothing more.
    .map((y) => (yearState?.(y.grade) === 'completed' ? { ...y, earn: y.earn.filter((e) => e.targets.some((t) => t.standing !== 'met')) } : y))
    .filter((y) => y.earn.length > 0 || y.todo.length > 0);

  /** The lightest year ahead that has a course to offer for this requirement. */
  const yearToFill = (area: string): number => {
    const ahead = GRADES.filter((g) => !yearState || yearState(g) === 'planning');
    const offers = ahead.filter((g) => getAvailableCourses(plan, g).some((c) => countsToward(c, area)));
    const from = offers.length > 0 ? offers : ahead.length > 0 ? ahead : [12];
    return from.reduce((a, b) => (creditsForGrade(plan, b, lookup) < creditsForGrade(plan, a, lookup) ? b : a));
  };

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
      <p className="mb-2 hidden text-[13px] text-text-muted print:block">
        MHS Course Guide. Unofficial, parent-built. Confirm courses and requirements with your school counselor.
      </p>

      <div className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between sm:gap-8">
        <div>
          <h2 className="font-[family-name:var(--font-heading)] text-4xl leading-none">Review your plan</h2>
          {isEmpty ? (
            <p className="mt-3 text-text-muted">Nothing planned yet. {totalCreditsRequired} credits are needed to graduate.</p>
          ) : (
            <p className="mt-3 text-[17px] leading-relaxed">
              {totalCredits(plan, lookup)} credits planned, {totalCreditsRequired} needed.{' '}
              {unmet.length === 0 && 'Every graduation requirement is covered. '}
              {unmet.length > 3 && (
                <mark className="box-decoration-clone rounded bg-warn-bg px-1.5 py-0.5 font-semibold text-warn">
                  Still to add:{' '}
                  <span className="min-[860px]:hidden print:hidden">credits in {unmet.length} areas</span>
                  <span className="hidden min-[860px]:inline print:inline">
                    credits in {unmet.length - (finLit ? 1 : 0)} subjects, marked below
                    {/* The one area without a row of its own */}
                    {finLit && `, and ${finLit.required - finLit.earned} of Financial Literacy`}
                  </span>
                </mark>
              )}{' '}
              {problems.size > 0 && (
                <mark className="box-decoration-clone rounded bg-warn-bg px-1.5 py-0.5 font-semibold text-warn">
                  Check the order of {problems.size === 1 ? '1 course' : `${problems.size} courses`}, marked below
                </mark>
              )}
            </p>
          )}
          {/* The table marks each subject; a phone has no such column, so it gets the list. */}
          {!isEmpty && unmet.length > 3 && (
            <p className="mt-2 text-[15px] leading-snug text-text-muted min-[860px]:hidden print:hidden">{stillToAdd(unmet)}</p>
          )}
          {!isEmpty && unmet.length > 0 && unmet.length <= 3 && (
            <div className="mt-4 max-w-xl rounded bg-warn-bg px-4 py-3">
              <p className="font-semibold text-warn">Still needed to graduate</p>
              <ul>
                {unmet.map((r) => {
                  const label = AREA_WORDS[r.area] ?? r.area;
                  const left = r.required - r.earned;
                  return (
                    <li key={r.area} className="mt-1 leading-snug">
                      {left} credits of {label}
                      {left === 2.5 && ', which is one half-year course'}
                      {left === 5 && ', which is one full-year course'}.{' '}
                      <button
                        type="button"
                        aria-label={`Choose a course for ${label}`}
                        onClick={() => setPicker({ grade: yearToFill(r.area), toward: { area: r.area, label } })}
                        className="py-2 font-semibold text-mountie-blue underline underline-offset-4 print:hidden"
                      >
                        Choose a course
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {watch.length > 0 && (
            <p className="mt-3 print:hidden">
              <a href="#watch" className="inline-block py-2 font-semibold text-mountie-blue hover:underline">
                See the grades and recommendations this plan needs
              </a>
            </p>
          )}
        </div>
        <PlanActions plan={plan} onShareUrl={shareUrl} isEmpty={isEmpty} lookup={lookup} />
      </div>

      <PlanTable
        plan={plan}
        lookup={lookup}
        onAdd={(grade, department) => setPicker({ grade, department })}
        onRemove={handleRemove}
        onEditStep={goToStep}
        problems={problems}
        child={child}
        yearState={yearState}
      />

      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-1 text-[15px] print:hidden">
        {onSetGrade && (
          <button type="button" onClick={onSetGrade} className="py-2 font-semibold text-mountie-blue hover:underline">
            {yearState ? 'Change grade' : 'Set grade'}
          </button>
        )}
        {onEditTaken && (
          <button type="button" onClick={onEditTaken} className="py-2 font-semibold text-mountie-blue hover:underline">
            {editTakenLabel}
          </button>
        )}
        <ClearAll onClearAll={clearAll} isEmpty={isEmpty} />
      </div>

      <WatchList years={watch} yearState={yearState} inOrder={problems.size === 0} gradesHref={child?.marks ? '/grades' : undefined} />

      {/* Course picker modal */}
      {picker !== null && (
        <CoursePicker
          initialGrade={picker.grade}
          initialDepartment={picker.department}
          plan={plan}
          toward={picker.toward}
          onAdd={(grade, courseId) => {
            addCourse(grade, courseId);
            // Picked for one requirement: back to Review, which says whether it's covered.
            if (picker.toward) setPicker(null);
          }}
          onClose={() => setPicker(null)}
          suspended={suspended}
          lookup={lookup}
          showAll={(g) => yearState !== undefined && yearState(g) !== 'planning'}
        />
      )}
    </div>
  );
}

/** "2.5 credits of Visual & Performing Arts and 5 of World Languages". */
function stillToAdd(unmet: RequirementProgress[]): string {
  const parts = unmet.map((r, i) => `${r.required - r.earned}${i === 0 ? ' credits' : ''} of ${AREA_WORDS[r.area] ?? r.area}`);
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
