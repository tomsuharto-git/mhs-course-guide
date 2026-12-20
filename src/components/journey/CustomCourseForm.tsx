"use client";

import { useId, useState, type FormEvent } from "react";
import type { CourseLevel } from "@/data/types";
import type { CustomCourseInput, CustomCourseTerm } from "@/lib/journey/child-plan-controls";

// "Add a course that isn't listed", inside a child's year column. No account code: the
// signed-in planner passes the add function down.

const LEVEL_OPTIONS: { value: CourseLevel; label: string }[] = [
  { value: "academic", label: "Academic" },
  { value: "honors", label: "Honors" },
  { value: "high-honors", label: "High Honors" },
  { value: "ap", label: "AP" },
  { value: "resource", label: "Resource" },
];

const TERM_OPTIONS: { value: CustomCourseTerm; label: string }[] = [
  { value: "full-year", label: "Full year" },
  { value: "s1", label: "Semester 1" },
  { value: "s2", label: "Semester 2" },
  { value: "quarter", label: "Quarter" },
];

export const NAME_MAX = 120;

export interface CustomCourseValues {
  name: string;
  credits: string;
  level: CourseLevel;
  term: CustomCourseTerm;
}

export type CustomCourseErrors = Partial<Record<"name" | "credits", string>>;

/** Checks the form. Returns the course to add, or the errors to show. */
export function validateCustomCourse(
  v: CustomCourseValues,
): { course: CustomCourseInput; errors?: undefined } | { course?: undefined; errors: CustomCourseErrors } {
  const errors: CustomCourseErrors = {};
  const name = v.name.trim();
  if (name.length === 0) errors.name = "Enter the course name.";
  else if (name.length > NAME_MAX) errors.name = `Use ${NAME_MAX} characters or fewer.`;
  const raw = v.credits.trim();
  const credits = raw === "" ? NaN : Number(raw);
  if (!Number.isFinite(credits) || credits < 0.5 || credits > 40 || !Number.isInteger(credits * 2)) {
    errors.credits = "Credits must be 0.5 to 40, in steps of 0.5.";
  }
  if (errors.name || errors.credits) return { errors };
  return { course: { name, credits, level: v.level, term: v.term } };
}

const INITIAL: CustomCourseValues = { name: "", credits: "5", level: "academic", term: "full-year" };

const inputClass =
  "w-full rounded-md border border-border bg-white px-2 py-1.5 text-[13px] text-text focus:outline-none focus:ring-2 focus:ring-mountie-blue/30 focus:border-mountie-blue";
const labelClass = "block text-[11px] font-medium text-text mb-1";

export function CustomCourseForm({
  onAdd,
  onCancel,
}: {
  /** False when the add was refused (the course limit); the form stays open. */
  onAdd: (course: CustomCourseInput) => boolean;
  onCancel: () => void;
}) {
  const id = useId();
  const [values, setValues] = useState<CustomCourseValues>(INITIAL);
  const [errors, setErrors] = useState<CustomCourseErrors & { form?: string }>({});

  const set = <K extends keyof CustomCourseValues>(key: K, value: CustomCourseValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const result = validateCustomCourse(values);
    if (result.errors) {
      setErrors(result.errors);
      return;
    }
    try {
      if (onAdd(result.course)) {
        setValues(INITIAL);
        setErrors({});
        onCancel();
      }
    } catch (err) {
      // The plan refuses what the database would; say so rather than lose the form.
      setErrors({ form: err instanceof RangeError ? err.message : "Couldn't add the course." });
    }
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label="Add a course that isn't listed"
      className="rounded-lg border border-border bg-warm-gray/60 p-2.5 space-y-2"
    >
      <div>
        <label htmlFor={`${id}-name`} className={labelClass}>Course name</label>
        <input
          id={`${id}-name`}
          type="text"
          value={values.name}
          maxLength={NAME_MAX + 20}
          onChange={(e) => set("name", e.target.value)}
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? `${id}-name-err` : undefined}
          className={inputClass}
          autoFocus
        />
        {errors.name && <p id={`${id}-name-err`} className="text-[11px] text-red-600 mt-1">{errors.name}</p>}
      </div>
      <div>
        <label htmlFor={`${id}-credits`} className={labelClass}>Credits</label>
        <input
          id={`${id}-credits`}
          type="number"
          inputMode="decimal"
          min={0.5}
          max={40}
          step={0.5}
          value={values.credits}
          onChange={(e) => set("credits", e.target.value)}
          aria-invalid={!!errors.credits}
          aria-describedby={errors.credits ? `${id}-credits-err` : undefined}
          className={inputClass}
        />
        {errors.credits && <p id={`${id}-credits-err`} className="text-[11px] text-red-600 mt-1">{errors.credits}</p>}
      </div>
      <div>
        <label htmlFor={`${id}-level`} className={labelClass}>Level</label>
        <select
          id={`${id}-level`}
          value={values.level}
          onChange={(e) => set("level", e.target.value as CourseLevel)}
          className={inputClass}
        >
          {LEVEL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-term`} className={labelClass}>Term</label>
        <select
          id={`${id}-term`}
          value={values.term}
          onChange={(e) => set("term", e.target.value as CustomCourseTerm)}
          className={inputClass}
        >
          {TERM_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      {errors.form && <p role="alert" className="text-[11px] text-red-600">{errors.form}</p>}
      <div className="flex gap-2 pt-0.5">
        <button
          type="submit"
          className="flex-1 py-1.5 rounded-md bg-mountie-blue text-white text-[12px] font-medium hover:bg-mountie-dark transition-colors"
        >
          Add course
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 py-1.5 rounded-md border border-border text-[12px] text-text-muted hover:text-text transition-colors"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
