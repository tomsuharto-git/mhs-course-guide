import { formatGpa, GPA_HOW, GPA_NOTE, type GpaBreakdown } from '@/lib/grades/grade-math';

// The GPA figures at the top of the Grades page, and the small print under it. Pure props.

export function GpaFigures({ gpa, thisYear }: { gpa: GpaBreakdown; /** Null once every year is finished. */ thisYear: 9 | 10 | 11 | 12 | null }) {
  const now = thisYear && gpa.byGrade[thisYear];
  // In 9th grade the two are the same number.
  const figures = [
    ...(now ? [{ label: 'GPA this year so far', value: now }] : []),
    ...(gpa.cumulative && !(now && thisYear === 9) ? [{ label: 'GPA, all of high school', value: gpa.cumulative }] : []),
  ];
  if (figures.length === 0) return null;
  return (
    <section aria-label="GPA" className="flex gap-x-9">
      {figures.map(({ label, value }) => (
        <div key={label}>
          <p className="text-5xl leading-none font-[family-name:var(--font-heading)]">{formatGpa(value)}</p>
          <p className="mt-1 text-[14px] text-text-muted">{label}</p>
        </div>
      ))}
    </section>
  );
}

export function GpaSmallPrint() {
  return (
    <div className="mt-10 border-t border-border pt-4 text-[13px] text-text-muted print:mt-5 print:pt-2">
      <p>{GPA_NOTE}</p>
      <p>Made with the unofficial, parent-built MHS Course Guide. This is not a transcript.</p>
      <details className="mt-1 print:hidden">
        <summary className="w-fit cursor-pointer py-1.5 font-medium text-mountie-blue hover:underline">
          How it&apos;s worked out
        </summary>
        <p className="mt-1 max-w-prose">{GPA_HOW}</p>
      </details>
    </div>
  );
}
