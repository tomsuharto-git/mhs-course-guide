import { DEPARTMENT_META, type Department } from "@/data/types";

/** The department's color code. Decorative: the department or course name is always beside it. */
export function DeptDot({ department, className = "" }: { department: Department; className?: string }) {
  // A stored copy may name a department the app doesn't know: show it as Other.
  const { color } = DEPARTMENT_META[department] ?? DEPARTMENT_META.custom;
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-[9px] w-[9px] shrink-0 rounded-full ${className}`}
      style={{ backgroundColor: color }}
    />
  );
}
