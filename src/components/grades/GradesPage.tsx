"use client";

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useActiveChild } from '@/lib/accounts/active-child';
import type { Child } from '@/lib/accounts/children';
import { listMembers, type Member } from '@/lib/accounts/family';
import { useMembership } from '@/lib/accounts/use-membership';
import { metaKey } from '@/lib/accounts/enrollments';
import { finalGrade, gpaSummary, type GpaCourse } from '@/lib/grades/grade-math';
import { useChildGrades } from '@/lib/grades/use-child-grades';
import { useChildPlan } from '@/lib/journey/use-child-plan';
import { yearState } from '@/lib/journey/year-state';
import { ChildAvatar } from '@/components/account/ChildSwitcher';
import { SyncStatus } from '@/components/wizard/SyncStatus';
import type { GradeRowCourse } from './CourseGradeRow';
import { GpaSummary } from './GpaSummary';
import { DEFAULT_GRADING, YearGrades } from './YearGrades';

// The Grades page for the active child. Imports the Supabase client (through the hooks), so
// it is loaded only behind the flag (see src/app/grades/page.tsx).

export const EMPTY_STATE = "Grades start once your child is at MHS and has courses in this year's plan.";

const BUTTON =
  'mt-3 px-4 py-2 rounded-lg bg-mountie-blue text-white text-sm font-medium hover:bg-mountie-dark transition-colors';

export function GradesPage() {
  const { ready, userId, children, active, refresh } = useActiveChild();

  // Children may have changed on the family page since the header loaded them.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!ready) return <Spinner />;
  if (!userId) return <p className="py-10 text-sm text-text">Sign in to keep your child&apos;s grades.</p>;
  if (!children) {
    return (
      <div role="alert" className="py-10">
        <p className="text-sm text-red-700">Couldn&apos;t load your family. Check your connection.</p>
        <button type="button" onClick={() => void refresh()} className={BUTTON}>
          Try again
        </button>
      </div>
    );
  }
  if (!active) {
    return (
      <p className="py-10 text-sm text-text">
        <Link href="/account" className="font-medium text-mountie-blue hover:underline">
          Add a child
        </Link>{' '}
        to keep their grades.
      </p>
    );
  }
  return <ChildGradesView key={active.id} child={active} me={userId} />;
}

type ShownYear = { grade: 9 | 10 | 11 | 12; state: 'completed' | 'in-progress'; courses: GradeRowCourse[] };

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
  const loaded = membership !== null;
  useEffect(() => {
    if (!loaded) return;
    let alive = true;
    listMembers().then(
      (list) => alive && setMembers(list),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [loaded]);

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
  const years: ShownYear[] = useMemo(() => {
    const out: ShownYear[] = [];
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
        });
      }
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

  const banner = (
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 rounded-xl border border-border bg-white shadow-sm">
      <div className="flex items-center gap-2.5 min-w-0">
        <ChildAvatar child={child} />
        <p className="text-sm text-text truncate">
          Grades for <span className="font-semibold">{child.display_name}</span>
        </p>
      </div>
      <div className="ml-auto">
        <SyncStatus status={g.status} error={g.error} hasUnsaved={g.hasUnsaved} onReload={reload} />
      </div>
    </div>
  );

  if (!cp.loaded || !g.data) {
    const failed = (!cp.loaded && cp.loadFailed) || (!g.data && g.loadFailed);
    return (
      <>
        {banner}
        {failed ? (
          <div role="alert" className="py-10">
            <p className="text-sm text-red-700">Couldn&apos;t load the grades. Still trying…</p>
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

  const shown = years.filter((y) => y.courses.length > 0);
  if (shown.length === 0) {
    return (
      <>
        {banner}
        <div className="py-6">
          <p className="text-sm text-text">{EMPTY_STATE}</p>
          <Link href="/planner" className="mt-2 inline-block text-sm font-medium text-mountie-blue hover:underline">
            Open the planner
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      {banner}
      {summary && (
        <GpaSummary
          projected={summary.projected}
          finished={summary.finished}
          years={[...years].reverse().map((y) => ({ grade: y.grade, done: y.state === 'completed' }))}
        />
      )}
      {years.map((y) => (
        <YearGrades
          key={y.grade}
          grade={y.grade}
          state={y.state}
          courses={y.courses}
          data={g.data!}
          me={me}
          members={members}
          disabled={reloading}
          setGrade={g.setGrade}
          setGrading={g.setGrading}
        />
      ))}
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
