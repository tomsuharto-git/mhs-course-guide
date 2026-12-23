"use client";

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { validateCustomCourse } from '@/components/journey/CustomCourseForm';
import { HEALTH_AUTO_COURSES as HEALTH_ID } from '@/data/wizard/health-auto';
import type { Course } from '@/data/types';
import { DeptDot } from '@/components/shared/DeptDot';
import type { ImportAdds } from '@/lib/genesis/apply-import';
import { compareMarks, countMarks, marksText, mergeMarks } from '@/lib/genesis/compare-marks';
import { gymPart, matchSchedule, nameKey, scheduleGrade, tidyName, type ScheduleLine } from '@/lib/genesis/match';
import { readPdf } from '@/lib/genesis/read-pdf';
import { parseGenesis, termOfMarks, type CardCourse, type Marks, type ParsedFile } from '@/lib/genesis/report-card';
import { courseLabel } from '@/lib/journey/course-label';
import { schoolYearEnd } from '@/lib/school-year';
import { FileLink, type GenesisFile } from './GenesisGuide';

// Shows what a Grade Summary or course history PDF would add, before anything is added. The file is
// read here, in the browser, and never sent anywhere.

/** Where a course already is: `skip` when it stays there, otherwise it moves to `grade`. */
export type AlreadyPlanned = (courseId: string, grade: number) => { grade: number; skip: boolean } | null;

const TITLES: Record<GenesisFile, string> = {
  gradebook: 'From the Gradebook',
  history: 'From the course history',
};

const FILES: Record<Exclude<ParsedFile['kind'], 'unreadable'>, string> = {
  gradebook: 'the Grade Summary',
  schedule: 'the schedule',
  'report-card': 'a report card',
  history: 'the course history',
  interim: 'an interim report',
};

const whose = (name: string) => `${name}’s`;

/** One school year's worth of what the file says. */
interface YearLines {
  grade: number;
  lines: ScheduleLine[];
  /** The grade level printed in the file, when it might disagree. */
  fileGrade: number | null;
  marks: Map<string, Marks>;
  gym: ImportAdds['gymMarks'];
  /** The file says when each course runs. */
  terms: boolean;
  /** Percentages straight from the Gradebook, so newer ones replace older ones. */
  exact: boolean;
  /** Taken, but no credit earned. */
  noCredit: string[];
}

const schoolYear = (end: number) => `${end - 1}–${String(end).slice(2)}`;

export function ImportReview({
  file,
  expects,
  grade,
  planned,
  allowCustom,
  childName,
  marksOf,
  askAboutGrades = false,
  onFile,
  onAdd,
  onCancel,
}: {
  file: File;
  /** Which file this step is for. Any other is refused by name. */
  expects: GenesisFile;
  /** The grade the student is in this year. */
  grade: number;
  planned: AlreadyPlanned;
  /** Signed in: a course we don't list can be added with its credits. */
  allowCustom: boolean;
  /** Signed in: whose plan this goes into. We never read the name in the file, so the parent checks. */
  childName?: string;
  /** Signed in: the grades a course has now. Without it, grades in the file are left out. */
  marksOf?: (grade: number, courseId: string) => Marks | null;
  /** Grades are an extra here: left out unless the parent ticks the box. */
  askAboutGrades?: boolean;
  onFile: (file: File) => void;
  /** One entry per school year in the file. */
  onAdd: (adds: ImportAdds[]) => void;
  onCancel: () => void;
}) {
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
  const [keepGrades, setKeepGrades] = useState(!askAboutGrades);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let live = true;
    readPdf(file)
      .then(parseGenesis)
      .catch((): ParsedFile => ({ kind: 'unreadable' }))
      .then((result) => {
        if (!live) return;
        setParsed(result);
        heading.current?.focus();
      });
    return () => {
      live = false;
    };
  }, [file]);

  const read = parsed && yearsOf(parsed, expects, grade);
  const problem = read && 'problem' in read ? read.problem : null;
  const ready = read && 'years' in read ? read : null;

  return (
    <section aria-labelledby="genesis-import" aria-busy={!parsed}>
      <h2
        id="genesis-import"
        ref={heading}
        tabIndex={-1}
        className="text-4xl leading-none font-[family-name:var(--font-heading)] outline-none!"
      >
        {TITLES[expects]}
      </h2>
      {!parsed && (
        <p role="status" className="mt-4 text-text-muted">
          Reading the file…
        </p>
      )}
      {problem && (
        <>
          <p role="alert" className="mt-4">
            {problem}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-5">
            <FileLink onFile={onFile} label="Choose another file" />
            <CancelLink onCancel={onCancel} />
          </div>
        </>
      )}
      {ready && childName && (
        <p className="mt-3">
          Adding to <span className="font-semibold">{whose(childName)}</span> plan. Check that these are {whose(childName)} courses.
        </p>
      )}
      {ready && (
        <ReviewList
          source={expects}
          years={ready.years}
          now={grade}
          planned={planned}
          allowCustom={allowCustom}
          marksOf={keepGrades ? marksOf : undefined}
          extra={
            askAboutGrades &&
            marksOf && (
              <label className="mt-6 flex items-start gap-2.5 text-[15px]">
                <input
                  type="checkbox"
                  checked={keepGrades}
                  onChange={(e) => setKeepGrades(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-mountie-blue"
                />
                <span>
                  {expects === 'history' ? 'Keep the final grades too' : 'Keep the grades too'}
                  <span className="block text-[13px] text-text-muted">Optional. We&apos;ll check them against what later courses ask for.</span>
                </span>
              </label>
            )
          }
          onAdd={onAdd}
          onCancel={onCancel}
        />
      )}
    </section>
  );
}

/** The years a file covers, or why it can't be used. `now` is the student's grade this year. */
function yearsOf(parsed: ParsedFile, expects: GenesisFile, now: number): { years: YearLines[] } | { problem: string } {
  if (parsed.kind === 'unreadable') {
    const which = expects === 'gradebook' ? 'Gradebook, then Grade Summary' : 'Grading, then Grade History';
    return { problem: `We couldn't read this file. In Genesis, check that you printed ${which}. You can also enter everything by hand.` };
  }
  // A schedule or report card is the wrong page, but it's about this year too, so it's used for what it has.
  const thisYearFile = parsed.kind === 'gradebook' || parsed.kind === 'schedule' || parsed.kind === 'report-card';
  if (expects === 'gradebook' ? !thisYearFile : parsed.kind !== expects) {
    return { problem: `This is ${FILES[parsed.kind]}. This step needs ${FILES[expects]}${expects === 'gradebook' ? ', from Gradebook' : ''}.` };
  }
  if (parsed.kind === 'interim') return { problem: 'This is an interim report.' };
  if (parsed.kind === 'history') {
    const years = [9, 10, 11, 12]
      .filter((g) => g <= now)
      .flatMap((g) => {
        const mine = parsed.courses.filter((c) => c.grade === g);
        const passed = mine.filter((c) => c.earned);
        const noCredit = mine.filter((c) => !c.earned).map((c) => tidyName(c.name));
        return mine.length > 0
          ? [{ grade: g, fileGrade: null, noCredit, terms: false, exact: false, ...linesOf(passed.map(({ name, final }) => ({ name, grades: {}, final }))) }]
          : [];
      });
    return years.length > 0 ? { years } : { problem: 'This course history has no high school courses yet.' };
  }
  if (parsed.kind === 'gradebook') {
    const fileGrade = scheduleGrade(parsed.courses);
    return { years: [{ grade: now, fileGrade, noCredit: [], terms: true, exact: true, ...linesOf(parsed.courses) }] };
  }
  const thisYear = schoolYearEnd(new Date());
  const yearEnd = parsed.yearEnd ?? thisYear;
  const into = now - (thisYear - yearEnd);
  if (parsed.kind === 'schedule') {
    if (yearEnd !== thisYear) return { problem: `This schedule is from ${schoolYear(yearEnd)}. Choose one from ${schoolYear(thisYear)}.` };
    const lines = matchSchedule(parsed.courses);
    const gym = { health: null, pe: null };
    return { years: [{ grade: now, lines, fileGrade: scheduleGrade(parsed.courses), marks: new Map(), gym, noCredit: [], terms: true, exact: false }] };
  }
  if (yearEnd > thisYear) return { problem: `This report card is from ${schoolYear(yearEnd)}, which hasn't started.` };
  if (into < 9) return { problem: `This report card is from ${schoolYear(yearEnd)}, before high school.` };
  return { years: [{ grade: into, fileGrade: parsed.grade, noCredit: [], terms: false, exact: false, ...linesOf(parsed.courses) }] };
}

/** Courses with grades, in the schedule's shape, and each course's grades by name. */
function linesOf(courses: (CardCourse & { term?: string })[]): Pick<YearLines, 'lines' | 'marks' | 'gym'> {
  const marks = new Map<string, Marks>();
  const gym: ImportAdds['gymMarks'] = { health: null, pe: null };
  for (const { name, grades, final } of courses) {
    const mine = { grades, final };
    if (countMarks(mine) === 0) continue;
    const part = gymPart(name);
    // Gym is several quarter courses in Genesis: their grades sit in different marking periods.
    if (part) gym[part] = gym[part] ? mergeMarks(gym[part], mine) : mine;
    else {
      const key = nameKey(name);
      const before = marks.get(key);
      marks.set(key, before ? mergeMarks(before, mine) : mine);
    }
  }
  const lines = matchSchedule(
    courses.map(({ name, term }) => ({ name, term: term ?? termOfMarks(marks.get(nameKey(name))?.grades ?? {}) })),
  );
  if (courses.some((c) => c.term)) return { lines, marks, gym };
  // Which half it ran in is no reason to call an unlisted course a semester one.
  return { lines: lines.map((l) => (l.kind === 'unknown' ? { ...l, term: 'full-year' } : l)), marks, gym };
}

function CancelLink({ onCancel }: { onCancel: () => void }) {
  return (
    <button type="button" onClick={onCancel} className="py-2 text-[15px] text-text-muted hover:text-text hover:underline">
      Cancel
    </button>
  );
}

const fieldClass = 'rounded-lg border border-border bg-white px-2 py-2 text-base text-text sm:text-[15px]';

/** A course in two versions: the one already in this year, or the regular one. */
function alreadyHere(options: Course[], planned: (id: string) => { grade: number } | null, grade: number): string {
  return (options.find((c) => planned(c.id)?.grade === grade) ?? options[0]).id;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Which half of the year a schedule's S1 or S2 course is in. */
export function semesterLabel(term: string | null | undefined): string | null {
  const t = term?.toLowerCase();
  return t === 's1' ? 'First semester' : t === 's2' ? 'Second semester' : null;
}

const lineKey = (grade: number, name: string) => `${grade}:${name}`;

function ReviewList({
  source,
  extra,
  years,
  now,
  planned,
  allowCustom,
  marksOf,
  onAdd,
  onCancel,
}: {
  source: GenesisFile;
  /** Shown above the button. */
  extra?: ReactNode;
  years: YearLines[];
  now: number;
  planned: AlreadyPlanned;
  allowCustom: boolean;
  marksOf?: (grade: number, courseId: string) => Marks | null;
  onAdd: (adds: ImportAdds[]) => void;
  onCancel: () => void;
}) {
  // All keyed by lineKey.
  const [versions, setVersions] = useState<Record<string, string>>({});
  const [credits, setCredits] = useState<Record<string, string>>({});
  /** Lines whose grades differ, where the parent chose the file's. */
  const [useFile, setUseFile] = useState<Record<string, boolean>>({});
  const [checked, setChecked] = useState(false);

  // The same course in two years of one file was taken twice, so it goes in both.
  const inFile = (grade: number, id: string) =>
    years.some((y) => y.grade === grade && y.lines.some((l) => (l.kind === 'match' ? l.course.id === id : l.kind === 'choice' && l.options.some((o) => o.id === id))));

  const compare = (key: string, printed: Marks | null | undefined, grade: number, id: string | null, exact: boolean) => {
    if (!printed || !marksOf) return null;
    const { missing, different, mine } = compareMarks(printed, id ? marksOf(grade, id) : null, exact);
    const save = exact || useFile[key] ? mergeMarks(missing, different) : missing;
    return { key, exact, different, mine, save: countMarks(save) > 0 ? save : null };
  };

  const reviewed = years.map((year) => {
    const { grade } = year;
    const at = (id: string) => planned(id, grade);
    const rows = year.lines.map((line) => {
      const key = lineKey(grade, line.name);
      const id = line.kind === 'match' ? line.course.id : line.kind === 'choice' ? (versions[key] ?? alreadyHere(line.options, at, grade)) : null;
      const found = id ? at(id) : null;
      const where = id && found && found.grade !== grade && inFile(found.grade, id) ? null : found;
      // In another finished year already: it stays there, and so do its grades.
      const elsewhere = where !== null && where.skip && where.grade !== grade;
      const printed = elsewhere ? null : year.marks.get(nameKey(line.name));
      return { key, line, id, where, elsewhere, printed, compared: compare(key, printed, grade, id, year.exact) };
    });
    const health = compare(lineKey(grade, 'health'), year.gym.health, grade, HEALTH_ID[grade], year.exact);
    const pe = compare(lineKey(grade, 'gym'), year.gym.pe, grade, `pe-year-${grade}`, year.exact);
    // Blank credits leave the course out.
    const custom = rows.flatMap(({ key, line, compared }) =>
      line.kind === 'unknown' && allowCustom && credits[key]?.trim()
        ? [{ key, marks: compared?.save ?? null, result: validateCustomCourse({ ...line, credits: credits[key] }) }]
        : [],
    );
    const courses: ImportAdds['courses'] = rows.flatMap(({ line, id, where, elsewhere, compared }) => {
      if (!id || elsewhere || line.kind === 'gym' || line.kind === 'unknown') return [];
      const save = compared?.save ?? null;
      const semester = line.term === 'S1' ? 's1' : line.term === 'S2' ? 's2' : null;
      // Already there: only worth sending for its grades or its half of the year.
      if (where?.grade === grade && !save && !semester) return [];
      return [
        {
          id,
          movesFrom: where && !where.skip ? where.grade : null,
          semester,
          marks: save,
        },
      ];
    });
    const newCourses = rows.filter((r) => courses.some((c) => c.id === r.id) && r.where?.grade !== grade).length + custom.length;
    const newGrades = [...courses, ...custom, { marks: health?.save ?? null }, { marks: pe?.save ?? null }].reduce(
      (n, { marks }) => n + (marks ? countMarks(marks) : 0),
      0,
    );
    return { year, rows, health, pe, custom, courses, newCourses, newGrades };
  });

  const submit = () => {
    setChecked(true);
    if (reviewed.some((r) => r.custom.some(({ result }) => !result.course))) return;
    onAdd(
      reviewed.map(({ year, courses, custom, health, pe }) => ({
        grade: year.grade,
        courses,
        custom: custom.flatMap(({ result, marks }) => (result.course ? [{ course: result.course, marks }] : [])),
        gym: year.lines.some((l) => l.kind === 'gym'),
        gymMarks: { health: health?.save ?? null, pe: pe?.save ?? null },
      })),
    );
  };

  const total = (of: 'newCourses' | 'newGrades') => reviewed.reduce((n, r) => n + r[of], 0);
  const parts = [
    ...(total('newCourses') > 0 ? [plural(total('newCourses'), 'course')] : []),
    ...(total('newGrades') > 0 ? [plural(total('newGrades'), 'grade')] : []),
  ];
  const differs = (name: string, compared: ReturnType<typeof compare>) =>
    compared && (
      <Differs
        name={name}
        compared={compared}
        useFile={!!useFile[compared.key]}
        onChange={(v) => setUseFile((prev) => ({ ...prev, [compared.key]: v }))}
      />
    );

  return (
    <>
      <p className="mt-3 text-text-muted">Nothing is added until you press the button.</p>
      {reviewed.map(({ year, rows, health, pe, custom }) => (
        <div key={year.grade}>
          {year.fileGrade !== null && year.fileGrade !== year.grade && (
            <p role="alert" className="mt-4 rounded-lg bg-warn-bg px-3 py-2.5 text-[15px] text-warn">
              This looks like a {year.fileGrade}th grade file, and you&apos;re
              adding it to grade {year.grade}.
            </p>
          )}
          <div className="mt-6 flex items-baseline justify-between border-b-2 border-text pb-1.5" aria-hidden="true">
            <span className="text-3xl leading-none font-[family-name:var(--font-heading)]">Grade {year.grade}</span>
            <span className="text-[13px] text-text-muted">{year.grade === now ? 'This year' : 'Finished'}</span>
          </div>
          <ul aria-label={`Grade ${year.grade} courses in the file`}>
            {rows.map(({ key, line, id, where, printed, compared }) => {
              const errors = custom.find((c) => c.key === key)?.result.errors;
              const leftOut = line.kind === 'unknown' && (!allowCustom || !credits[key]?.trim());
              return (
                <li
                  key={`${line.kind}-${key}`}
                  className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border py-2 text-[15px]"
                >
                  {line.kind === 'match' && (
                    <span className="flex items-center gap-2">
                      <DeptDot department={line.course.department} />
                      {courseLabel(line.course)}
                    </span>
                  )}
                  {line.kind === 'gym' && (
                    <>
                      <span className="flex items-center gap-2">
                        <DeptDot department="health-pe" />
                        {line.name}
                      </span>
                      {marksOf && (year.gym.pe || year.gym.health) && (
                        <span className="text-right">
                          {year.gym.pe && <span className="block">Gym {marksText(year.gym.pe)}</span>}
                          {year.gym.health && <span className="block">Health {marksText(year.gym.health)}</span>}
                        </span>
                      )}
                      {differs('gym', pe)}
                      {differs('health', health)}
                    </>
                  )}
                  {line.kind === 'choice' && (
                    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="flex items-center gap-2">
                        <DeptDot department={line.options[0].department} />
                        {line.options[0].name}
                      </span>
                      <span className="flex items-center gap-2 text-[13px] text-text-muted">
                        Comes in two versions
                        <select
                          aria-label={`Version of ${line.options[0].name}`}
                          value={id ?? ''}
                          onChange={(e) => setVersions((prev) => ({ ...prev, [key]: e.target.value }))}
                          className={fieldClass}
                        >
                          {line.options.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.level === 'resource' ? 'Resource' : 'Academic'}
                            </option>
                          ))}
                        </select>
                      </span>
                    </span>
                  )}
                  {line.kind === 'unknown' && (
                    <>
                      <span className={allowCustom ? '' : 'text-text-muted'}>{line.name}</span>
                      {allowCustom ? (
                        <span className="flex items-center gap-2 text-[13px] text-text-muted">
                          Not in our list. Enter its credits to add it
                          <input
                            inputMode="decimal"
                            aria-label={`Credits for ${line.name}`}
                            aria-invalid={checked && !!errors}
                            value={credits[key] ?? ''}
                            onChange={(e) => setCredits((prev) => ({ ...prev, [key]: e.target.value }))}
                            className={`w-16 shrink-0 ${fieldClass}`}
                          />
                        </span>
                      ) : (
                        <span className="text-[13px] text-text-muted">Not in our list. Left out.</span>
                      )}
                      {checked && errors && (
                        <span role="alert" className="basis-full text-[13px] text-red-700">
                          {errors.credits ?? errors.name}
                        </span>
                      )}
                    </>
                  )}
                  {year.terms && line.kind !== 'gym' && semesterLabel(line.term) && (
                    <span className="text-[13px] text-text-muted">{semesterLabel(line.term)}</span>
                  )}
                  {marksOf && printed && <span className={leftOut ? 'text-text-muted' : ''}>{marksText(printed)}</span>}
                  {where && (where.grade !== year.grade || source === 'history' || !marksOf) && (
                    <span className="text-[13px] text-text-muted">
                      {where.skip ? `Already in grade ${where.grade}` : `Moves from grade ${where.grade}`}
                    </span>
                  )}
                  {differs(line.name, compared)}
                </li>
              );
            })}
            {year.noCredit.map((name) => (
              <li key={`none-${name}`} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 border-b border-border py-2 text-[15px] text-text-muted">
                {name}
                <span className="text-[13px]">No credit earned. Left out.</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {extra}
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
        <button
          type="button"
          onClick={submit}
          className="px-5 py-2.5 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark transition-colors"
        >
          {parts.length === 0 ? 'Done' : `Add ${parts.join(' and ')}`}
        </button>
        <CancelLink onCancel={onCancel} />
      </div>
    </>
  );
}

/** Grades that don't agree with what was typed: the parent says which to keep. */
function Differs({
  name,
  compared: { exact, different, mine },
  useFile,
  onChange,
}: {
  name: string;
  compared: { exact: boolean; different: Marks; mine: Marks };
  useFile: boolean;
  onChange: (useFile: boolean) => void;
}) {
  if (countMarks(different) === 0) return null;
  if (exact) return <span className="basis-full text-[13px] text-text-muted">Replaces {marksText(mine)}</span>;
  return (
    <span className="flex basis-full flex-wrap items-center gap-2 text-[13px] text-text-muted">
      Different from what you have
      <select
        aria-label={`Which grades to keep for ${name}`}
        value={useFile ? 'file' : 'mine'}
        onChange={(e) => onChange(e.target.value === 'file')}
        className={fieldClass}
      >
        <option value="mine">Keep yours: {marksText(mine)}</option>
        <option value="file">Use the one from Genesis: {marksText(different)}</option>
      </select>
    </span>
  );
}
