"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Course, DEPARTMENT_META } from "@/data/types";
import { isCatalogCourse } from "@/data/courses";
import { LevelBadge } from "@/components/shared/Badge";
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
  completed = false,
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
  /** Child plans only: the year is finished, so the slot is dimmed (still editable). */
  completed?: boolean;
  /** Child plans only, for a contract-Honors course at Academic level. */
  honorsByContract?: { checked: boolean; onChange: (checked: boolean) => void };
  /** Child plans only: the course has grades, so removing it asks first (Remove / Keep). */
  hasGrades?: boolean;
}) {
  // Never crash on a department the app doesn't know (a stored copy, say): show it as Other.
  const dept = DEPARTMENT_META[course.department] ?? DEPARTMENT_META.custom;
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

  const frame = confirmed
    ? "border-mountie-blue bg-mountie-blue/[0.035]"
    : completed
      ? "border-[#e6e5de] bg-[#fbfbf9]"
      : "bg-white border-border hover:border-border/80";

  return (
    <div
      className={`group relative rounded-lg border pl-2.5 pr-1.5 py-2 flex items-start gap-2 transition-all duration-200 ${frame}`}
    >
      {/* Department color accent */}
      <div
        className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full"
        style={{ backgroundColor: completed && !confirmed ? "#b9b8b1" : dept.color }}
      />

      <div className="flex-1 min-w-0 ml-1">
        {!linkable ? (
          <span className={`text-[13px] font-medium leading-tight line-clamp-2 ${completed ? "text-[#6f6e69]" : "text-text"}`}>
            {course.name}
          </span>
        ) : (
          <Link
            href={`/courses/${course.id}`}
            target="_blank"
            className={`text-[13px] font-medium leading-tight hover:text-mountie-blue transition-colors line-clamp-2 ${completed ? "text-[#6f6e69]" : "text-text"}`}
          >
            {course.name}
          </Link>
        )}
        <div className="flex flex-wrap items-center gap-1.5 mt-1">
          <LevelBadge level={course.level} deptColor={dept.color} />
          {honorsByContract?.checked && (
            <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded border border-mountie-blue/30 text-mountie-blue bg-mountie-blue/5">
              Honors (contract)
            </span>
          )}
          <span className="text-[11px] text-text-muted">{course.credits} cr</span>
        </div>
        {honorsByContract && (
          <label className="mt-1.5 flex items-center gap-1.5 text-[11px] text-text-muted cursor-pointer">
            <input
              type="checkbox"
              checked={honorsByContract.checked}
              onChange={(e) => honorsByContract.onChange(e.target.checked)}
              className="h-3 w-3 accent-mountie-blue"
            />
            Taking it at Honors level
          </label>
        )}
        {askingGrades && (
          <div role="alertdialog" aria-label={`Remove ${course.name} and its grades`} className="mt-1.5">
            <p className="text-[11px] font-medium text-red-700">{GRADED_REMOVE_QUESTION}</p>
            <div className="mt-1 flex gap-1.5">
              <button
                type="button"
                onClick={confirmGradedRemove}
                className="px-2 py-0.5 rounded text-[11px] font-medium bg-red-600 text-white hover:bg-red-700 transition-colors"
              >
                Remove
              </button>
              <button
                type="button"
                onClick={() => setAsking(false)}
                className="px-2 py-0.5 rounded text-[11px] border border-border text-text hover:border-mountie-blue hover:text-mountie-blue transition-colors"
              >
                Keep
              </button>
            </div>
          </div>
        )}
        {prompting && !askingGrades && (
          <p role="status" className="mt-1 text-[11px] font-medium text-red-600">
            Confirmed. Tap again to remove.
          </p>
        )}
      </div>

      <div className="shrink-0 flex items-center print:hidden">
        {onToggleConfirmed && (
          <button
            type="button"
            onClick={onToggleConfirmed}
            aria-pressed={confirmed}
            aria-label={`Confirmed: ${course.name}`}
            title={confirmed ? "Confirmed: autofill and Clear all leave it alone" : "Mark as Confirmed"}
            className={`p-1 rounded transition-colors ${
              confirmed ? "text-mountie-blue hover:bg-mountie-blue/10" : "text-text-muted/35 hover:text-mountie-blue hover:bg-mountie-blue/5"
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

        {/* Remove button — always visible for touch, subdued until hover */}
        {onRemove && (
          <button
            type="button"
            onClick={handleRemove}
            className="p-1 rounded text-text-muted/30 hover:text-red-500 hover:bg-red-50 active:bg-red-100 transition-colors"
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
