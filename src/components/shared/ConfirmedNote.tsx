// Said next to a control that a Confirmed course on a child's plan made do nothing.
// A span with display block, so it can sit inside a button (PathwayCard is one).
export const CONFIRMED_NOTE = 'Confirmed. Unlock it to change.';

export function ConfirmedNote({ className = '' }: { className?: string }) {
  return (
    <span role="status" className={`block text-[11px] font-medium text-amber-800 ${className}`}>
      {CONFIRMED_NOTE}
    </span>
  );
}
