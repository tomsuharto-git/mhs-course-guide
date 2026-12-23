"use client";

import { useState } from 'react';
import { CoursePlan } from '@/lib/journey/plan-state';
import { WizardState } from '@/data/wizard/types';
import { WIZARD_STEPS } from '@/data/wizard/steps';
import { PATHWAY_MAP } from '@/data/wizard/pathways';
import { Department } from '@/data/types';
import { WizardHeader } from '../WizardHeader';
import { WizardNavButtons } from '../WizardNavButtons';
import { PathwayCard, PickPath } from './PathwayCard';
import { PlannedCoursesNote } from './PlannedCoursesNote';
import { departmentCourses } from '@/lib/journey/restore-wizard';
import { settledYears } from '@/lib/journey/from-taken';
import type { TakenControls } from '../taken-context';
import { FromTaken } from './FromTaken';
import { StillPossible } from './StillPossible';

interface PathwaySelectStepProps {
  stepIndex: number;
  wizard: WizardState;
  plan: CoursePlan;
  applyPathway: (department: string, pathwayId: string, courses: Record<number, string>) => void;
  setGradeChoice: (key: string, courseId: string, grade: number, department: string) => void;
  goNext: () => void;
  goBack: () => void;
  /** Set once the student is known to be in 10th to 12th grade. */
  taken?: TakenControls;
}

export function PathwaySelectStep({
  stepIndex,
  wizard,
  plan,
  applyPathway,
  setGradeChoice,
  goNext,
  goBack,
  taken,
}: PathwaySelectStepProps) {
  const step = WIZARD_STEPS[stepIndex];
  const department = step.department as Department;
  const pathways = PATHWAY_MAP[step.id] ?? [];
  const selectedId = wizard.selections[department as keyof typeof wizard.selections];

  const planned = departmentCourses(plan, department).length > 0;
  const [showAll, setShowAll] = useState(false);
  const years = taken ? settledYears(plan, department, taken.settled, taken.finished) : {};

  const handleSelect = (pathwayId: string) => {
    const pathway = pathways.find((p) => p.id === pathwayId);
    if (!pathway) return;

    // Build course map, respecting existing grade choices
    const courses: Record<number, string> = {};
    for (const grade of [9, 10, 11, 12]) {
      const choiceKey = `${department}-${grade}`;
      const existingChoice = wizard.gradeChoices[choiceKey];
      const choices = pathway.choices?.[grade];

      if (existingChoice && choices?.includes(existingChoice)) {
        courses[grade] = existingChoice;
      } else {
        courses[grade] = pathway.courses[grade];
      }
    }

    applyPathway(department, pathwayId, courses);
  };

  const handleGradeChoice = (key: string, courseId: string, grade: number) => {
    setGradeChoice(key, courseId, grade, department);
  };

  if (taken && !showAll && Object.values(years).some((ids) => ids && ids.length > 0)) {
    return (
      <FromTaken
        stepIndex={stepIndex}
        department={department}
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

  return (
    <div>
      <WizardHeader stepIndex={stepIndex} />
      {!selectedId && <PlannedCoursesNote plan={plan} department={department} />}

      <p className="mb-3">
        <PickPath />
      </p>
      <div className="space-y-3">
        {pathways.map((pathway) => (
          <PathwayCard
            key={pathway.id}
            pathway={pathway}
            selected={selectedId === pathway.id}
            department={department}
            onSelect={() => handleSelect(pathway.id)}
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
        department={department}
        nextGrade={[9, 10, 11, 12].find((g) => !(g in years)) ?? 13}
        lastChange={wizard.lastChange}
      />

      <WizardNavButtons
        currentStep={stepIndex}
        onNext={goNext}
        onBack={goBack}
        canAdvance={!!selectedId || planned}
      />
    </div>
  );
}
