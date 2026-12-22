import { allCourses } from '@/data/courses';
import { languageEntryPoints } from '@/data/wizard/language-pathways';
import { mathEntryPoints } from '@/data/wizard/math-pathways';
import { PATHWAY_MAP } from '@/data/wizard/pathways';
import { WIZARD_STEPS } from '@/data/wizard/steps';
import { INITIAL_WIZARD_STATE, type PathwayOption, type WizardState } from '@/data/wizard/types';
import type { CoursePlan } from './plan-state';
import { isPlanEmpty } from './share-link';

// Only the plan is saved, not the wizard's answers. On a return visit this works the answers
// back out of the plan, so the planner opens on the finished plan and not on a blank step 1.

const GRADES = [9, 10, 11, 12] as const;
type DepartmentKey = 'english' | 'math' | 'science' | 'social-studies' | 'world-languages';
const DEPARTMENTS: DepartmentKey[] = ['english', 'math', 'science', 'social-studies', 'world-languages'];

const departmentOf = new Map(allCourses.map((c) => [c.id, c.department]));

/** The plan's courses in a department, by grade. */
export function departmentCourses(plan: CoursePlan, department: string): { grade: number; courseId: string }[] {
  return GRADES.flatMap((grade) =>
    (plan[grade] ?? []).filter((id) => departmentOf.get(id) === department).map((courseId) => ({ grade, courseId })),
  );
}

/** Every pathway a department's step offers, across its starting points. */
export function pathwaysFor(department: string): { pathway: PathwayOption; entryId?: string; entryLabel?: string }[] {
  const entryPoints =
    department === 'math' ? mathEntryPoints : department === 'world-languages' ? languageEntryPoints : null;
  if (entryPoints) {
    return entryPoints.flatMap((e) => e.pathways.map((pathway) => ({ pathway, entryId: e.id, entryLabel: e.label })));
  }
  const step = WIZARD_STEPS.find((s) => s.department === department);
  return (PATHWAY_MAP[step?.id ?? ''] ?? []).map((pathway) => ({ pathway }));
}

/**
 * The course the plan holds in each grade where the pathway offers one, or null when the plan
 * isn't this pathway: a year is missing, swapped for something else, or has an extra course.
 */
function matchPathway(pathway: PathwayOption, plan: CoursePlan, department: string): Record<number, string> | null {
  const picked: Record<number, string> = {};
  for (const grade of GRADES) {
    const here = (plan[grade] ?? []).filter((id) => departmentOf.get(id) === department);
    const offered = pathway.choices?.[grade] ?? (pathway.courses[grade] ? [pathway.courses[grade]] : []);
    if (offered.length === 0 && here.length === 0) continue;
    if (here.length !== 1 || !offered.includes(here[0])) return null;
    picked[grade] = here[0];
  }
  return Object.keys(picked).length > 0 ? picked : null;
}

/** The matching pathway that needs the fewest swaps from its default courses. */
function bestMatch(pathways: PathwayOption[], plan: CoursePlan, department: string) {
  let best: { pathway: PathwayOption; picked: Record<number, string>; swaps: number } | null = null;
  for (const pathway of pathways) {
    const picked = matchPathway(pathway, plan, department);
    if (!picked) continue;
    const swaps = Object.entries(picked).filter(([g, id]) => pathway.courses[Number(g)] !== id).length;
    if (!best || swaps < best.swaps) best = { pathway, picked, swaps };
  }
  return best;
}

/** Where the wizard opens for this plan: step 1 when it's empty, otherwise Review with the pathways worked out. */
export function restoreWizard(plan: CoursePlan): WizardState {
  if (isPlanEmpty(plan)) return INITIAL_WIZARD_STATE;

  const selections: WizardState['selections'] = {};
  const gradeChoices: Record<string, string> = {};
  for (const department of DEPARTMENTS) {
    const offered = pathwaysFor(department);
    const match = bestMatch(offered.map((o) => o.pathway), plan, department);
    if (!match) continue;
    selections[department] = match.pathway.id;
    const entryId = offered.find((o) => o.pathway === match.pathway)?.entryId;
    if (department === 'math') selections.mathEntry = entryId;
    if (department === 'world-languages') selections.languageEntry = entryId;
    for (const [grade, id] of Object.entries(match.picked)) gradeChoices[`${department}-${grade}`] = id;
  }
  return { currentStep: WIZARD_STEPS.length - 1, selections, gradeChoices };
}
