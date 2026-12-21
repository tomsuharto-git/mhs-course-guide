import type { Database } from '@/lib/supabase/database.types';
import { createClient } from '@/lib/supabase/client';
import { getCourseById } from '@/data/courses';
import { DEPARTMENT_META, type Course, type CourseLevel, type Department, type Duration } from '@/data/types';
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
  /** Copied from the catalog when added ('custom' for a course that isn't listed). */
  department: string;
  /** Copied from the catalog when added: the graduation requirements it counts toward. */
  fulfills: string[];
}

/** department and fulfills for a course that isn't listed. */
export const CUSTOM_DEPARTMENT = 'custom' satisfies Department;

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
  department: string;
  fulfills: string[];
  term: Term;
  confirmed: boolean;
  level_override: CourseLevel | null;
};

/** One element of save_enrollments' p_moves: a row whose only change is its place in the list. */
export type EnrollmentMove = { id: string; position: number };

export interface ChildPlanDiff {
  removes: string[];
  upserts: EnrollmentUpsert[];
  /** Position-only changes. The server updates position alone and skips missing ids. */
  moves: EnrollmentMove[];
  /**
   * Ids in `removes` whose removal the parent confirmed knowing their grades go too. The
   * server refuses to remove any other enrollment that has grades.
   */
  confirmedRemoves?: string[];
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

/** Fresh meta for a catalog course newly added to a plan (a new enrollment id), or undefined for an unknown id. */
export function catalogEntryMeta(key: string): EntryMeta | undefined {
  const c = getCourseById(key);
  if (!c) return undefined;
  return {
    id: crypto.randomUUID(),
    name: c.name,
    credits: c.credits,
    level: c.level,
    term: termForDuration(c.duration),
    confirmed: false,
    levelOverride: null,
    courseId: c.id,
    department: c.department,
    fulfills: [...c.fulfills],
  };
}

/**
 * A device or shared plan as a child plan state: every catalog course gets fresh meta, as if
 * added one by one in the planner. Unknown ids (and a repeat within a grade) are skipped and counted.
 */
export function childPlanStateFromPlan(plan: CoursePlan): { state: ChildPlanState; skipped: number } {
  const state = emptyChildPlanState();
  let skipped = 0;
  for (const grade of GRADES) {
    for (const key of plan[grade] ?? []) {
      const m = state.plan[grade].includes(key) ? undefined : catalogEntryMeta(key);
      if (!m) {
        skipped += 1;
        continue;
      }
      state.plan[grade].push(key);
      state.meta[metaKey(grade, key)] = m;
    }
  }
  return { state, skipped };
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
      department: r.department,
      fulfills: r.fulfills ?? [],
    };
  }
  return state;
}

/** Every entry in `state` as the upsert that would store it, by enrollment id. */
export function upsertsOf(state: ChildPlanState): Map<string, EnrollmentUpsert> {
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
        department: m.department,
        fulfills: m.fulfills,
        term: m.term,
        confirmed: m.confirmed,
        level_override: m.levelOverride,
      });
    });
  }
  return out;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => v === b[i]);
  return a === b;
}

function sameUpsert(a: EnrollmentUpsert, b: EnrollmentUpsert, ignorePosition = false): boolean {
  return (Object.keys(a) as (keyof EnrollmentUpsert)[]).every(
    (k) => (ignorePosition && k === 'position') || sameValue(a[k], b[k]),
  );
}

/**
 * What to send to turn `before` (what the server has) into `after`. Entries are matched by
 * enrollment id; position is the index within the grade. An entry whose only change is its
 * position (a course above it was removed) goes in `moves`, which updates position alone:
 * a stale tab can't use it to undo another parent's change to that row or bring the row
 * back after another parent deleted it. Any other change sends the whole row.
 *
 * `childId` names the child both states belong to: the save goes to that child only.
 *
 * TODO(api): a row this tab really edited (say, its level) is still a full upsert, so a
 * stale tab can bring back a row another tab deleted, or overwrite that row's other fields.
 */
export function diffChildPlan(before: ChildPlanState, after: ChildPlanState, childId: string): ChildPlanDiff {
  void childId; // The RPC takes the child separately; upserts carry no child_id.
  const was = upsertsOf(before);
  const now = upsertsOf(after);
  const removes = [...was.keys()].filter((id) => !now.has(id));
  const upserts: EnrollmentUpsert[] = [];
  const moves: EnrollmentMove[] = [];
  for (const [id, u] of now) {
    const prev = was.get(id);
    if (prev && sameUpsert(prev, u)) continue;
    if (prev && sameUpsert(prev, u, true)) moves.push({ id, position: u.position });
    else upserts.push(u);
  }
  return { removes, upserts, moves };
}

export function isEmptyDiff(d: ChildPlanDiff): boolean {
  return d.removes.length === 0 && d.upserts.length === 0 && d.moves.length === 0;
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

/** A refused or failed save, with the Postgres/PostgREST code and HTTP status when known. */
export class SaveError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
    this.name = 'SaveError';
  }
}

/** Applies a diff in one transaction. Safe to retry: removes and upserts are by id. */
export async function saveChildPlanDiff(childId: string, d: ChildPlanDiff): Promise<void> {
  if (isEmptyDiff(d)) return;
  const { error, status } = await createClient().rpc('save_enrollments', {
    p_child: childId,
    p_removes: d.removes,
    p_upserts: d.upserts,
    p_moves: d.moves,
    p_confirmed_removes: d.confirmedRemoves ?? [],
  });
  if (error) throw new SaveError(error.message ?? 'save failed', error.code ?? '', status ?? 0);
}

export const SAVE_MESSAGES = {
  noAccess: "Couldn't save: you no longer have access to this profile.",
  childGone: "Couldn't save: this profile was removed. Reload to see the latest.",
  limit: `Couldn't save: a child can have up to ${ENROLLMENT_LIMIT} courses.`,
  generic: "Couldn't save these changes. Reload to see the latest plan.",
  graded: "Not saved: a course you removed has grades now. Reload to see the latest plan.",
  gradedReloaded: 'Not saved: a course you removed has grades now, so the latest plan is shown. Check your last change.',
} as const;

/**
 * save_enrollments' refusal to remove a course that has grades without the parent's
 * confirmation (supabase/migrations/20261222000001_grades.sql raises this exact text).
 */
export const GRADED_REFUSAL = 'This course has grades. Reload the plan.';

export function isGradedRefusal(err: unknown): boolean {
  const e = typeof err === 'object' && err ? (err as { code?: unknown; message?: unknown }) : {};
  return e.code === 'P0001' && e.message === GRADED_REFUSAL;
}

/**
 * Whether retrying a failed save can help, and what to tell the parent if not.
 * Network errors (no code, status 0), timeouts and 5xx retry. Errors the database raised
 * about the data or access stop: sending the same diff again gets the same answer.
 */
export function classifySaveError(err: unknown): { permanent: boolean; message: string } {
  const e = typeof err === 'object' && err ? (err as { code?: unknown; status?: unknown; message?: unknown }) : {};
  const code = typeof e.code === 'string' ? e.code : '';
  const status = typeof e.status === 'number' ? e.status : 0;
  const message = typeof e.message === 'string' ? e.message : '';
  // Checked before any code. 401: no valid session (an expired token whose refresh
  // failed sends the save as anon, which the server refuses with 42501 + 401); it
  // recovers when the session does. 408 timeout and 429 rate limit pass too.
  if (status === 401 || status === 408 || status === 429) {
    return { permanent: false, message: SAVE_MESSAGES.generic };
  }
  // A signed-in caller refused (403 / 42501): access really is gone.
  if (code === '42501') return { permanent: true, message: SAVE_MESSAGES.noAccess };
  if (code === '23503') return { permanent: true, message: SAVE_MESSAGES.childGone };
  if (code === 'P0001') {
    if (isGradedRefusal(err)) return { permanent: true, message: SAVE_MESSAGES.graded };
    return {
      permanent: true,
      message: /at most \d+ enrollments/i.test(message) ? SAVE_MESSAGES.limit : SAVE_MESSAGES.generic,
    };
  }
  // 22xxx bad data (22023 refused payload), 23xxx constraint (23505 a duplicate course).
  if (/^2[23]/.test(code)) return { permanent: true, message: SAVE_MESSAGES.generic };
  // Other 4xx with a code (e.g. a missing function) won't fix themselves either.
  if (code && status >= 400 && status < 500) {
    return { permanent: true, message: SAVE_MESSAGES.generic };
  }
  return { permanent: false, message: SAVE_MESSAGES.generic };
}

/**
 * A retired course's stored department, if the app still knows it. Otherwise (a custom
 * course, a department a later catalog renamed, or a value written straight to the API)
 * 'custom': grey, "Other", never a crash. Its stored fulfills still count.
 */
function knownDepartment(m: EntryMeta): Department {
  if (m.courseId !== null && Object.prototype.hasOwnProperty.call(DEPARTMENT_META, m.department)) {
    return m.department as Department;
  }
  return CUSTOM_DEPARTMENT;
}

function durationForTerm(t: Term): Duration {
  if (t === 'full-year') return 'full-year';
  if (t === 'quarter') return 'quarter';
  return 'semester';
}

/**
 * The catalog plus a Course for every custom entry and every catalog id the current
 * catalog no longer has (retired), built from the copy stored with the enrollment. A retired
 * course keeps its stored department and fulfills, so it still counts toward graduation
 * requirements; a custom one is department 'custom' and counts toward credits only.
 *
 * TODO(api): a course still in the catalog uses today's catalog credits and fulfills, not
 * the copy stored when it was added. Prefer the copy for Completed years if those change.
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
        department: knownDepartment(m),
        level: m.level,
        grades: [grade],
        credits: m.credits,
        duration: durationForTerm(m.term),
        description: '',
        prerequisites: [],
        tags: [],
        fulfills: m.courseId === null ? [] : [...m.fulfills],
      });
    }
  }
  return withExtraCourses([...extra.values()]);
}
