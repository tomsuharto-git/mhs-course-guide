import type { YearState } from '@/lib/journey/year-state';
import { minText, type GradeToEarn, type Target, type WatchYear } from '@/lib/journey/watch-list';

/** What the plan depends on: grades to earn and people to ask, this year first. */
export function WatchList({ years, yearState, inOrder }: {
  years: WatchYear[];
  yearState?: (grade: number) => YearState;
  /** Every course comes after the ones it needs. */
  inOrder: boolean;
}) {
  if (years.length === 0) return null;
  const now = years.filter((y) => yearState && yearState(y.grade) !== 'planning');
  // Before a grade is set, or with nothing to do yet, the first year leads.
  const first = now.length > 0 ? now : years.slice(0, 1);
  const later = years.filter((y) => !first.includes(y));

  return (
    <section id="watch" aria-labelledby="watch-title" className="mt-10 scroll-mt-24 border-t-2 border-text pt-4 print:hidden">
      <h3 id="watch-title" className="font-[family-name:var(--font-heading)] text-3xl leading-none">What to watch for</h3>
      <p className="mt-2 text-text-muted">
        {inOrder && 'The courses are in the right order. '}
        Some also need a grade or a recommendation the year before.
      </p>
      {first.map((y) => <Year key={y.grade} year={y} state={yearState?.(y.grade)} />)}
      {later.length > 0 && (
        <details className="mt-5">
          <summary className="cursor-pointer py-2 font-semibold text-mountie-blue">Later years</summary>
          {later.map((y) => <Year key={y.grade} year={y} state={yearState?.(y.grade)} />)}
        </details>
      )}
      <p className="mt-5 text-[14px] text-text-muted">
        Grades are from the 2026–27 Program of Studies. If a teacher places a student lower, families can ask the school to override it.
      </p>
    </section>
  );
}

function Year({ year, state }: { year: WatchYear; state?: YearState }) {
  const when = state === 'in-progress' ? 'this year' : `in ${year.grade}th grade`;
  return (
    <div className="mt-5">
      {year.earn.length > 0 && (
        <>
          <h4 className="border-b border-border pb-1.5 font-semibold">
            {state === 'completed' ? `Grades needed from ${year.grade}th grade` : `Grades to aim for ${when}`}
          </h4>
          <ul>
            {year.earn.map((e) => <Earn key={e.courseId} earn={e} />)}
          </ul>
        </>
      )}
      {year.todo.length > 0 && (
        <>
          <h4 className={`border-b border-border pb-1.5 font-semibold ${year.earn.length > 0 ? 'mt-5' : ''}`}>
            {state === 'completed' ? `To check from ${year.grade}th grade` : `To ask about ${when}`}
          </h4>
          <ul>
            {year.todo.map((t) => <li key={t} className="border-b border-border py-2.5 text-[15px] leading-snug">{t}</li>)}
          </ul>
        </>
      )}
    </div>
  );
}

const forCourse = (t: Target) => `${t.name} in ${t.grade}th grade`;

function Earn({ earn }: { earn: GradeToEarn }) {
  const top = earn.targets[0].min;
  const main = earn.targets.filter((t) => t.min === top);
  const covered = earn.targets.filter((t) => t.min < top);
  const s = earn.soFar;
  return (
    <li className="border-b border-border py-2.5 text-[15px] leading-snug">
      <p>
        <span className="font-semibold">{earn.name}: {minText(top)}</span> for {list(main.map(forCourse))}.
      </p>
      {covered.length > 0 && (
        <p className="mt-0.5 text-text-muted">That also covers {list([...new Set(covered.map((t) => t.name))])}.</p>
      )}
      {s && s.standing === 'met' && <p className="mt-0.5 text-text-muted">So far: {s.grade}. That&apos;s enough.</p>}
      {s && s.standing === 'unsure' && (
        <p className="mt-0.5 text-text-muted">So far: {s.grade}. Check that the percentage is {top} or higher.</p>
      )}
      {s && s.standing === 'below' && (
        <p className="mt-1">
          <mark className="box-decoration-clone rounded bg-warn-bg px-1.5 py-0.5 font-semibold text-warn">So far: {s.grade}, below the {top} needed</mark>
        </p>
      )}
    </li>
  );
}

const list = (names: string[]) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
