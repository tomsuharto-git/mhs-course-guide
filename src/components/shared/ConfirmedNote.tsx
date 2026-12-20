// Said next to a control that a Confirmed course on a child's plan made do nothing.
// A span with display block, so it can sit inside a button (PathwayCard is one).
export const CONFIRMED_NOTE = 'Confirmed. Unlock it to change.';
/** Said when the course is in a Completed year: the wizard doesn't rewrite past years. */
export const COMPLETED_NOTE = 'Completed year. Change it in the plan on the Review step.';

export function ConfirmedNote({ className = '', completed = false }: { className?: string; completed?: boolean }) {
  return (
    <span role="status" className={`block text-[11px] font-medium text-amber-800 ${className}`}>
      {completed ? COMPLETED_NOTE : CONFIRMED_NOTE}
    </span>
  );
}
