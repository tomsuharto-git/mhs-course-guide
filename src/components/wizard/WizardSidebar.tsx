"use client";

import { useState } from 'react';
import { CoursePlan } from '@/lib/journey/plan-state';
import { WIZARD_STEPS } from '@/data/wizard/steps';
import { DEPARTMENT_META } from '@/data/types';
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
        className="w-full text-xs text-text-muted hover:text-red-600 transition-colors py-1"
      >
        Start Over
      </button>
    );
  }
  return (
    <div role="alertdialog" aria-label="Start over?" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs">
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
    <div className="sticky top-20 self-start space-y-4">
      {/* Step navigation */}
      <nav className="bg-white rounded-xl border border-border shadow-sm p-3">
        <div className="space-y-0.5">
          {WIZARD_STEPS.map((step, i) => {
            const isCurrent = i === currentStep;
            const isCompleted = completedSteps.has(i);
            const dept = step.department !== 'review' ? DEPARTMENT_META[step.department] : null;
            const color = dept?.color ?? 'var(--color-mountie-blue)';

            return (
              <button
                key={step.id}
                onClick={() => onStepClick(i)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors ${
                  isCurrent
                    ? 'bg-warm-gray'
                    : 'hover:bg-warm-gray/50'
                }`}
              >
                {/* Step indicator */}
                <div
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-[10px] font-bold transition-colors ${
                    isCompleted
                      ? 'bg-emerald-500 text-white'
                      : isCurrent
                      ? 'text-white'
                      : 'bg-border/60 text-text-muted'
                  }`}
                  style={isCurrent && !isCompleted ? { backgroundColor: color } : undefined}
                >
                  {isCompleted ? (
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                      <path d="M2 5l2.5 2.5L8 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : (
                    i + 1
                  )}
                </div>

                {/* Label */}
                <span
                  className={`text-[13px] leading-tight ${
                    isCurrent ? 'font-semibold text-text' : 'text-text-muted'
                  }`}
                >
                  {step.label}
                </span>

                {/* Current indicator */}
                {isCurrent && (
                  <div className="ml-auto w-1 h-4 rounded-full" style={{ backgroundColor: color }} />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Graduation progress */}
      <GraduationProgress plan={plan} lookup={lookup} />

      {/* Start over */}
      <StartOverButton onStartOver={onStartOver} keepsSettled={keepsSettled} />
    </div>
  );
}
