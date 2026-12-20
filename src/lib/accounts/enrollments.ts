import type { Database } from '@/lib/supabase/database.types';
import { createClient } from '@/lib/supabase/client';
import { getCourseById } from '@/data/courses';
import type { Course, CourseLevel, Duration } from '@/data/types';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { CUSTOM_PREFIX, withExtraCourses, type CourseLookup } from '@/lib/journey/course-lookup';

// A child's four-year plan, stored as one enrollments row per course per grade.
// Row-level security does the real access checks; these helpers only shape the calls.
// Browser only, and never imported by code that ships on signed-out pages.

export type Enrollment = Database['public']['Tables']['enrollments']['Row'];

export type Term = 'full-year' | 's1' | 's2' | 'quarter';

/** Max enrollments per child. The database enforces it too (P0001). */
export const ENROLLMENT_LIMIT = 60;

/** What the plan keeps about one entry beyond its key. Keyed in ChildPlanState by `${grade}:${key}`. */
export interface EntryMeta {
  id: string;
  name: string;
  credits: number;
  level: CourseLevel;
  term: Term;
  confirmed: boolean;
  levelOverride: CourseLevel | null;
  courseId: string | null;
}

export interface ChildPlanState {
  plan: CoursePlan;
  meta: Record<string, EntryMeta>;
}

/** One element of save_enrollments' p_upserts. A type alias so it is assignable to Json. */
export type EnrollmentUpsert = {
  id: string;
  grade_level: number;
  position: number;
  course_id: string | null;
  name: string;
  credits: number;
  level: CourseLevel;
  term: Term;
  confirmed: boolean;
  level_override: CourseLevel | null;
};

export interface ChildPlanDiff {
  removes: string[];
  upserts: EnrollmentUpsert[];
}

export const GRADES = [9, 10, 11, 12] as const;

export function metaKey(grade: number, key: string): string {
  return `${grade}:${key}`;
}

/** The plan key for a row: its catalog id, or `custom:<id>` for a course that isn't listed. */
export function keyFor(e: Pick<Enrollment, 'id' | 'course_id'>): string {
  return e.course_id ?? `${CUSTOM_PREFIX}${e.id}`;
}

/** The term a newly added catalog course starts with. The parent can change it later. */
export function termForDuration(d: Duration): Term {
  if (d === 'semester') return 's1';
  if (d === 'quarter') return 'quarter';
  return 'full-year';
}

export function emptyChildPlanState(): ChildPlanState {
  return { plan: { 9: [], 10: [], 11: [], 12: [] }, meta: {} };
}

export function toChildPlanState(rows: Enrollment[]): ChildPlanState {
  const sorted = [...rows].sort(
    (a, b) =>
      a.grade_level - b.grade_level ||
      a.position - b.position ||
      a.created_at.localeCompare(b.created_at) ||
      a.id.localeCompare(b.id),
  );
  const state = emptyChildPlanState();
  for (const r of sorted) {
    const key = keyFor(r);
    const list = state.plan[r.grade_level] ?? (state.plan[r.grade_level] = []);
    // The database allows a catalog course once per grade; guard anyway so a key is unique.
    if (list.includes(key)) continue;
    list.push(key);
    state.meta[metaKey(r.grade_level, key)] = {
      id: r.id,
      name: r.name,
      // numeric(4,2) can arrive as a string.
      credits: Number(r.credits),
      level: r.level as CourseLevel,
      term: r.term as Term,
      confirmed: r.confirmed,
      levelOverride: r.level_override as CourseLevel | null,
      courseId: r.course_id,
    };
  }
  return state;
}

function upsertsOf(state: ChildPlanState): Map<string, EnrollmentUpsert> {
  const out = new Map<string, EnrollmentUpsert>();
  for (const grade of GRADES) {
    (state.plan[grade] ?? []).forEach((key, position) => {
      const m = state.meta[metaKey(grade, key)];
      if (!m) return; // A key without meta can't be stored; the hook never makes one.
      out.set(m.id, {
        id: m.id,
        grade_level: grade,
        position,
        course_id: m.courseId,
        name: m.name,
        credits: m.credits,
        level: m.level,
        term: m.term,
        confirmed: m.confirmed,
        level_override: m.levelOverride,
      });
    });
  }
  return out;
}

function sameUpsert(a: EnrollmentUpsert, b: EnrollmentUpsert): boolean {
  return (Object.keys(a) as (keyof EnrollmentUpsert)[]).every((k) => a[k] === b[k]);
}

/**
 * What to send to turn `before` (what the server has) into `after`. Entries are matched by
 * enrollment id; position is the index within the grade, so a remove or reorder also
 * updates the positions of the entries that moved.
 *
 * `childId` names the child both states belong to: the save goes to that child only.
 */
export function diffChildPlan(before: ChildPlanState, after: ChildPlanState, childId: string): ChildPlanDiff {
  void childId; // The RPC takes the child separately; upserts carry no child_id.
  const was = upsertsOf(before);
  const now = upsertsOf(after);
  const removes = [...was.keys()].filter((id) => !now.has(id));
  const upserts: EnrollmentUpsert[] = [];
  for (const [id, u] of now) {
    const prev = was.get(id);
    if (!prev || !sameUpsert(prev, u)) upserts.push(u);
  }
  return { removes, upserts };
}

export function isEmptyDiff(d: ChildPlanDiff): boolean {
  return d.removes.length === 0 && d.upserts.length === 0;
}

export async function loadChildPlan(childId: string): Promise<ChildPlanState> {
  const { data, error } = await createClient()
    .from('enrollments')
    .select('*')
    .eq('child_id', childId)
    .order('grade_level', { ascending: true })
    .order('position', { ascending: true });
  if (error) throw error;
  return toChildPlanState(data ?? []);
}

/** Applies a diff in one transaction. Safe to retry: removes and upserts are by id. */
export async function saveChildPlanDiff(childId: string, d: ChildPlanDiff): Promise<void> {
  if (isEmptyDiff(d)) return;
  const { error } = await createClient().rpc('save_enrollments', {
    p_child: childId,
    p_removes: d.removes,
    p_upserts: d.upserts,
  });
  if (error) throw error;
}

function durationForTerm(t: Term): Duration {
  if (t === 'full-year') return 'full-year';
  if (t === 'quarter') return 'quarter';
  return 'semester';
}

/**
 * The catalog plus a Course for every custom entry and every catalog id the current
 * catalog no longer has (retired), built from the copy stored with the enrollment.
 */
export function lookupFor(state: ChildPlanState): CourseLookup {
  const extra = new Map<string, Course>();
  for (const grade of GRADES) {
    for (const key of state.plan[grade] ?? []) {
      const m = state.meta[metaKey(grade, key)];
      if (!m) continue;
      if (m.courseId !== null && getCourseById(m.courseId)) continue;
      const existing = extra.get(key);
      if (existing) {
        if (!existing.grades.includes(grade)) existing.grades.push(grade);
        continue;
      }
      extra.set(key, {
        id: key,
        code: '',
        name: m.name,
        department: 'custom',
        level: m.level,
        grades: [grade],
        credits: m.credits,
        duration: durationForTerm(m.term),
        description: '',
        prerequisites: [],
        tags: [],
        fulfills: [],
      });
    }
  }
  return withExtraCourses([...extra.values()]);
}
