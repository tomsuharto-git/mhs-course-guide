"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { DEPARTMENT_META, type Course, type Department } from "@/data/types";
import { graduationRequirements, totalCreditsRequired } from "@/data/graduation-requirements";
import { WIZARD_STEPS } from "@/data/wizard/steps";
import { CATALOG_LOOKUP, type CourseLookup } from "@/lib/journey/course-lookup";
import { calculateProgress, creditsForGrade, totalCredits } from "@/lib/journey/credit-calculator";
import { creditLoad, minCredits } from "@/lib/journey/credit-load";
import type { CoursePlan } from "@/lib/journey/plan-state";
import type { ChildPlanControls, RemoveOptions } from "@/lib/journey/child-plan-controls";
import { YEAR_STATE_LABELS, type YearState } from "@/lib/journey/year-state";
import { DeptDot } from "@/components/shared/DeptDot";
import { CourseSlot } from "./CourseSlot";
import { CustomCourseForm } from "./CustomCourseForm";

const GRADES = [9, 10, 11, 12] as const;

/** One row per subject: its graduation requirement and the planner step that changes it. */
const SUBJECTS: { department: Department; area: string; step: string }[] = [
  { department: "english", area: "English Language Arts", step: "english" },
  { department: "math", area: "Mathematics", step: "math" },
  { department: "science", area: "Science", step: "science" },
  { department: "social-studies", area: "Social Studies", step: "social-studies" },
  { department: "world-languages", area: "World Languages", step: "world-languages" },
  { department: "health-pe", area: "Health & Physical Education", step: "health-pe" },
  { department: "visual-performing-arts", area: "Visual & Performing Arts", step: "electives" },
  { department: "career-technical", area: "21st Century Life & Careers / CTE", step: "electives" },
];
/** Rows shown only when the plan has such a course. */
const EXTRA: Department[] = ["special-education", "custom"];

const at = (row: number, col: number) => ({ "--row": row, "--col": col }) as CSSProperties;

/** Key into `problems`. */
export const slotKey = (grade: number, courseId: string) => `${grade}:${courseId}`;

/**
 * A four-year plan: subjects by grade on a wide screen and on paper, one list per grade on a
 * phone (see `.plan` in globals.css). Used by Review and by the read-only shared-plan view.
 */
export function PlanTable({
  plan,
  lookup = CATALOG_LOOKUP,
  readOnly = false,
  onAdd,
  onRemove,
  onEditStep,
  problems,
  child,
  yearState = child?.yearState,
  extra,
}: {
  plan: CoursePlan;
  /** Resolves plan keys to courses; defaults to the catalog. */
  lookup?: CourseLookup;
  /** No adding, removing, locks or credit warnings. */
  readOnly?: boolean;
  onAdd?: (grade: number, department?: Department) => void;
  onRemove?: (grade: number, courseId: string, opts?: RemoveOptions) => void;
  /** Opens the planner step that changes a subject. */
  onEditStep?: (step: number) => void;
  /** What's wrong with a course's place in the plan, by `slotKey`. */
  problems?: ReadonlyMap<string, string>;
  /** A child's plan (signed in): year states, Confirmed locks, Honors by contract, custom courses. */
  child?: ChildPlanControls;
  /** Signed out, once the student's grade is set. A child's plan has its own. */
  yearState?: (grade: number) => YearState;
  /** More content for a year (the shared view's "pick one" questions). */
  extra?: (grade: number) => ReactNode;
}) {
  const [customGrade, setCustomGrade] = useState<number | null>(null);

  const rowOf = (c: Course): Department =>
    SUBJECTS.some((s) => s.department === c.department) || EXTRA.includes(c.department) ? c.department : "custom";
  const byGrade = new Map(
    GRADES.map((g) => [g, (plan[g] ?? []).map((id) => lookup.get(id)).filter((c): c is Course => c !== undefined)]),
  );
  const all = [...byGrade.values()].flat();
  const progress = new Map(calculateProgress(plan, lookup, graduationRequirements).map((p) => [p.area, p]));
  const rows = [
    ...SUBJECTS.map((s) => ({ ...s, progress: progress.get(s.area) })),
    ...EXTRA.filter((d) => all.some((c) => rowOf(c) === d)).map((department) => ({ department, step: null, progress: undefined })),
  ];
  const addRow = rows.length + 2;
  const footRow = addRow + 1;

  return (
    <div className="plan text-[15px] leading-snug">
      {/* Subjects and credits: table shape only. The lists on a phone say it with the dot. */}
      <div className="plan-cell plan-wide plan-head" style={at(1, 1)} />
      {rows.map(({ department, step }, i) => {
        const label = DEPARTMENT_META[department].label;
        return (
          <div key={department} className="plan-cell plan-wide font-semibold" style={at(i + 2, 1)}>
            <span className="flex items-baseline gap-2.5">
              <DeptDot department={department} />
              {step && onEditStep ? (
                <button
                  type="button"
                  aria-label={`Edit ${WIZARD_STEPS.find((s) => s.id === step)!.label}`}
                  onClick={() => onEditStep(WIZARD_STEPS.findIndex((s) => s.id === step))}
                  className="text-left hover:text-mountie-blue hover:underline underline-offset-4"
                >
                  {label}
                </button>
              ) : (
                label
              )}
            </span>
          </div>
        );
      })}
      <div className="plan-cell plan-wide font-semibold" style={at(addRow, 1)}>
        {!readOnly && <span className="pl-[19px] print:hidden">Anything else</span>}
      </div>
      <div className="plan-cell plan-wide plan-foot font-semibold" style={at(footRow, 1)}>
        <span className="pl-[19px]">Credits a year</span>
      </div>

      {GRADES.map((grade, g) => {
        const col = g + 2;
        const state = yearState?.(grade);
        const courses = byGrade.get(grade)!;
        const credits = creditsForGrade(plan, grade, lookup);
        const load = creditLoad(grade, credits);
        // A finished year reports what was earned and stays quiet. A year still being filled
        // isn't "low" until it has a few courses.
        const quiet = readOnly || state === "completed" || (load === "low" && courses.length < 4);
        const canAdd = !readOnly && onAdd !== undefined;
        return (
          <section key={grade} aria-labelledby={`plan-grade-${grade}`} data-year-state={state} className="plan-year mt-7 first:mt-0">
            <div className="plan-cell plan-head flex items-baseline gap-2 border-b-2 border-text pb-1.5" style={at(1, col)}>
              <h3
                id={`plan-grade-${grade}`}
                aria-label={`Grade ${grade}`}
                className="font-[family-name:var(--font-heading)] text-3xl leading-none"
              >
                <span className="plan-narrow">Grade </span>
                {grade}
              </h3>
              {state && <span className="text-[15px] text-text-muted">{YEAR_STATE_LABELS[state]}</span>}
            </div>

            {rows.map(({ department, progress: p }, i) => {
              const mine = courses.filter((c) => rowOf(c) === department);
              const cell = at(i + 2, col);
              if (mine.length === 0) {
                const owed = canAdd && state !== "completed" && all.length > 0 && p && !p.met;
                return (
                  <div key={department} className="plan-cell plan-wide" style={cell}>
                    {owed && (
                      <button
                        type="button"
                        aria-label={`Add ${DEPARTMENT_META[department].label}, grade ${grade}`}
                        onClick={() => onAdd(grade, department)}
                        className="font-semibold text-mountie-blue hover:underline print:hidden"
                      >
                        Add
                      </button>
                    )}
                  </div>
                );
              }
              return (
                <div key={department} className="plan-cell plan-slots" style={cell}>
                  {mine.map((course) => {
                    const confirmed = child?.isConfirmed(grade, course.id) ?? false;
                    const contract =
                      child && !readOnly && course.contractHonors && course.level === "academic" && course.department !== "custom";
                    return (
                      <CourseSlot
                        key={course.id}
                        course={course}
                        problem={problems?.get(slotKey(grade, course.id))}
                        onRemove={readOnly || !onRemove ? undefined : (opts) => onRemove(grade, course.id, opts)}
                        confirmed={confirmed}
                        onToggleConfirmed={child && !readOnly ? () => child.setConfirmed(grade, course.id, !confirmed) : undefined}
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
                </div>
              );
            })}

            <div className="plan-cell" style={at(addRow, col)}>
              {extra?.(grade)}
              {courses.length === 0 && !extra && <p className="plan-narrow py-2 text-text-muted">No courses yet</p>}
              {canAdd && (
                <button
                  type="button"
                  aria-label={`${state === "completed" ? "Add what was taken" : "Add a course"}, grade ${grade}`}
                  onClick={() => onAdd(grade)}
                  className="py-2 text-left font-semibold text-mountie-blue hover:underline print:hidden min-[860px]:py-0"
                >
                  {state === "completed" ? "Add what was taken" : "Add a course"}
                </button>
              )}
              {child && !readOnly && (
                <div className="print:hidden">
                  {customGrade === grade ? (
                    <div className="mt-2">
                      <CustomCourseForm onAdd={(c) => child.addCustomCourse(grade, c)} onCancel={() => setCustomGrade(null)} />
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label="Add a course that isn't listed"
                      onClick={() => setCustomGrade(grade)}
                      className="py-1 text-left text-[13px] text-text-muted underline underline-offset-2 hover:text-mountie-blue"
                    >
                      Not listed? Add it
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="plan-cell plan-foot" style={at(footRow, col)}>
              {(credits > 0 || courses.length > 0) && (
                <p className="font-semibold tabular-nums">
                  {credits}
                  <span className="plan-narrow"> credits</span>
                  {state === "completed" ? " earned" : ""}
                </p>
              )}
              {!quiet && load !== "ok" && (
                <p className={`text-[13px] ${load === "low" ? "text-text-muted" : "text-warn"}`}>
                  {load === "low" && `Below the ${minCredits(grade)} minimum`}
                  {load === "heavy" && "Heavy load. Most students take 35 to 40 credits."}
                  {load === "overloaded" && "More than nine periods can hold. Remove some courses."}
                </p>
              )}
            </div>
          </section>
        );
      })}

      <div className="plan-cell plan-wide plan-head plan-last text-text-muted" style={at(1, 6)}>
        Credits
      </div>
      {rows.map(({ department, progress: p }, i) => (
        <div key={department} className="plan-cell plan-wide plan-last tabular-nums text-text-muted" style={at(i + 2, 6)}>
          {p && all.length > 0 && (
            <span className={p.met ? "" : "rounded bg-warn-bg px-1.5 py-0.5 font-semibold text-warn"}>
              {p.earned} of {p.required}
            </span>
          )}
        </div>
      ))}
      <div className="plan-cell plan-wide" style={at(addRow, 6)} />
      <div className="plan-cell plan-wide plan-last plan-foot font-semibold tabular-nums" style={at(footRow, 6)}>
        {totalCredits(plan, lookup)} of {totalCreditsRequired}
      </div>
    </div>
  );
}
