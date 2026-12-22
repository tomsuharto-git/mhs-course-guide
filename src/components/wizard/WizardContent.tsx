"use client";

import { CoursePlan } from '@/lib/journey/plan-state';
import { WizardState } from '@/data/wizard/types';
import { WIZARD_STEPS } from '@/data/wizard/steps';
import { CATALOG_LOOKUP, type CourseLookup } from '@/lib/journey/course-lookup';
import type { ChildPlanControls, RemoveOptions } from '@/lib/journey/child-plan-controls';
import type { YearState } from '@/lib/journey/year-state';
import type { TakenControls } from './taken-context';
import { CreditSummaryBar } from './CreditSummaryBar';
import { PathwaySelectStep } from './steps/PathwaySelectStep';
import { MathEntryStep } from './steps/MathEntryStep';
import { LanguageSelectStep } from './steps/LanguageSelectStep';
import { AutoFillStep } from './steps/AutoFillStep';
import { ElectiveBrowseStep } from './steps/ElectiveBrowseStep';
import { ReviewStep } from './steps/ReviewStep';

interface WizardContentProps {
  wizard: WizardState;
  plan: CoursePlan;
  addCourse: (grade: number, courseId: string) => void;
  removeCourse: (grade: number, courseId: string, opts?: RemoveOptions) => void;
  clearAll: () => void;
  shareUrl: () => string;
  applyPathway: (department: string, pathwayId: string, courses: Record<number, string>) => void;
  setGradeChoice: (key: string, courseId: string, grade: number, department: string) => void;
  setMathEntry: (entryId: string) => void;
  setLanguageEntry: (entryId: string) => void;
  clearDepartmentCourses: (department: string) => void;
  goNext: () => void;
  goBack: () => void;
  goToStep: (step: number) => void;
  /** True while the wizard is hidden under a shared-plan view. */
  suspended?: boolean;
  /** Resolves plan keys to courses; a child's plan adds its custom and retired courses. */
  lookup?: CourseLookup;
  /** A child's plan (signed in): year states, Confirmed, custom courses. */
  child?: ChildPlanControls;
  /** Set once the student's grade is known. */
  yearState?: (grade: number) => YearState;
  /** Set for a 10th to 12th grader. */
  taken?: TakenControls;
  onSetGrade?: () => void;
  /** Opens the courses taken, or a 9th grader's this year. */
  onEditTaken?: () => void;
  editTakenLabel?: string;
}

export function WizardContent({
  wizard,
  plan,
  addCourse,
  removeCourse,
  clearAll,
  shareUrl,
  applyPathway,
  setGradeChoice,
  setMathEntry,
  setLanguageEntry,
  clearDepartmentCourses,
  goNext,
  goBack,
  goToStep,
  suspended = false,
  lookup = CATALOG_LOOKUP,
  child,
  yearState,
  taken,
  onSetGrade,
  onEditTaken,
  editTakenLabel,
}: WizardContentProps) {
  const step = WIZARD_STEPS[wizard.currentStep];

  const sharedProps = {
    stepIndex: wizard.currentStep,
    wizard,
    plan,
    goNext,
    goBack,
  };

  switch (step.type) {
    case 'pathway-select':
      return (
        <>
          <PathwaySelectStep
            key={step.id}
            {...sharedProps}
            taken={taken}
            applyPathway={applyPathway}
            setGradeChoice={setGradeChoice}
          />
          <CreditSummaryBar plan={plan} lookup={lookup} />
        </>
      );

    case 'math-entry':
      return (
        <>
          <MathEntryStep
            {...sharedProps}
            taken={taken}
            applyPathway={applyPathway}
            setGradeChoice={setGradeChoice}
            setMathEntry={setMathEntry}
          />
          <CreditSummaryBar plan={plan} lookup={lookup} />
        </>
      );

    case 'language-select':
      return (
        <>
          <LanguageSelectStep
            {...sharedProps}
            taken={taken}
            applyPathway={applyPathway}
            setGradeChoice={setGradeChoice}
            setLanguageEntry={setLanguageEntry}
            clearDepartmentCourses={clearDepartmentCourses}
          />
          <CreditSummaryBar plan={plan} lookup={lookup} />
        </>
      );

    case 'auto-fill':
      return (
        <>
          <AutoFillStep
            {...sharedProps}
            addCourse={addCourse}
            lookup={lookup}
            child={child}
            yearState={yearState}
          />
          <CreditSummaryBar plan={plan} lookup={lookup} />
        </>
      );

    case 'elective-browse':
      return (
        <>
          <ElectiveBrowseStep
            {...sharedProps}
            addCourse={addCourse}
            removeCourse={removeCourse}
            lookup={lookup}
            child={child}
            yearState={yearState}
          />
          <CreditSummaryBar plan={plan} lookup={lookup} />
        </>
      );

    case 'review':
      return (
        <ReviewStep
          plan={plan}
          addCourse={addCourse}
          removeCourse={removeCourse}
          clearAll={clearAll}
          shareUrl={shareUrl}
          goToStep={goToStep}
          suspended={suspended}
          lookup={lookup}
          child={child}
          yearState={yearState}
          onSetGrade={onSetGrade}
          onEditTaken={onEditTaken}
          editTakenLabel={editTakenLabel}
        />
      );

    default:
      return null;
  }
}
