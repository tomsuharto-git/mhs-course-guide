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
  return (
    <>
      {banner}
      <div className="flex flex-col lg:flex-row gap-6">
        {/* Mobile step indicator */}
        <div className="lg:hidden print:hidden">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-medium text-text-muted uppercase tracking-wider">
              Step {currentStep + 1} of {WIZARD_STEPS.length}
            </span>
          </div>
          <select
            value={currentStep}
            onChange={(e) => onStepClick(Number(e.target.value))}
            aria-label="Go to step"
            className="w-full px-3 py-2.5 rounded-lg border border-border bg-white text-base font-medium text-text"
          >
            {WIZARD_STEPS.map((step, i) => (
              <option key={step.id} value={i}>
                {i + 1}. {step.label}
                {completedSteps.has(i) ? ' ✓' : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Desktop sidebar */}
        <div className="hidden lg:block print:hidden w-[220px] shrink-0">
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

        {/* Content area */}
        <div className="flex-1 min-w-0">
          {children}
        </div>
      </div>
    </>
  );
}
