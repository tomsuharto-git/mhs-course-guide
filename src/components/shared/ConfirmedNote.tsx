// Said next to a control that a Confirmed course on a child's plan made do nothing.
// A span with display block, so it can sit inside a button (PathwayCard is one).
export const CONFIRMED_NOTE = 'Confirmed. Unlock it to change.';
/** Said when the course is in a Completed year: the wizard doesn't rewrite past years. */
export const COMPLETED_NOTE = 'Completed year. Change it in the plan on the Review step.';
/** Said when the course has grades: removing it would delete them, so only Review does it (and asks). */
export const GRADED_NOTE = 'This course has grades. Remove it in the plan on the Review step.';

export function ConfirmedNote({
  className = '',
  completed = false,
  graded = false,
}: {
  className?: string;
  completed?: boolean;
  graded?: boolean;
}) {
  return (
    <span role="status" className={`block text-[11px] font-medium text-amber-800 ${className}`}>
      {completed ? COMPLETED_NOTE : graded ? GRADED_NOTE : CONFIRMED_NOTE}
    </span>
  );
}
