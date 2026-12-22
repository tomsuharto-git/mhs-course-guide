import { DeptDot } from '@/components/shared/DeptDot';
import type { ChildGrades } from '@/lib/accounts/grades';
import {
  finalGrade,
  formatGpa,
  PERIODS,
  periodsForTerm,
  roundHalfUp,
  type GpaBreakdown,
  type GradeValue,
} from '@/lib/grades/grade-math';
import { YEAR_STATE_LABELS } from '@/lib/journey/year-state';
import type { GradeRowCourse } from './CourseGradeRow';
import { DEFAULT_GRADING } from './YearGrades';

// The Grades page to read, not to type in (that's YearGrades): this year by marking period,
// then each finished year's finals. Also what prints. Pure props, no account code.

export interface GradesYear {
  grade: 9 | 10 | 11 | 12;
  state: 'completed' | 'in-progress';
  courses: GradeRowCourse[];
}

const LINK = 'py-2 text-[15px] font-semibold text-mountie-blue hover:underline print:hidden';

/** The newest marking period with a grade in it, or null. */
export function latestPeriod(courses: GradeRowCourse[], data: ChildGrades): number | null {
  const filled = PERIODS.map((p, i) =>
    courses.some((c) => {
      const { quarterPeriod } = data.grading.get(c.id) ?? DEFAULT_GRADING;
      return periodsForTerm(c.term, quarterPeriod).includes(p) && data.grades.get(c.id)?.[p] !== undefined;
    })
      ? i + 1
      : 0,
  );
  return Math.max(...filled) || null;
}

export function GradesView({
  years,
  data,
  gpa,
  onEdit,
}: {
  /** Newest first, without empty years. */
  years: GradesYear[];
  data: ChildGrades;
  gpa: GpaBreakdown;
  onEdit: () => void;
}) {
  const firstFinished = years.find((y) => y.state === 'completed');
  const printOn = firstFinished ?? years[0];
  return (
    <div className="grades-years">
      {years.map((y, i) => (
        <section key={y.grade} aria-labelledby={`grades-${y.grade}`} className="mb-12 break-inside-avoid print:mb-0 print:text-[14px]">
          <div className="flex items-baseline gap-2.5">
            <h2 id={`grades-${y.grade}`} className="text-3xl leading-none font-[family-name:var(--font-heading)]">
              Grade {y.grade}
            </h2>
            <span className="text-[14px] text-text-muted">{YEAR_STATE_LABELS[y.state]}</span>
            <span className="ml-auto flex gap-5">
              {i === 0 && (
                <button type="button" onClick={onEdit} className={LINK}>
                  Edit grades
                </button>
              )}
              {y === printOn && (
                <button type="button" onClick={() => window.print()} className={LINK}>
                  {years.length > 1 ? 'Print all years' : 'Print'}
                </button>
              )}
            </span>
          </div>
          <YearTable year={y} data={data} />
          <p className="mt-3 print:mt-1 flex justify-between text-[14px] text-text-muted">
            <span>{y.courses.reduce((sum, c) => sum + c.credits, 0)} credits</span>
            {gpa.byGrade[y.grade] && (
              <span>
                GPA <span className="font-semibold text-text">{formatGpa(gpa.byGrade[y.grade])}</span>
              </span>
            )}
          </p>
        </section>
      ))}
    </div>
  );
}

const HEAD = 'border-b-2 border-text py-2 print:py-1 text-right text-[13px] font-normal text-text-muted';
const CELL = 'py-3 pl-2 text-right align-baseline whitespace-nowrap sm:pl-6 print:pl-3 print:py-0.5';

function YearTable({ year, data }: { year: GradesYear; data: ChildGrades }) {
  const now = year.state === 'in-progress';
  return (
    <table className="w-full border-collapse text-[15px] tabular-nums sm:text-base print:text-[15px]">
      <thead>
        <tr>
          <th scope="col" className={`${HEAD} text-left!`}>
            Course
          </th>
          {now ? (
            PERIODS.map((p) => (
              <th key={p} scope="col" className={`${HEAD} pl-2 sm:w-20 print:w-12`}>
                {p}
              </th>
            ))
          ) : (
            <th scope="col" className={`${HEAD} pl-2 sm:w-24 print:w-16`}>
              Credits
            </th>
          )}
          <th scope="col" className={`${HEAD} pl-2 sm:w-28 print:w-20`}>
            {now ? 'So far' : 'Final'}
          </th>
        </tr>
      </thead>
      <tbody>
        {year.courses.map((c) => {
          const grading = data.grading.get(c.id) ?? DEFAULT_GRADING;
          const grades = data.grades.get(c.id) ?? {};
          const periods = periodsForTerm(c.term, grading.quarterPeriod);
          const final = finalGrade({ grades, term: c.term, ...grading });
          return (
            <tr key={c.id} className="border-b border-border">
              <th scope="row" className="py-3 text-left font-normal print:py-0.5">
                <span className="flex items-baseline gap-2">
                  <DeptDot department={c.department} />
                  <span className="min-w-0">
                    {c.name}
                    {!grading.countsInGpa && <span className="block text-[13px] text-text-muted">Not in GPA</span>}
                  </span>
                </span>
              </th>
              {now ? (
                PERIODS.map((p) => (
                  <td key={p} className={CELL}>
                    {/* Blank when the course doesn't meet then; a dash while the grade is still to come. */}
                    {periods.includes(p) && <Mark value={grades[p]} />}
                  </td>
                ))
              ) : (
                <td className={CELL}>{c.credits}</td>
              )}
              <td className={CELL}>
                {final ? (
                  <>
                    {final.percent !== null && `${final.percent} `}
                    <span className="inline-block w-[1.1em] text-center font-bold">{final.letter}</span>
                  </>
                ) : (
                  <Mark value={undefined} />
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** A whole number, as the final is worked out from; Edit shows what was typed. */
function Mark({ value }: { value: GradeValue | undefined }) {
  if (value === undefined) {
    return (
      <>
        <span aria-hidden="true" className="text-text-muted/60">
          –
        </span>
        <span className="sr-only">No grade yet</span>
      </>
    );
  }
  return <>{typeof value === 'number' ? roundHalfUp(value) : value}</>;
}
