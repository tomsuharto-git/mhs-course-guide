"use client";

import { Department, CourseLevel, DEPARTMENT_META } from "@/data/types";

interface FilterBarProps {
  departments: Department[];
  grades: number[];
  levels: CourseLevel[];
  onDepartmentToggle: (dept: Department) => void;
  onGradeToggle: (grade: number) => void;
  onLevelToggle: (level: CourseLevel) => void;
  onClear: () => void;
  resultCount: number;
}

// "custom" courses only exist in a signed-in plan, never in the catalog
const ALL_DEPARTMENTS = (Object.entries(DEPARTMENT_META) as [Department, { label: string }][]).filter(
  ([dept]) => dept !== "custom",
);
const ALL_GRADES = [9, 10, 11, 12];
const ALL_LEVELS: { value: CourseLevel; label: string }[] = [
  { value: "academic", label: "Academic" },
  { value: "honors", label: "Honors" },
  { value: "ap", label: "AP" },
  { value: "high-honors", label: "High Honors" },
  { value: "resource", label: "Resource" },
];

function FilterGroup({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="gap-2.5 sm:flex">
      <p className="mb-1.5 w-14 shrink-0 text-[15px] text-text-muted sm:mb-0 sm:pt-1.5">{title}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Chip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`cursor-pointer rounded-md border px-2.5 py-1.5 text-sm ${
        active
          ? "bg-mountie-blue text-white border-mountie-blue"
          : "border-border bg-white text-text hover:border-mountie-blue"
      }`}
    >
      {label}
    </button>
  );
}

export function FilterBar({
  departments,
  grades,
  levels,
  onDepartmentToggle,
  onGradeToggle,
  onLevelToggle,
  onClear,
  resultCount,
}: FilterBarProps) {
  const hasFilters = departments.length > 0 || grades.length > 0 || levels.length > 0;

  return (
    <div className="space-y-3">
      <div className="space-y-2.5">
        <FilterGroup title="Subject">
          {ALL_DEPARTMENTS.map(([dept, meta]) => (
            <Chip
              key={dept}
              label={meta.label}
              active={departments.includes(dept)}
              onClick={() => onDepartmentToggle(dept)}
            />
          ))}
        </FilterGroup>

        <FilterGroup title="Grade">
          {ALL_GRADES.map((g) => (
            <Chip
              key={g}
              label={`${g}`}
              active={grades.includes(g)}
              onClick={() => onGradeToggle(g)}
            />
          ))}
        </FilterGroup>

        <FilterGroup title="Level">
          {ALL_LEVELS.map((l) => (
            <Chip
              key={l.value}
              label={l.label}
              active={levels.includes(l.value)}
              onClick={() => onLevelToggle(l.value)}
            />
          ))}
        </FilterGroup>
      </div>

      <div className="flex items-center justify-between pt-2">
        <p aria-live="polite">
          <span className="font-semibold tabular-nums">{resultCount}</span> course{resultCount !== 1 ? "s" : ""}
        </p>
        {hasFilters && (
          <button type="button" onClick={onClear} className="py-1 font-semibold text-mountie-blue hover:underline">
            Clear filters
          </button>
        )}
      </div>
    </div>
  );
}
