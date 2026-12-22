import { Course, Department, CourseLevel, DEPARTMENT_META } from "@/data/types";

export interface FilterState {
  q: string;
  departments: Department[];
  grades: number[];
  levels: CourseLevel[];
}

const NUMERALS: Record<string, string> = { "1": "i", "2": "ii", "3": "iii", "4": "iv", "5": "v" };

/** What families type, and the words the catalog uses for it. Whole words only. */
const ALIASES: [RegExp, string][] = [
  [/\bapush\b/g, "ap u s history"],
  [/\bus\b/g, "u s"],
  [/\bphys(ical)? ed\b|\bp ?e\b|\bgym( class)?\b/g, "physical education"],
  [/\bcomp sci\b|\bcs\b/g, "computer science"],
  [/\bap lang\b/g, "ap english language"],
  [/\bap lit\b/g, "ap english literature"],
  [/\bap gov\b/g, "ap government"],
  [/\besl\b/g, "ell"],
  [/\bchinese\b/g, "mandarin"],
];

/** Lower case, no punctuation, and 1 to 5 as Roman numerals, so "Algebra 2" finds "Algebra II". */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((w) => NUMERALS[w] ?? w)
    .join(" ");
}

function expandQuery(q: string): string {
  let out = normalize(q);
  for (const [pattern, words] of ALIASES) out = out.replace(pattern, words);
  return out;
}

/**
 * How well a course matches: 0 for no match, higher is better. Every word must start a word
 * somewhere in the course. Name matches come first, then tags and department, then descriptions.
 */
function score(course: Course, query: string, rawQuery: string): number {
  if (course.code.toLowerCase().startsWith(rawQuery)) return 100;
  const name = normalize(course.name);
  if (name === query) return 95;
  const words = query.split(" ");
  // A lone numeral must match whole: "Spanish I" shouldn't bring up Spanish II.
  const starts = (text: string) =>
    words.every((w) => new RegExp(`\\b${w}${/^(i|ii|iii|iv|v)$/.test(w) ? "\\b" : ""}`).test(text));
  if (name.startsWith(query) && starts(name)) return 90;
  if (starts(name)) return 80;
  const department = normalize(`${DEPARTMENT_META[course.department].label} ${course.tags.join(" ")}`);
  const isPe = course.tags.includes("pe") ? " physical education" : "";
  if (starts(`${name} ${department}${isPe}`)) return 60;
  return ` ${normalize(course.description)} `.includes(` ${query}`) ? 20 : 0;
}

export function filterCourses(courses: Course[], filters: FilterState): Course[] {
  const kept = courses.filter(
    (course) =>
      (filters.departments.length === 0 || filters.departments.includes(course.department)) &&
      (filters.grades.length === 0 || course.grades.some((g) => filters.grades.includes(g))) &&
      (filters.levels.length === 0 || filters.levels.includes(course.level)),
  );
  const query = expandQuery(filters.q);
  if (!query) return kept;
  const raw = filters.q.trim().toLowerCase();
  return kept
    .map((course) => ({ course, score: score(course, query, raw) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score) // stable: ties keep catalog order
    .map((r) => r.course);
}

export function parseFiltersFromParams(params: URLSearchParams): FilterState {
  return {
    q: params.get("q") || "",
    departments: (params.get("dept")?.split(",").filter(Boolean) || []) as Department[],
    grades: params.get("grade")?.split(",").map(Number).filter(Boolean) || [],
    levels: (params.get("level")?.split(",").filter(Boolean) || []) as CourseLevel[],
  };
}

export function filtersToParams(filters: FilterState): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.departments.length) params.set("dept", filters.departments.join(","));
  if (filters.grades.length) params.set("grade", filters.grades.join(","));
  if (filters.levels.length) params.set("level", filters.levels.join(","));
  return params;
}
