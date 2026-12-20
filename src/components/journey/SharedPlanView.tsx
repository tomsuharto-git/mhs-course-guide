"use client";

import { useState, type ReactNode } from 'react';
import { CATALOG_LOOKUP, CourseLookup } from '@/lib/journey/course-lookup';
import { CoursePlan } from '@/lib/journey/plan-state';
import {
  canSaveShared,
  ambiguousKey,
  joinWithOr,
  LEAVE_OUT,
  resolveAmbiguous,
  unavailableChoices,
  type AmbiguousCourse,
  type SharedPlan,
} from '@/lib/journey/share-link';
import { YearColumn } from './YearColumn';

const GRADES = [9, 10, 11, 12] as const;


function AmbiguousPicker({
  item,
  choice,
  unavailable,
  onChoose,
  lookup,
}: {
  lookup: CourseLookup;
  item: AmbiguousCourse;
  choice: string | undefined;
  /** Picked by another picker in the same grade. */
  unavailable: Set<string>;
  onChoose: (value: string) => void;
}) {
  const courseName = (id: string) => lookup.get(id)?.name ?? id;
  const btn = (selected: boolean) =>
    `text-[12px] px-2.5 py-1 rounded-md border transition-colors text-left ${
      selected
        ? 'bg-mountie-blue text-white border-mountie-blue'
        : 'border-border text-text hover:border-mountie-blue hover:text-mountie-blue disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-border disabled:hover:text-text'
    }`;

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5">
      <p className="text-[12px] font-medium text-amber-900 mb-2">
        {joinWithOr(item.candidates.map(courseName))}: pick one
      </p>
      <div className="flex flex-wrap gap-1.5">
        {item.candidates.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={choice === id}
            disabled={unavailable.has(id)}
            onClick={() => onChoose(id)}
            className={btn(choice === id)}
          >
            {courseName(id)}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={choice === LEAVE_OUT}
          onClick={() => onChoose(LEAVE_OUT)}
          className={btn(choice === LEAVE_OUT)}
        >
          Leave it out
        </button>
      </div>
    </div>
  );
}

// TODO(ui): Move focus into the replace confirm when it opens, and add aria-describedby.
// TODO(ui): Label each ambiguous-course picker as a group for screen readers.
// TODO(ui): Say why "Save to this device" is disabled (pick a course, or nothing to save).
export function SharedPlanView({
  shared,
  deviceHasSavedPlan,
  onDiscard,
  onSave,
  lookup = CATALOG_LOOKUP,
  saveAsChild,
}: {
  /** Resolves plan keys to courses; defaults to the catalog. */
  lookup?: CourseLookup;
  shared: SharedPlan;
  /** Asked at save time, not render time: another tab may have saved since this view opened. */
  deviceHasSavedPlan: () => boolean;
  onDiscard: () => void;
  /** Returns false if the browser refused to store the plan. */
  onSave: (plan: CoursePlan) => boolean;
  /**
   * Signed in only: renders the step that saves `plan` as a new child. Supplied by the
   * signed-in planner, so this file (which ships signed out) carries no account code.
   * `onDone` closes the shared view; `onCancel` closes the step.
   */
  saveAsChild?: (plan: CoursePlan, handlers: { onDone: () => void; onCancel: () => void }) => ReactNode;
}) {
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [asChild, setAsChild] = useState(false);

  // Show picks in the columns as they're made, so the parent sees what will be saved
  const preview = resolveAmbiguous(shared, choices);
  const canSave = canSaveShared(shared, choices);

  const save = () => {
    // Re-check here too: Replace must never save a plan that Save would refuse
    if (!canSave) {
      setConfirming(false);
      return;
    }
    const ok = onSave(preview);
    setConfirming(false);
    setSaveFailed(!ok);
  };

  const handleSave = () => {
    if (!canSave) return;
    if (deviceHasSavedPlan()) setConfirming(true);
    else save();
  };

  const choose = (key: string, value: string) => {
    // A changed pick invalidates any open "Replace?" question
    setConfirming(false);
    setSaveFailed(false);
    // An open "Save as a new child" step stays: it saves the picks as they stand.
    setChoices((prev) => ({ ...prev, [key]: value }));
  };

  const n = shared.unknownCount;

  return (
    <div>
      {/* Banner */}
      <div className="mb-5 p-4 rounded-xl border border-mountie-blue/30 bg-mountie-blue/5">
        <p className="text-sm text-text">
          You&apos;re viewing a shared plan. Nothing has been saved. Your own plan is untouched.
        </p>

        {asChild && saveAsChild ? (
          <div className="mt-3">
            {saveAsChild(preview, { onDone: onDiscard, onCancel: () => setAsChild(false) })}
          </div>
        ) : confirming ? (
          <div role="alertdialog" aria-label="Replace saved plan" className="mt-3 p-3 rounded-lg bg-white border border-border">
            <p className="text-sm text-text mb-3">
              This replaces the plan saved on this device. Replace it?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={save}
                className="px-3 py-1.5 rounded-lg text-sm font-medium bg-red-600 text-white hover:bg-red-700 transition-colors"
              >
                Replace
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="px-3 py-1.5 rounded-lg text-sm border border-border text-text hover:border-mountie-blue hover:text-mountie-blue transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onDiscard}
              className="px-3 py-1.5 rounded-lg text-sm border border-border bg-white text-text hover:border-mountie-blue hover:text-mountie-blue transition-colors"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={!canSave}
              className="px-3 py-1.5 rounded-lg text-sm font-medium bg-mountie-blue text-white hover:bg-mountie-dark transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Save to this device
            </button>
            {saveAsChild && (
              <button
                type="button"
                onClick={() => setAsChild(true)}
                disabled={!canSave}
                className="px-3 py-1.5 rounded-lg text-sm font-medium border border-mountie-blue bg-white text-mountie-blue hover:bg-mountie-blue/10 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Save as a new child
              </button>
            )}
          </div>
        )}

        {saveFailed && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            Couldn&apos;t save on this device. Your browser may be blocking storage.
          </p>
        )}
      </div>

      {n > 0 && (
        <p className="mb-5 text-sm text-amber-800 p-3 bg-amber-50 border border-amber-200 rounded-lg">
          {n === 1
            ? "1 course in this link isn't in the current catalog and was left out."
            : `${n} courses in this link aren't in the current catalog and were left out.`}
        </p>
      )}

      {/* 4-year grid (same layout as ReviewStep) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {GRADES.map((grade) => {
          const pickers = shared.ambiguous.filter((a) => a.grade === grade);
          return (
            <YearColumn key={grade} grade={grade} plan={preview} readOnly lookup={lookup}>
              {pickers.length > 0 &&
                pickers.map((a) => (
                  <AmbiguousPicker
                    lookup={lookup}
                    key={ambiguousKey(a)}
                    item={a}
                    choice={choices[ambiguousKey(a)]}
                    unavailable={unavailableChoices(shared, choices, a)}
                    onChoose={(value) => choose(ambiguousKey(a), value)}
                  />
                ))}
            </YearColumn>
          );
        })}
      </div>
    </div>
  );
}
