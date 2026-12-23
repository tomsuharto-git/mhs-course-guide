"use client";

import { useState, useMemo, useEffect, useRef } from 'react';
import { CoursePlan } from '@/lib/journey/plan-state';
import { WizardState } from '@/data/wizard/types';
import { getCourseById } from '@/data/courses';
import { CATALOG_LOOKUP, CourseLookup } from '@/lib/journey/course-lookup';
import { canTake, needsText, ruledOutBy, unmetNeeds } from '@/lib/journey/prerequisites';
import { calculateProgress, creditsForGrade } from '@/lib/journey/credit-calculator';
import { SCHEDULE_MAX } from '@/lib/journey/credit-load';
import { graduationRequirements } from '@/data/graduation-requirements';
import type { Course, Department, Track } from '@/data/types';
import { DeptDot } from '@/components/shared/DeptDot';
import { LevelNote } from '@/components/shared/Level';
import { ConfirmedNote } from '@/components/shared/ConfirmedNote';
import type { YearState } from '@/lib/journey/year-state';
import type { ChildPlanControls } from '@/lib/journey/child-plan-controls';
import { everyGrade, FINANCE_ID, financeAutofillGrade, type GradeOpen } from '@/lib/journey/wizard-edits';
import { WizardHeader } from '../WizardHeader';
import { WizardNavButtons } from '../WizardNavButtons';
import { vpaTrack } from '@/data/tracks/visual-performing-arts';
import { careerTechnicalTrack } from '@/data/tracks/career-technical';

type Tab = 'vpa' | 'cte';

/** A refused remove: `${grade}:${courseId}`, and whether grades (not Confirmed) refused it. */
interface Blocked {
  key: string;
  graded: boolean;
}

const TABS: { id: Tab; label: string; department: Department; track: Track }[] = [
  { id: 'vpa', label: 'Visual & Performing Arts', department: 'visual-performing-arts' as const, track: vpaTrack },
  { id: 'cte', label: 'Career & Technical Ed', department: 'career-technical' as const, track: careerTechnicalTrack },
];

interface ElectiveBrowseStepProps {
  stepIndex: number;
  wizard: WizardState;
  plan: CoursePlan;
  addCourse: (grade: number, courseId: string) => void;
  removeCourse: (grade: number, courseId: string) => void;
  goNext: () => void;
  goBack: () => void;
  /** Resolves plan keys to courses; defaults to the catalog. */
  lookup?: CourseLookup;
  /** A child's plan: a Confirmed course isn't removed here, and the card says so. */
  child?: ChildPlanControls;
  /** Signed out, once the student's grade is set. */
  yearState?: (grade: number) => YearState;
}

export function ElectiveBrowseStep({
  stepIndex,
  wizard,
  plan,
  addCourse,
  removeCourse,
  goNext,
  goBack,
  lookup = CATALOG_LOOKUP,
  child,
  yearState = child?.yearState,
}: ElectiveBrowseStepProps) {
  const [activeTab, setActiveTab] = useState<Tab>('vpa');
  const [addingCourse, setAddingCourse] = useState<string | null>(null);
  // The Confirmed or graded course whose remove was just refused.
  const [blocked, setBlocked] = useState<Blocked | null>(null);

  // Removing a Confirmed course takes the two taps on Review, and a graded one asks there;
  // here it only says why.
  const handleRemove = (grade: number, courseId: string) => {
    const graded = child?.hasGrades?.(grade, courseId) === true;
    if (graded || child?.isConfirmed(grade, courseId)) {
      setBlocked({ key: `${grade}:${courseId}`, graded });
      return;
    }
    setBlocked(null);
    removeCourse(grade, courseId);
  };

  const planCourseIds = useMemo(() => {
    const ids = new Set<string>();
    for (const grade of [9, 10, 11, 12]) {
      for (const id of plan[grade] ?? []) ids.add(id);
    }
    return ids;
  }, [plan]);

  const completedByGrade = useMemo(() => {
    const map: Record<number, Set<string>> = {};
    const cumulative = new Set<string>();
    for (const grade of [9, 10, 11, 12]) {
      map[grade] = new Set(cumulative);
      for (const id of plan[grade] ?? []) {
        cumulative.add(id);
      }
    }
    return map;
  }, [plan]);


  // Auto-add Finance if no Financial Literacy course is in the plan
  const FIN_LIT_COURSES = ['finance', 'microecon-h', 'macroecon-h', 'monetary-policy-h'];
  const hasFinLit = FIN_LIT_COURSES.some((id) => planCourseIds.has(id));
  const financeAutoAdded = useRef(false);

  useEffect(() => {
    if (!hasFinLit && !financeAutoAdded.current) {
      const finCourse = getCourseById(FINANCE_ID);
      if (finCourse) {
        // Finished years are history and this year's schedule is already set, so Finance
        // goes to the first year still ahead, or nowhere if none is (Review says it's owed).
        const open: GradeOpen = yearState ? (g) => yearState(g) === 'planning' : everyGrade;
        const grade = financeAutofillGrade(plan, finCourse.grades, open);
        if (grade !== null) addCourse(grade, FINANCE_ID);
        financeAutoAdded.current = true;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const progress = useMemo(
    () => calculateProgress(plan, lookup, graduationRequirements),
    [plan, lookup]
  );
  const vpaProgress = progress.find((p) => p.area === 'Visual & Performing Arts');
  const cteProgress = progress.find((p) => p.area === '21st Century Life & Careers / CTE');
  const finLitProgress = progress.find((p) => p.area === 'Financial Literacy');

  const activeTabData = TABS.find((t) => t.id === activeTab)!;
  const track = activeTabData.track;

  const gradeCredits = useMemo(() => {
    const map: Record<number, number> = {};
    for (const g of [9, 10, 11, 12]) {
      map[g] = creditsForGrade(plan, g, lookup);
    }
    return map;
  }, [plan, lookup]);

  const getEligibleGrades = (courseId: string) => {
    const course = lookup.get(courseId);
    if (!course) return [];
    return course.grades.filter((g) => {
      if (planCourseIds.has(course.id)) return false;
      if (gradeCredits[g] + course.credits > SCHEDULE_MAX) return false;
      return canTake(course, completedByGrade[g] ?? new Set());
    });
  };

  /** Why a course can't be added anywhere yet: an earlier course is missing, or no year has room. */
  const getBlockReason = (courseId: string): string => {
    const course = lookup.get(courseId);
    if (!course) return '';
    const ready = course.grades.some((g) => canTake(course, completedByGrade[g] ?? new Set()));
    if (ready) return 'No year has room';
    // Judged from the last year it's offered, when the most has been taken.
    const taken = completedByGrade[Math.max(...course.grades)] ?? new Set<string>();
    if (ruledOutBy(course, taken)) return 'Not open after the courses in this plan';
    const unmet = unmetNeeds(course, taken);
    return unmet.flat().length <= 3 ? `Take ${needsText(unmet)} first` : 'Take the earlier courses first';
  };

  const handleAdd = (courseId: string, grade: number) => {
    addCourse(grade, courseId);
    setAddingCourse(null);
  };

  return (
    <div>
      <WizardHeader stepIndex={stepIndex} />

      {/* Scheduling info callout */}
      <div className="mb-5 max-w-2xl text-[15px] leading-relaxed text-text-muted">
        <span className="font-semibold text-text">No study halls for freshmen.</span>{' '}
        All nine periods must be filled with courses. When you submit course requests in Genesis,
        you&apos;ll be asked to <span className="font-semibold text-text">rank 6 elective choices</span> so
        the scheduler has alternates if your first picks don&apos;t fit.
      </div>

      {/* What electives still owe */}
      <ul className="mb-6 flex flex-wrap gap-x-6 gap-y-1 text-[15px]">
        <Requirement label="Visual & Performing Arts" progress={vpaProgress} />
        <Requirement label="Career & Technical Ed" progress={cteProgress} />
        <Requirement label="Financial Literacy" progress={finLitProgress} />
      </ul>

      {/* Elective selections summary */}
      <ElectivesSummary
        plan={plan}
        planCourseIds={planCourseIds}
        gradeCredits={gradeCredits}
        removeCourse={handleRemove}
        blocked={blocked}
        lookup={lookup}
      />

      {/* Finance auto-add callout */}
      {financeAutoAdded.current && planCourseIds.has('finance') && (
        <div className="mb-5 max-w-2xl text-[15px] leading-relaxed text-text-muted">
          <span className="font-semibold">Finance</span> was automatically added to your plan.
          New Jersey requires 2.5 credits of Financial Literacy to graduate. Since your Social Studies
          pathway doesn&apos;t include Microeconomics or Macroeconomics, this CTE course covers the requirement.
          You can remove it if you plan to take an economics course instead.
        </div>
      )}

      {/* Department toggle */}
      <div className="mb-5 flex flex-wrap gap-x-7 border-b border-border">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => { setActiveTab(tab.id); setAddingCourse(null); }}
              className={`-mb-px flex items-center gap-2.5 border-b-2 py-2.5 font-semibold ${
                isActive ? 'border-text text-text' : 'border-transparent text-mountie-blue hover:underline'
              }`}
            >
              <DeptDot department={tab.department} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Desktop: Progression table */}
      <div className="hidden md:block overflow-x-auto">
        <DisciplineTable
          track={track}
          plan={plan}
          planCourseIds={planCourseIds}
          addingCourse={addingCourse}
          onStartAdd={setAddingCourse}
          onAdd={handleAdd}
          onRemove={handleRemove}
          blocked={blocked}
          getEligibleGrades={getEligibleGrades}
          getBlockReason={getBlockReason}
          gradeCredits={gradeCredits}
        />
      </div>

      {/* Mobile: Grouped sections */}
      <div className="md:hidden">
        <DisciplineMobile
          track={track}
          plan={plan}
          planCourseIds={planCourseIds}
          addingCourse={addingCourse}
          onStartAdd={setAddingCourse}
          onAdd={handleAdd}
          onRemove={handleRemove}
          blocked={blocked}
          getEligibleGrades={getEligibleGrades}
          getBlockReason={getBlockReason}
          gradeCredits={gradeCredits}
        />
      </div>

      <WizardNavButtons
        currentStep={stepIndex}
        onNext={goNext}
        onBack={goBack}
        canAdvance={true}
      />
    </div>
  );
}

// ─── Desktop Table ──────────────────────────────────────────────────────────

interface TableProps {
  track: Track;
  plan: CoursePlan;
  planCourseIds: Set<string>;
  addingCourse: string | null;
  onStartAdd: (courseId: string | null) => void;
  onAdd: (courseId: string, grade: number) => void;
  onRemove: (grade: number, courseId: string) => void;
  blocked: Blocked | null;
  getEligibleGrades: (courseId: string) => number[];
  getBlockReason: (courseId: string) => string;
  gradeCredits: Record<number, number>;
}

function DisciplineTable({
  track,
  plan,
  planCourseIds,
  addingCourse,
  onStartAdd,
  onAdd,
  onRemove,
  blocked,
  getEligibleGrades,
  getBlockReason,
  gradeCredits,
}: TableProps) {
  const maxRow = Math.max(...track.nodes.map((n) => n.row));
  const allRows = Array.from({ length: maxRow + 1 }, (_, i) => i);

  return (
    <table className="w-full border-collapse text-[15px] leading-snug" style={{ tableLayout: 'fixed' }}>
      <thead>
        <tr className="border-b-2 border-text text-left">
          <th className="w-32 py-2 pr-4 font-normal text-text-muted">{track.rowGroupHeader || 'Discipline'}</th>
          {track.columns.map((col) => (
            <th key={col} className="py-2 pr-4 font-normal text-text-muted">
              {col}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {allRows.map((rowIdx) => {
          const rowNodes = track.nodes.filter((n) => n.row === rowIdx);
          const group = track.rowGroups?.find((g) => g.startRow === rowIdx);
          const isFirstInGroup = !!group;
          const groupSpan = group ? group.endRow - group.startRow + 1 : 0;
          const isGroupStart = isFirstInGroup && rowIdx > 0;

          return (
            <tr key={rowIdx} className={isGroupStart ? 'border-t border-border' : ''}>
              {isFirstInGroup && (
                <td
                  rowSpan={groupSpan}
                  className="whitespace-pre-line py-3 pr-4 align-top font-semibold"
                >
                    {group!.label}
                </td>
              )}
              {track.columns.map((_, colIdx) => {
                const cellNodes = rowNodes.filter((n) => n.col === colIdx);
                return (
                  <td key={colIdx} className="py-3 pr-4 align-top">
                    <div className="space-y-3">
                      {cellNodes.map((node) => (
                        <ElectiveCourseCard
                          key={`${node.courseId}-${node.row}-${node.col}`}
                          courseId={node.courseId}
                          label={node.label}
                          inPlan={planCourseIds.has(node.courseId)}
                          isAdding={addingCourse === node.courseId}
                          eligibleGrades={getEligibleGrades(node.courseId)}
                          blockReason={getBlockReason(node.courseId)}
                          onStartAdd={() => onStartAdd(node.courseId)}
                          onCancelAdd={() => onStartAdd(null)}
                          onAdd={(grade) => onAdd(node.courseId, grade)}
                          onRemove={onRemove}
                          blocked={blocked}
                          plan={plan}
                          gradeCredits={gradeCredits}
                        />
                      ))}
                    </div>
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ─── Mobile Grouped View ────────────────────────────────────────────────────

function DisciplineMobile({
  track,
  plan,
  planCourseIds,
  addingCourse,
  onStartAdd,
  onAdd,
  onRemove,
  blocked,
  getEligibleGrades,
  getBlockReason,
  gradeCredits,
}: TableProps) {
  const groups = track.rowGroups ?? [];

  return (
    <div className="space-y-7">
      {groups.map((group) => (
        <div key={group.label}>
          <h3 className="whitespace-pre-line border-b-2 border-text pb-1.5 font-semibold">
              {group.label}
          </h3>
          <div className="divide-y divide-border">
            {Array.from(
              { length: group.endRow - group.startRow + 1 },
              (_, i) => group.startRow + i
            ).map((rowIdx) => {
              const rowNodes = track.nodes.filter((n) => n.row === rowIdx);
              if (rowNodes.length === 0) return null;
              return (
                <div key={rowIdx} className="py-3">
                  {track.columns.map((colLabel, colIdx) => {
                    const cellNodes = rowNodes.filter((n) => n.col === colIdx);
                    if (cellNodes.length === 0) return null;
                    return (
                      <div key={colIdx} className="mb-3 last:mb-0">
                        <p className="mb-1 text-[13px] text-text-muted">
                          {colLabel}
                        </p>
                        <div className="space-y-3">
                          {cellNodes.map((node) => (
                            <ElectiveCourseCard
                              key={`${node.courseId}-${node.row}-${node.col}-m`}
                              courseId={node.courseId}
                              label={node.label}
                              inPlan={planCourseIds.has(node.courseId)}
                              isAdding={addingCourse === node.courseId}
                              eligibleGrades={getEligibleGrades(node.courseId)}
                          blockReason={getBlockReason(node.courseId)}
                              onStartAdd={() => onStartAdd(node.courseId)}
                              onCancelAdd={() => onStartAdd(null)}
                              onAdd={(grade) => onAdd(node.courseId, grade)}
                              onRemove={onRemove}
                              blocked={blocked}
                              plan={plan}
                              gradeCredits={gradeCredits}
                            />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Course Card with Add/Remove ────────────────────────────────────────────

function ElectiveCourseCard({
  courseId,
  label,
  inPlan,
  isAdding,
  eligibleGrades,
  blockReason,
  gradeCredits,
  plan,
  onStartAdd,
  onCancelAdd,
  onAdd,
  onRemove,
  blocked,
}: {
  courseId: string;
  label?: string;
  inPlan: boolean;
  isAdding: boolean;
  eligibleGrades: number[];
  /** Shown in place of Add when no grade can take the course. */
  blockReason: string;
  gradeCredits: Record<number, number>;
  plan: CoursePlan;
  onStartAdd: () => void;
  onCancelAdd: () => void;
  onAdd: (grade: number) => void;
  onRemove: (grade: number, courseId: string) => void;
  blocked: Blocked | null;
}) {
  const course = getCourseById(courseId); // track node ids are always catalog ids
  if (!course) return label ? <p className="text-[15px] text-text-muted">{label}</p> : null;

  // Auto-add to the best grade if only one has room
  const handleStartAdd = () => {
    if (eligibleGrades.length === 1) {
      onAdd(eligibleGrades[0]);
    } else if (eligibleGrades.length > 1) {
      onStartAdd();
    }
  };

  const name = (
    <>
      {label || course.name} <LevelNote course={course} />
    </>
  );

  if (inPlan) {
    const addedGrade = ([9, 10, 11, 12] as const).find((g) => (plan[g] ?? []).includes(courseId));
    return (
      <div className="text-[15px] leading-snug">
        <p className="font-semibold">{name}</p>
        <p className="text-[13px] text-text-muted">
          {addedGrade ? `In grade ${addedGrade}` : 'In your plan'}{' '}
          {addedGrade && (
            <button
              type="button"
              onClick={() => onRemove(addedGrade, courseId)}
              aria-label={`Remove ${course.name}`}
              className="px-1 py-1 font-semibold text-mountie-blue hover:underline"
            >
              Remove
            </button>
          )}
        </p>
        {addedGrade && blocked?.key === `${addedGrade}:${courseId}` && <ConfirmedNote graded={blocked.graded} />}
      </div>
    );
  }

  if (isAdding) {
    // Sort grades by most room available
    const sorted = [...eligibleGrades].sort((a, b) => (gradeCredits[a] ?? 0) - (gradeCredits[b] ?? 0));
    return (
      <div role="group" aria-label={`Add ${course.name} to which grade?`} className="text-[15px] leading-snug">
        <p>{name}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {sorted.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => onAdd(g)}
              className="rounded-md border border-mountie-blue px-2.5 py-1 text-[13px] font-semibold text-mountie-blue hover:bg-mountie-blue hover:text-white"
            >
              Grade {g} <span className="font-normal">({gradeCredits[g] ?? 0} credits)</span>
            </button>
          ))}
          <button type="button" onClick={onCancelAdd} className="px-1 py-1 text-[13px] text-text-muted hover:underline">
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-baseline justify-between gap-4 text-[15px] leading-snug md:block">
      <p>{name}</p>
      {eligibleGrades.length > 0 ? (
        <button
          type="button"
          onClick={handleStartAdd}
          aria-label={`Add ${course.name}`}
          className="-my-1.5 shrink-0 py-1.5 font-semibold text-mountie-blue hover:underline md:my-0 md:py-1"
        >
          Add
        </button>
      ) : (
        <p className="max-w-[55%] text-right text-[13px] text-text-muted md:max-w-none md:text-left">{blockReason}</p>
      )}
    </div>
  );
}

// ─── Electives Summary Panel ────────────────────────────────────────────────

function ElectivesSummary({
  plan,
  planCourseIds,
  gradeCredits,
  removeCourse,
  blocked,
  lookup,
}: {
  lookup: CourseLookup;
  blocked: Blocked | null;
  plan: CoursePlan;
  planCourseIds: Set<string>;
  gradeCredits: Record<number, number>;
  removeCourse: (grade: number, courseId: string) => void;
}) {
  // Collect all elective course IDs from both tracks
  const electiveIds = useMemo(() => {
    const ids = new Set<string>();
    for (const node of vpaTrack.nodes) ids.add(node.courseId);
    for (const node of careerTechnicalTrack.nodes) ids.add(node.courseId);
    return ids;
  }, []);

  // Find electives in the plan, grouped by grade — keep full course data
  const byGrade = useMemo(() => {
    const result: Record<number, Course[]> = {};
    for (const grade of [9, 10, 11, 12]) {
      const courses = (plan[grade] ?? [])
        .filter((id) => electiveIds.has(id))
        .map((id) => lookup.get(id))
        .filter((c): c is Course => c !== undefined);
      if (courses.length > 0) result[grade] = courses;
    }
    return result;
  }, [plan, electiveIds, lookup]);

  const totalElectives = Object.values(byGrade).flat().length;
  if (totalElectives === 0) return null;

  return (
    <section aria-label="Your electives" className="mb-8">
      <h3 className="border-b-2 border-text pb-1.5 font-semibold">Your electives</h3>
      <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-4">
        {([9, 10, 11, 12] as const).map((grade) => {
          const credits = gradeCredits[grade] ?? 0;
          return (
            <div key={grade} className="border-b border-border py-2.5 text-[15px] leading-snug sm:border-0">
              <p className="mb-1 text-[13px] text-text-muted">
                Grade {grade}, {credits} credits{credits >= SCHEDULE_MAX ? ' (full)' : ''}
              </p>
              {(byGrade[grade] ?? []).map((c) => (
                <div key={c.id} className="flex items-baseline gap-2 py-0.5">
                  <DeptDot department={c.department} />
                  <span className="min-w-0 flex-1">
                    {c.name} <LevelNote course={c} />
                    {blocked?.key === `${grade}:${c.id}` && <ConfirmedNote graded={blocked.graded} />}
                  </span>
                  {/* TODO(ui): on a child plan, show the lock on a Confirmed course here too. */}
                  <button
                    type="button"
                    onClick={() => removeCourse(grade, c.id)}
                    aria-label={`Remove ${c.name} from grade ${grade}`}
                    className="-my-2 shrink-0 px-2.5 py-2 text-lg leading-none text-text-muted hover:text-red-700"
                  >
                    ×
                  </button>
                </div>
              ))}
              {!byGrade[grade] && <p className="text-text-muted">None</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ─── Requirement ────────────────────────────────────────────────────────────

function Requirement({ label, progress }: { label: string; progress?: { earned: number; required: number; met: boolean } }) {
  if (!progress) return null;
  return (
    <li>
      {label}{' '}
      <span className={progress.met ? 'text-green-800' : 'rounded bg-warn-bg px-1.5 py-0.5 font-semibold text-warn'}>
        {progress.earned} of {progress.required}
      </span>
    </li>
  );
}
