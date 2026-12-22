"use client";

import { useState } from 'react';
import { getCourseById, plannableCourses } from '@/data/courses';
import type { Department } from '@/data/types';
import type { PathwayOption, WizardState } from '@/data/wizard/types';
import { courseLabel } from '@/lib/journey/course-label';
import { fittingPathways, type SettledYears } from '@/lib/journey/from-taken';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { canFollow, takenBefore } from '@/lib/journey/still-possible';
import type { TakenControls } from '../taken-context';
import { WizardHeader } from '../WizardHeader';
import { WizardNavButtons } from '../WizardNavButtons';
import { PathwayCard } from './PathwayCard';
import { StillPossible } from './StillPossible';

interface FromTakenProps {
  stepIndex: number;
  department: Department;
  wizard: WizardState;
  plan: CoursePlan;
  years: SettledYears;
  taken: TakenControls;
  applyPathway: (department: string, pathwayId: string, courses: Record<number, string>) => void;
  setGradeChoice: (key: string, courseId: string, grade: number, department: string) => void;
  onShowAll: () => void;
  goNext: () => void;
  goBack: () => void;
}

/** A subject step for a student with courses behind them: what follows on from those. */
export function FromTaken({
  stepIndex,
  department,
  wizard,
  plan,
  years,
  taken,
  applyPathway,
  setGradeChoice,
  onShowAll,
  goNext,
  goBack,
}: FromTakenProps) {
  const open = [9, 10, 11, 12].filter((g) => !years[g]);
  const fits = open.length > 0 ? fittingPathways(department, years) : [];
  const selectedId = wizard.selections[department as keyof WizardState['selections']];
  const plannedLater = open.some((g) => (plan[g] ?? []).some((id) => getCourseById(id)?.department === department));
  // Years filled in by hand match no pathway: open on the lists, where they show.
  const [eachYear, setEachYear] = useState(
    fits.length === 0 || (plannedLater && !fits.some((f) => f.pathway.id === selectedId)),
  );

  const select = (pathway: PathwayOption) => {
    const courses: Record<number, string> = {};
    for (const grade of [9, 10, 11, 12]) {
      const picked = wizard.gradeChoices[`${department}-${grade}`];
      const course = picked && pathway.choices?.[grade]?.includes(picked) ? picked : pathway.courses[grade];
      if (course) courses[grade] = course;
    }
    applyPathway(department, pathway.id, courses);
  };

  return (
    <div>
      <WizardHeader stepIndex={stepIndex} subtitle="Continue from what you’ve taken" />

      <div className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-border bg-white px-3 py-2.5 text-sm">
        <ul>
          {Object.entries(years).map(([grade, ids]) => (
            <li key={grade}>
              <span className="text-text-muted">Grade {grade}:</span>{' '}
              {ids && ids.length > 0 ? ids.map((id) => courseLabel(getCourseById(id)!)).join(', ') : 'Not entered'}
            </li>
          ))}
        </ul>
        <button type="button" onClick={taken.edit} className="shrink-0 font-medium text-mountie-blue hover:underline">
          Edit
        </button>
      </div>

      {open.length === 0 ? (
        <p className="text-sm text-text-muted">Every year is filled in for this subject.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-text-muted">
            {eachYear
              ? fits.length === 0
                ? 'None of our pathways follow on from these courses. Pick each year yourself.'
                : 'Each list shows the courses that can come next.'
              : 'These pathways follow on from your courses so far.'}
          </p>
          {eachYear ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {open.map((grade) => (
                <YearList key={grade} grade={grade} department={department} plan={plan} taken={taken} />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {fits.map(({ pathway, entryLabel }) => (
                <PathwayCard
                  key={pathway.id}
                  pathway={department === 'world-languages' ? { ...pathway, label: `${entryLabel}: ${pathway.label}` } : pathway}
                  selected={selectedId === pathway.id}
                  department={department}
                  onSelect={() => select(pathway)}
                  gradeChoices={wizard.gradeChoices}
                  onGradeChoice={(key, courseId, grade) => setGradeChoice(key, courseId, grade, department)}
                  confirmedBlock={wizard.confirmedBlock}
                  blockedByCompleted={wizard.blockedByCompleted}
                  blockedByGrades={wizard.blockedByGrades}
                  settledYears={years}
                />
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-x-5">
            {fits.length > 0 && (
              <button
                type="button"
                onClick={() => setEachYear(!eachYear)}
                className="py-1.5 text-sm font-medium text-mountie-blue hover:underline"
              >
                {eachYear ? 'Show pathways that fit' : 'Pick each year yourself'}
              </button>
            )}
            <button type="button" onClick={onShowAll} className="py-1.5 text-sm text-text-muted hover:text-text hover:underline">
              Show all pathways
            </button>
          </div>
        </>
      )}

      <StillPossible plan={plan} department={department} nextGrade={open[0] ?? 13} lastChange={wizard.lastChange} />

      <WizardNavButtons currentStep={stepIndex} onNext={goNext} onBack={goBack} canAdvance />
    </div>
  );
}

function YearList({
  grade,
  department,
  plan,
  taken,
}: {
  grade: number;
  department: Department;
  plan: CoursePlan;
  taken: TakenControls;
}) {
  const here = (plan[grade] ?? []).filter((id) => getCourseById(id)?.department === department);
  const before = takenBefore(plan, grade);
  const elsewhere = new Set(Object.values(plan).flat());
  // Resource classes are placed by the Child Study Team: listed only for a student in them.
  const resource = [...before].some((id) => getCourseById(id)?.level === 'resource');
  const options = plannableCourses.filter(
    (c) =>
      here.includes(c.id) ||
      (c.department === department && (resource || c.level !== 'resource') && c.grades.includes(grade) && !elsewhere.has(c.id) && canFollow(c, before)),
  );
  // Two courses in a year, or one that's Confirmed or graded: this list can't show the change.
  const fixed = here.length > 1 || here.some((id) => taken.locked(grade, id));
  return (
    <label className="block rounded-xl border border-border bg-white p-3">
      <span className="text-xs font-medium text-text-muted">Grade {grade}</span>
      {fixed ? (
        <span className="mt-1 block text-sm">
          {here.map((id) => courseLabel(getCourseById(id)!)).join(', ')}
          <span className="block text-[11px] text-text-muted">Change on Review</span>
        </span>
      ) : (
        <select
          value={here[0] ?? ''}
          onChange={(e) => taken.setYearCourse(department, grade, e.target.value || null)}
          className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2.5 text-base sm:text-sm text-text"
        >
          <option value="">None</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {courseLabel(c)}
            </option>
          ))}
        </select>
      )}
    </label>
  );
}
