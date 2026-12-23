"use client";

import { useState } from 'react';
import { CoursePlan } from '@/lib/journey/plan-state';
import { WizardState } from '@/data/wizard/types';
import { mathEntryPoints } from '@/data/wizard/math-pathways';
import { WizardHeader } from '../WizardHeader';
import { WizardNavButtons } from '../WizardNavButtons';
import { PathwayCard, PickPath } from './PathwayCard';
import { PlannedCoursesNote } from './PlannedCoursesNote';
import { departmentCourses } from '@/lib/journey/restore-wizard';
import { settledYears } from '@/lib/journey/from-taken';
import type { TakenControls } from '../taken-context';
import { FromTaken } from './FromTaken';
import { StillPossible } from './StillPossible';

interface MathEntryStepProps {
  stepIndex: number;
  wizard: WizardState;
  plan: CoursePlan;
  applyPathway: (department: string, pathwayId: string, courses: Record<number, string>) => void;
  setGradeChoice: (key: string, courseId: string, grade: number, department: string) => void;
  setMathEntry: (entryId: string) => void;
  goNext: () => void;
  goBack: () => void;
  /** Set once the student is known to be in 10th to 12th grade. */
  taken?: TakenControls;
}

export function MathEntryStep({
  stepIndex,
  wizard,
  plan,
  applyPathway,
  setGradeChoice,
  setMathEntry,
  goNext,
  goBack,
  taken,
}: MathEntryStepProps) {
  const selectedEntry = wizard.selections.mathEntry;
  const selectedPathway = wizard.selections.math;
  const entryPoint = mathEntryPoints.find((e) => e.id === selectedEntry);

  const planned = departmentCourses(plan, 'math').length > 0;
  const [showAll, setShowAll] = useState(false);
  const years = taken ? settledYears(plan, 'math', taken.settled, taken.finished) : {};

  const handleEntrySelect = (entryId: string) => {
    setMathEntry(entryId);
    // If entry only has one pathway, auto-select it
    const entry = mathEntryPoints.find((e) => e.id === entryId);
    if (entry?.pathways.length === 1) {
      const pathway = entry.pathways[0];
      applyPathway('math', pathway.id, { ...pathway.courses });
    }
  };

  const handlePathwaySelect = (pathwayId: string) => {
    if (!entryPoint) return;
    const pathway = entryPoint.pathways.find((p) => p.id === pathwayId);
    if (!pathway) return;

    const courses: Record<number, string> = {};
    for (const grade of [9, 10, 11, 12]) {
      const choiceKey = `math-${grade}`;
      const existing = wizard.gradeChoices[choiceKey];
      const choices = pathway.choices?.[grade];
      if (existing && choices?.includes(existing)) {
        courses[grade] = existing;
      } else {
        courses[grade] = pathway.courses[grade];
      }
    }
    applyPathway('math', pathwayId, courses);
  };

  const handleGradeChoice = (key: string, courseId: string, grade: number) => {
    setGradeChoice(key, courseId, grade, 'math');
  };

  if (taken && !showAll && Object.values(years).some((ids) => ids && ids.length > 0)) {
    return (
      <FromTaken
        stepIndex={stepIndex}
        department={'math'}
        wizard={wizard}
        plan={plan}
        years={years}
        taken={taken}
        applyPathway={applyPathway}
        setGradeChoice={setGradeChoice}
        onShowAll={() => setShowAll(true)}
        goNext={goNext}
        goBack={goBack}
      />
    );
  }

  // Phase 1: Entry point selection
  if (!selectedEntry) {
    return (
      <div>
        <WizardHeader stepIndex={stepIndex} />
      {!selectedPathway && <PlannedCoursesNote plan={plan} department={'math'} />}

        <p className="mb-3 font-semibold">
          What was your middle school math level?
        </p>

        <div className="space-y-2">
          {mathEntryPoints.map((entry) => (
            <button
              key={entry.id}
              onClick={() => handleEntrySelect(entry.id)}
              className="block w-full rounded-lg border border-border bg-white p-4 text-left hover:border-mountie-blue"
            >
              <span className="block font-semibold text-text">{entry.label}</span>
              <span className="block text-[15px] text-text-muted">{entry.description}</span>
            </button>
          ))}
        </div>

        <div className="mt-4 max-w-2xl text-[15px] leading-relaxed text-text-muted">
          <span className="font-semibold text-text">Want to accelerate?</span>{' '}
          Students starting in Algebra I can double up later (e.g. Geometry H + Algebra II H
          concurrently) to reach Calculus by senior year. Talk to your counselor about whether
          this is a good fit.
        </div>

        <WizardNavButtons
          currentStep={stepIndex}
          onNext={goNext}
          onBack={goBack}
          canAdvance={planned}
          nextLabel={planned ? undefined : "Select an entry point above"}
        />
      </div>
    );
  }

  // Phase 2: Pathway selection within entry point
  return (
    <div>
      <WizardHeader stepIndex={stepIndex} />
      {!selectedPathway && <PlannedCoursesNote plan={plan} department={'math'} />}

      {/* Back to entry selection */}
      <button
        onClick={() => setMathEntry('')}
        className="mb-4 text-[15px] font-semibold text-mountie-blue hover:underline"
      >
        Change: {entryPoint?.label}
      </button>

      <p className="mb-3">
        <PickPath />
      </p>
      <div className="space-y-3">
        {entryPoint?.pathways.map((pathway) => (
          <PathwayCard
            key={pathway.id}
            pathway={pathway}
            selected={selectedPathway === pathway.id}
            department="math"
            onSelect={() => handlePathwaySelect(pathway.id)}
            gradeChoices={wizard.gradeChoices}
            onGradeChoice={handleGradeChoice}
            confirmedBlock={wizard.confirmedBlock}
            blockedByCompleted={wizard.blockedByCompleted}
            blockedByGrades={wizard.blockedByGrades}
            settledYears={years}
          />
        ))}
      </div>

      <StillPossible
        plan={plan}
        department={'math'}
        nextGrade={[9, 10, 11, 12].find((g) => !(g in years)) ?? 13}
        lastChange={wizard.lastChange}
      />

      <WizardNavButtons
        currentStep={stepIndex}
        onNext={goNext}
        onBack={goBack}
        canAdvance={!!selectedPathway || planned}
      />
    </div>
  );
}
