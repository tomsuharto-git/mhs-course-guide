import { createClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';
import { PERIODS, type GradeMap, type GradeValue, type Letter, type Period } from '@/lib/grades/grade-math';
import type { Marks } from '@/lib/genesis/report-card';
import { classifySaveError, SaveError } from './enrollments';

// A signed-in family's grades for one child. Imports the Supabase client, so only account
// pages may import this, behind the flag.

/** The grading columns on an enrollment, as the app uses them. */
export interface GradingFields {
  countsInGpa: boolean;
  finalOverride: GradeValue | null;
  finished: boolean;
  quarterPeriod: Period | null;
}

/**
 * Keyed by enrollment id; `updatedAt` and `updatedBy` keyed `${enrollmentId}:${period}`.
 * A grade saved in this session has an `updatedAt` but no `updatedBy`: it is the signed-in
 * user's own.
 */
export interface ChildGrades {
  grades: Map<string, GradeMap>;
  grading: Map<string, GradingFields>;
  updatedAt: Map<string, string>;
  updatedBy: Map<string, string>;
}

export function gradeKey(enrollmentId: string, period: Period): string {
  return `${enrollmentId}:${period}`;
}

function asPeriod(v: unknown): Period | null {
  return typeof v === 'string' && (PERIODS as readonly string[]).includes(v) ? (v as Period) : null;
}

// numeric columns can arrive as strings ("88.50"), so always go through Number.
function asNumber(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const LETTERS: readonly string[] = ['A', 'B', 'C', 'D', 'F'];

/** The stored percentage or letter: one column or the other is set. */
function asGrade(percent: unknown, letter: unknown): GradeValue | null {
  return typeof letter === 'string' && LETTERS.includes(letter) ? (letter as Letter) : asNumber(percent);
}

const split = (v: GradeValue | null) => ({
  percent: typeof v === 'number' ? v : null,
  letter: typeof v === 'string' ? v : null,
});

export async function loadChildGrades(childId: string): Promise<ChildGrades> {
  const supabase = createClient();
  const enrollments = await supabase
    .from('enrollments')
    .select('id, counts_in_gpa, final_override, final_letter, finished, quarter_period')
    .eq('child_id', childId);
  if (enrollments.error) throw enrollments.error;
  const rows = await supabase
    .from('grades')
    .select('enrollment_id, period, percent, letter, updated_at, updated_by, enrollments!inner(child_id)')
    .eq('enrollments.child_id', childId);
  if (rows.error) throw rows.error;

  const out: ChildGrades = { grades: new Map(), grading: new Map(), updatedAt: new Map(), updatedBy: new Map() };
  for (const e of enrollments.data ?? []) {
    out.grading.set(e.id, {
      countsInGpa: e.counts_in_gpa,
      finalOverride: asGrade(e.final_override, e.final_letter),
      finished: e.finished,
      quarterPeriod: asPeriod(e.quarter_period),
    });
  }
  for (const g of rows.data ?? []) {
    const period = asPeriod(g.period);
    const value = asGrade(g.percent, g.letter);
    if (!period || value === null) continue;
    out.grades.set(g.enrollment_id, { ...out.grades.get(g.enrollment_id), [period]: value });
    out.updatedAt.set(gradeKey(g.enrollment_id, period), g.updated_at);
    if (g.updated_by) out.updatedBy.set(gradeKey(g.enrollment_id, period), g.updated_by);
  }
  return out;
}

/**
 * "Has grades", defined once: at least one marking-period grade row, or a final grade typed
 * from Genesis (enrollments.final_override or final_letter). Deleting such an enrollment deletes data, so the
 * planner keeps it out of bulk removals and asks before removing it by hand. The database
 * applies the same rule: save_enrollments (supabase/migrations/20261226000001_letter_grades.sql)
 * refuses to delete one unless the parent confirmed it.
 *
 * TODO(ui): a grade stored for a period the course no longer has (its term or quarter period
 * changed) is hidden on the Grades page but still counts here, so the planner asks about it.
 */
export function hasGrades({ gradeRows, finalOverride }: { gradeRows: number; finalOverride: GradeValue | null }): boolean {
  return gradeRows > 0 || finalOverride !== null;
}

/** One course's grades as a report card would list them, or null for a course with no id yet. */
export function marksIn(data: ChildGrades, enrollmentId: string | undefined): Marks | null {
  if (!enrollmentId) return null;
  return { grades: data.grades.get(enrollmentId) ?? {}, final: data.grading.get(enrollmentId)?.finalOverride ?? null };
}

/** The ids of the child's enrollments that have grades (see hasGrades). */
export async function gradedEnrollmentIds(childId: string): Promise<Set<string>> {
  const supabase = createClient();
  const enrollments = await supabase.from('enrollments').select('id, final_override, final_letter').eq('child_id', childId);
  if (enrollments.error) throw enrollments.error;
  const rows = await supabase
    .from('grades')
    .select('enrollment_id, enrollments!inner(child_id)')
    .eq('enrollments.child_id', childId);
  if (rows.error) throw rows.error;
  // PostgREST has no DISTINCT or GROUP BY here: one row per graded period, counted here.
  const gradeRows = new Map<string, number>();
  for (const r of rows.data ?? []) gradeRows.set(r.enrollment_id, (gradeRows.get(r.enrollment_id) ?? 0) + 1);
  const out = new Set<string>();
  for (const e of enrollments.data ?? []) {
    if (hasGrades({ gradeRows: gradeRows.get(e.id) ?? 0, finalOverride: asGrade(e.final_override, e.final_letter) })) out.add(e.id);
  }
  // A grade whose enrollment the first read didn't return (added in between) still counts.
  for (const id of gradeRows.keys()) out.add(id);
  return out;
}

/**
 * Saves one marking period's grade: null deletes it, a percentage or letter upserts it as a manual entry.
 * Returns the server's updated_at for the saved row (null after a delete). Safe to retry.
 */
export async function saveGrade(enrollmentId: string, period: Period, value: GradeValue | null): Promise<string | null> {
  const supabase = createClient();
  if (value === null) {
    const { error, status } = await supabase
      .from('grades')
      .delete()
      .eq('enrollment_id', enrollmentId)
      .eq('period', period);
    if (error) throw new SaveError(error.message ?? 'save failed', error.code ?? '', status ?? 0);
    return null;
  }
  const { data, error, status } = await supabase
    .from('grades')
    .upsert({ enrollment_id: enrollmentId, period, ...split(value), source: 'manual' }, { onConflict: 'enrollment_id,period' })
    .select('updated_at')
    .single();
  if (error) throw new SaveError(error.message ?? 'save failed', error.code ?? '', status ?? 0);
  return data?.updated_at ?? null;
}

/** One update of the changed grading columns, and nothing else. */
export async function saveGrading(enrollmentId: string, patch: Partial<GradingFields>): Promise<void> {
  const cols: Database['public']['Tables']['enrollments']['Update'] = {};
  if (patch.countsInGpa !== undefined) cols.counts_in_gpa = patch.countsInGpa;
  if (patch.finalOverride !== undefined) {
    // Always both, so switching from one kind to the other clears the old one.
    const { percent, letter } = split(patch.finalOverride);
    cols.final_override = percent;
    cols.final_letter = letter;
  }
  if (patch.finished !== undefined) cols.finished = patch.finished;
  if (patch.quarterPeriod !== undefined) cols.quarter_period = patch.quarterPeriod;
  if (Object.keys(cols).length === 0) return;
  const { data, error, status } = await createClient()
    .from('enrollments')
    .update(cols)
    .eq('id', enrollmentId)
    .select('id');
  if (error) throw new SaveError(error.message ?? 'save failed', error.code ?? '', status ?? 0);
  // Row-level security hides a course that's gone (or no longer ours): zero rows, no error.
  if (!data || data.length === 0) throw new SaveError('enrollment not found', 'P0002', 404);
}

export const GRADE_SAVE_MESSAGES = {
  courseGone: "Couldn't save: this course is no longer in the plan. Reload to see the latest.",
} as const;

// The grades trigger's refusals (supabase/migrations/20261222000001_grades.sql), which are
// plain enough to show as they are.
const SHOWN_REFUSALS = /^(This course has no MP[1-4]|Pick which marking period this quarter course runs in)$/;

/** classifySaveError, plus the grade-specific refusals. */
export function classifyGradeSaveError(err: unknown): { permanent: boolean; message: string } {
  const base = classifySaveError(err);
  if (!base.permanent) return base;
  const e = typeof err === 'object' && err ? (err as { code?: unknown; message?: unknown }) : {};
  const code = typeof e.code === 'string' ? e.code : '';
  const message = typeof e.message === 'string' ? e.message : '';
  if (code === 'P0001' && SHOWN_REFUSALS.test(message)) return { permanent: true, message: `${message}.` };
  if (code === '23503' || code === 'P0002') return { permanent: true, message: GRADE_SAVE_MESSAGES.courseGone };
  return base;
}
