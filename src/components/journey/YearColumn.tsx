"use client";

import { useState, type ReactNode } from "react";
import { Course } from "@/data/types";
import { CATALOG_LOOKUP, CourseLookup } from "@/lib/journey/course-lookup";
import { creditsForGrade } from "@/lib/journey/credit-calculator";
import { creditLoad, minCredits } from "@/lib/journey/credit-load";
import { CoursePlan } from "@/lib/journey/plan-state";
import type { ChildPlanControls, RemoveOptions } from "@/lib/journey/child-plan-controls";
import { YEAR_STATE_LABELS, type YearState } from "@/lib/journey/year-state";
import { CourseSlot } from "./CourseSlot";
import { CustomCourseForm } from "./CustomCourseForm";

const GRADE_LABELS: Record<number, string> = {
  9: "Freshman",
  10: "Sophomore",
  11: "Junior",
  12: "Senior",
};

const STATE_CHIP: Record<YearState, string> = {
  completed: "bg-warm-gray text-text-muted",
  "in-progress": "bg-mountie-blue text-white",
  planning: "border border-border text-text-muted/70",
};

const STATE_FRAME: Record<YearState, string> = {
  completed: "bg-[#f7f7f4] border-[#e6e5de]",
  "in-progress": "bg-white border-mountie-blue ring-2 ring-mountie-blue/15",
  planning: "bg-white border-border",
};

const EMPTY_HINTS: Record<number, string> = {
  9: "Start with your core classes: English, Math, Science, Social Studies",
  10: "Build on your 9th grade foundation with next-level courses",
  11: "Focus on AP courses and electives in your areas of interest",
  12: "Finish strong with remaining requirements and senior electives",
};

// Spec A2: the generic "start with your core classes" is wrong for a finished year.
const COMPLETED_HINT = "Add the courses taken this year";

export function YearColumn({
  grade,
  plan,
  onAdd,
  onRemove,
  readOnly = false,
  lookup = CATALOG_LOOKUP,
  children,
  child,
  yearState,
}: {
  grade: number;
  plan: CoursePlan;
  onAdd?: () => void;
  onRemove?: (courseId: string, opts?: RemoveOptions) => void;
  /** Hides "+ Add Course", remove buttons and credit warnings. */
  readOnly?: boolean;
  /** Resolves plan keys to courses; defaults to the catalog. */
  lookup?: CourseLookup;
  /** Extra content rendered under the course list (e.g. shared-plan pickers). */
  children?: ReactNode;
  /**
   * A child's plan (signed in): year state, Confirmed locks, Honors by contract and custom
   * courses. Omitted signed out, where the column looks as it always has.
   */
  child?: ChildPlanControls;
  /** Signed out, once the student's grade is set. A child's plan has its own. */
  yearState?: (grade: number) => YearState;
}) {
  const [addingCustom, setAddingCustom] = useState(false);
  const state = (child?.yearState ?? yearState)?.(grade);
  const selectedIds = plan[grade] ?? [];
  const courses = selectedIds
    .map((id) => lookup.get(id))
    .filter((c): c is Course => c !== undefined);
  const credits = creditsForGrade(plan, grade, lookup);

  const hasEnoughCourses = courses.length >= 4;
  const load = creditLoad(grade, credits);
  // A finished year reports what was earned and stays quiet (spec A2).
  const creditWarning = readOnly || state === "completed"
    ? null
    : load === "ok" || (load === "low" && !hasEnoughCourses)
      ? null
      : load;

  const creditPill = credits > 0 && (
    <span
      className={`text-xs font-medium px-2 py-0.5 rounded-full ${
        creditWarning === "overloaded"
          ? "bg-red-50 text-red-600"
          : creditWarning === "heavy"
            ? "bg-amber-50 text-amber-700"
            : creditWarning === "low"
              ? "bg-red-50 text-red-600"
              : "bg-warm-gray text-text-muted"
      }`}
    >
      {credits} cr{state === "completed" ? " earned" : ""}
    </span>
  );

  return (
    <div
      className={`rounded-xl border shadow-sm flex flex-col min-h-[320px] print:min-h-0 print:shadow-none break-inside-avoid ${state ? STATE_FRAME[state] : "bg-white border-border"}`}
      data-year-state={state}
    >
      {/* Header */}
      <div className="px-4 pt-4 pb-3 border-b border-border/60">
        <div className="flex items-baseline justify-between">
          <div>
            <h3
              className={`text-lg font-[family-name:var(--font-heading)] tracking-wider uppercase ${state === "completed" ? "text-[#6f6e69]" : "text-text"}`}
            >
              Grade {grade}
            </h3>
            <span className="text-xs text-text-muted">{GRADE_LABELS[grade]}</span>
          </div>
          {state ? (
            <span
              className={`self-start text-[9px] font-medium uppercase tracking-[0.09em] px-[7px] py-0.5 rounded ${STATE_CHIP[state]}`}
            >
              {YEAR_STATE_LABELS[state]}
            </span>
          ) : (
            creditPill
          )}
        </div>
        {state && creditPill && <div className="mt-1.5">{creditPill}</div>}
        {creditWarning === "overloaded" && (
          <p className="text-[11px] text-red-500 mt-1">More than nine periods can hold. Remove some courses.</p>
        )}
        {creditWarning === "heavy" && (
          <p className="text-[11px] text-amber-600 mt-1">Heavy load. Most students take 35 to 40 credits.</p>
        )}
        {creditWarning === "low" && (
          <p className="text-[11px] text-red-500 mt-1">Below recommended minimum ({minCredits(grade)} cr)</p>
        )}
      </div>

      {/* Course list */}
      <div className="flex-1 px-3 py-3 space-y-2">
        {courses.map((course) => {
          const confirmed = child?.isConfirmed(grade, course.id) ?? false;
          const contract =
            child && !readOnly && course.contractHonors && course.level === "academic" && course.department !== "custom";
          return (
            <CourseSlot
              key={course.id}
              course={course}
              onRemove={readOnly || !onRemove ? undefined : (opts) => onRemove(course.id, opts)}
              confirmed={confirmed}
              onToggleConfirmed={child && !readOnly ? () => child.setConfirmed(grade, course.id, !confirmed) : undefined}
              completed={state === "completed"}
              hasGrades={!readOnly && (child?.hasGrades?.(grade, course.id) ?? false)}
              honorsByContract={
                contract
                  ? {
                      checked: child.levelOverride(grade, course.id) === "honors",
                      onChange: (on) => child.setLevelOverride(grade, course.id, on ? "honors" : null),
                    }
                  : undefined
              }
            />
          );
        })}

        {children}

        {courses.length === 0 && !children && !addingCustom && (
          <div className="text-center py-5 px-2">
            <p className="text-xs text-text-muted/40 mb-1">No courses yet</p>
            {!readOnly && (
              <p className="text-[11px] text-text-muted/30 leading-relaxed">
                {state === "completed" ? COMPLETED_HINT : EMPTY_HINTS[grade]}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Add button */}
      {!readOnly && (
      <div className="px-3 pb-3 mt-auto print:hidden">
        <button
          onClick={onAdd}
          className="w-full py-2 rounded-lg border border-dashed border-border text-sm text-text-muted hover:border-mountie-blue hover:text-mountie-blue hover:bg-mountie-blue/5 transition-colors"
        >
          {state === "completed" ? "+ Add what was taken" : "+ Add Course"}
        </button>
        {child && (
          addingCustom ? (
            <div className="mt-2">
              <CustomCourseForm
                onAdd={(c) => child.addCustomCourse(grade, c)}
                onCancel={() => setAddingCustom(false)}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingCustom(true)}
              className="mt-1.5 w-full text-[11px] text-text-muted hover:text-mountie-blue transition-colors"
            >
              Add a course that isn&apos;t listed
            </button>
          )
        )}
      </div>
      )}
    </div>
  );
}
