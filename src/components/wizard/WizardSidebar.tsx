"use client";

import { useState } from 'react';
import { CoursePlan } from '@/lib/journey/plan-state';
import { WIZARD_STEPS } from '@/data/wizard/steps';
import { GraduationProgress } from '@/components/journey/GraduationProgress';
import { CATALOG_LOOKUP, type CourseLookup } from '@/lib/journey/course-lookup';

interface WizardSidebarProps {
  currentStep: number;
  completedSteps: Set<number>;
  plan: CoursePlan;
  onStepClick: (step: number) => void;
  onStartOver: () => void;
  /** A child's plan: Start Over leaves Confirmed, graded and finished-year courses. */
  keepsSettled?: boolean;
  lookup?: CourseLookup;
}

/** Erases the plan, so it asks first. */
function StartOverButton({ onStartOver, keepsSettled }: { onStartOver: () => void; keepsSettled: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="py-1 text-[15px] font-semibold text-mountie-blue hover:underline"
      >
        Start Over
      </button>
    );
  }
  return (
    <div role="alertdialog" aria-label="Start over?" className="rounded-lg border border-red-200 bg-red-50 p-3 text-[13px]">
      <p className="text-text">
        Erase this plan and start again? This can&apos;t be undone.
        {keepsSettled && ' Confirmed courses, courses with grades and finished years stay.'}
      </p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          onClick={() => {
            setAsking(false);
            onStartOver();
          }}
          className="px-2.5 py-1.5 rounded-lg bg-red-700 text-white font-medium hover:bg-red-800"
        >
          Erase plan
        </button>
        <button
          type="button"
          autoFocus
          onClick={() => setAsking(false)}
          className="px-2.5 py-1.5 rounded-lg font-medium text-text hover:bg-white"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export function WizardSidebar({
  currentStep,
  completedSteps,
  plan,
  onStepClick,
  onStartOver,
  keepsSettled = false,
  lookup = CATALOG_LOOKUP,
}: WizardSidebarProps) {
  return (
    <div className="sticky top-20 space-y-8 self-start">
      <nav aria-label="Planner steps">
        <ol>
          {WIZARD_STEPS.map((step, i) => {
            const isCurrent = i === currentStep;
            return (
              <li key={step.id}>
                <button
                  type="button"
                  onClick={() => onStepClick(i)}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`flex w-full items-baseline gap-2.5 py-1.5 text-left text-[15px] hover:text-mountie-blue ${
                    isCurrent ? 'font-semibold text-text' : 'text-text-muted'
                  }`}
                >
                  <span className="w-4 shrink-0 tabular-nums">
                    {completedSteps.has(i) ? (
                      <svg width="12" height="12" viewBox="0 0 10 10" fill="none" role="img" aria-label="Done" className="inline text-green-800">
                        <path d="M1.5 5.2l2.4 2.4L8.5 2.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    ) : (
                      i + 1
                    )}
                  </span>
                  {step.label}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <GraduationProgress plan={plan} lookup={lookup} />

      <StartOverButton onStartOver={onStartOver} keepsSettled={keepsSettled} />
    </div>
  );
}
