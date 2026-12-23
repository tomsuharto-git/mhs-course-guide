"use client";

import { PathwayOption } from '@/data/wizard/types';
import { getCourseById } from '@/data/courses';
import type { Department } from '@/data/types';
import { levelNote } from '@/components/shared/Level';
import { courseLabel } from '@/lib/journey/course-label';
import type { SettledYears } from '@/lib/journey/from-taken';
import { ConfirmedNote } from '@/components/shared/ConfirmedNote';

interface PathwayCardProps {
  pathway: PathwayOption;
  selected: boolean;
  department: Department;
  onSelect: () => void;
  gradeChoices: Record<string, string>;
  onGradeChoice: (key: string, courseId: string, grade: number) => void;
  /** Child plans: the grade-choice key a Confirmed course just refused. */
  confirmedBlock?: string;
  /** The refusal was for a Completed year, not a Confirmed course. */
  blockedByCompleted?: boolean;
  /** The refusal was for a course with grades. */
  blockedByGrades?: boolean;
  /** Years already taken: shown as they were, not as the pathway has them. */
  settledYears?: SettledYears;
}

export function PathwayCard({
  pathway,
  selected,
  department,
  onSelect,
  gradeChoices,
  onGradeChoice,
  confirmedBlock,
  blockedByCompleted = false,
  blockedByGrades = false,
  settledYears = {},
}: PathwayCardProps) {
  return (
    // The header is the button, not the card: the year choices inside are buttons themselves.
    <div className={`rounded-lg border bg-white ${selected ? 'border-mountie-blue ring-1 ring-mountie-blue' : 'border-border hover:border-mountie-blue'}`}>
      <button type="button" onClick={onSelect} aria-pressed={selected} className="flex w-full items-start gap-3 p-4 text-left">
        <span
          aria-hidden="true"
          className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-mountie-blue' : 'border-text-muted'}`}
        >
          {selected && <span className="h-2 w-2 rounded-full bg-mountie-blue" />}
        </span>
        <span className="min-w-0">
          <span className="block font-semibold text-text">{pathway.label}</span>
          {pathway.description && <span className="block text-[15px] text-text-muted">{pathway.description}</span>}
          {!selected && (
            <span className="mt-1.5 block space-y-1 text-[15px] leading-snug text-text-muted">
              {pathwayYears(pathway, settledYears).map(({ grade, text }) => (
                <span key={grade} className="flex gap-2.5">
                  <span className="w-9 shrink-0 text-text">{grade}th</span>
                  <span className="min-w-0">{text}</span>
                </span>
              ))}
            </span>
          )}
        </span>
      </button>

      {/* Year by year, once picked */}
      {selected && (
        <div className="grid grid-cols-1 gap-x-5 gap-y-4 px-4 pb-4 sm:grid-cols-4">
          {([9, 10, 11, 12] as const).map((grade) => {
            const settled = settledYears[grade];
            const courseId = pathway.courses[grade];
            const choices = pathway.choices?.[grade] ?? [];
            const choiceKey = `${department}-${grade}`;
            const active = gradeChoices[choiceKey] ?? courseId;
            return (
              <div key={grade} className="min-w-0 border-t border-border pt-2 text-[15px] leading-snug">
                <div className="mb-1 text-[13px] text-text-muted">Grade {grade}</div>
                {settled ? (
                  <p className="text-text-muted">
                    {settled.length > 0 ? settled.map((id) => courseLabel(getCourseById(id)!)).join(', ') : 'Not entered'}
                  </p>
                ) : choices.length > 1 ? (
                  <div role="group" aria-label={`Grade ${grade} course`} className="-mx-2">
                    {choices.map((id) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active === id}
                        onClick={() => onGradeChoice(choiceKey, id, grade)}
                        className={`block w-full rounded px-2 py-1.5 text-left ${
                          active === id ? 'bg-mountie-blue/10 font-semibold text-text' : 'text-mountie-blue hover:underline'
                        }`}
                      >
                        {label(id)}
                      </button>
                    ))}
                    {confirmedBlock === choiceKey && <ConfirmedNote className="px-2" completed={blockedByCompleted} graded={blockedByGrades} />}
                  </div>
                ) : (
                  <p>{courseId ? label(active) : <span className="text-text-muted">None</span>}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const label = (id: string) => {
  const course = getCourseById(id);
  if (!course) return id;
  const note = levelNote(course);
  return note ? `${course.name} (${note})` : course.name;
};

/** What to do with the cards below it. */
export function PickPath() {
  return (
    <>
      <span className="font-semibold">Pick the path that fits best.</span>{' '}
      <span className="text-text-muted">It fills in each year, and you can change any of them later.</span>
    </>
  );
}

/** The pathway's own courses, year by year. A year already taken isn't this pathway's to offer. */
function pathwayYears(pathway: PathwayOption, settled: SettledYears): { grade: number; text: string }[] {
  return ([9, 10, 11, 12] as const)
    .filter((g) => pathway.courses[g] && !settled[g])
    .map((g) => {
      const others = (pathway.choices?.[g]?.length ?? 1) - 1;
      return { grade: g, text: label(pathway.courses[g]) + (others > 0 ? ` (or ${others} other${others === 1 ? '' : 's'})` : '') };
    });
}
