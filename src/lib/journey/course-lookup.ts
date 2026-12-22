import { getCourseById, plannableCourses } from '@/data/courses';
import type { Course } from '@/data/types';

/**
 * Resolves a plan key to a course. Plan keys are catalog ids for catalog (and
 * retired) courses and `custom:<id>` for custom courses (Course objects with
 * department 'custom'). A retired course keeps the department and fulfills stored
 * with its enrollment. Signed-out users only ever see the catalog.
 */
export interface CourseLookup {
  get(key: string): Course | undefined;
  all: Course[];
}

export const CUSTOM_PREFIX = 'custom:';

export function isCustomKey(key: string): boolean {
  return key.startsWith(CUSTOM_PREFIX);
}

/** Catalog only. The signed-out default. */
export const CATALOG_LOOKUP: CourseLookup = {
  get: (key) => getCourseById(key),
  all: plannableCourses,
};

/** Catalog plus extra courses. Extra wins on a key clash. */
export function withExtraCourses(extra: Course[]): CourseLookup {
  const extraMap = new Map(extra.map((c) => [c.id, c]));
  return {
    get: (key) => extraMap.get(key) ?? getCourseById(key),
    all: [...plannableCourses.filter((c) => !extraMap.has(c.id)), ...extra],
  };
}

/** Accepts a lookup or a plain course array (the older call style). */
export function toLookup(source: CourseLookup | Course[] | undefined): CourseLookup {
  if (!source) return CATALOG_LOOKUP;
  if (Array.isArray(source)) {
    const map = new Map(source.map((c) => [c.id, c]));
    return { get: (key) => map.get(key), all: source };
  }
  return source;
}
