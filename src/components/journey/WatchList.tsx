import Link from 'next/link';
import type { YearState } from '@/lib/journey/year-state';
import { minText, type GradeToEarn, type Target, type WatchYear } from '@/lib/journey/watch-list';

/** What the plan depends on: grades to earn and people to ask, this year first. */
export function WatchList({ years, yearState, inOrder, gradesHref }: {
  years: WatchYear[];
  yearState?: (grade: number) => YearState;
  /** Every course comes after the ones it needs. */
  inOrder: boolean;
  /** Signed in: where to enter grades. */
  gradesHref?: string;
}) {
  if (years.length === 0) return null;
  const now = years.filter((y) => yearState && yearState(y.grade) !== 'planning');
  // Before a grade is set, or with nothing to do yet, the first year leads.
  const first = now.length > 0 ? now : years.slice(0, 1);
  const unchecked = first.some((y) => y.earn.some((e) => e.soFar === undefined));
  const later = years.filter((y) => !first.includes(y));

  return (
    <section id="watch" aria-labelledby="watch-title" className="mt-10 scroll-mt-24 border-t-2 border-text pt-4 print:hidden">
      <h3 id="watch-title" className="font-[family-name:var(--font-heading)] text-3xl leading-none">What to watch for</h3>
      <p className="mt-2 text-text-muted">
        {inOrder && 'The courses are in the right order. '}
        Some also need a grade or a recommendation the year before.
      </p>
      {first.map((y) => <Year key={y.grade} year={y} state={yearState?.(y.grade)} />)}
      {gradesHref && unchecked && (
        <p className="mt-4 text-[15px]">
          <Link href={gradesHref} className="font-semibold text-mountie-blue hover:underline">Add grades</Link>{' '}
          <span className="text-text-muted">if you&apos;d like us to check them against this list. It&apos;s optional.</span>
        </p>
      )}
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
  return (
    <li className="border-b border-border py-2.5 text-[15px] leading-snug">
      <p>
        <span className="font-semibold">{earn.name}: {minText(top)}</span> for {list(main.map(forCourse))}.
      </p>
      {covered.length > 0 && (
        <p className="mt-0.5 text-text-muted">That also covers {list([...new Set(covered.map((t) => t.name))])}.</p>
      )}
      {earn.soFar !== undefined && <SoFar earn={earn} />}
    </li>
  );
}

/** The grade so far against each course it's needed for: a 90 can be enough for one and short for another. */
function SoFar({ earn }: { earn: GradeToEarn }) {
  const which = (standing: Target['standing']) => earn.targets.filter((t) => t.standing === standing);
  const below = which('below');
  const unsure = which('unsure');
  const met = which('met');
  const withMin = (ts: Target[]) => list(ts.map((t) => `${t.name} (${t.min})`));
  return (
    <p className="mt-1">
      {below.length > 0 ? (
        <mark className="box-decoration-clone rounded bg-warn-bg px-1.5 py-0.5 font-semibold text-warn">
          So far: {earn.soFar}. Too low for {withMin(below)}.
        </mark>
      ) : (
        <span className="font-semibold">So far: {earn.soFar}.</span>
      )}{' '}
      {unsure.length > 0 && `Check the percentage in Genesis for ${withMin(unsure)}. `}
      {met.length > 0 && (met.length === earn.targets.length ? "That's high enough." : `Enough for ${list(met.map((t) => t.name))}.`)}
    </p>
  );
}

const list = (names: string[]) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
