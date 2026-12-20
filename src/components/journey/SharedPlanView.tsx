"use client";

import { useState } from 'react';
import { getCourseById } from '@/data/courses';
import { CoursePlan } from '@/lib/journey/plan-state';
import {
  canSaveShared,
  ambiguousKey,
  joinWithOr,
  LEAVE_OUT,
  resolveAmbiguous,
  type AmbiguousCourse,
  type SharedPlan,
} from '@/lib/journey/share-link';
import { YearColumn } from './YearColumn';

const GRADES = [9, 10, 11, 12] as const;

const courseName = (id: string) => getCourseById(id)?.name ?? id;

function AmbiguousPicker({
  item,
  choice,
  onChoose,
}: {
  item: AmbiguousCourse;
  choice: string | undefined;
  onChoose: (value: string) => void;
}) {
  const btn = (selected: boolean) =>
    `text-[12px] px-2.5 py-1 rounded-md border transition-colors text-left ${
      selected
        ? 'bg-mountie-blue text-white border-mountie-blue'
        : 'border-border text-text hover:border-mountie-blue hover:text-mountie-blue'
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
  devicePlanIsEmpty,
  onDiscard,
  onSave,
}: {
  shared: SharedPlan;
  devicePlanIsEmpty: boolean;
  onDiscard: () => void;
  onSave: (plan: CoursePlan) => void;
}) {
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);

  // Show picks in the columns as they're made, so the parent sees what will be saved
  const preview = resolveAmbiguous(shared, choices);
  const canSave = canSaveShared(shared, choices);

  const handleSave = () => {
    if (!canSave) return;
    if (devicePlanIsEmpty) onSave(preview);
    else setConfirming(true);
  };

  const n = shared.unknownCount;

  return (
    <div>
      {/* Banner */}
      <div className="mb-5 p-4 rounded-xl border border-mountie-blue/30 bg-mountie-blue/5">
        <p className="text-sm text-text">
          You&apos;re viewing a shared plan. Nothing has been saved. Your own plan is untouched.
        </p>

        {confirming ? (
          <div role="alertdialog" aria-label="Replace saved plan" className="mt-3 p-3 rounded-lg bg-white border border-border">
            <p className="text-sm text-text mb-3">
              This replaces the plan saved on this device. Replace it?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onSave(preview)}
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
          </div>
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
            <YearColumn key={grade} grade={grade} plan={preview} readOnly>
              {pickers.length > 0 &&
                pickers.map((a) => (
                  <AmbiguousPicker
                    key={ambiguousKey(a)}
                    item={a}
                    choice={choices[ambiguousKey(a)]}
                    onChoose={(value) =>
                      setChoices((prev) => ({ ...prev, [ambiguousKey(a)]: value }))
                    }
                  />
                ))}
            </YearColumn>
          );
        })}
      </div>
    </div>
  );
}
