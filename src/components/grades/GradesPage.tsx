"use client";

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEPARTMENT_META, type Department } from '@/data/types';
import { useActiveChild } from '@/lib/accounts/active-child';
import type { Child } from '@/lib/accounts/children';
import { listMembers, type Member } from '@/lib/accounts/family';
import { useMembership } from '@/lib/accounts/use-membership';
import { metaKey } from '@/lib/accounts/enrollments';
import { marksIn } from '@/lib/accounts/grades';
import { finalGrade, gpaSummary, type GpaCourse } from '@/lib/grades/grade-math';
import { useChildGrades } from '@/lib/grades/use-child-grades';
import { useChildPlan } from '@/lib/journey/use-child-plan';
import { yearState } from '@/lib/journey/year-state';
import { SyncStatus } from '@/components/wizard/SyncStatus';
import type { GradeRowCourse } from './CourseGradeRow';
import { GpaFigures, GpaSmallPrint } from './GpaSummary';
import { GradesView, latestPeriod, type GradesYear } from './GradesView';
import { DEFAULT_GRADING, YearGrades } from './YearGrades';
import { GenesisStep, type GenesisFile } from '@/components/genesis/GenesisGuide';
import { ImportReview, type AlreadyPlanned } from '@/components/genesis/ImportReview';
import { applyImport, type ImportAdds } from '@/lib/genesis/apply-import';
import { gradeForClassOf, schoolYearEnd } from '@/lib/school-year';
import { openPeriod } from '@/data/marking-periods';

// The Grades page for the active child. Imports the Supabase client (through the hooks), so
// it is loaded only behind the flag (see src/app/grades/page.tsx).

export const EMPTY_STATE = "Grades start once your child is at MHS and has courses in this year's plan.";

const BUTTON =
  'mt-3 px-4 py-2 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark transition-colors';

const HEADING = 'text-4xl leading-none sm:text-5xl font-[family-name:var(--font-heading)]';

/** Possessive for a heading: "Sam’s", "James’s". */
const whose = (name: string) => `${name}’s`;

export function GradesPage() {
  const state = useActiveChild();
  return (
    <>
      {!(state.ready && state.userId && state.active) && <h1 className={HEADING}>Grades</h1>}
      <GradesBody {...state} />
    </>
  );
}

function GradesBody({ ready, userId, children, active, refresh }: ReturnType<typeof useActiveChild>) {
  // Children may have changed on the family page since the header loaded them.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!ready) return <Spinner />;
  if (!userId) return <p className="py-10 text-[15px] text-text">Sign in to keep your child&apos;s grades.</p>;
  if (!children) {
    return (
      <div role="alert" className="py-10">
        <p className="text-[15px] text-red-700">Couldn&apos;t load your family. Check your connection.</p>
        <button type="button" onClick={() => void refresh()} className={BUTTON}>
          Try again
        </button>
      </div>
    );
  }
  if (!active) {
    return (
      <p className="py-10 text-[15px] text-text">
        <Link href="/account" className="font-medium text-mountie-blue hover:underline">
          Add a child
        </Link>{' '}
        to keep their grades.
      </p>
    );
  }
  return <ChildGradesView key={active.id} child={active} me={userId} />;
}

// English, math, science…, with other courses last: the same order every year.
const DEPARTMENTS = Object.keys(DEPARTMENT_META).filter((d) => d !== 'custom') as Department[];
const place = (d: Department) => (DEPARTMENTS.includes(d) ? DEPARTMENTS.indexOf(d) : DEPARTMENTS.length);

function ChildGradesView({ child, me }: { child: Child; me: string }) {
  const classOf = child.class_of;
  const [today] = useState(() => new Date());
  const completedYear = useCallback((grade: number) => yearState(grade, classOf, today) === 'completed', [classOf, today]);
  const cp = useChildPlan(child.id, { completedYear });
  const g = useChildGrades(child.id);
  const [reloading, setReloading] = useState(false);

  // Names for "Last changed … by X". If the list can't load, rows just show no names.
  const { membership } = useMembership();
  const [members, setMembers] = useState<Member[]>([]);
  useEffect(() => {
    let alive = true;
    listMembers().then(
      (list) => alive && setMembers(list),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);

  // Inputs are off while a reload the parent started runs: an edit typed then would be
  // dropped when the server's copy lands.
  const { reload: reloadGrades } = g;
  const reload = useCallback(async () => {
    setReloading(true);
    try {
      await reloadGrades();
    } finally {
      setReloading(false);
    }
  }, [reloadGrades]);

  // In progress first, then Completed, newest first: simply highest grade first.
  const years: GradesYear[] = useMemo(() => {
    const out: GradesYear[] = [];
    for (const grade of [12, 11, 10, 9] as const) {
      const state = yearState(grade, classOf, today);
      if (state === 'planning') continue;
      const courses: GradeRowCourse[] = [];
      for (const key of cp.plan[grade] ?? []) {
        const m = cp.meta[metaKey(grade, key)];
        if (!m) continue;
        courses.push({
          id: m.id,
          name: m.name,
          credits: m.credits,
          level: m.level,
          levelOverride: m.levelOverride,
          term: m.term,
          department: m.department as Department,
        });
      }
      courses.sort((a, b) => place(a.department) - place(b.department));
      out.push({ grade, state, courses });
    }
    return out;
  }, [cp.plan, cp.meta, classOf, today]);

  const summary = useMemo(() => {
    const data = g.data;
    if (!data) return null;
    const courses: GpaCourse[] = [];
    for (const y of years) {
      for (const c of y.courses) {
        const grading = data.grading.get(c.id) ?? DEFAULT_GRADING;
        courses.push({
          grade: y.grade,
          credits: c.credits,
          level: c.level,
          levelOverride: c.levelOverride,
          final: finalGrade({
            grades: data.grades.get(c.id) ?? {},
            term: c.term,
            quarterPeriod: grading.quarterPeriod,
            finalOverride: grading.finalOverride,
          }),
          countsInGpa: grading.countsInGpa,
          finished: y.state === 'completed' || grading.finished,
        });
      }
    }
    return gpaSummary(courses);
  }, [g.data, years]);

  // With nothing entered there is nothing to read: open on the boxes.
  const [editing, setEditing] = useState<boolean | null>(null);
  const shown = years.filter((y) => y.courses.length > 0);
  const anyGrades =
    g.data !== null &&
    shown.some((y) =>
      y.courses.some(
        (c) => Object.keys(g.data!.grades.get(c.id) ?? {}).length > 0 || (g.data!.grading.get(c.id)?.finalOverride ?? null) !== null,
      ),
    );
  // Decided once, when the grades arrive: typing the first grade doesn't close the boxes.
  if (editing === null && cp.loaded && g.data && shown.length > 0) setEditing(!anyGrades);
  const boxes = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const show = (boxesOpen: boolean) => {
    setEditing(boxesOpen);
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  };
  const done = () => {
    // A value we couldn't save would vanish with its box.
    const bad = boxes.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (bad) {
      bad.focus();
      return;
    }
    show(false);
  };

  // Filling the page in from Genesis. `n` starts the review afresh for another file.
  const [importing, setImporting] = useState<{ file: File; expects: GenesisFile; n: number } | null>(null);
  const [imported, setImported] = useState(false);
  const now = gradeForClassOf(classOf, today);
  const chooseFile = (expects: GenesisFile) => (file: File) => {
    setImported(false);
    setImporting((prev) => ({ file, expects, n: (prev?.n ?? 0) + 1 }));
    window.scrollTo({ top: 0 });
  };
  const entry = (grade: number, key: string) => cp.meta[metaKey(grade, key)];
  const planned: AlreadyPlanned = (id, into) => {
    const at = [into, 9, 10, 11, 12].find((y) => (cp.plan[y] ?? []).includes(id));
    if (at === undefined) return null;
    // A course in a year that has started stays there; a later one moves, unless Confirmed.
    const started = yearState(at, classOf, today) !== 'planning';
    return { grade: at, skip: at === into || started || entry(at, id)?.confirmed === true };
  };
  const addImport = (all: ImportAdds[]) => {
    const child = {
      addCustomCourse: cp.addCustomCourse,
      hasGrades: (grade: number, key: string) => {
        const marks = g.data && marksIn(g.data, entry(grade, key)?.id);
        return !!marks && (Object.keys(marks.grades).length > 0 || marks.final !== null);
      },
      setSemester: cp.setSemester,
    };
    const target = { plan: cp.plan, lookup: cp.lookup, addCourse: cp.addCourse, removeCourse: cp.removeCourse, child, saveMarks: g.saveMarks };
    for (const adds of all) applyImport(adds, target);
    setImporting(null);
    setImported(true);
    show(false);
  };

  const current = shown.find((y) => y.state === 'in-progress') ?? null;
  const period = current && g.data ? latestPeriod(current.courses, g.data) : null;
  // Grades in the period that's still open will change, so the page says so.
  const open = period ? openPeriod(schoolYearEnd(today), today) : null;
  const stillOpen = open && Number(open.period.slice(2)) === period ? open : null;
  const banner = (
    <div className="mb-9 flex flex-wrap items-end justify-between gap-x-8 gap-y-6 print:mb-5">
      <div className="min-w-0">
        <h1 ref={heading} tabIndex={-1} className={`${HEADING} outline-none!`}>
          {whose(child.display_name)} grades
        </h1>
        {current && (
          <p className="mt-2 text-text-muted">
            Grade {current.grade}
            {period && (stillOpen ? `, in marking period ${period} until ${stillOpen.ends}` : `, after marking period ${period}`)}
          </p>
        )}
        {imported && !cp.hasUnsaved && !g.hasUnsaved && (
          <p role="status" className="mt-2 text-[15px] font-medium text-green-800 print:hidden">
            Added from Genesis.
          </p>
        )}
        {imported && cp.status === 'failed' && (
          <p role="alert" className="mt-2 text-[15px] text-red-700">
            {cp.error}
          </p>
        )}
        {(editing || g.status !== 'saved' || g.hasUnsaved) && (
          <div className="mt-2 print:hidden">
            <SyncStatus status={g.status} error={g.error} hasUnsaved={g.hasUnsaved} onReload={reload} />
          </div>
        )}
      </div>
      {summary && <GpaFigures gpa={summary.projected} thisYear={current?.grade ?? null} />}
    </div>
  );

  if (!cp.loaded || !g.data) {
    const failed = (!cp.loaded && cp.loadFailed) || (!g.data && g.loadFailed);
    return (
      <>
        {banner}
        {failed ? (
          <div role="alert" className="py-10">
            <p className="text-[15px] text-red-700">Couldn&apos;t load the grades. Still trying…</p>
            {/* TODO(ui): no Retry when only the grades load failed (the plan loaded); it keeps trying on its own. */}
            {!cp.loaded && cp.loadFailed && (
              <button type="button" onClick={cp.retryLoad} className={BUTTON}>
                Retry
              </button>
            )}
          </div>
        ) : (
          <Spinner />
        )}
      </>
    );
  }

  if (importing && typeof now === 'number') {
    return (
      <ImportReview
        key={importing.n}
        file={importing.file}
        expects={importing.expects}
        grade={now}
        planned={planned}
        allowCustom
        childName={child.display_name}
        marksOf={(grade, id) => marksIn(g.data!, entry(grade, id)?.id)}
        onFile={chooseFile(importing.expects)}
        onAdd={addImport}
        onCancel={() => setImporting(null)}
      />
    );
  }
  const steps = typeof now === 'number' && (
    <div className="my-8 border-b border-border print:hidden">
      {!anyGrades && (
        <p className="mb-4 max-w-xl">
          <span className="font-semibold">This page is optional.</span> Genesis already has your child&apos;s grades. Add
          them here if you&apos;d like the planner to check them against what later courses ask for, or to see everything
          in one place.
        </p>
      )}
      <GenesisStep
        file="gradebook"
        title="This year's grades"
        why="The Grade Summary has the exact percentage for every course, this marking period included. Add it again any time to bring the grades up to date."
        onFile={chooseFile('gradebook')}
      />
      {now > 9 && (
        <GenesisStep
          file="history"
          title="Past years' grades"
          why="The Grade Summary only covers this year. Course history has the final grade for every past course."
          onFile={chooseFile('history')}
        />
      )}
    </div>
  );

  if (shown.length === 0) {
    return (
      <>
        {banner}
        {steps}
        <div className="py-6">
          <p className="text-[15px] text-text">{EMPTY_STATE}</p>
          <Link href="/planner" className="mt-2 inline-block text-[15px] font-medium text-mountie-blue hover:underline">
            Open the planner
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      {banner}
      {/* Reading comes first once there's something to read. */}
      {!anyGrades && steps}
      {!editing && summary ? (
        <GradesView
          years={shown}
          data={g.data}
          gpa={summary.projected}
          onEdit={() => show(true)}
        />
      ) : (
        <div ref={boxes}>
          <p className="mb-6 text-text-muted">Type each grade as a number or a letter. Numbers are better: some courses ask for an 87 or a 91.</p>
          {years.map((y) => (
            <YearGrades
              key={y.grade}
              grade={y.grade}
              state={y.state}
              courses={y.courses}
              data={g.data!}
              me={me}
              role={membership?.role}
              members={members}
              disabled={reloading}
              setGrade={g.setGrade}
              setGrading={g.setGrading}
            />
          ))}
          <button type="button" onClick={done} className={BUTTON}>
            Done
          </button>
        </div>
      )}
      {anyGrades && steps}
      <GpaSmallPrint />
    </>
  );
}

function Spinner() {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="w-5 h-5 border-2 border-mountie-blue/30 border-t-mountie-blue rounded-full animate-spin" />
    </div>
  );
}
