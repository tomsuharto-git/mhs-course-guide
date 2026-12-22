"use client";

import { useEffect } from 'react';
import { CoursePlan } from '@/lib/journey/plan-state';
import { WizardState } from '@/data/wizard/types';
import { HEALTH_AUTO_COURSES } from '@/data/wizard/health-auto';
import { CATALOG_LOOKUP, CourseLookup } from '@/lib/journey/course-lookup';
import type { YearState } from '@/lib/journey/year-state';
import type { ChildPlanControls } from '@/lib/journey/child-plan-controls';
import { everyGrade, healthAutofillAdds, peAutofillAdds, type GradeOpen } from '@/lib/journey/wizard-edits';
import { WizardHeader } from '../WizardHeader';
import { WizardNavButtons } from '../WizardNavButtons';

interface AutoFillStepProps {
  stepIndex: number;
  wizard: WizardState;
  plan: CoursePlan;
  addCourse: (grade: number, courseId: string) => void;
  goNext: () => void;
  goBack: () => void;
  /** Resolves plan keys to courses; defaults to the catalog. */
  lookup?: CourseLookup;
  /** A child's plan: Completed years get no autofill. */
  child?: ChildPlanControls;
  /** Signed out, once the student's grade is set. */
  yearState?: (grade: number) => YearState;
}

export function AutoFillStep({
  stepIndex,
  wizard,
  plan,
  addCourse,
  goNext,
  goBack,
  lookup = CATALOG_LOOKUP,
  child,
  yearState = child?.yearState,
}: AutoFillStepProps) {
  // Auto-add health courses on mount. Completed years are history: skipped.
  useEffect(() => {
    const open: GradeOpen = yearState ? (g) => yearState(g) !== 'completed' : everyGrade;
    const adds = [...healthAutofillAdds(plan, HEALTH_AUTO_COURSES, open), ...peAutofillAdds(plan, open, lookup)];
    for (const { grade, courseId } of adds) {
      addCourse(grade, courseId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Per grade: the health course, then whatever covers PE there (a PE year, activities or dance).
  const entries = Object.entries(HEALTH_AUTO_COURSES).flatMap(([gradeStr, healthId]) => {
    const grade = Number(gradeStr);
    const inGrade = plan[grade] ?? [];
    const pe = inGrade.filter((id) => {
      const course = lookup.get(id);
      return course !== undefined && (course.tags.includes('pe') || course.fulfills.includes('PE'));
    });
    return [healthId, ...(pe.length > 0 ? pe : [`pe-year-${grade}`])].map((courseId) => ({
      grade,
      courseId,
      course: lookup.get(courseId),
      inPlan: inGrade.includes(courseId),
    }));
  });

  return (
    <div>
      <WizardHeader stepIndex={stepIndex} />

      <p className="text-[15px] text-text-muted mb-3">
        Every student takes Health &amp; PE every year: one quarter of health or driver&apos;s ed and
        three quarters of PE. We added them to your plan.
      </p>

      <div className="mb-5 max-w-2xl text-[15px] leading-relaxed text-text-muted">
        <span className="font-semibold">Dance can substitute for PE.</span>{' '}
        If you add a dance course in the Electives step, remove that year&apos;s Physical Education
        on the Review step. Dance is 5 credits as an art or 3.75 as PE, so ask your counselor which
        one it will count for.
      </div>

      <ul className="mt-6 max-w-2xl border-t-2 border-text">
        {entries.map(({ grade, course, inPlan }) => (
          <li key={`${grade}:${course?.id}`} className="flex items-baseline gap-4 border-b border-border py-2.5 text-[15px]">
            <span className="min-w-0 flex-1">{course?.name ?? 'Unknown'}</span>
            <span className="text-text-muted tabular-nums">{course?.credits} credits</span>
            <span className={`w-20 text-right ${inPlan ? 'font-medium text-green-800' : 'text-text-muted'}`}>{inPlan ? 'In plan' : 'Not in plan'}</span>
          </li>
        ))}
      </ul>

      <WizardNavButtons
        currentStep={stepIndex}
        onNext={goNext}
        onBack={goBack}
        canAdvance={true}
      />
    </div>
  );
}
