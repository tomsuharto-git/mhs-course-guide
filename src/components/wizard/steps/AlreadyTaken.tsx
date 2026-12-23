"use client";

import { useState } from 'react';
import { plannableCourses } from '@/data/courses';
import { DEPARTMENT_META, type Course, type Department } from '@/data/types';
import { HEALTH_AUTO_COURSES } from '@/data/wizard/health-auto';
import { CoursePicker } from '@/components/journey/CoursePicker';
import { CustomCourseForm } from '@/components/journey/CustomCourseForm';
import type { ChildPlanControls } from '@/lib/journey/child-plan-controls';
import { courseLabel } from '@/lib/journey/course-label';
import { CATALOG_LOOKUP, type CourseLookup } from '@/lib/journey/course-lookup';
import { hasPhysicalEducation } from '@/lib/journey/wizard-edits';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { GenesisStep, type GenesisFile } from '@/components/genesis/GenesisGuide';
import { ImportReview, semesterLabel, type AlreadyPlanned } from '@/components/genesis/ImportReview';
import { applyImport, type ImportAdds } from '@/lib/genesis/apply-import';

const CORE: Department[] = ['english', 'math', 'science', 'social-studies', 'world-languages'];
const joinWithAnd = (words: string[]) => words.join(', ').replace(/, (?=\S+$)/, ' and ');
const isPe = (c: Course) => c.department === 'health-pe';

interface AlreadyTakenProps {
  plan: CoursePlan;
  /** Finished years, then this year. */
  years: number[];
  finished: (grade: number) => boolean;
  /** Confirmed or graded: shown, but changed on Review. */
  locked: (grade: number, key: string) => boolean;
  addCourse: (grade: number, courseId: string) => void;
  removeCourse: (grade: number, courseId: string) => void;
  /** The main button, and what happens after it. */
  next: { label: string; note?: string };
  /** `saved`: the main button, not Skip. */
  onDone: (saved: boolean) => void;
  suspended?: boolean;
  lookup?: CourseLookup;
  child?: ChildPlanControls;
}

/**
 * The courses a 10th to 12th grader has already had, plus this year's. Every course offered
 * in the grade is listed: prerequisites don't matter for something already taken. A 9th grader
 * sees it only when they choose to fill in this year.
 */
export function AlreadyTaken({
  plan,
  years,
  finished,
  locked,
  addCourse,
  removeCourse,
  next,
  onDone,
  suspended = false,
  lookup = CATALOG_LOOKUP,
  child,
}: AlreadyTakenProps) {
  const [picking, setPicking] = useState<number | null>(null);
  const [custom, setCustom] = useState<number | null>(null);
  // `n` starts the review afresh when another file is chosen.
  const [importing, setImporting] = useState<{ file: File; expects: GenesisFile; n: number } | null>(null);
  // Which half this year's semester courses run in, as the schedule just said ("9:film-making").
  const [semesters, setSemesters] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<Partial<Record<GenesisFile, string>>>({});

  const inYear = (grade: number) =>
    (plan[grade] ?? []).map((id) => lookup.get(id)).filter((c): c is Course => c !== undefined);

  // Health and gym are required every year, so the box starts ticked for a year with nothing
  // entered. Nothing is written until Continue.
  const [gym, setGym] = useState<Record<number, boolean>>(() =>
    Object.fromEntries(years.map((g) => [g, inYear(g).length === 0 || inYear(g).some(isPe)])),
  );

  // Planned for a later year, but really taken now: it moves. A locked one can't.
  const later = [9, 10, 11, 12].filter((g) => !years.includes(g));
  const lockedLater = (id: string) => later.some((g) => (plan[g] ?? []).includes(id) && locked(g, id));
  const add = (grade: number, id: string) => {
    for (const g of later) if ((plan[g] ?? []).includes(id)) removeCourse(g, id);
    addCourse(grade, id);
  };
  const swap = (grade: number, from: string | null, to: string) => {
    if (from) removeCourse(grade, from);
    if (to) add(grade, to);
  };

  const now = years[years.length - 1];
  const older = years.length > 1;
  const chooseFile = (expects: GenesisFile) => (file: File) => {
    setImporting((prev) => ({ file, expects, n: (prev?.n ?? 0) + 1 }));
  };
  const planned: AlreadyPlanned = (id, into) => {
    const at = [into, 9, 10, 11, 12].find((g) => (plan[g] ?? []).includes(id));
    return at === undefined ? null : { grade: at, skip: at === into || years.includes(at) || lockedLater(id) };
  };
  const addImport = (from: GenesisFile, all: ImportAdds[]) => {
    const count = all.reduce((n, adds) => n + applyImport(adds, { plan, lookup, addCourse, removeCourse, child, saveMarks: child?.saveMarks }), 0);
    setGym((prev) => ({ ...prev, ...Object.fromEntries(all.filter((a) => a.gym).map((a) => [a.grade, true])) }));
    const where = `${joinWithAnd(all.map((a) => `${a.grade}th`))} grade`;
    const grades = all.some((a) => a.gymMarks.pe || a.gymMarks.health || [...a.courses, ...a.custom].some((c) => c.marks));
    const parts = [...(count > 0 ? [`${count} course${count === 1 ? '' : 's'}`] : []), ...(grades ? ['grades'] : [])];
    setAdded((prev) => ({ ...prev, [from]: parts.length > 0 ? `Added ${parts.join(' and ')} for ${where}.` : 'Nothing new to add.' }));
    setSemesters((prev) => ({
      ...prev,
      ...Object.fromEntries(all.flatMap((a) => a.courses.flatMap((c) => (c.semester ? [[`${a.grade}:${c.id}`, c.semester]] : [])))),
    }));
    setImporting(null);
    window.scrollTo({ top: 0 });
  };

  const finish = () => {
    for (const grade of years) {
      if (gym[grade]) {
        const health = HEALTH_AUTO_COURSES[grade];
        if (!(plan[grade] ?? []).includes(health)) addCourse(grade, health);
        // A gym activity or dance already counts as that year's PE.
        if (!hasPhysicalEducation(plan, grade, lookup)) addCourse(grade, `pe-year-${grade}`);
      } else {
        for (const c of inYear(grade).filter(isPe)) if (!locked(grade, c.id)) removeCourse(grade, c.id);
      }
    }
    onDone(true);
  };

  if (importing) {
    return (
      <ImportReview
        key={importing.n}
        file={importing.file}
        expects={importing.expects}
        grade={now}
        planned={planned}
        allowCustom={!!child}
        // The schedule has none, and a report card is nothing but: only course history asks.
        marksOf={child?.marks}
        askAboutGrades={importing.expects === 'history'}
        onFile={chooseFile(importing.expects)}
        onAdd={(all) => addImport(importing.expects, all)}
        onCancel={() => setImporting(null)}
      />
    );
  }

  return (
    <section aria-labelledby="already-taken">
      <h2 id="already-taken" className="text-4xl leading-none font-[family-name:var(--font-heading)]">
        {years.length > 1 ? 'What have you already taken?' : 'What are you taking this year?'}
      </h2>
      <p className="mt-3 mb-4 text-text-muted">
        Fill in what you know. The planner builds the rest of high school from here, and leaves these courses alone.
      </p>
      <div className="mb-9 border-b border-border">
        {older && (
          <GenesisStep
            number={1}
            file="history"
            title="Past courses"
            why="So the planner knows what's done and what can come next. Your child's course history has every finished year."
            done={added.history}
            onFile={chooseFile('history')}
          />
        )}
        <GenesisStep
          number={older ? 2 : child?.saveMarks ? 1 : undefined}
          file="schedule"
          title="This year's courses"
          why={
            older
              ? "Course history stops at last year. The schedule has this year's courses, second semester included."
              : "So the planner builds on what your child is taking now. The schedule has the whole year, second semester included."
          }
          done={added.schedule}
          onFile={chooseFile('schedule')}
        />
        {child?.saveMarks && (
          <GenesisStep
            number={older ? 3 : 2}
            file="report-card"
            title="This year's grades (optional)"
            why="Genesis already has these, and the planner doesn't need them. Add them only if you like seeing everything in one place."
            done={added['report-card']}
            onFile={chooseFile('report-card')}
          />
        )}
      </div>

      <p className="mb-6 text-text-muted">
        {Object.keys(added).length > 0 ? 'Check the courses below. Anything missing? Add it here.' : 'Or pick the courses by hand:'}
      </p>
      <div className="grid gap-x-12 gap-y-9 md:grid-cols-2">
        {years.map((grade) => {
          const here = inYear(grade);
          const electives = here.filter((c) => !CORE.includes(c.department) && !isPe(c));
          return (
            <fieldset key={grade} className="min-w-0">
              <legend className="sr-only">Grade {grade}</legend>
              <div className="mb-4 flex items-baseline gap-2 border-b-2 border-text pb-1.5" aria-hidden="true">
                <span className="text-3xl leading-none font-[family-name:var(--font-heading)]">
                  Grade {grade}
                </span>
                <span className="text-[13px] text-text-muted">{finished(grade) ? 'Finished' : 'This year'}</span>
              </div>

              <div className="space-y-3">
                {CORE.map((dept) => (
                  <SubjectRow
                    key={dept}
                    grade={grade}
                    department={dept}
                    chosen={here.filter((c) => c.department === dept)}
                    unavailable={(id) => years.some((g) => (plan[g] ?? []).includes(id)) || lockedLater(id)}
                    locked={locked}
                    onSwap={(from, to) => swap(grade, from, to)}
                  />
                ))}

                <label className="flex items-center gap-2.5 py-1 text-[15px] text-text">
                  <input
                    type="checkbox"
                    checked={gym[grade]}
                    onChange={(e) => setGym((prev) => ({ ...prev, [grade]: e.target.checked }))}
                    className="h-4 w-4 accent-mountie-blue"
                  />
                  {finished(grade) ? 'Took health and gym' : 'Health and gym'}
                </label>

                {electives.length > 0 && (
                  <ul className="space-y-1.5" aria-label={`Grade ${grade} electives`}>
                    {electives.map((c) => (
                      <li key={c.id} className="flex items-center justify-between gap-2 border-b border-border py-1.5 text-[15px]">
                        <span className="min-w-0">
                          {courseLabel(c)}
                          {c.duration === 'semester' && (
                            <span className="block text-[13px] text-text-muted">
                              {semesterLabel(semesters[`${grade}:${c.id}`]) ?? 'Half year'}
                            </span>
                          )}
                        </span>
                        {locked(grade, c.id) ? (
                          <span className="text-[13px] text-text-muted">Change on Review</span>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Remove ${c.name}`}
                            onClick={() => removeCourse(grade, c.id)}
                            className="shrink-0 px-2 py-1 text-text-muted hover:text-red-600"
                          >
                            ×
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex flex-wrap gap-x-4">
                  <button
                    type="button"
                    onClick={() => setPicking(grade)}
                    className="py-1.5 text-[15px] font-medium text-mountie-blue hover:underline"
                  >
                    Add an elective
                  </button>
                  {child && custom !== grade && (
                    <button
                      type="button"
                      onClick={() => setCustom(grade)}
                      className="py-1.5 text-[15px] text-text-muted hover:text-text hover:underline"
                    >
                      Not listed?
                    </button>
                  )}
                </div>
                {child && custom === grade && (
                  <CustomCourseForm onAdd={(c) => child.addCustomCourse(grade, c)} onCancel={() => setCustom(null)} />
                )}
              </div>
            </fieldset>
          );
        })}
      </div>

      {next.note && <p className="mt-9 max-w-xl border-t border-border pt-5 text-text-muted">{next.note}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        <button
          type="button"
          onClick={finish}
          className="px-5 py-2.5 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark transition-colors"
        >
          {next.label}
        </button>
        <button type="button" onClick={() => onDone(false)} className="py-2 text-[15px] text-text-muted hover:text-text hover:underline">
          Skip for now
        </button>
      </div>

      {picking !== null && (
        <CoursePicker
          initialGrade={picking}
          plan={plan}
          onAdd={add}
          onClose={() => setPicking(null)}
          suspended={suspended}
          lookup={lookup}
          showAll={(g) => years.includes(g)}
          grades={years}
          exclude={(c) => isPe(c) || lockedLater(c.id)}
        />
      )}
    </section>
  );
}

/** One list per course taken in the subject, plus an empty one for the next. */
function SubjectRow({
  grade,
  department,
  chosen,
  unavailable,
  locked,
  onSwap,
}: {
  grade: number;
  department: Department;
  chosen: Course[];
  /** Already listed in one of these years, or can't move here. */
  unavailable: (id: string) => boolean;
  locked: (grade: number, key: string) => boolean;
  onSwap: (from: string | null, to: string) => void;
}) {
  const [another, setAnother] = useState(false);
  const label = DEPARTMENT_META[department].label;
  const offered = plannableCourses.filter((c) => c.department === department && c.grades.includes(grade));
  // A swapped course goes to the end of the plan's list; here it stays in its own dropdown,
  // or the next change would land on the other course.
  const [order, setOrder] = useState<string[]>([]);
  const place = (c: Course) => (order.includes(c.id) ? order.indexOf(c.id) : order.length);
  const shown = [...chosen].sort((a, b) => place(a) - place(b));
  const slots: (Course | null)[] = shown.length === 0 || another ? [...shown, null] : shown;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-medium text-text-muted">{label}</span>
        {chosen.length > 0 && !another && (
          <button
            type="button"
            onClick={() => setAnother(true)}
            aria-label={`Add another grade ${grade} ${label} course`}
            className="py-0.5 text-[13px] text-mountie-blue hover:underline"
          >
            Another
          </button>
        )}
      </div>
      <div className="mt-1 space-y-1.5">
        {slots.map((course, i) =>
          course && locked(grade, course.id) ? (
            <p key={course.id} className="flex justify-between gap-2 rounded-lg bg-warm-gray px-3 py-2 text-[15px]">
              {courseLabel(course)}
              <span className="text-[13px] text-text-muted">Change on Review</span>
            </p>
          ) : (
            <select
              key={`slot-${i}`}
              aria-label={`Grade ${grade} ${label}${i > 0 ? `, course ${i + 1}` : ''}`}
              value={course?.id ?? ''}
              onChange={(e) => {
                setAnother(false);
                const next = slots.map((c, j) => (j === i ? e.target.value : (c?.id ?? '')));
                setOrder(next.filter(Boolean));
                onSwap(course?.id ?? null, e.target.value);
              }}
              className={`w-full rounded-lg border border-border bg-white px-3 py-2.5 text-base sm:text-[15px] ${course ? 'text-text' : 'text-text-muted'}`}
            >
              <option value="">{course ? 'None' : 'Choose a course'}</option>
              {course && !offered.some((c) => c.id === course.id) && <option value={course.id}>{courseLabel(course)}</option>}
              {offered
                .filter((c) => c.id === course?.id || !unavailable(c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {courseLabel(c)}
                  </option>
                ))}
            </select>
          ),
        )}
      </div>
    </div>
  );
}
