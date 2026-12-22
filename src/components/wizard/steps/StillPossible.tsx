"use client";

import type { WizardState } from '@/data/wizard/types';
import { getCourseById } from '@/data/courses';
import { courseLabel } from '@/lib/journey/course-label';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { departmentCourses } from '@/lib/journey/restore-wizard';
import { choiceEffect, stillPossible } from '@/lib/journey/still-possible';

const SUBJECT: Record<string, string> = { math: 'math', science: 'science', 'world-languages': 'language' };

const names = (courses: { name: string }[]) =>
  new Intl.ListFormat('en-US', { type: 'conjunction' }).format(courses.map((c) => c.name));

/** What the choice so far still allows by senior year. Course order only, and it says so. */
export function StillPossible({
  plan,
  department,
  nextGrade,
  lastChange,
}: {
  plan: CoursePlan;
  department: string;
  /** The first year still being decided. */
  nextGrade: number;
  lastChange?: WizardState['lastChange'];
}) {
  const subject = SUBJECT[department];
  if (!subject) return null;
  const entries = departmentCourses(plan, department);
  const changed =
    lastChange?.department === department && lastChange.grade < 12 && entries.some((e) => e.grade === lastChange.grade && e.courseId === lastChange.to)
      ? lastChange
      : null;
  // After the course just changed; otherwise after the next course to choose, or the last taken.
  const anchor =
    changed?.grade ?? entries.find((e) => e.grade >= nextGrade && e.grade < 12)?.grade ?? entries.findLast((e) => e.grade < 12)?.grade;
  if (!anchor) return null;
  const result = stillPossible(plan, department, anchor);
  if (!result) return null;
  const effect = changed && choiceEffect(plan, changed);
  const at = entries.filter((e) => e.grade === anchor).map((e) => courseLabel(getCourseById(e.courseId)!));

  return (
    <aside aria-label="Still possible" className="mt-4 rounded-xl border border-border bg-white p-4 text-sm leading-relaxed">
      <div aria-live="polite">
        {effect && effect.closes.length > 0 && (
          <p className="mb-2 font-medium text-amber-800">
            Switching to {courseLabel(getCourseById(changed!.to)!)} closes {names(effect.closes)}.
          </p>
        )}
        {effect && effect.opens.length > 0 && (
          <p className="mb-2 font-medium text-green-800">
            Switching to {courseLabel(getCourseById(changed!.to)!)} opens {names(effect.opens)}.
          </p>
        )}
      </div>
      <p className="text-xs text-text-muted">
        After {at.join(' and ')} in {anchor}th grade
      </p>
      {result.open.length > 0 && (
        <p className="text-text">
          <span className="font-semibold">Still possible by 12th grade:</span> {names(result.open)}
        </p>
      )}
      {result.closed.length > 0 && (
        <p className="text-text">
          <span className="font-semibold">Out of reach at one {subject} class a year{department === 'science' ? ', with this plan’s math' : ''}:</span> {names(result.closed)}
        </p>
      )}
      <p className="mt-1.5 text-xs text-text-muted">
        This only checks the usual order of courses. Many also need a minimum grade or a teacher&apos;s recommendation,
        and families can ask the school to move a student up a level.
      </p>
    </aside>
  );
}
