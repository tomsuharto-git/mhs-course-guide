import { gradeForClassOf } from '@/lib/school-year';

// Where a child is in school decides how each year of their plan reads (spec A2): years
// already finished are Completed, this school year is In progress, later ones are Planning.
// No account code here: the year columns that show it ship on signed-out pages.

export type YearState = 'completed' | 'in-progress' | 'planning';

export const YEAR_STATE_LABELS: Record<YearState, string> = {
  completed: 'Completed',
  'in-progress': 'In progress',
  planning: 'Planning',
};

export function yearState(grade: number, classOf: number, today: Date): YearState {
  const now = gradeForClassOf(classOf, today);
  if (now === 'pre') return 'planning';
  if (now === 'graduated') return 'completed';
  if (grade < now) return 'completed';
  if (grade === now) return 'in-progress';
  return 'planning';
}
