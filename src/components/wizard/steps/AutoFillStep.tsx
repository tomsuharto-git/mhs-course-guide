"use client";

import { useEffect } from 'react';
import { CoursePlan } from '@/lib/journey/plan-state';
import { WizardState } from '@/data/wizard/types';
import { HEALTH_AUTO_COURSES } from '@/data/wizard/health-auto';
import { CATALOG_LOOKUP, CourseLookup } from '@/lib/journey/course-lookup';
import { DEPARTMENT_META } from '@/data/types';
import { LevelBadge } from '@/components/shared/Badge';
import type { YearState } from '@/lib/journey/year-state';
import type { ChildPlanControls } from '@/lib/journey/child-plan-controls';
import { everyGrade, healthAutofillAdds, peAutofillAdds, type GradeOpen } from '@/lib/journey/wizard-edits';
import { WizardHeader } from '../WizardHeader';
import { WizardNavButtons } from '../WizardNavButtons';

const GRADE_LABELS: Record<number, string> = {
  9: 'Freshman', 10: 'Sophomore', 11: 'Junior', 12: 'Senior',
};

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
  const color = DEPARTMENT_META['health-pe'].color;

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

      <p className="text-sm text-text-muted mb-3">
        Every student takes Health &amp; PE every year: one quarter of health or driver&apos;s ed and
        three quarters of PE. We added them to your plan.
      </p>

      <div className="mb-5 px-3 py-2.5 rounded-lg bg-indigo-50 border border-indigo-200/60 text-xs text-indigo-800 leading-relaxed">
        <span className="font-semibold">Dance can substitute for PE.</span>{' '}
        If you add a dance course in the Electives step, remove that year&apos;s Physical Education
        on the Review step. Dance is 5 credits as an art or 3.75 as PE, so ask your counselor which
        one it will count for.
      </div>

      <div className="space-y-2">
        {entries.map(({ grade, course, inPlan }) => (
          <div
            key={`${grade}:${course?.id}`}
            className="flex items-center gap-3 p-3 rounded-lg border border-transparent transition-colors"
            style={inPlan ? { backgroundColor: color, borderColor: color } : { borderColor: 'var(--border)' }}
          >
            {/* Check indicator */}
            <div
              className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                inPlan ? 'bg-white/20' : 'bg-border/60'
              }`}
            >
              {inPlan && (
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                  <path d="M2 5l2.5 2.5L8 3" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className={`text-sm font-medium ${inPlan ? 'text-white' : 'text-text'}`}>{course?.name ?? 'Unknown'}</div>
              <div className={`text-[11px] ${inPlan ? 'text-white/70' : 'text-text-muted'}`}>
                {GRADE_LABELS[grade]} ({grade}th) &middot; {course?.credits} credits
              </div>
            </div>

            {course && (
              <LevelBadge level={course.level} deptColor={color} inverted={inPlan} />
            )}
          </div>
        ))}
      </div>

      <WizardNavButtons
        currentStep={stepIndex}
        onNext={goNext}
        onBack={goBack}
        canAdvance={true}
      />
    </div>
  );
}
