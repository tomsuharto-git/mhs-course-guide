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
import { DEPARTMENT_META, Track, TrackRowGroup, Course } from '@/data/types';
import { LevelBadge } from '@/components/shared/Badge';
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

const TABS: { id: Tab; label: string; color: string; track: Track }[] = [
  { id: 'vpa', label: 'Visual & Performing Arts', color: DEPARTMENT_META['visual-performing-arts'].color, track: vpaTrack },
  { id: 'cte', label: 'Career & Technical Ed', color: DEPARTMENT_META['career-technical'].color, track: careerTechnicalTrack },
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
        // Completed years are history: Finance goes to the first year still
        // ahead, or nowhere if none is.
        const open: GradeOpen = yearState ? (g) => yearState(g) !== 'completed' : everyGrade;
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
  const deptColor = activeTabData.color;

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
      <div className="mb-5 px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-text-muted leading-relaxed">
        <span className="font-semibold text-text">No study halls for freshmen.</span>{' '}
        All nine periods must be filled with courses. When you submit course requests in Genesis,
        you&apos;ll be asked to <span className="font-semibold text-text">rank 6 elective choices</span> so
        the scheduler has alternates if your first picks don&apos;t fit.
      </div>

      {/* Requirement badges */}
      <div className="flex flex-wrap gap-2 mb-5">
        <RequirementBadge label="VPA" earned={vpaProgress?.earned ?? 0} required={vpaProgress?.required ?? 5} met={vpaProgress?.met ?? false} />
        <RequirementBadge label="CTE" earned={cteProgress?.earned ?? 0} required={cteProgress?.required ?? 5} met={cteProgress?.met ?? false} />
        <RequirementBadge label="Financial Lit" earned={finLitProgress?.earned ?? 0} required={finLitProgress?.required ?? 2.5} met={finLitProgress?.met ?? false} />
      </div>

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
        <div className="mb-5 px-3 py-2.5 rounded-lg bg-indigo-50 border border-indigo-200/60 text-xs text-indigo-800 leading-relaxed">
          <span className="font-semibold">Finance</span> was automatically added to your plan.
          New Jersey requires 2.5 credits of Financial Literacy to graduate. Since your Social Studies
          pathway doesn&apos;t include Microeconomics or Macroeconomics, this CTE course covers the requirement.
          You can remove it if you plan to take an economics course instead.
        </div>
      )}

      {/* Department toggle */}
      <div className="flex gap-2 mb-5">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => { setActiveTab(tab.id); setAddingCourse(null); }}
              className={`flex-1 py-3 px-4 rounded-lg text-lg font-[family-name:var(--font-heading)] uppercase tracking-wider transition-all ${
                isActive
                  ? 'text-white shadow-sm'
                  : 'text-text-muted bg-warm-gray hover:bg-border/50'
              }`}
              style={isActive ? { backgroundColor: tab.color } : undefined}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Desktop: Progression table */}
      <div className="hidden md:block overflow-x-auto">
        <DisciplineTable
          track={track}
          deptColor={deptColor}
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
          deptColor={deptColor}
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

function ChevronRight() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-border shrink-0">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

interface TableProps {
  track: Track;
  deptColor: string;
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
  deptColor,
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
    <table className="w-full border-collapse text-sm" style={{ tableLayout: 'fixed' }}>
      <thead>
        <tr>
          <th className="text-left px-3 py-2.5 text-xs font-semibold text-text-muted uppercase tracking-wider bg-warm-gray border border-border w-36">
            {track.rowGroupHeader || 'Discipline'}
          </th>
          {track.columns.map((col, i) => (
            <th
              key={col}
              className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wider border border-border"
              style={{ backgroundColor: `${deptColor}0a`, color: deptColor }}
            >
              <div className="flex items-center justify-center gap-1.5">
                {i > 0 && <ChevronRight />}
                <span>{col}</span>
              </div>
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
            <tr key={rowIdx} className={isGroupStart ? 'border-t-2 border-border' : ''}>
              {isFirstInGroup && (
                <td
                  rowSpan={groupSpan}
                  className="px-3 py-3 border border-border align-middle text-center bg-warm-gray"
                >
                  <span className="text-xs font-bold text-text uppercase tracking-wider whitespace-pre-line leading-relaxed">
                    {group!.label}
                  </span>
                </td>
              )}
              {track.columns.map((_, colIdx) => {
                const cellNodes = rowNodes.filter((n) => n.col === colIdx);
                return (
                  <td key={colIdx} className="px-2 py-2 border border-border align-top">
                    <div className="space-y-1">
                      {cellNodes.map((node) => (
                        <ElectiveCourseCard
                          key={`${node.courseId}-${node.row}-${node.col}`}
                          courseId={node.courseId}
                          label={node.label}
                          deptColor={deptColor}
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
  deptColor,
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
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.label} className="bg-white border border-border rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border" style={{ backgroundColor: `${deptColor}08` }}>
            <p className="text-xs font-bold uppercase tracking-wider whitespace-pre-line" style={{ color: deptColor }}>
              {group.label}
            </p>
          </div>
          <div className="divide-y divide-border/60">
            {Array.from(
              { length: group.endRow - group.startRow + 1 },
              (_, i) => group.startRow + i
            ).map((rowIdx) => {
              const rowNodes = track.nodes.filter((n) => n.row === rowIdx);
              if (rowNodes.length === 0) return null;
              return (
                <div key={rowIdx} className="px-4 py-3">
                  {track.columns.map((colLabel, colIdx) => {
                    const cellNodes = rowNodes.filter((n) => n.col === colIdx);
                    if (cellNodes.length === 0) return null;
                    return (
                      <div key={colIdx} className="mb-3 last:mb-0">
                        <p className="text-[10px] font-medium text-text-muted uppercase tracking-wider mb-1.5">
                          {colLabel}
                        </p>
                        <div className="space-y-1.5">
                          {cellNodes.map((node) => (
                            <ElectiveCourseCard
                              key={`${node.courseId}-${node.row}-${node.col}-m`}
                              courseId={node.courseId}
                              label={node.label}
                              deptColor={deptColor}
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
  deptColor,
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
  deptColor: string;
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
  if (!course) {
    if (!label) return null;
    return (
      <div className="px-2 py-1.5 bg-warm-gray border border-border rounded-md text-xs">
        <span className="font-medium text-text-muted">{label}</span>
      </div>
    );
  }

  // Auto-add to the best grade if only one has room
  const handleStartAdd = () => {
    if (eligibleGrades.length === 1) {
      onAdd(eligibleGrades[0]);
    } else if (eligibleGrades.length > 1) {
      onStartAdd();
    }
  };

  if (inPlan) {
    const addedGrade = ([9, 10, 11, 12] as const).find((g) => (plan[g] ?? []).includes(courseId));
    return (
      <div
        className="px-2 py-1.5 rounded-md border border-transparent"
        style={{ backgroundColor: deptColor, borderColor: deptColor }}
      >
        <div className="flex items-start gap-1.5">
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" className="shrink-0 mt-0.5">
            <path d="M2 5l2.5 2.5L8 3" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="text-xs font-medium text-white leading-tight">{label || course.name}</span>
          {addedGrade && (
            <button
              onClick={() => onRemove(addedGrade, courseId)}
              className="ml-auto shrink-0 text-white/40 hover:text-white transition-colors"
              title="Remove"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
        <div className="mt-1">
          <LevelBadge level={course.level} deptColor={deptColor} inverted />
        </div>
        {addedGrade && blocked?.key === `${addedGrade}:${courseId}` && (
          <ConfirmedNote className="mt-1 px-1 rounded bg-white" graded={blocked.graded} />
        )}
      </div>
    );
  }

  if (isAdding) {
    // Sort grades by most room available
    const sorted = [...eligibleGrades].sort((a, b) => (gradeCredits[a] ?? 0) - (gradeCredits[b] ?? 0));

    return (
      <div className="px-2 py-1.5 rounded-md border border-border bg-white">
        <span className="text-xs font-medium text-text leading-tight">{label || course.name}</span>
        <div className="mt-1 mb-1.5">
          <LevelBadge level={course.level} deptColor={deptColor} />
        </div>
        <div className="flex items-center gap-1 flex-wrap">
          {sorted.map((g) => (
            <button
              key={g}
              onClick={() => onAdd(g)}
              className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-mountie-blue text-white hover:bg-mountie-dark transition-colors"
            >
              G{g} <span className="opacity-70">({gradeCredits[g] ?? 0}cr)</span>
            </button>
          ))}
          <button
            onClick={onCancelAdd}
            className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-border text-text-muted hover:bg-warm-gray hover:text-text transition-colors ml-auto"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="group px-2 py-1.5 rounded-md border border-border hover:border-border/80 bg-white transition-colors">
      <div className="flex items-start justify-between gap-1">
        <span className="text-xs font-medium text-text leading-tight">{label || course.name}</span>
        {eligibleGrades.length > 0 && (
          <button
            onClick={handleStartAdd}
            aria-label={`Add ${course.name}`}
            className="text-xs font-medium px-2 py-1 rounded shrink-0 transition-colors bg-mountie-blue/10 text-mountie-blue hover:bg-mountie-blue/20"
          >
            Add
          </button>
        )}
      </div>
      {eligibleGrades.length === 0 && (
        <p className="mt-0.5 text-[11px] leading-snug text-text-muted">{blockReason}</p>
      )}
      <div className="mt-1">
        <LevelBadge level={course.level} deptColor={deptColor} />
      </div>
    </div>
  );
}

// ─── Electives Summary Panel ────────────────────────────────────────────────

const ELECTIVE_DEPTS = new Set(['visual-performing-arts', 'career-technical']);
const GRADE_LABELS: Record<number, string> = { 9: 'Grade 9', 10: 'Grade 10', 11: 'Grade 11', 12: 'Grade 12' };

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
  const [collapsed, setCollapsed] = useState(false);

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

  const totalElectiveCredits = Object.values(byGrade).flat().reduce((sum, c) => sum + c.credits, 0);

  return (
    <div className="mb-5 rounded-lg border border-border bg-white overflow-hidden">
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-warm-gray/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-text">Your Electives</span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-mountie-blue/10 text-mountie-blue font-medium tabular-nums">
            {totalElectives} course{totalElectives !== 1 ? 's' : ''} &middot; {totalElectiveCredits} cr
          </span>
        </div>
        <svg
          width="16" height="16" viewBox="0 0 16 16" fill="none"
          className={`text-text-muted transition-transform ${collapsed ? '' : 'rotate-180'}`}
        >
          <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {!collapsed && (
        <div className="px-3 pb-3 border-t border-border/60">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
            {([9, 10, 11, 12] as const).map((grade) => {
              const courses = byGrade[grade];
              const credits = gradeCredits[grade] ?? 0;
              const isFull = credits >= SCHEDULE_MAX;

              return (
                <div key={grade}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                      {GRADE_LABELS[grade]}
                    </span>
                    <span className={`text-[10px] tabular-nums font-medium ${
                      isFull ? 'text-amber-600' : 'text-text-muted'
                    }`}>
                      {credits} cr{isFull ? ' (full)' : ''}
                    </span>
                  </div>
                  {courses && courses.length > 0 ? (
                    <div className="space-y-1">
                      {courses.map((c) => {
                        const deptColor = DEPARTMENT_META[c.department]?.color ?? '#666';
                        return (
                          <div
                            key={c.id}
                            className="group px-2 py-1.5 rounded-md border border-transparent"
                            style={{ backgroundColor: deptColor, borderColor: deptColor }}
                          >
                            <div className="flex items-start justify-between gap-1">
                              <span className="text-xs font-medium text-white leading-tight">{c.name}</span>
                              {/* TODO(ui): on a child plan, show the lock on a Confirmed course here too. */}
                              <button
                                onClick={() => removeCourse(grade, c.id)}
                                className="text-white/40 hover:text-white transition-colors shrink-0"
                                title="Remove"
                              >
                                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                                  <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                                </svg>
                              </button>
                            </div>
                            <div className="mt-1">
                              <LevelBadge level={c.level} deptColor={deptColor} inverted />
                            </div>
                            {blocked?.key === `${grade}:${c.id}` && (
                              <ConfirmedNote className="mt-1 px-1 rounded bg-white" graded={blocked.graded} />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[10px] text-text-muted/40 py-1">No electives</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Requirement Badge ──────────────────────────────────────────────────────

function RequirementBadge({
  label,
  earned,
  required,
  met,
}: {
  label: string;
  earned: number;
  required: number;
  met: boolean;
}) {
  return (
    <div
      className={`text-[11px] px-2.5 py-1 rounded-full font-medium ${
        met
          ? 'bg-emerald-100 text-emerald-700'
          : 'bg-amber-100 text-amber-800'
      }`}
    >
      {label}: {earned}/{required} cr
      {met && (
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" className="inline ml-1 -mt-0.5">
          <path d="M2 5l2.5 2.5L8 3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );
}
