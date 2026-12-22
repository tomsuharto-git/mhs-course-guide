"use client";

import { useState, useCallback, useMemo, type ReactNode } from 'react';
import { usePlan } from '@/lib/journey/use-plan';
import { useSharedPlan } from '@/lib/journey/use-shared-plan';
import { isPlanEmpty } from '@/lib/journey/share-link';
import { hasSavedPlan, type CoursePlan } from '@/lib/journey/plan-state';
import { SharedPlanView } from '@/components/journey/SharedPlanView';
import { WIZARD_STEPS } from '@/data/wizard/steps';
import { WizardState, INITIAL_WIZARD_STATE } from '@/data/wizard/types';
import { AddFromCatalog, readAddParam } from './AddFromCatalog';
import { WizardLayout } from './WizardLayout';
import { WizardContent } from './WizardContent';
import type { CourseLookup } from '@/lib/journey/course-lookup';
import type { KeepEntry, PlanChange } from '@/lib/journey/plan-edits';
import type { ChildPlanControls, RemoveOptions } from '@/lib/journey/child-plan-controls';
import { departmentCourses, restoreWizard } from '@/lib/journey/restore-wizard';
import { departmentClearChanges, gradeChoiceBlockers, gradeChoiceChanges, pathwayChanges } from '@/lib/journey/wizard-edits';

// The planner wizard, minus where its plan lives. No account code here: this ships on the
// signed-out /planner page.

/** The plan the wizard edits: the device plan, or a signed-in family's child plan. */
export interface PlanSource {
  plan: CoursePlan;
  loaded: boolean;
  /** Resolves plan keys to courses; defaults to the catalog. */
  lookup?: CourseLookup;
  addCourse: (grade: number, courseId: string) => void;
  removeCourse: (grade: number, courseId: string, opts?: RemoveOptions) => void;
  /** Start over / Clear all. On a child plan, Confirmed courses stay. */
  clearAll: () => void;
  batchUpdate: (removes: PlanChange[], adds: PlanChange[]) => void;
  shareUrl: () => string;
  /** A child's plan only: year states, Confirmed, Honors by contract, custom courses. */
  child?: ChildPlanControls;
}

const keepNothing: KeepEntry = () => false;

/** Signed in only: a share link's "Save as a new child" step (see SharedPlanView). */
export type SaveSharedAsChild = (
  plan: CoursePlan,
  handlers: { onDone: () => void; onCancel: () => void },
) => ReactNode;

type DevicePlan = ReturnType<typeof usePlan>;

export function PlannerSpinner() {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="w-5 h-5 border-2 border-mountie-blue/30 border-t-mountie-blue rounded-full animate-spin" />
    </div>
  );
}

/** The signed-out planner: the plan on this device. */
export function DevicePlanner({
  banner,
  saveSharedAsChild,
}: {
  banner?: ReactNode;
  saveSharedAsChild?: SaveSharedAsChild;
}) {
  const device = usePlan();
  return <PlannerCore source={device} device={device} banner={banner} saveSharedAsChild={saveSharedAsChild} />;
}

export function PlannerCore({
  source,
  device,
  banner,
  saveSharedAsChild,
}: {
  source: PlanSource;
  /** The device plan. A share link's "Save to this device" always writes here. */
  device: DevicePlan;
  banner?: ReactNode;
  saveSharedAsChild?: SaveSharedAsChild;
}) {
  const { plan, addCourse, removeCourse, clearAll, batchUpdate, shareUrl, lookup, child } = source;
  // Wizard autofill never removes or replaces a Confirmed course (spec A3), any course in a
  // Completed year (what the student actually took), or a course with grades (removing it
  // deletes them).
  const keep: KeepEntry = useMemo(
    () =>
      child
        ? (grade, key) =>
            child.isConfirmed(grade, key) ||
            child.yearState(grade) === 'completed' ||
            child.hasGrades?.(grade, key) === true
        : keepNothing,
    [child]
  );
  const loaded = source.loaded && device.loaded;
  const { replacePlan } = device;
  const { shared, sharedKey, dismiss } = useSharedPlan();
  const [wizard, setWizard] = useState<WizardState>(INITIAL_WIZARD_STATE);
  // Once, when the plan first loads: a saved plan opens on Review with its pathways picked,
  // not on a blank step 1. Set during render, so step 1 never flashes. Writes nothing.
  const [restored, setRestored] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  if (loaded && !restored) {
    setRestored(true);
    const add = readAddParam();
    setAdding(add);
    const start = restoreWizard(plan);
    // Adding a course from its page happens on Review, where the four years are.
    setWizard(add ? { ...start, currentStep: WIZARD_STEPS.length - 1 } : start);
  }
  const closeAdding = useCallback(() => {
    setAdding(null);
    // Drop ?add= so a reload or a bookmark doesn't ask again.
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash);
  }, []);

  const goToStep = useCallback((step: number) => {
    setWizard((prev) => ({
      ...prev,
      currentStep: Math.max(0, Math.min(step, WIZARD_STEPS.length - 1)),
      confirmedBlock: undefined,
    }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goNext = useCallback(() => {
    setWizard((prev) => ({
      ...prev,
      currentStep: Math.min(prev.currentStep + 1, WIZARD_STEPS.length - 1),
      confirmedBlock: undefined,
    }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goBack = useCallback(() => {
    setWizard((prev) => ({
      ...prev,
      currentStep: Math.max(prev.currentStep - 1, 0),
      confirmedBlock: undefined,
    }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Clear all courses for a department from the plan (via batch)
  const clearDepartmentCourses = useCallback(
    (department: string) => {
      const removes = departmentClearChanges(plan, department, keep);
      if (removes.length > 0) {
        batchUpdate(removes, []);
      }
    },
    [plan, batchUpdate, keep]
  );

  // Apply a pathway: atomically remove old dept courses + add new ones
  const applyPathway = useCallback(
    (department: string, pathwayId: string, courses: Record<number, string>) => {
      // A Confirmed course stays, and the pathway's course for its grade isn't added.
      const { removes, adds } = pathwayChanges(plan, department, courses, keep);
      batchUpdate(removes, adds);
      setWizard((prev) => {
        // Clear stale gradeChoices for this department so PathwayCard
        // previews show the new pathway's courses, not leftovers.
        const newGradeChoices = { ...prev.gradeChoices };
        for (const key of Object.keys(newGradeChoices)) {
          if (key.startsWith(`${department}-`)) {
            delete newGradeChoices[key];
          }
        }
        return {
          ...prev,
          selections: { ...prev.selections, [department]: pathwayId },
          gradeChoices: newGradeChoices,
          confirmedBlock: undefined,
        };
      });
    },
    [plan, batchUpdate, keep]
  );

  // Swap a single grade's course within a department
  const setGradeChoice = useCallback(
    (key: string, courseId: string, grade: number, department: string) => {
      const changes = gradeChoiceChanges(plan, grade, department, courseId, keep);
      // A Confirmed or graded course (or a Completed year) holds this grade: the choice
      // changes nothing, and the card says why.
      if (!changes) {
        const completed = child?.yearState(grade) === 'completed';
        // The grades note only when a course that actually blocked the choice (this
        // department, this grade) has grades and isn't Confirmed: for a Confirmed one,
        // "Unlock it" is the first step whatever its grades.
        const graded =
          !completed &&
          gradeChoiceBlockers(plan, grade, department, keep).some(
            (id) => !child?.isConfirmed(grade, id) && child?.hasGrades?.(grade, id) === true,
          );
        setWizard((prev) => ({ ...prev, confirmedBlock: key, blockedByCompleted: completed, blockedByGrades: graded }));
        return;
      }
      batchUpdate(changes.removes, changes.adds);
      setWizard((prev) => ({
        ...prev,
        gradeChoices: { ...prev.gradeChoices, [key]: courseId },
        confirmedBlock: undefined,
      }));
    },
    [plan, batchUpdate, keep, child]
  );

  const setMathEntry = useCallback((entryId: string) => {
    setWizard((prev) => ({
      ...prev,
      selections: { ...prev.selections, mathEntry: entryId || undefined },
    }));
  }, []);

  const setLanguageEntry = useCallback((entryId: string) => {
    setWizard((prev) => ({
      ...prev,
      selections: { ...prev.selections, languageEntry: entryId || undefined },
    }));
  }, []);

  const handleSaveShared = useCallback(
    (next: CoursePlan): boolean => {
      // Written synchronously; on failure the shared view stays open with an error
      if (!replacePlan(next)) return false;
      // Review shows what was saved and has no auto-fill, so this adds no writes
      setWizard(restoreWizard(next));
      dismiss();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    },
    [replacePlan, dismiss]
  );

  // Read storage at save time: another tab may have saved since this one loaded.
  // The in-memory plan counts too, in case this tab's own writes were refused.
  const devicePlan = device.plan;
  const deviceHasSavedPlan = useCallback(() => hasSavedPlan() || !isPlanEmpty(devicePlan), [devicePlan]);

  const handleStartOver = useCallback(() => {
    clearAll();
    setWizard(INITIAL_WIZARD_STATE);
  }, [clearAll]);

  // Determine which steps have been "completed"
  const completedSteps = new Set<number>();
  // A plan changed by hand matches no pathway but still covers the department.
  (['english', 'math', 'science', 'social-studies', 'world-languages'] as const).forEach((dept, i) => {
    if (wizard.selections[dept] || departmentCourses(plan, dept).length > 0) completedSteps.add(i);
  });
  const healthCourses = ['health-9', 'drivers-ed-10', 'health-11', 'health-12'];
  if (healthCourses.some((id) =>
    [9, 10, 11, 12].some((g) => (plan[g] ?? []).includes(id))
  )) {
    completedSteps.add(5);
  }

  const finishedYears = child ? [9, 10, 11, 12].filter((g) => child.yearState(g) === 'completed') : [];

  if (!loaded) return <PlannerSpinner />;

  // A share link is shown read-only in place of the wizard. Nothing is saved
  // unless the visitor presses "Save to this device". The wizard stays mounted
  // (hidden) underneath: unmounting it would re-run step auto-fill on Discard.
  return (
    <>
      {shared && (
        // TODO(ui): on a child's plan, "Save to this device" saves where the parent isn't
        // looking; say where the plan went.
        <SharedPlanView
          key={sharedKey}
          shared={shared}
          deviceHasSavedPlan={deviceHasSavedPlan}
          onDiscard={dismiss}
          onSave={handleSaveShared}
          saveAsChild={saveSharedAsChild}
        />
      )}
      <div hidden={!!shared}>
        {adding && (
          <AddFromCatalog courseId={adding} plan={plan} onAdd={(grade) => addCourse(grade, adding)} onClose={closeAdding} />
        )}
        <WizardLayout
          currentStep={wizard.currentStep}
          completedSteps={completedSteps}
          plan={plan}
          onStepClick={goToStep}
          onStartOver={handleStartOver}
          keepsSettled={!!child}
          banner={banner}
          lookup={lookup}
        >
          {finishedYears.length > 0 && wizard.currentStep < WIZARD_STEPS.length - 1 && (
            <p className="mb-5 px-3 py-2.5 rounded-lg bg-white border border-border text-xs text-text-muted leading-relaxed">
              <span className="font-semibold text-text">
                Grade {finishedYears.join(' and ').replace(/ and (?=.* and )/g, ', ')}{' '}
                {finishedYears.length === 1 ? 'is' : 'are'} already finished.
              </span>{' '}
              Picking a pathway fills in a typical year. On Review, change it to what was really taken.
            </p>
          )}
          <WizardContent
            wizard={wizard}
            plan={plan}
            addCourse={addCourse}
            removeCourse={removeCourse}
            clearAll={clearAll}
            shareUrl={shareUrl}
            applyPathway={applyPathway}
            setGradeChoice={setGradeChoice}
            setMathEntry={setMathEntry}
            setLanguageEntry={setLanguageEntry}
            clearDepartmentCourses={clearDepartmentCourses}
            goNext={goNext}
            goBack={goBack}
            goToStep={goToStep}
            completedSteps={completedSteps}
            suspended={!!shared}
            lookup={lookup}
            child={child}
          />
        </WizardLayout>
      </div>
    </>
  );
}
