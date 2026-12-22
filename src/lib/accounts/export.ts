import { listChildren } from '@/lib/accounts/children';
import { GRADES, loadChildPlan, metaKey, type ChildPlanState, type Term } from '@/lib/accounts/enrollments';
import { loadChildGrades, type ChildGrades } from '@/lib/accounts/grades';
import type { CourseLevel } from '@/data/types';
import {
  finalGrade,
  formatGpa,
  GPA_NOTE,
  gpaSummary,
  PERIODS,
  type GpaBreakdown,
  type GpaCourse,
} from '@/lib/grades/grade-math';
import { yearState } from '@/lib/journey/year-state';
import { gradeLabel } from '@/lib/school-year';

// "Download my data": the signed-in family's plans, grades and GPA as one text file, built
// in the browser. Imports the Supabase client, so only account pages may import it.

export const DOWNLOAD_ERROR = "Couldn't download. Check your connection and try again.";

export interface ExportChild {
  name: string;
  classOf: number;
  plan: ChildPlanState;
  grades: ChildGrades;
}

// TODO(refactor): share level labels with Badge
const LEVELS: Record<CourseLevel, string> = {
  academic: 'Academic',
  honors: 'Honors',
  ap: 'AP',
  'high-honors': 'High Honors',
  resource: 'Resource',
};
const TERMS: Record<Term, string> = {
  'full-year': 'Full year',
  s1: 'Semester 1',
  s2: 'Semester 2',
  quarter: 'Quarter',
};
const YEAR_STATES = { completed: 'Completed', 'in-progress': 'In progress', planning: 'Planning' } as const;

const NO_GRADING = { countsInGpa: true, finalOverride: null, finished: false, quarterPeriod: null } as const;

/** Local date as YYYY-MM-DD (not UTC, so an evening download isn't dated tomorrow). */
function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function exportFileName(today: Date): string {
  return `mhs-course-guide-${localDate(today)}.txt`;
}

const credits = (n: number) => `${n} ${n === 1 ? 'credit' : 'credits'}`;

function gpaLine(label: string, g: GpaBreakdown['cumulative']): string {
  return g ? `${label}: ${formatGpa(g)} (${credits(g.credits)})` : `${label}: ${formatGpa(g)}`;
}

function childSection(c: ExportChild, today: Date): string[] {
  const lines = [c.name, '-'.repeat(c.name.length), gradeLabel(c.classOf, today), ''];
  const gpaCourses: GpaCourse[] = [];
  let any = false;

  for (const grade of GRADES) {
    const keys = c.plan.plan[grade] ?? [];
    if (keys.length === 0) continue;
    any = true;
    const state = yearState(grade, c.classOf, today);
    lines.push(`Grade ${grade} (${YEAR_STATES[state]})`);
    for (const key of keys) {
      const m = c.plan.meta[metaKey(grade, key)];
      if (!m) continue;
      const grading = c.grades.grading.get(m.id) ?? NO_GRADING;
      const marks = c.grades.grades.get(m.id) ?? {};
      const final = finalGrade({
        grades: marks,
        term: m.term,
        quarterPeriod: grading.quarterPeriod,
        finalOverride: grading.finalOverride,
      });
      const parts = [
        `${LEVELS[m.levelOverride ?? m.level]}, ${credits(m.credits)}, ${TERMS[m.term]}`,
      ];
      if (m.courseId === null) parts.push('Custom course');
      if (m.confirmed) parts.push('Confirmed');
      for (const p of PERIODS) {
        const v = marks[p];
        if (v !== undefined) parts.push(`${p} ${typeof v === 'number' ? v.toFixed(2) : v}`);
      }
      if (final) parts.push(`Final ${final.percent === null ? '' : `${final.percent} `}${final.letter}${final.fromGenesis ? ' (from Genesis)' : ''}`);
      if (!grading.countsInGpa) parts.push('not counted in GPA');
      lines.push(`  ${m.name} (${parts[0]})${parts.length > 1 ? ': ' + parts.slice(1).join('; ') : ''}`);
      gpaCourses.push({
        grade,
        credits: m.credits,
        level: m.level,
        levelOverride: m.levelOverride,
        final,
        countsInGpa: grading.countsInGpa,
        finished: state === 'completed' || grading.finished,
      });
    }
    lines.push('');
  }

  if (!any) lines.push('No courses saved.', '');

  const { projected, finished } = gpaSummary(gpaCourses);
  lines.push('GPA (estimate)');
  lines.push(`  ${gpaLine('All graded courses', projected.cumulative)}`);
  lines.push(`  ${gpaLine('Finished courses only', finished.cumulative)}`);
  for (const g of GRADES) {
    if (projected.byGrade[g]) lines.push(`  ${gpaLine(`Grade ${g}`, projected.byGrade[g])}`);
  }
  return lines;
}

/** The whole file. Pure: the same input gives the same text. */
export function buildExport(children: ExportChild[], today: Date): string {
  const out = [
    'MHS Course Guide: your data (unofficial)',
    'This is an unofficial, parent-built tool. It is not affiliated with Montclair High School.',
    `Downloaded ${localDate(today)}.`,
    '',
    GPA_NOTE,
    'Photos are not included.',
    '',
  ];
  if (children.length === 0) out.push('No children saved.');
  children.forEach((c, i) => {
    if (i > 0) out.push('', '='.repeat(40), '');
    out.push(...childSection(c, today));
  });
  return out.join('\n') + '\n';
}

/** How long the file's object URL lives after the click that saves it. */
const REVOKE_AFTER_MS = 60_000;

/** Loads every child, builds the file and saves it. All or nothing: one failure fails it all. */
export async function downloadMyData(): Promise<void> {
  const today = new Date();
  let text: string;
  try {
    const children = await listChildren();
    const loaded = await Promise.all(
      children.map(async (c): Promise<ExportChild> => {
        const [plan, grades] = await Promise.all([loadChildPlan(c.id), loadChildGrades(c.id)]);
        return { name: c.display_name, classOf: c.class_of, plan, grades };
      }),
    );
    text = buildExport(loaded, today);
  } catch {
    throw new Error(DOWNLOAD_ERROR);
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFileName(today);
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    // Some browsers start the download after click() returns, and revoking at once cancels it.
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
  }
}
