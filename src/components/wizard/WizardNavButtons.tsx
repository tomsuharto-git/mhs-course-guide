import { WIZARD_STEPS } from '@/data/wizard/steps';

interface WizardNavButtonsProps {
  currentStep: number;
  onNext: () => void;
  onBack: () => void;
  canAdvance?: boolean;
  nextLabel?: string;
  /** Nothing chosen yet: going on is a way past, not the thing to press. */
  skipping?: boolean;
}

export function WizardNavButtons({
  currentStep,
  onNext,
  onBack,
  canAdvance = true,
  nextLabel,
  skipping = false,
}: WizardNavButtonsProps) {
  const isFirst = currentStep === 0;
  const isLast = currentStep === WIZARD_STEPS.length - 1;
  const nextStep = WIZARD_STEPS[currentStep + 1];

  const defaultNextLabel = isLast
    ? 'Done'
    : `Next: ${nextStep?.label}`;

  return (
    <div className="mt-10 flex items-center justify-between border-t border-border pt-6">
      {!isFirst ? (
        <button type="button" onClick={onBack} className="py-2.5 font-semibold text-mountie-blue hover:underline">
          Back
        </button>
      ) : (
        <div />
      )}

      {!isLast && (
        <button
          type="button"
          onClick={onNext}
          disabled={!canAdvance}
          className={skipping ? 'py-2.5 font-semibold text-mountie-blue hover:underline' : `rounded-md px-5 py-2.5 font-semibold ${
            canAdvance ? 'bg-mountie-blue text-white hover:bg-mountie-dark' : 'cursor-not-allowed bg-warm-gray text-text-muted'
          }`}
        >
          {nextLabel ?? defaultNextLabel}
        </button>
      )}
    </div>
  );
}
