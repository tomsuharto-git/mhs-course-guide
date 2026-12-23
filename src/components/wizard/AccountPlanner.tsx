"use client";

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { showNewChild, useActiveChild } from '@/lib/accounts/active-child';
import type { Child } from '@/lib/accounts/children';
import { useMembership } from '@/lib/accounts/use-membership';
import { useChildGrades } from '@/lib/grades/use-child-grades';
import { useChildPlan } from '@/lib/journey/use-child-plan';
import { metaKey } from '@/lib/accounts/enrollments';
import { gradedEnrollmentIds, hasGrades, marksIn } from '@/lib/accounts/grades';
import { usePlan } from '@/lib/journey/use-plan';
import { getShareUrl } from '@/lib/journey/plan-state';
import type { PlanChange } from '@/lib/journey/plan-edits';
import type { ChildPlanControls, CustomCourseInput } from '@/lib/journey/child-plan-controls';
import { yearState } from '@/lib/journey/year-state';
import { ChildAvatar } from '@/components/account/ChildSwitcher';
import { DevicePlanOffer } from '@/components/account/DevicePlanOffer';
import { NewChildFromPlan } from '@/components/account/NewChildFromPlan';
import { DevicePlanner, PlannerCore, PlannerSpinner, type PlanSource, type SaveSharedAsChild } from './PlannerCore';
import { SyncStatus } from './SyncStatus';

// The planner with accounts on. Loaded only behind the flag (see PlannerWizard): it imports
// the Supabase client. Signed out it is the device planner, exactly as with the flag off.
export default function AccountPlanner() {
  const { ready, userId, children, active, refresh } = useActiveChild();

  // Children may have changed on the family page since the header loaded them.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!ready) return <PlannerSpinner />;
  if (!userId) return <DevicePlanner />;
  if (!children) {
    // Not the device plan: a parent would think they were editing their child's.
    return (
      <div role="alert" className="py-10">
        <p className="text-[15px] text-red-700">Couldn&apos;t load your family. Check your connection.</p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="mt-3 px-4 py-2 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark transition-colors"
        >
          Try again
        </button>
      </div>
    );
  }

  return <SignedInPlanner key={userId} userId={userId} kids={children} active={active} refresh={refresh} />;
}

// Keyed by user, so a sign-in in the same tab loads that user's role afresh.
function SignedInPlanner({
  userId,
  kids,
  active,
  refresh,
}: {
  userId: string;
  kids: Child[];
  active: Child | null;
  refresh: () => Promise<void>;
}) {
  // Only a parent may add children: a linked student gets none of the new-child paths.
  // Nothing shows until the role is known (or if it fails to load).
  const { membership } = useMembership();
  const isParent = membership?.role === 'parent';

  // Both only ever create a new child; neither touches an existing child's plan.
  const offer = isParent ? (
    <DevicePlanOffer
      userId={userId}
      childCount={kids.length}
      onCreated={(child) => showNewChild(child.id)}
      onClosed={() => void refresh()}
    />
  ) : null;
  const saveSharedAsChild: SaveSharedAsChild | undefined = isParent
    ? (plan, { onDone, onCancel }) => (
        <NewChildFromPlan
          userId={userId}
          plan={plan}
          title="Save as a new child"
          onCreated={async (child) => {
            onDone();
            await showNewChild(child.id);
          }}
          onCancel={() => {
            onCancel();
            // A child may exist whose courses didn't save: show it in the switcher.
            void refresh();
          }}
        />
      )
    : undefined;

  // The offer comes first in both trees so it stays mounted when the active child changes.
  // TODO(ui): hide the device offer while a share link is on screen (two "new child" paths at once).
  if (!active) {
    return (
      <>
        {offer}
        <DevicePlanner banner={isParent ? <AddChildBar /> : undefined} saveSharedAsChild={saveSharedAsChild} />
      </>
    );
  }
  return (
    <>
      {offer}
      {/* Keyed: a different child starts the wizard afresh (its choices aren't saved). */}
      <ChildPlanner key={active.id} child={active} saveSharedAsChild={saveSharedAsChild} />
    </>
  );
}

function AddChildBar() {
  return (
    <div className="mb-5 px-4 py-2.5 rounded-lg border border-border bg-warm-gray text-[15px] text-text">
      <Link href="/account" className="font-medium text-mountie-blue hover:underline">
        Add a child to save this plan to your account
      </Link>
    </div>
  );
}

const LIMIT_MESSAGE = 'A child can have up to 60 courses.';

/**
 * Which of the child's enrollments have grades, loaded on mount (and so on a child switch:
 * ChildPlanner is keyed by child) and again whenever the page becomes visible. Null until
 * the first load succeeds. A failed load keeps what it had.
 */
function useGradedSet(childId: string): { graded: Set<string> | null; reloadGraded: () => void } {
  const [graded, setGraded] = useState<Set<string> | null>(null);
  // Only the newest load's answer counts (a slow older one mustn't overwrite it); unmount
  // bumps it too, so nothing lands after.
  const latest = useRef(0);
  const reloadGraded = useCallback(() => {
    const n = ++latest.current;
    gradedEnrollmentIds(childId).then(
      (ids) => {
        if (n === latest.current) setGraded(ids);
      },
      () => {
        // Unknown stays protective (see `isGraded`); the next visibility change tries again.
      },
    );
  }, [childId]);
  useEffect(() => {
    reloadGraded();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') reloadGraded();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      latest.current += 1;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reloadGraded]);
  return { graded, reloadGraded };
}

function ChildPlanner({ child, saveSharedAsChild }: { child: Child; saveSharedAsChild?: SaveSharedAsChild }) {
  const classOf = child.class_of;
  const completedYear = useCallback(
    (grade: number) => yearState(grade, classOf, new Date()) === 'completed',
    [classOf],
  );
  const { graded, reloadGraded } = useGradedSet(child.id);
  // Grades from Genesis can be added here too, if the parent wants them.
  const { data: gradeData, saveMarks } = useChildGrades(child.id);
  const isGraded = useCallback(
    (enrollmentId: string, grade: number) => {
      // Saved from a report card since the set loaded.
      const gradeRows = Object.keys(gradeData?.grades.get(enrollmentId) ?? {}).length;
      if (hasGrades({ gradeRows, finalOverride: gradeData?.grading.get(enrollmentId)?.finalOverride ?? null })) return true;
      if (graded) return graded.has(enrollmentId);
      // Not known yet (or the load failed): grades exist only for In progress and Completed
      // years, so treat those years' courses as graded rather than risk deleting grades.
      return yearState(grade, classOf, new Date()) !== 'planning';
    },
    [graded, gradeData, classOf],
  );
  const cp = useChildPlan(child.id, { completedYear, graded: isGraded });
  // Only for a share link's "Save to this device".
  const device = usePlan();
  const [limitHit, setLimitHit] = useState(false);

  const { addCourse: add, batchUpdate: batch, plan } = cp;
  const addCourse = useCallback(
    (grade: number, courseId: string) => {
      const ok = add(grade, courseId);
      setLimitHit(!ok);
      return ok;
    },
    [add],
  );
  const batchUpdate = useCallback(
    (removes: PlanChange[], adds: PlanChange[]) => {
      const ok = batch(removes, adds);
      setLimitHit(!ok);
      return ok;
    },
    [batch],
  );
  const shareUrl = useCallback(() => getShareUrl(plan), [plan]);

  const { meta, setConfirmed, setLevelOverride, setSemester, removeCourse, addCustomCourse: addCustom } = cp;
  const addCustomCourse = useCallback(
    (grade: number, course: CustomCourseInput) => {
      const ok = addCustom(grade, course);
      setLimitHit(!ok);
      return ok;
    },
    [addCustom],
  );
  const controls: ChildPlanControls = useMemo(() => {
    const today = new Date();
    const entry = (grade: number, key: string) => meta[metaKey(grade, key)];
    return {
      name: child.display_name,
      hasGrades: (grade, key) => {
        const e = entry(grade, key);
        return e !== undefined && isGraded(e.id, grade);
      },
      yearState: (grade) => yearState(grade, classOf, today),
      isConfirmed: (grade, key) => entry(grade, key)?.confirmed === true,
      setConfirmed,
      levelOverride: (grade, key) => entry(grade, key)?.levelOverride ?? null,
      setLevelOverride,
      // Both edits land in one save (the sync batches edits made in one event).
      removeConfirmed: (grade, key, opts) => {
        setConfirmed(grade, key, false);
        removeCourse(grade, key, opts);
      },
      addCustomCourse,
      setSemester,
      // Absent until the grades load: an import must know what's there before it adds any.
      marks: gradeData ? (grade, key) => marksIn(gradeData, entry(grade, key)?.id) : undefined,
      saveMarks: gradeData ? saveMarks : undefined,
    };
  }, [child.display_name, meta, classOf, setConfirmed, setLevelOverride, setSemester, removeCourse, addCustomCourse, isGraded, gradeData, saveMarks]);

  const source: PlanSource = useMemo(
    () => ({
      plan,
      loaded: cp.loaded,
      lookup: cp.lookup,
      addCourse,
      removeCourse: cp.removeCourse,
      clearAll: cp.clearAll,
      batchUpdate,
      shareUrl,
      child: controls,
    }),
    [plan, cp.loaded, cp.lookup, addCourse, cp.removeCourse, cp.clearAll, batchUpdate, shareUrl, controls],
  );

  // The server refused a save that removed a course with grades: the sync has reloaded the
  // plan, so reload which courses have grades too (the slot will then ask about it).
  const { gradedRefusals } = cp;
  useEffect(() => {
    if (gradedRefusals > 0) reloadGraded();
  }, [gradedRefusals, reloadGraded]);

  // Reloading the plan reloads which courses have grades too.
  const { reload: reloadCp } = cp;
  const reloadPlan = useCallback(async () => {
    try {
      await reloadCp();
    } finally {
      reloadGraded();
    }
  }, [reloadCp, reloadGraded]);

  const banner = (
    <div className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border pb-4">
      <div className="flex items-center gap-2.5 min-w-0">
        <ChildAvatar child={child} />
        <p className="text-[15px] text-text truncate">
          Planning for <span className="font-semibold">{child.display_name}</span>
        </p>
      </div>
      <Link href="/grades" className="text-[15px] font-medium text-mountie-blue hover:underline">
        Grades
      </Link>
      <div className="ml-auto">
        <SyncStatus
          status={cp.status}
          error={cp.error}
          notice={cp.notice}
          hasUnsaved={cp.hasUnsaved}
          onReload={reloadPlan}
        />
      </div>
    </div>
  );

  if (!cp.loaded && cp.loadFailed) {
    return (
      <>
        {banner}
        <div role="alert" className="py-10">
          <p className="text-[15px] text-red-700">Couldn&apos;t load this plan.</p>
          <button
            type="button"
            onClick={cp.retryLoad}
            className="mt-3 px-4 py-2 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark transition-colors"
          >
            Retry
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <PlannerCore source={source} device={device} banner={banner} saveSharedAsChild={saveSharedAsChild} />
      {limitHit && (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 rounded-lg bg-text text-white text-[15px] shadow-lg"
        >
          {LIMIT_MESSAGE}
          <button
            type="button"
            onClick={() => setLimitHit(false)}
            className="text-white/80 hover:text-white underline"
          >
            Dismiss
          </button>
        </div>
      )}
    </>
  );
}
