"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Course } from "@/data/types";
import { isCatalogCourse } from "@/data/courses";
import { DeptDot } from "@/components/shared/DeptDot";
import { LevelNote } from "@/components/shared/Level";
import type { RemoveOptions } from "@/lib/journey/child-plan-controls";

/** How long the "Tap again to remove" prompt for a Confirmed course stays up. */
export const CONFIRMED_REMOVE_WINDOW_MS = 4000;

/** Asked before removing a course that has grades: removing it deletes them. */
export const GRADED_REMOVE_QUESTION = "This course has grades. Remove it and its grades?";

// TODO(ui): show who changed a course in the planner (design: "every grade and course change records who made it").
export function CourseSlot({
  course,
  onRemove,
  confirmed = false,
  onToggleConfirmed,
  problem,
  honorsByContract,
  hasGrades = false,
}: {
  course: Course;
  /** Omit for a read-only slot (no remove button). */
  /** `{ withGrades: true }` after the parent answered "Remove it and its grades?". */
  onRemove?: (opts?: RemoveOptions) => void;
  /** Child plans only: the course is Confirmed (drawn as a lock). Removing it takes two taps. */
  confirmed?: boolean;
  /** Child plans only. Omit and there's no lock. */
  onToggleConfirmed?: () => void;
  /** What's wrong with the course's place in the plan. */
  problem?: string;
  /** Child plans only, for a contract-Honors course at Academic level. */
  honorsByContract?: { checked: boolean; onChange: (checked: boolean) => void };
  /** Child plans only: the course has grades, so removing it asks first (Remove / Keep). */
  hasGrades?: boolean;
}) {
  const isCustom = course.department === "custom";
  // A retired course (no longer in the catalog) has no course page to link to.
  const linkable = !isCustom && isCatalogCourse(course.id);
  const [armed, setArmed] = useState(false);
  const [asking, setAsking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Unconfirmed in the meantime: a single tap removes again.
  const prompting = armed && confirmed;

  // No longer graded (the graded set loaded and says so): close the question, so it can't
  // come back later without a new tap. Adjusting state during render, not in an effect.
  if (asking && !hasGrades) setAsking(false);
  const askingGrades = asking && hasGrades;

  const handleRemove = () => {
    if (!onRemove) return;
    // Grades are lost with the course: ask in words, with no timeout and no second-tap skip.
    if (hasGrades) {
      setAsking(true);
      return;
    }
    if (confirmed && !prompting) {
      setArmed(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        setArmed(false);
      }, CONFIRMED_REMOVE_WINDOW_MS);
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setArmed(false);
    onRemove();
  };

  const confirmGradedRemove = () => {
    setAsking(false);
    onRemove?.({ withGrades: true });
  };

  // The year is already on screen: "Health - Grade 9" reads as "Health".
  const name = course.name.replace(/ - Grade \d+$/, "");

  return (
    <div className={`plan-slot flex items-start gap-2.5 ${confirmed ? "plan-slot-locked" : ""}`}>
      <DeptDot department={course.department} className="plan-narrow relative top-[5px]" />
      <div className="min-w-0 flex-1">
        {!linkable ? (
          <span>{name}</span>
        ) : (
          <Link href={`/courses/${course.id}`} target="_blank" className="hover:text-mountie-blue hover:underline underline-offset-4">
            {name}
          </Link>
        )}{" "}
        <LevelNote course={course} />
        {honorsByContract?.checked && <span className="text-[13px] text-text-muted">Honors (contract)</span>}
        {problem && <p className="mt-1 w-fit rounded bg-warn-bg px-1.5 py-0.5 text-[13px] text-warn">{problem}</p>}
        {honorsByContract && (
          <label className="mt-1 flex items-center gap-1.5 text-[13px] text-text-muted cursor-pointer">
            <input
              type="checkbox"
              checked={honorsByContract.checked}
              onChange={(e) => honorsByContract.onChange(e.target.checked)}
              className="h-3.5 w-3.5 accent-mountie-blue"
            />
            Taking it at Honors level
          </label>
        )}
        {askingGrades && (
          <div role="alertdialog" aria-label={`Remove ${course.name} and its grades`} className="mt-1.5">
            <p className="text-[13px] font-medium text-red-700">{GRADED_REMOVE_QUESTION}</p>
            <div className="mt-1 flex gap-1.5">
              <button
                type="button"
                onClick={confirmGradedRemove}
                className="px-2 py-0.5 rounded text-[13px] font-medium bg-red-600 text-white hover:bg-red-700 transition-colors"
              >
                Remove
              </button>
              <button
                type="button"
                onClick={() => setAsking(false)}
                className="px-2 py-0.5 rounded text-[13px] border border-border text-text hover:border-mountie-blue hover:text-mountie-blue transition-colors"
              >
                Keep
              </button>
            </div>
          </div>
        )}
        {prompting && !askingGrades && (
          <p role="status" className="mt-1 text-[13px] font-medium text-red-600">
            Confirmed. Tap again to remove.
          </p>
        )}
      </div>

      <span className="plan-narrow shrink-0 text-[15px] tabular-nums text-text-muted">{course.credits}</span>

      <div className="slot-controls -my-1 flex shrink-0 flex-row-reverse items-center print:hidden">
        {onToggleConfirmed && (
          <button
            type="button"
            onClick={onToggleConfirmed}
            aria-pressed={confirmed}
            aria-label={`Confirmed: ${course.name}`}
            title={confirmed ? "Confirmed: autofill and Clear all leave it alone" : "Mark as Confirmed"}
            className={`rounded p-1.5 ${
              confirmed ? "text-mountie-blue" : "slot-control text-text-muted hover:text-mountie-blue"
            }`}
          >
            {confirmed ? (
              <svg width="12" height="12" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                <path d="M4 6V4.2a3 3 0 0 1 6 0V6h.6c.4 0 .7.3.7.7v5.6c0 .4-.3.7-.7.7H3.4a.7.7 0 0 1-.7-.7V6.7c0-.4.3-.7.7-.7H4zm1.3 0h3.4V4.2a1.7 1.7 0 1 0-3.4 0V6z" />
              </svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
                <path d="M4.2 6V4.2a2.8 2.8 0 0 1 5.6 0" />
                <rect x="2.9" y="6" width="8.2" height="6.4" rx="1" />
              </svg>
            )}
          </button>
        )}

        {/* With a mouse, the controls show on hover or focus (.slot-control). On touch they always show. */}
        {onRemove && (
          <button
            type="button"
            onClick={handleRemove}
            className="slot-control rounded p-1.5 text-text-muted hover:text-red-700"
            aria-label={`Remove ${course.name}`}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d="M3.5 3.5l7 7M3.5 10.5l7-7" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
