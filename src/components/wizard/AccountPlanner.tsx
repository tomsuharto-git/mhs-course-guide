"use client";

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { showNewChild, useActiveChild } from '@/lib/accounts/active-child';
import type { Child } from '@/lib/accounts/children';
import { useChildPlan } from '@/lib/journey/use-child-plan';
import { metaKey } from '@/lib/accounts/enrollments';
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
        <p className="text-sm text-red-700">Couldn&apos;t load your family. Check your connection.</p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="mt-3 px-4 py-2 rounded-lg bg-mountie-blue text-white text-sm font-medium hover:bg-mountie-dark transition-colors"
        >
          Try again
        </button>
      </div>
    );
  }

  // Both only ever create a new child; neither touches an existing child's plan.
  const offer = (
    <DevicePlanOffer
      userId={userId}
      childCount={children.length}
      onCreated={(child) => showNewChild(child.id)}
      onClosed={() => void refresh()}
    />
  );
  const saveSharedAsChild: SaveSharedAsChild = (plan, { onDone, onCancel }) => (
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
  );

  // The offer comes first in both trees so it stays mounted when the active child changes.
  // TODO(ui): hide the device offer while a share link is on screen (two "new child" paths at once).
  if (!active) {
    return (
      <>
        {offer}
        <DevicePlanner banner={<AddChildBar />} saveSharedAsChild={saveSharedAsChild} />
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
    <div className="mb-5 px-4 py-2.5 rounded-lg border border-border bg-warm-gray text-sm text-text">
      <Link href="/account" className="font-medium text-mountie-blue hover:underline">
        Add a child to save this plan to your account
      </Link>
    </div>
  );
}

const LIMIT_MESSAGE = 'A child can have up to 60 courses.';

function ChildPlanner({ child, saveSharedAsChild }: { child: Child; saveSharedAsChild: SaveSharedAsChild }) {
  const classOf = child.class_of;
  const completedYear = useCallback(
    (grade: number) => yearState(grade, classOf, new Date()) === 'completed',
    [classOf],
  );
  const cp = useChildPlan(child.id, { completedYear });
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

  const { meta, setConfirmed, setLevelOverride, removeCourse, addCustomCourse: addCustom } = cp;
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
      yearState: (grade) => yearState(grade, classOf, today),
      isConfirmed: (grade, key) => entry(grade, key)?.confirmed === true,
      setConfirmed,
      levelOverride: (grade, key) => entry(grade, key)?.levelOverride ?? null,
      setLevelOverride,
      // Both edits land in one save (the sync batches edits made in one event).
      removeConfirmed: (grade, key) => {
        setConfirmed(grade, key, false);
        removeCourse(grade, key);
      },
      addCustomCourse,
    };
  }, [meta, classOf, setConfirmed, setLevelOverride, removeCourse, addCustomCourse]);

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

  const banner = (
    <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 rounded-xl border border-border bg-white shadow-sm">
      <div className="flex items-center gap-2.5 min-w-0">
        <ChildAvatar child={child} />
        <p className="text-sm text-text truncate">
          Planning for <span className="font-semibold">{child.display_name}</span>
        </p>
      </div>
      <Link href="/grades" className="text-sm font-medium text-mountie-blue hover:underline">
        Grades
      </Link>
      <div className="ml-auto">
        <SyncStatus status={cp.status} error={cp.error} hasUnsaved={cp.hasUnsaved} onReload={cp.reload} />
      </div>
    </div>
  );

  if (!cp.loaded && cp.loadFailed) {
    return (
      <>
        {banner}
        <div role="alert" className="py-10">
          <p className="text-sm text-red-700">Couldn&apos;t load this plan.</p>
          <button
            type="button"
            onClick={cp.retryLoad}
            className="mt-3 px-4 py-2 rounded-lg bg-mountie-blue text-white text-sm font-medium hover:bg-mountie-dark transition-colors"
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
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 rounded-lg bg-text text-white text-sm shadow-lg"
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
