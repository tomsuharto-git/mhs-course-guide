import { WIZARD_STEPS } from '@/data/wizard/steps';

interface WizardHeaderProps {
  stepIndex: number;
  /** In place of the step's own line. */
  subtitle?: string;
}

export function WizardHeader({ stepIndex, subtitle }: WizardHeaderProps) {
  const step = WIZARD_STEPS[stepIndex];
  return (
    <div className="mb-6">
      <h2 className="font-[family-name:var(--font-heading)] text-4xl leading-none">{step.label}</h2>
      <p className="mt-3 text-text-muted">{subtitle ?? step.subtitle}</p>
    </div>
  );
}
