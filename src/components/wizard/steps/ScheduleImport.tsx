"use client";

import { useEffect, useRef, useState } from 'react';
import { validateCustomCourse } from '@/components/journey/CustomCourseForm';
import { DeptDot } from '@/components/shared/DeptDot';
import { matchSchedule, scheduleGrade, type ScheduleLine } from '@/lib/genesis/match';
import { readPdf } from '@/lib/genesis/read-pdf';
import { parseSchedule, type ParsedSchedule } from '@/lib/genesis/schedule';
import type { CustomCourseInput } from '@/lib/journey/child-plan-controls';
import { courseLabel } from '@/lib/journey/course-label';
import { schoolYearEnd } from '@/lib/school-year';

// Fills in this year from the schedule PDF Genesis gives parents. The file is read here, in the
// browser, and never sent anywhere. Optional everywhere it appears.

/** The one quiet line that offers it. */
export function ScheduleOffer({ onFile, label = 'Fill this in for me' }: { onFile: (file: File) => void; label?: string }) {
  return (
    <div className="text-[15px] text-text-muted">
      Have the schedule PDF from Genesis? <FileLink onFile={onFile} label={label} />
      <p className="text-[13px]">It&apos;s read on your device and never uploaded.</p>
    </div>
  );
}

function FileLink({ onFile, label }: { onFile: (file: File) => void; label: string }) {
  return (
    <label className="relative inline-block cursor-pointer rounded py-2 text-[15px] font-medium text-mountie-blue hover:underline focus-within:ring-2 focus-within:ring-mountie-blue/40">
      {label}
      <input
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Cleared so the same file can be chosen again.
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

export interface ScheduleAdds {
  courseIds: string[];
  custom: CustomCourseInput[];
  /** The schedule has gym or health on it. */
  gym: boolean;
}

/** Where a course already is: `skip` when it stays there, otherwise it moves to this year. */
export type AlreadyPlanned = (courseId: string) => { grade: number; skip: boolean } | null;

const PROBLEMS: Record<Exclude<ParsedSchedule['kind'], 'schedule'>, string> = {
  'report-card': 'This is a report card. Choose the schedule PDF.',
  interim: 'This is an interim report. Choose the schedule PDF.',
  unreadable: "We couldn't read this file. You can still add courses by hand.",
};

const schoolYear = (end: number) => `${end - 1}–${String(end).slice(2)}`;

export function ScheduleReview({
  file,
  grade,
  planned,
  allowCustom,
  onFile,
  onAdd,
  onCancel,
}: {
  file: File;
  /** This year. */
  grade: number;
  planned: AlreadyPlanned;
  /** Signed in: a course we don't list can be added with its credits. */
  allowCustom: boolean;
  onFile: (file: File) => void;
  onAdd: (adds: ScheduleAdds) => void;
  onCancel: () => void;
}) {
  const [parsed, setParsed] = useState<ParsedSchedule | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let live = true;
    readPdf(file)
      .then(parseSchedule)
      .catch((): ParsedSchedule => ({ kind: 'unreadable' }))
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
  let problem: string | null = null;
  if (parsed && parsed.kind !== 'schedule') problem = PROBLEMS[parsed.kind];
  else if (parsed?.kind === 'schedule' && parsed.yearEnd !== null && parsed.yearEnd !== thisYear) {
    problem = `This schedule is from ${schoolYear(parsed.yearEnd)}. Choose one from ${schoolYear(thisYear)}.`;
  }

  return (
    <section aria-labelledby="schedule-import" aria-busy={!parsed}>
      <h2
        id="schedule-import"
        ref={heading}
        tabIndex={-1}
        className="text-4xl leading-none font-[family-name:var(--font-heading)] outline-none!"
      >
        From the schedule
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
      {parsed?.kind === 'schedule' && !problem && (
        <ReviewList
          lines={matchSchedule(parsed.courses)}
          fileGrade={scheduleGrade(parsed.courses)}
          grade={grade}
          planned={planned}
          allowCustom={allowCustom}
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

function ReviewList({
  lines,
  fileGrade,
  grade,
  planned,
  allowCustom,
  onAdd,
  onCancel,
}: {
  lines: ScheduleLine[];
  fileGrade: number | null;
  grade: number;
  planned: AlreadyPlanned;
  allowCustom: boolean;
  onAdd: (adds: ScheduleAdds) => void;
  onCancel: () => void;
}) {
  const [versions, setVersions] = useState<Record<string, string>>({});
  const [credits, setCredits] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);

  const idOf = (line: ScheduleLine) => {
    if (line.kind === 'match') return line.course.id;
    return line.kind === 'choice' ? (versions[line.name] ?? line.options[0].id) : null;
  };
  const courseIds = lines.flatMap((line) => {
    const id = idOf(line);
    return id && !planned(id)?.skip ? [id] : [];
  });
  // Blank credits leave the course out.
  const custom = lines.flatMap((line) =>
    line.kind === 'unknown' && allowCustom && credits[line.name]?.trim()
      ? [{ name: line.name, result: validateCustomCourse({ ...line, credits: credits[line.name] }) }]
      : [],
  );
  const count = courseIds.length + custom.length;

  const submit = () => {
    setChecked(true);
    const courses = custom.flatMap(({ result }) => (result.course ? [result.course] : []));
    if (courses.length < custom.length) return;
    onAdd({ courseIds, custom: courses, gym: lines.some((l) => l.kind === 'gym') });
  };

  return (
    <>
      <p className="mt-3 text-text-muted">Nothing is added until you press the button.</p>
      {fileGrade !== null && fileGrade !== grade && (
        <p role="alert" className="mt-4 rounded-lg bg-warn-bg px-3 py-2.5 text-[15px] text-warn">
          This looks like a {fileGrade}th grade schedule, and you&apos;re adding it to grade {grade}.
        </p>
      )}
      <div className="mt-6 flex items-baseline justify-between border-b-2 border-text pb-1.5" aria-hidden="true">
        <span className="text-3xl leading-none font-[family-name:var(--font-heading)]">Grade {grade}</span>
        <span className="text-[13px] text-text-muted">This year</span>
      </div>
      <ul aria-label="Courses on the schedule">
        {lines.map((line) => {
          const id = idOf(line);
          const where = id ? planned(id) : null;
          const errors = custom.find((c) => c.name === line.name)?.result.errors;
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
                <span className="flex items-center gap-2">
                  <DeptDot department="health-pe" />
                  {line.name}
                </span>
              )}
              {line.kind === 'choice' && (
                <>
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
                </>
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
              {where && (
                <span className="text-[13px] text-text-muted">
                  {where.skip ? `Already in grade ${where.grade}` : `Moves from grade ${where.grade}`}
                </span>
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
          {count === 0 ? 'Done' : `Add ${count} course${count === 1 ? '' : 's'}`}
        </button>
        <CancelLink onCancel={onCancel} />
      </div>
    </>
  );
}
