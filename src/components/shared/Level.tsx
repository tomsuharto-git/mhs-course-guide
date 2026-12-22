import type { Course, CourseLevel } from "@/data/types";

export const LEVEL_LABELS: Record<CourseLevel, string> = {
  academic: "Academic",
  honors: "Honors",
  ap: "AP",
  "high-honors": "High Honors",
  resource: "Resource",
};

const SAYS_IT: Partial<Record<CourseLevel, RegExp>> = {
  honors: /\bH$|\bH\b(?! ?H)|Honors/,
  ap: /\bAP\b|Advanced Placement/i,
  "high-honors": /\bHH\b|High Honors/,
  resource: /\bResource\b/i,
};

/** The level, only when the course's name doesn't already say it. Academic is the default. */
export function levelNote({ name, level }: Pick<Course, "name" | "level">): string | null {
  if (level === "academic" || SAYS_IT[level]?.test(name)) return null;
  return LEVEL_LABELS[level];
}

export function LevelNote({ course }: { course: Pick<Course, "name" | "level"> }) {
  const note = levelNote(course);
  return note ? <span className="text-[13px] text-text-muted">{note}</span> : null;
}

export function gradesText(grades: number[]): string {
  if (grades.length === 1) return `Grade ${grades[0]}`;
  return `Grades ${grades[0]}–${grades[grades.length - 1]}`;
}

export function creditsText(credits: number, duration: string): string {
  const term = duration === "full-year" ? "full year" : duration === "quarter" ? "quarter" : "semester";
  return `${credits} credits, ${term}`;
}
