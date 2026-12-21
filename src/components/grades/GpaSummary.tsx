import { formatGpa, GPA_HOW, GPA_NOTE, type GpaBreakdown } from '@/lib/grades/grade-math';

// The GPA card. Pure props, no account code.

const ORDINAL: Record<number, string> = { 9: '9th', 10: '10th', 11: '11th', 12: '12th' };

export function GpaSummary({
  projected,
  finished,
  years,
}: {
  projected: GpaBreakdown;
  finished: GpaBreakdown;
  /** The years on the page, oldest first; `done` when the year is Completed. */
  years: { grade: 9 | 10 | 11 | 12; done: boolean }[];
}) {
  return (
    <section
      aria-label="GPA"
      className="mb-8 px-5 py-4 rounded-xl border border-border bg-white shadow-sm"
    >
      <div className="flex flex-wrap gap-x-10 gap-y-3">
        <div>
          <p className="text-xs font-medium text-text-muted uppercase tracking-wider">Projected GPA</p>
          <p className="text-3xl font-[family-name:var(--font-heading)] text-text tracking-wide">
            {formatGpa(projected.cumulative)}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-text-muted uppercase tracking-wider">GPA of finished courses</p>
          <p className="text-3xl font-[family-name:var(--font-heading)] text-text tracking-wide">
            {formatGpa(finished.cumulative)}
          </p>
        </div>
      </div>
      {years.length > 0 && (
        <p className="mt-2 text-sm text-text">
          {/* TODO(ui): the spec shows both GPAs per year; this shows the projected one only. */}
          {years.map(({ grade, done }, i) => (
            <span key={grade}>
              {i > 0 && ' · '}
              {ORDINAL[grade]} {formatGpa(projected.byGrade[grade])}
              {!done && <span className="text-text-muted"> (projected)</span>}
            </span>
          ))}
        </p>
      )}
      <p className="mt-2 text-xs text-text-muted">{GPA_NOTE}</p>
      <details className="mt-1 text-xs text-text-muted">
        <summary className="cursor-pointer font-medium text-mountie-blue hover:underline w-fit">
          How it&apos;s worked out
        </summary>
        <p className="mt-1 max-w-prose">{GPA_HOW}</p>
      </details>
    </section>
  );
}
