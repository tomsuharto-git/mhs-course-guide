"use client";

import { PathwayOption } from '@/data/wizard/types';
import { getCourseById } from '@/data/courses';
import { DEPARTMENT_META, Department } from '@/data/types';
import { LevelBadge } from '@/components/shared/Badge';
import { courseLabel } from '@/lib/journey/course-label';
import type { SettledYears } from '@/lib/journey/from-taken';
import { ConfirmedNote } from '@/components/shared/ConfirmedNote';

const GRADE_LABELS: Record<number, string> = {
  9: '9th', 10: '10th', 11: '11th', 12: '12th',
};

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
  const color = DEPARTMENT_META[department]?.color ?? '#666';

  return (
    // The header is the button, not the card: the year choices inside are buttons themselves.
    <div
      className={`w-full text-left rounded-xl border-2 transition-all ${
        selected
          ? 'border-current shadow-sm'
          : 'border-border hover:border-border/80 hover:shadow-sm'
      }`}
      style={selected ? { borderColor: color } : undefined}
    >
      <div>
        {/* Header row */}
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={selected}
          className={`w-full flex items-center gap-2.5 p-4 text-left ${selected ? 'pb-1' : ''}`}
        >
          {/* Color bar */}
          <div
            className="w-1 h-8 rounded-full shrink-0"
            style={{ backgroundColor: color }}
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold text-text">{pathway.label}</span>
            </div>
            <p className="text-xs text-text-muted leading-snug mt-0.5">{pathway.description}</p>
          </div>

          {/* Radio indicator */}
          <div
            className={`w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center transition-colors ${
              selected ? 'border-current' : 'border-border'
            }`}
            style={selected ? { borderColor: color } : undefined}
          >
            {selected && (
              <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />
            )}
          </div>
        </button>

        {/* 4-year preview (only when selected) */}
        {selected && (
          <div className="mx-4 mb-4 mt-3 pt-3 border-t border-border/50">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {([9, 10, 11, 12] as const).map((grade) => {
                const settled = settledYears[grade];
                if (settled) {
                  return (
                    <div key={grade} className="min-w-0">
                      <div className="text-[10px] font-medium text-text-muted uppercase tracking-wider mb-1">
                        {GRADE_LABELS[grade]}
                      </div>
                      <div className="rounded-lg bg-warm-gray px-2 py-1.5 text-[11px] leading-tight text-text-muted">
                        {settled.length > 0
                          ? settled.map((id) => courseLabel(getCourseById(id)!)).join(', ')
                          : 'Not entered'}
                      </div>
                    </div>
                  );
                }
                const courseId = pathway.courses[grade];
                const choices = pathway.choices?.[grade];
                const choiceKey = `${department}-${grade}`;
                const activeChoice = gradeChoices[choiceKey] ?? courseId;
                const course = getCourseById(activeChoice);

                // Empty grade slot — no course assigned for this year
                if (!courseId && (!choices || choices.length === 0)) {
                  return (
                    <div key={grade} className="min-w-0">
                      <div className="text-[10px] font-medium text-text-muted uppercase tracking-wider mb-1">
                        {GRADE_LABELS[grade]}
                      </div>
                      <div className="rounded-lg border border-dashed border-border/50 px-2 py-1.5 text-center">
                        <span className="text-[11px] text-text-muted/50">&mdash;</span>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={grade} className="min-w-0">
                    <div className="text-[10px] font-medium text-text-muted uppercase tracking-wider mb-1">
                      {GRADE_LABELS[grade]}
                    </div>
                    {choices && choices.length > 1 ? (
                      <div className="space-y-1.5">
                        {choices.map((choiceId) => {
                          const choiceCourse = getCourseById(choiceId);
                          const isActive = activeChoice === choiceId;
                          return (
                            <button
                              key={choiceId}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onGradeChoice(choiceKey, choiceId, grade);
                              }}
                              className={`group w-full text-left rounded-lg border px-2 py-1.5 transition-all duration-200 ${
                                isActive
                                  ? 'border-transparent'
                                  : 'border-border bg-surface hover:border-transparent'
                              }`}
                              style={isActive ? { backgroundColor: color, borderColor: color } : undefined}
                              onMouseEnter={(e) => {
                                if (!isActive) {
                                  e.currentTarget.style.backgroundColor = color;
                                  e.currentTarget.style.borderColor = color;
                                  e.currentTarget.style.opacity = '0.7';
                                }
                              }}
                              onMouseLeave={(e) => {
                                if (!isActive) {
                                  e.currentTarget.style.backgroundColor = '';
                                  e.currentTarget.style.borderColor = '';
                                  e.currentTarget.style.opacity = '';
                                }
                              }}
                            >
                              <div className="flex items-start justify-between gap-1">
                                <span className={`text-[11px] leading-tight transition-colors duration-200 ${
                                  isActive ? 'text-white' : 'text-text group-hover:text-white'
                                }`}>
                                  {choiceCourse?.name ?? choiceId}
                                </span>
                                {choiceCourse && (
                                  <span className="shrink-0">
                                    <span className={isActive ? '' : 'group-hover:hidden'}>
                                      <LevelBadge level={choiceCourse.level} deptColor={color} inverted={isActive} />
                                    </span>
                                    {!isActive && (
                                      <span className="hidden group-hover:inline">
                                        <LevelBadge level={choiceCourse.level} inverted />
                                      </span>
                                    )}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                        {confirmedBlock === choiceKey && <ConfirmedNote completed={blockedByCompleted} graded={blockedByGrades} />}
                      </div>
                    ) : (
                      <div
                        className="rounded-lg border border-transparent px-2 py-1.5"
                        style={{ backgroundColor: color }}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <span className="text-[11px] leading-tight text-white">
                            {course?.name ?? courseId}
                          </span>
                          {course && (
                            <span className="shrink-0">
                              <LevelBadge level={course.level} inverted />
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
