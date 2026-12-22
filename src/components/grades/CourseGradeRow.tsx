"use client";

import { useEffect, useState } from 'react';
import { LEVEL_LABELS } from "@/components/shared/Level";
import type { CourseLevel, Department } from '@/data/types';
import type { Term } from '@/lib/accounts/enrollments';
import type { GradingFields } from '@/lib/accounts/grades';
import {
  finalGrade,
  parseGrade,
  periodsForTerm,
  PERIODS,
  type GradeMap,
  type GradeValue,
  type Period,
} from '@/lib/grades/grade-math';

// One course's row on the Grades page. Pure props: the page owns the data and the saves.

export const GRADE_ERROR = 'Enter 0 to 100, or A, B, C, D or F.';

export interface GradeRowCourse {
  /** The enrollment id. */
  id: string;
  name: string;
  credits: number;
  level: CourseLevel;
  levelOverride: CourseLevel | null;
  term: Term;
  department: Department;
}

const TERM_LABEL: Record<Term, string> = {
  'full-year': 'Full year',
  s1: 'Semester 1',
  s2: 'Semester 2',
  quarter: 'Quarter',
};

/** A grid that lines the period boxes up across rows: course, level, MP1–MP4, final, switch. */
export const GRADE_GRID =
  'grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(9rem,1.6fr)_6rem_repeat(4,4.25rem)_5.5rem_7.5rem] gap-x-3 gap-y-2 items-center';

export function CourseGradeRow({
  course,
  grades,
  grading,
  lastChanged,
  changedBy,
  inProgress,
  disabled,
  setGrade,
  setGrading,
}: {
  course: GradeRowCourse;
  grades: GradeMap;
  grading: GradingFields;
  /** ISO time of the newest grade change for this course, if any. */
  lastChanged: string | null;
  /** "by you", "by Jane" and so on (changedByLabel), or null to show only the time. */
  changedBy: string | null;
  /** In progress years offer "Mark finished"; Completed years count as finished anyway. */
  inProgress: boolean;
  disabled: boolean;
  setGrade(enrollmentId: string, period: Period, value: GradeValue | null): void;
  setGrading(enrollmentId: string, patch: Partial<GradingFields>): void;
}) {
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const [moreOpen, setMoreOpen] = useState(false);
  const markInvalid = (field: string, bad: boolean) =>
    setInvalid((prev) => (prev[field] === bad ? prev : { ...prev, [field]: bad }));

  const periods = periodsForTerm(course.term, grading.quarterPeriod);
  const final = finalGrade({
    grades,
    term: course.term,
    quarterPeriod: grading.quarterPeriod,
    finalOverride: grading.finalOverride,
  });
  const level = course.levelOverride ?? course.level;
  // Only boxes on screen count: a quarter course's old period box is gone with its text.
  // The Genesis box stays mounted (More is hidden, not removed), so its error stays with its text.
  const hasError = [...periods, 'final'].some((f) => invalid[f]);
  const moreId = `more-${course.id}`;

  return (
    <li className="py-3 border-t border-border first:border-t-0">
      <div className={GRADE_GRID}>
        <div className="min-w-0">
          <p className="text-[15px] font-medium text-text truncate">{course.name}</p>
          <p className="text-[13px] text-text-muted">
            {TERM_LABEL[course.term]} · {course.credits} cr
          </p>
        </div>
        <div className="justify-self-end sm:justify-self-start">
          <span className="text-[13px] text-text-muted">{LEVEL_LABELS[level]}</span>
        </div>

        {course.term === 'quarter' ? (
          // A quarter course: which marking period it ran in, then one box for it. The
          // picker stays so a wrong pick can be corrected; a grade left in the old period
          // is then hidden and not counted (periodsForTerm).
          <div className="col-span-2 sm:col-span-4 flex items-center gap-2 text-[13px] text-text-muted">
            <label htmlFor={`qp-${course.id}`}>Quarter:</label>
            <select
              id={`qp-${course.id}`}
              aria-label={`Marking period for ${course.name}`}
              value={grading.quarterPeriod ?? ''}
              disabled={disabled}
              onChange={(e) => {
                const p = e.target.value as Period;
                if ((PERIODS as readonly string[]).includes(p) && p !== grading.quarterPeriod) {
                  setGrading(course.id, { quarterPeriod: p });
                }
              }}
              className="px-2 py-1 rounded-md border border-border bg-white text-[15px] text-text"
            >
              {!grading.quarterPeriod && <option value="">Pick one</option>}
              {PERIODS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            {grading.quarterPeriod && (
              <GradeBox
                key={grading.quarterPeriod}
                label={`${grading.quarterPeriod} grade for ${course.name}`}
                placeholder={grading.quarterPeriod}
                value={grades[grading.quarterPeriod] ?? null}
                disabled={disabled}
                onCommit={(v) => setGrade(course.id, grading.quarterPeriod!, v)}
                onInvalid={(bad) => markInvalid(grading.quarterPeriod!, bad)}
              />
            )}
          </div>
        ) : (
          <div className="col-span-2 sm:col-span-4 grid grid-cols-4 gap-x-3">
            {PERIODS.map((p) =>
              periods.includes(p) ? (
                <GradeBox
                  key={p}
                  label={`${p} grade for ${course.name}`}
                  placeholder={p}
                  value={grades[p] ?? null}
                  disabled={disabled}
                  onCommit={(v) => setGrade(course.id, p, v)}
                  onInvalid={(bad) => markInvalid(p, bad)}
                />
              ) : (
                <span key={p} aria-hidden className="hidden sm:block" />
              ),
            )}
          </div>
        )}

        <div className="text-[15px]">
          <span className="font-semibold text-text">{final ? `${final.percent ?? ''} ${final.letter}`.trim() : '—'}</span>
          {final?.fromGenesis && <span className="block text-[13px] text-text-muted">from Genesis</span>}
        </div>
        <label className="flex items-center gap-2 text-[13px] text-text-muted justify-self-end sm:justify-self-start">
          <input
            type="checkbox"
            checked={grading.countsInGpa}
            aria-label={`Counts toward GPA: ${course.name}`}
            disabled={disabled}
            onChange={(e) => setGrading(course.id, { countsInGpa: e.target.checked })}
            className="accent-mountie-blue"
          />
          Counts toward GPA
        </label>
      </div>

      {hasError && (
        <p role="alert" className="mt-1 text-[13px] text-red-700">{GRADE_ERROR}</p>
      )}

      <button
        type="button"
        aria-expanded={moreOpen}
        aria-controls={moreId}
        onClick={() => setMoreOpen((o) => !o)}
        className="mt-1 text-[13px] font-medium text-mountie-blue hover:underline"
      >
        {moreOpen ? '▾' : '▸'} More
      </button>
      {/* Hidden, not unmounted: closing More keeps a bad value's text with its error. */}
      <div id={moreId} hidden={!moreOpen} className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-text-muted">
        <label className="flex items-center gap-2">
          <span>Type the final grade from Genesis</span>
          <GradeBox
            label={`Final grade from Genesis for ${course.name}`}
            placeholder="—"
            value={grading.finalOverride}
            disabled={disabled}
            onCommit={(v) => setGrading(course.id, { finalOverride: v })}
            onInvalid={(bad) => markInvalid('final', bad)}
          />
        </label>
        {inProgress && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={grading.finished}
              aria-label={`Mark finished: ${course.name}`}
              disabled={disabled}
              onChange={(e) => setGrading(course.id, { finished: e.target.checked })}
              className="accent-mountie-blue"
            />
            Mark finished
          </label>
        )}
        {/* TODO(ui): "Last changed" counts grade rows only, not changes to the switches or the Genesis final. */}
        {lastChanged && (
          <span>Last changed {relativeTime(lastChanged, new Date())}{changedBy ? ` ${changedBy}` : ''}</span>
        )}
      </div>
    </li>
  );
}

/** A box for a percentage or a letter: commits on blur or Enter through parseGrade; bad text stays and saves nothing. */
function GradeBox({
  label,
  placeholder,
  value,
  disabled,
  onCommit,
  onInvalid,
}: {
  label: string;
  placeholder: string;
  value: GradeValue | null;
  disabled: boolean;
  onCommit(v: GradeValue | null): void;
  onInvalid(bad: boolean): void;
}) {
  const shown = value === null ? '' : String(value);
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  // The stored value changed (a save landed, a reload, another device): show it. Adjusting
  // state during render rather than remounting keeps the caret in the box.
  const [prevShown, setPrevShown] = useState(shown);
  if (shown !== prevShown) {
    setPrevShown(shown);
    setText(shown);
    setBad(false);
  }
  useEffect(() => onInvalid(bad), [bad, onInvalid]);
  // TODO(ui): text typed but not yet committed (no blur or Enter) isn't counted as unsaved,
  // so the leave-page prompt doesn't cover it.

  const commit = () => {
    const parsed = parseGrade(text);
    if (!parsed.ok) {
      setBad(true);
      return;
    }
    setBad(false);
    if (parsed.value !== value) onCommit(parsed.value);
  };

  return (
    <input
      type="text"
      // Not "decimal": that phone keypad has no letters.
      autoCapitalize="characters"
      autoComplete="off"
      aria-label={label}
      aria-invalid={bad || undefined}
      placeholder={placeholder}
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        }
      }}
      className={`w-[4.25rem] px-2 py-1 rounded-md border text-[15px] text-text bg-white tabular-nums disabled:opacity-60 ${
        bad ? 'border-red-500' : 'border-border'
      }`}
    />
  );
}

const RTF = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "just now", "5 minutes ago", "yesterday", "3 weeks ago". */
export function relativeTime(iso: string, now: Date): string {
  const seconds = (new Date(iso).getTime() - now.getTime()) / 1000;
  if (!Number.isFinite(seconds)) return '';
  if (Math.abs(seconds) < 60) return 'just now';
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['minute', 60],
    ['hour', 60],
    ['day', 24],
    ['week', 7],
    ['month', 30 / 7],
    ['year', 12],
  ];
  let amount = seconds / 60;
  for (let i = 0; i < units.length; i++) {
    const [unit] = units[i];
    const next = units[i + 1];
    if (!next || Math.abs(amount) < next[1]) return RTF.format(Math.round(amount), unit);
    amount /= next[1];
  }
  return '';
}
