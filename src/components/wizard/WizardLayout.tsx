"use client";

import { ReactNode } from 'react';
import { CoursePlan } from '@/lib/journey/plan-state';
import { WizardSidebar } from './WizardSidebar';
import { WIZARD_STEPS } from '@/data/wizard/steps';
import type { CourseLookup } from '@/lib/journey/course-lookup';

interface WizardLayoutProps {
  currentStep: number;
  completedSteps: Set<number>;
  plan: CoursePlan;
  onStepClick: (step: number) => void;
  onStartOver: () => void;
  /** A child's plan: Start Over leaves Confirmed, graded and finished-year courses. */
  keepsSettled?: boolean;
  /** Shown above the steps (on a child's plan: who it's for and the save state). */
  banner?: ReactNode;
  lookup?: CourseLookup;
  children: ReactNode;
}

export function WizardLayout({
  currentStep,
  completedSteps,
  plan,
  onStepClick,
  onStartOver,
  keepsSettled,
  banner,
  lookup,
  children,
}: WizardLayoutProps) {
  // Review shows the whole plan: its table needs the width, and its rows open the steps.
  const isReview = currentStep === WIZARD_STEPS.length - 1;
  return (
    <>
      {banner}
      <div className="flex flex-col gap-7 lg:flex-row lg:gap-12">
        <label className={`block print:hidden ${isReview ? 'min-[860px]:hidden' : 'lg:hidden'}`}>
          <span className="text-[13px] text-text-muted">
            Step {currentStep + 1} of {WIZARD_STEPS.length}
          </span>
          <select
            value={currentStep}
            onChange={(e) => onStepClick(Number(e.target.value))}
            aria-label="Go to step"
            className="mt-1 w-full rounded-md border border-border bg-white px-3 py-2.5 text-base text-text"
          >
            {WIZARD_STEPS.map((step, i) => (
              <option key={step.id} value={i}>
                {i + 1}. {step.label}
                {completedSteps.has(i) ? ' ✓' : ''}
              </option>
            ))}
          </select>
        </label>

        {!isReview && (
          <div className="hidden w-[210px] shrink-0 lg:block print:hidden">
            <WizardSidebar
              currentStep={currentStep}
              completedSteps={completedSteps}
              plan={plan}
              onStepClick={onStepClick}
              onStartOver={onStartOver}
              keepsSettled={keepsSettled}
              lookup={lookup}
            />
          </div>
        )}

        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </>
  );
}
