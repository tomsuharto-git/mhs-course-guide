"use client";

import { useState, useCallback, useMemo, type ReactNode } from 'react';
import type { Grade } from '@/lib/school-year';
import { usePlan } from '@/lib/journey/use-plan';
import { useSharedPlan } from '@/lib/journey/use-shared-plan';
import { isPlanEmpty } from '@/lib/journey/share-link';
import { hasSavedPlan, type CoursePlan } from '@/lib/journey/plan-state';
import { SharedPlanView } from '@/components/journey/SharedPlanView';
import { WIZARD_STEPS } from '@/data/wizard/steps';
import { WizardState, INITIAL_WIZARD_STATE } from '@/data/wizard/types';
import { AddFromCatalog, readAddParam } from './AddFromCatalog';
import { AlreadyTaken } from './steps/AlreadyTaken';
import { HEALTH_AUTO_COURSES } from '@/data/wizard/health-auto';
import { gradesText } from '@/lib/journey/grades-text';
import { GradeQuestion } from './steps/GradeQuestion';
import type { TakenControls } from './taken-context';
import { WizardLayout } from './WizardLayout';
import { WizardContent } from './WizardContent';
import { getCourseById } from '@/data/courses';
import { useDeviceGrade, type DeviceGrade } from '@/lib/journey/device-grade';
import type { YearState } from '@/lib/journey/year-state';
import { CATALOG_LOOKUP, type CourseLookup } from '@/lib/journey/course-lookup';
import type { KeepEntry, PlanChange } from '@/lib/journey/plan-edits';
import type { ChildPlanControls, RemoveOptions } from '@/lib/journey/child-plan-controls';
import { restoreWizard } from '@/lib/journey/restore-wizard';
import { departmentClearChanges, type GradeOpen, gradeChoiceBlockers, gradeChoiceChanges, pathwayChanges } from '@/lib/journey/wizard-edits';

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
  /** Signed out: the grade set on this device, if any, and the year states it gives. */
  deviceGrade?: DeviceGrade;
  yearState?: (grade: number) => YearState;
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
  const { loaded: gradeLoaded, yearState, ...deviceGrade } = useDeviceGrade();
  const source: PlanSource = { ...device, loaded: device.loaded && gradeLoaded, deviceGrade, yearState };
  return <PlannerCore source={source} device={device} banner={banner} saveSharedAsChild={saveSharedAsChild} />;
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
  const { plan, addCourse, removeCourse, clearAll, batchUpdate, shareUrl, lookup, child, deviceGrade } = source;
  const yearState = child?.yearState ?? source.yearState;
  // A 9th grader has nothing behind them, so isn't asked what they took. They can still fill in
  // this year ('open'); once they have, it's settled for the rest of the visit ('used').
  const [ninth, setNinth] = useState<'no' | 'open' | 'used'>('no');
  const inNinth = yearState?.(9) === 'in-progress';
  // Finished years, then this year, for a 10th to 12th grader. Empty for everyone else, and
  // then the planner works as if the grade weren't known.
  const takenYears = useMemo(() => {
    const now = [10, 11, 12].find((g) => yearState?.(g) === 'in-progress');
    if (now) return [9, 10, 11, 12].filter((g) => g <= now);
    return inNinth && ninth !== 'no' ? [9] : [];
  }, [yearState, inNinth, ninth]);
  // This year's courses a pathway filled in during this visit ("10:alg-2-h"): still a
  // suggestion, so another pathway may replace them. Everything else this year is settled.
  const [suggested, setSuggested] = useState<ReadonlySet<string>>(new Set());
  const settled: KeepEntry = useCallback(
    (grade, key) =>
      yearState?.(grade) === 'completed' || (takenYears.includes(grade) && !suggested.has(`${grade}:${key}`)),
    [yearState, takenYears, suggested]
  );
  const locked: KeepEntry = useCallback(
    (grade, key) => child?.isConfirmed(grade, key) === true || child?.hasGrades?.(grade, key) === true,
    [child]
  );
  // Autofill never removes or replaces a Confirmed course (spec A3), what the student has
  // taken or is taking, or a course with grades (removing it deletes them).
  const keep: KeepEntry = useMemo(
    () => (yearState ? (grade, key) => locked(grade, key) || settled(grade, key) : keepNothing),
    [yearState, locked, settled]
  );
  // Nor does it add to a finished year: that holds only what was really taken.
  const open: GradeOpen = useCallback((grade) => yearState?.(grade) !== 'completed', [yearState]);
  const noteSuggested = useCallback(
    (adds: PlanChange[]) => {
      const now = adds.filter((a) => takenYears.includes(a.grade));
      if (now.length > 0) setSuggested((prev) => new Set([...prev, ...now.map((a) => `${a.grade}:${a.courseId}`)]));
    },
    [takenYears]
  );
  const loaded = source.loaded && device.loaded;
  const { replacePlan } = device;
  const { shared, sharedKey, dismiss } = useSharedPlan();
  const [wizard, setWizard] = useState<WizardState>(INITIAL_WIZARD_STATE);
  // Once, when the plan first loads: a saved plan opens on Review with its pathways picked,
  // not on a blank step 1. Set during render, so step 1 never flashes. Writes nothing.
  const [restored, setRestored] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  // A question shown before the steps (or over them, from Review).
  const [intro, setIntro] = useState<'grade' | 'taken' | null>(null);
  if (loaded && !restored) {
    setRestored(true);
    const add = readAddParam();
    setAdding(add);
    const start = restoreWizard(plan);
    // Adding a course from its page happens on Review, where the four years are.
    setWizard(add ? { ...start, currentStep: WIZARD_STEPS.length - 1 } : start);
    // Only an empty plan is asked: a returning visitor isn't interrupted.
    if (!add && isPlanEmpty(plan)) {
      if (deviceGrade && !deviceGrade.answered) setIntro('grade');
      else if (takenYears.length > 0) setIntro('taken');
    }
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
      lastChange: undefined,
    }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goNext = useCallback(() => {
    setWizard((prev) => ({
      ...prev,
      currentStep: Math.min(prev.currentStep + 1, WIZARD_STEPS.length - 1),
      confirmedBlock: undefined,
      lastChange: undefined,
    }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goBack = useCallback(() => {
    setWizard((prev) => ({
      ...prev,
      currentStep: Math.max(prev.currentStep - 1, 0),
      confirmedBlock: undefined,
      lastChange: undefined,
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
      const { removes, adds } = pathwayChanges(plan, department, courses, keep, open);
      batchUpdate(removes, adds);
      noteSuggested(adds);
      // The first year the pathway changes, for "Switching to … closes …".
      const swapped = adds
        .map(({ grade, courseId }) => ({ grade, to: courseId, from: removes.find((x) => x.grade === grade)?.courseId }))
        .find(({ from, to }) => from && from !== to);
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
          lastChange: swapped?.from ? { department, grade: swapped.grade, from: swapped.from, to: swapped.to } : undefined,
        };
      });
    },
    [plan, batchUpdate, keep, open, noteSuggested]
  );

  // Swap a single grade's course within a department
  const setGradeChoice = useCallback(
    (key: string, courseId: string, grade: number, department: string) => {
      const completed = !open(grade);
      const changes = completed ? null : gradeChoiceChanges(plan, grade, department, courseId, keep);
      // A Confirmed or graded course (or a Completed year) holds this grade: the choice
      // changes nothing, and the card says why.
      if (!changes) {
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
      noteSuggested(changes.adds);
      const from = changes.removes[0]?.courseId;
      setWizard((prev) => ({
        ...prev,
        gradeChoices: { ...prev.gradeChoices, [key]: courseId },
        confirmedBlock: undefined,
        lastChange: from && from !== courseId ? { department, grade, from, to: courseId } : undefined,
      }));
    },
    [plan, batchUpdate, keep, open, child, noteSuggested]
  );

  // "Pick each year yourself": one year's course, matching no pathway in particular.
  const setYearCourse = useCallback(
    (department: string, grade: number, courseId: string | null) => {
      if (!open(grade)) return;
      const here = (plan[grade] ?? []).filter((id) => getCourseById(id)?.department === department);
      if (here.some((id) => keep(grade, id))) return;
      const adds = courseId ? [{ grade, courseId }] : [];
      batchUpdate(here.map((id) => ({ grade, courseId: id })), adds);
      noteSuggested(adds);
      setWizard((prev) => ({
        ...prev,
        selections: { ...prev.selections, [department]: undefined },
        lastChange: here[0] && courseId && here[0] !== courseId ? { department, grade, from: here[0], to: courseId } : undefined,
      }));
    },
    [plan, batchUpdate, keep, open, noteSuggested]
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
      setIntro(null);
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

  const editTaken = useCallback(() => {
    setNinth((prev) => (prev === 'no' ? 'open' : prev));
    setIntro('taken');
    window.scrollTo({ top: 0 });
  }, []);

  const handleStartOver = useCallback(() => {
    clearAll();
    setWizard(INITIAL_WIZARD_STATE);
    setSuggested(new Set());
    setNinth('no');
    if (takenYears.length > 1) editTaken();
  }, [clearAll, takenYears, editTaken]);

  // The years still to plan. For a student with nothing ahead (a senior), every year counts.
  const ahead = [9, 10, 11, 12].filter((g) => !takenYears.includes(g));
  const toPlan = ahead.length > 0 ? ahead : [9, 10, 11, 12];
  // A subject is ticked once the years ahead have something in it: what was already taken
  // doesn't make it done. A plan changed by hand matches no pathway but still counts.
  const completedSteps = new Set<number>();
  const has = (match: (id: string) => boolean) => toPlan.some((g) => (plan[g] ?? []).some(match));
  (['english', 'math', 'science', 'social-studies', 'world-languages'] as const).forEach((dept, i) => {
    if (has((id) => (lookup ?? CATALOG_LOOKUP).get(id)?.department === dept)) completedSteps.add(i);
  });
  if (has((id) => Object.values(HEALTH_AUTO_COURSES).includes(id))) completedSteps.add(5);

  const emptyYears = takenYears.filter((g) => yearState?.(g) === 'completed' && (plan[g] ?? []).length === 0);

  // Changed on "Already taken": no longer a pathway's suggestion.
  const settle = (grade: number, key: string) => {
    setNinth('used');
    setSuggested((prev) => new Set([...prev].filter((k) => k !== `${grade}:${key}`)));
  };
  const nothingAhead = ahead.length > 0 && ahead.every((g) => (plan[g] ?? []).length === 0);
  const backTo = nothingAhead ? 0 : wizard.currentStep;
  const afterTaken =
    backTo === 0 && ahead.length > 0
      ? {
          label: `Next: plan ${gradesText(ahead)}`,
          note: `Next, choose courses for ${gradesText(ahead)}, one subject at a time, starting with English. The courses above stay as they are.`,
        }
      : { label: `Back to ${WIZARD_STEPS[backTo].label}` };
  const closeIntro = (saved: boolean) => {
    // Opened and skipped with nothing changed: 9th grade works as it always did.
    setNinth((prev) => (prev === 'open' ? (saved ? 'used' : 'no') : prev));
    if (saved) setSuggested(new Set());
    // The answers may have changed what the plan matches. Back to the same step, or to the
    // first subject when the years ahead are still empty.
    setWizard((prev) => ({ ...restoreWizard(plan), currentStep: saved && nothingAhead ? 0 : prev.currentStep }));
    setIntro(null);
    window.scrollTo({ top: 0 });
  };
  const answerGrade = (grade: Grade | null) => {
    deviceGrade?.setGrade(grade);
    setNinth('no');
    setIntro(grade !== null && grade >= 10 ? 'taken' : null);
    window.scrollTo({ top: 0 });
  };
  const taken: TakenControls | undefined =
    takenYears.length > 0
      ? {
          settled,
          finished: (grade) => !open(grade),
          locked,
          setYearCourse,
          edit: () => editTaken(),
        }
      : undefined;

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
        {intro && (
          <>
            {banner}
            {intro === 'grade' ? (
              <GradeQuestion
                current={deviceGrade?.grade ?? null}
                onAnswer={answerGrade}
                onCancel={deviceGrade?.answered || !isPlanEmpty(plan) ? () => setIntro(null) : undefined}
              />
            ) : (
              <AlreadyTaken
                plan={plan}
                years={takenYears}
                finished={(grade) => !open(grade)}
                locked={locked}
                addCourse={(grade, id) => {
                  settle(grade, id);
                  addCourse(grade, id);
                }}
                removeCourse={(grade, id) => {
                  settle(grade, id);
                  removeCourse(grade, id);
                }}
                next={afterTaken}
                onDone={closeIntro}
                suspended={!!shared}
                lookup={lookup}
                child={child}
              />
            )}
          </>
        )}
        {!intro && <WizardLayout
          currentStep={wizard.currentStep}
          completedSteps={completedSteps}
          plan={plan}
          onStepClick={goToStep}
          onStartOver={handleStartOver}
          keepsSettled={!!child}
          banner={banner}
          lookup={lookup}
        >
          {inNinth && ninth === 'no' && wizard.currentStep === 0 && (
            <div className="mb-6">
              <button type="button" onClick={editTaken} className="py-2 text-left font-semibold text-mountie-blue hover:underline">
                Add this year&apos;s courses
              </button>
              <span className="text-text-muted"> first, and the planner builds on them.</span>
            </div>
          )}
          {emptyYears.length > 0 && wizard.currentStep < WIZARD_STEPS.length - 1 && (
            <p className="mb-5 px-3 py-2.5 rounded-lg bg-white border border-border text-[13px] text-text-muted leading-relaxed">
              Grade {emptyYears.join(' and ').replace(/ and (?=.* and )/g, ', ')}{' '}
              {emptyYears.length === 1 ? 'is' : 'are'} finished but empty.{' '}
              <button type="button" onClick={() => editTaken()} className="font-medium text-mountie-blue hover:underline">
                Add what was taken
              </button>
            </p>
          )}
          <WizardContent
            wizard={wizard}
            plan={plan}
            addCourse={addCourse}
            removeCourse={removeCourse}
            clearAll={() => {
              clearAll();
              setSuggested(new Set());
            }}
            shareUrl={shareUrl}
            applyPathway={applyPathway}
            setGradeChoice={setGradeChoice}
            setMathEntry={setMathEntry}
            setLanguageEntry={setLanguageEntry}
            clearDepartmentCourses={clearDepartmentCourses}
            goNext={goNext}
            goBack={goBack}
            goToStep={goToStep}
            suspended={!!shared}
            lookup={lookup}
            child={child}
            yearState={yearState}
            taken={taken}
            onSetGrade={deviceGrade ? () => setIntro('grade') : undefined}
            onEditTaken={inNinth || takenYears.length > 0 ? () => editTaken() : undefined}
            editTakenLabel={inNinth ? 'Edit this year' : undefined}
          />
        </WizardLayout>}
      </div>
    </>
  );
}
