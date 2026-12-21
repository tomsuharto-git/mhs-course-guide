import { createClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';
import { PERIODS, type GradeMap, type Period } from '@/lib/grades/grade-math';
import { classifySaveError, SaveError } from './enrollments';

// A signed-in family's grades for one child. Imports the Supabase client, so only account
// pages may import this, behind the flag.

/** The grading columns on an enrollment, as the app uses them. */
export interface GradingFields {
  countsInGpa: boolean;
  finalOverride: number | null;
  finished: boolean;
  quarterPeriod: Period | null;
}

/** Keyed by enrollment id; `updatedAt` keyed `${enrollmentId}:${period}`. */
export interface ChildGrades {
  grades: Map<string, GradeMap>;
  grading: Map<string, GradingFields>;
  updatedAt: Map<string, string>;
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

export async function loadChildGrades(childId: string): Promise<ChildGrades> {
  const supabase = createClient();
  const enrollments = await supabase
    .from('enrollments')
    .select('id, counts_in_gpa, final_override, finished, quarter_period')
    .eq('child_id', childId);
  if (enrollments.error) throw enrollments.error;
  const rows = await supabase
    .from('grades')
    .select('enrollment_id, period, percent, updated_at, enrollments!inner(child_id)')
    .eq('enrollments.child_id', childId);
  if (rows.error) throw rows.error;

  const out: ChildGrades = { grades: new Map(), grading: new Map(), updatedAt: new Map() };
  for (const e of enrollments.data ?? []) {
    out.grading.set(e.id, {
      countsInGpa: e.counts_in_gpa,
      finalOverride: asNumber(e.final_override),
      finished: e.finished,
      quarterPeriod: asPeriod(e.quarter_period),
    });
  }
  for (const g of rows.data ?? []) {
    const period = asPeriod(g.period);
    const percent = asNumber(g.percent);
    if (!period || percent === null) continue;
    out.grades.set(g.enrollment_id, { ...out.grades.get(g.enrollment_id), [period]: percent });
    out.updatedAt.set(gradeKey(g.enrollment_id, period), g.updated_at);
  }
  return out;
}

/**
 * The ids of the child's enrollments that have at least one grade. The planner uses it to
 * keep those courses out of bulk removals: deleting an enrollment deletes its grades.
 */
export async function gradedEnrollmentIds(childId: string): Promise<Set<string>> {
  const { data, error } = await createClient()
    .from('grades')
    .select('enrollment_id, enrollments!inner(child_id)')
    .eq('enrollments.child_id', childId);
  if (error) throw error;
  // PostgREST has no DISTINCT: one row per graded period, deduplicated here.
  return new Set((data ?? []).map((r) => r.enrollment_id));
}

/**
 * Saves one marking period's grade: null deletes it, a number upserts it as a manual entry.
 * Returns the server's updated_at for the saved row (null after a delete). Safe to retry.
 */
export async function saveGrade(enrollmentId: string, period: Period, percent: number | null): Promise<string | null> {
  const supabase = createClient();
  if (percent === null) {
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
    .upsert({ enrollment_id: enrollmentId, period, percent, source: 'manual' }, { onConflict: 'enrollment_id,period' })
    .select('updated_at')
    .single();
  if (error) throw new SaveError(error.message ?? 'save failed', error.code ?? '', status ?? 0);
  return data?.updated_at ?? null;
}

const COLUMNS = {
  countsInGpa: 'counts_in_gpa',
  finalOverride: 'final_override',
  finished: 'finished',
  quarterPeriod: 'quarter_period',
} as const satisfies Record<keyof GradingFields, string>;

/** One update of the changed grading columns, and nothing else. */
export async function saveGrading(enrollmentId: string, patch: Partial<GradingFields>): Promise<void> {
  const cols: Database['public']['Tables']['enrollments']['Update'] = {};
  if (patch.countsInGpa !== undefined) cols[COLUMNS.countsInGpa] = patch.countsInGpa;
  if (patch.finalOverride !== undefined) cols[COLUMNS.finalOverride] = patch.finalOverride;
  if (patch.finished !== undefined) cols[COLUMNS.finished] = patch.finished;
  if (patch.quarterPeriod !== undefined) cols[COLUMNS.quarterPeriod] = patch.quarterPeriod;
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
