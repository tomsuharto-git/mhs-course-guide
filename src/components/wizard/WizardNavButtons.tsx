import { WIZARD_STEPS } from '@/data/wizard/steps';

interface WizardNavButtonsProps {
  currentStep: number;
  onNext: () => void;
  onBack: () => void;
  canAdvance?: boolean;
  nextLabel?: string;
}

export function WizardNavButtons({
  currentStep,
  onNext,
  onBack,
  canAdvance = true,
  nextLabel,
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
          className={`rounded-md px-5 py-2.5 font-semibold ${
            canAdvance ? 'bg-mountie-blue text-white hover:bg-mountie-dark' : 'cursor-not-allowed bg-warm-gray text-text-muted'
          }`}
        >
          {nextLabel ?? defaultNextLabel}
        </button>
      )}
    </div>
  );
}
