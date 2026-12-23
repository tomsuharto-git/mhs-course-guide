"use client";

import { useEffect, useRef, useState } from 'react';
import { validateCustomCourse } from '@/components/journey/CustomCourseForm';
import { HEALTH_AUTO_COURSES as HEALTH_ID } from '@/data/wizard/health-auto';
import type { Course } from '@/data/types';
import { DeptDot } from '@/components/shared/DeptDot';
import type { ImportAdds } from '@/lib/genesis/apply-import';
import { compareMarks, countMarks, marksText, mergeMarks } from '@/lib/genesis/compare-marks';
import { gymPart, matchSchedule, nameKey, scheduleGrade, type ScheduleLine } from '@/lib/genesis/match';
import { readPdf } from '@/lib/genesis/read-pdf';
import { parseGenesis, termOfMarks, type Marks, type ParsedCard, type ParsedFile } from '@/lib/genesis/report-card';
import type { ParsedSchedule } from '@/lib/genesis/schedule';
import { courseLabel } from '@/lib/journey/course-label';
import { schoolYearEnd } from '@/lib/school-year';
import { FileLink } from './GenesisGuide';

// Shows what a report card or schedule PDF would add, before anything is added. The file is
// read here, in the browser, and never sent anywhere.

/** Where a course already is: `skip` when it stays there, otherwise it moves to `grade`. */
export type AlreadyPlanned = (courseId: string, grade: number) => { grade: number; skip: boolean } | null;

type Readable = ParsedCard | Extract<ParsedSchedule, { kind: 'schedule' }>;

const PROBLEMS = {
  interim: 'This is an interim report. Choose a report card, or the schedule.',
  unreadable: "We couldn't read this file. Choose a report card, or the List schedule (not Bell). You can also enter everything by hand.",
};

const schoolYear = (end: number) => `${end - 1}–${String(end).slice(2)}`;

export function ImportReview({
  file,
  grade,
  planned,
  allowCustom,
  marksOf,
  onFile,
  onAdd,
  onCancel,
}: {
  file: File;
  /** The grade the student is in this year. */
  grade: number;
  planned: AlreadyPlanned;
  /** Signed in: a course we don't list can be added with its credits. */
  allowCustom: boolean;
  /** Signed in: the grades a course has now. Without it, grades on the file are left out. */
  marksOf?: (grade: number, courseId: string) => Marks | null;
  onFile: (file: File) => void;
  onAdd: (adds: ImportAdds) => void;
  onCancel: () => void;
}) {
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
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

  const thisYear = schoolYearEnd(new Date());
  let ready: Readable | null = null;
  let into = grade;
  let problem: string | null = null;
  if (parsed?.kind === 'interim' || parsed?.kind === 'unreadable') problem = PROBLEMS[parsed.kind];
  else if (parsed) {
    const yearEnd = parsed.yearEnd ?? thisYear;
    into = grade - (thisYear - yearEnd);
    if (parsed.kind === 'schedule' && yearEnd !== thisYear) {
      problem = `This schedule is from ${schoolYear(yearEnd)}. Choose one from ${schoolYear(thisYear)}.`;
    } else if (yearEnd > thisYear) {
      problem = `This report card is from ${schoolYear(yearEnd)}, which hasn't started.`;
    } else if (into < 9) {
      problem = `This report card is from ${schoolYear(yearEnd)}, before high school.`;
    } else ready = parsed;
  }

  return (
    <section aria-labelledby="genesis-import" aria-busy={!parsed}>
      <h2
        id="genesis-import"
        ref={heading}
        tabIndex={-1}
        className="text-4xl leading-none font-[family-name:var(--font-heading)] outline-none!"
      >
        {ready ? (ready.kind === 'schedule' ? 'From the schedule' : 'From the report card') : 'From Genesis'}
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
      {ready && (
        <ReviewList
          parsed={ready}
          grade={into}
          thisYear={into === grade}
          planned={(id) => planned(id, into)}
          allowCustom={allowCustom}
          marksOf={marksOf && ((id) => marksOf(into, id))}
          onAdd={onAdd}
          onCancel={onCancel}
        />
      )}
    </section>
  );
}

function CancelLink({ onCancel }: { onCancel: () => void }) {
  return (
    <button type="button" onClick={onCancel} className="py-2 text-[15px] text-text-muted hover:text-text hover:underline">
      Cancel
    </button>
  );
}

const fieldClass = 'rounded-lg border border-border bg-white px-2 py-2 text-base text-text sm:text-[15px]';

/** The card's courses in the schedule's shape, and each course's grades by name. */
function linesOf(parsed: Readable): { lines: ScheduleLine[]; fileGrade: number | null; marks: Map<string, Marks>; gym: ImportAdds['gymMarks'] } {
  const marks = new Map<string, Marks>();
  const gym: ImportAdds['gymMarks'] = { health: null, pe: null };
  if (parsed.kind === 'schedule') {
    return { lines: matchSchedule(parsed.courses), fileGrade: scheduleGrade(parsed.courses), marks, gym };
  }
  for (const { name, grades, final } of parsed.courses) {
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
    parsed.courses.map(({ name }) => ({ name, term: termOfMarks(marks.get(nameKey(name))?.grades ?? {}) })),
  );
  // Which half it ran in is no reason to call an unlisted course a semester one.
  return {
    lines: lines.map((l) => (l.kind === 'unknown' ? { ...l, term: 'full-year' } : l)),
    fileGrade: parsed.grade,
    marks,
    gym,
  };
}

/** A course in two versions: the one already in this year, or the regular one. */
function alreadyHere(options: Course[], planned: (id: string) => { grade: number } | null, grade: number): string {
  return (options.find((c) => planned(c.id)?.grade === grade) ?? options[0]).id;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function ReviewList({
  parsed,
  grade,
  thisYear,
  planned,
  allowCustom,
  marksOf,
  onAdd,
  onCancel,
}: {
  parsed: Readable;
  /** The year this file goes into. */
  grade: number;
  thisYear: boolean;
  planned: (courseId: string) => { grade: number; skip: boolean } | null;
  allowCustom: boolean;
  marksOf?: (courseId: string) => Marks | null;
  onAdd: (adds: ImportAdds) => void;
  onCancel: () => void;
}) {
  const [versions, setVersions] = useState<Record<string, string>>({});
  const [credits, setCredits] = useState<Record<string, string>>({});
  /** Lines whose grades differ, where the parent chose the report card's. */
  const [useCard, setUseCard] = useState<Record<string, boolean>>({});
  const [checked, setChecked] = useState(false);
  const { lines, fileGrade, marks, gym } = linesOf(parsed);

  const compare = (key: string, card: Marks | null | undefined, id: string | null) => {
    if (!card || !marksOf) return null;
    const { missing, different, mine } = compareMarks(card, id ? marksOf(id) : null);
    const save = useCard[key] ? mergeMarks(missing, different) : missing;
    return { different, mine, save: countMarks(save) > 0 ? save : null };
  };
  const rows = lines.map((line) => {
    const id =
      line.kind === 'match' ? line.course.id : line.kind === 'choice' ? (versions[line.name] ?? alreadyHere(line.options, planned, grade)) : null;
    const where = id ? planned(id) : null;
    // In another year already: it stays there, and so do its grades.
    const elsewhere = where !== null && where.skip && where.grade !== grade;
    const card = elsewhere ? null : marks.get(nameKey(line.name));
    return { line, id, where, elsewhere, card, compared: compare(line.name, card, id) };
  });
  const healthId = `health:${grade}`;
  const health = compare(healthId, gym.health, HEALTH_ID[grade]);
  const pe = compare('pe', gym.pe, `pe-year-${grade}`);

  // Blank credits leave the course out.
  const custom = rows.flatMap(({ line, compared }) =>
    line.kind === 'unknown' && allowCustom && credits[line.name]?.trim()
      ? [{ name: line.name, marks: compared?.save ?? null, result: validateCustomCourse({ ...line, credits: credits[line.name] }) }]
      : [],
  );
  const courses: ImportAdds['courses'] = rows.flatMap(({ line, id, where, elsewhere, compared }) => {
    if (!id || elsewhere || line.kind === 'gym' || line.kind === 'unknown') return [];
    const save = compared?.save ?? null;
    if (where?.grade === grade && !save) return [];
    return [{ id, semester: line.term === 'S1' ? 's1' : line.term === 'S2' ? 's2' : null, marks: save }];
  });
  const newCourses = courses.filter((c) => planned(c.id)?.grade !== grade).length + custom.length;
  const newGrades = [...courses, ...custom, { marks: health?.save ?? null }, { marks: pe?.save ?? null }].reduce(
    (n, { marks: m }) => n + (m ? countMarks(m) : 0),
    0,
  );

  const submit = () => {
    setChecked(true);
    const valid = custom.flatMap(({ result, marks: m }) => (result.course ? [{ course: result.course, marks: m }] : []));
    if (valid.length < custom.length) return;
    onAdd({
      grade,
      courses,
      custom: valid,
      gym: lines.some((l) => l.kind === 'gym'),
      gymMarks: { health: health?.save ?? null, pe: pe?.save ?? null },
    });
  };

  const parts = [...(newCourses > 0 ? [plural(newCourses, 'course')] : []), ...(newGrades > 0 ? [plural(newGrades, 'grade')] : [])];

  return (
    <>
      <p className="mt-3 text-text-muted">Nothing is added until you press the button.</p>
      {fileGrade !== null && fileGrade !== grade && (
        <p role="alert" className="mt-4 rounded-lg bg-warn-bg px-3 py-2.5 text-[15px] text-warn">
          This looks like a {fileGrade}th grade {parsed.kind === 'schedule' ? 'schedule' : 'report card'}, and you&apos;re
          adding it to grade {grade}.
        </p>
      )}
      <div className="mt-6 flex items-baseline justify-between border-b-2 border-text pb-1.5" aria-hidden="true">
        <span className="text-3xl leading-none font-[family-name:var(--font-heading)]">Grade {grade}</span>
        <span className="text-[13px] text-text-muted">{thisYear ? 'This year' : 'Finished'}</span>
      </div>
      <ul aria-label={`Courses on the ${parsed.kind === 'schedule' ? 'schedule' : 'report card'}`}>
        {rows.map(({ line, id, where, card, compared }) => {
          const errors = custom.find((c) => c.name === line.name)?.result.errors;
          const leftOut = line.kind === 'unknown' && (!allowCustom || !credits[line.name]?.trim());
          return (
            <li
              key={`${line.kind}-${line.name}`}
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
                  {marksOf && (gym.pe || gym.health) && (
                    <span className="text-right text-[15px]">
                      {gym.pe && <span className="block">Gym {marksText(gym.pe)}</span>}
                      {gym.health && <span className="block">Health {marksText(gym.health)}</span>}
                    </span>
                  )}
                  {pe && <Differs name="gym" compared={pe} useCard={!!useCard.pe} onChange={(v) => setUseCard((p) => ({ ...p, pe: v }))} />}
                  {health && (
                    <Differs name="health" compared={health} useCard={!!useCard[healthId]} onChange={(v) => setUseCard((p) => ({ ...p, [healthId]: v }))} />
                  )}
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
                      onChange={(e) => setVersions((prev) => ({ ...prev, [line.name]: e.target.value }))}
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
                        value={credits[line.name] ?? ''}
                        onChange={(e) => setCredits((prev) => ({ ...prev, [line.name]: e.target.value }))}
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
              {marksOf && card && <span className={leftOut ? 'text-text-muted' : ''}>{marksText(card)}</span>}
              {where && (where.grade !== grade || parsed.kind === 'schedule') && (
                <span className="text-[13px] text-text-muted">
                  {where.skip ? `Already in grade ${where.grade}` : `Moves from grade ${where.grade}`}
                </span>
              )}
              {compared && (
                <Differs
                  name={line.name}
                  compared={compared}
                  useCard={!!useCard[line.name]}
                  onChange={(v) => setUseCard((prev) => ({ ...prev, [line.name]: v }))}
                />
              )}
            </li>
          );
        })}
      </ul>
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
  compared: { different, mine },
  useCard,
  onChange,
}: {
  name: string;
  compared: { different: Marks; mine: Marks };
  useCard: boolean;
  onChange: (useCard: boolean) => void;
}) {
  if (countMarks(different) === 0) return null;
  return (
    <span className="flex basis-full flex-wrap items-center gap-2 text-[13px] text-text-muted">
      Different from what you have
      <select
        aria-label={`Which grades to keep for ${name}`}
        value={useCard ? 'card' : 'mine'}
        onChange={(e) => onChange(e.target.value === 'card')}
        className={fieldClass}
      >
        <option value="mine">Keep yours: {marksText(mine)}</option>
        <option value="card">Use the report card: {marksText(different)}</option>
      </select>
    </span>
  );
}
