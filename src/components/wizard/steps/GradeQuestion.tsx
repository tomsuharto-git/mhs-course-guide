"use client";

import { classOfForGrade, GRADES, type Grade } from '@/lib/school-year';

/** Spec A1: asked once, skippable, changed later from Review. Stores the class year. */
export function GradeQuestion({
  current,
  onAnswer,
  onCancel,
}: {
  current: Grade | null;
  onAnswer: (grade: Grade | null) => void;
  /** Opened from Review: replaces Skip, and changes nothing. */
  onCancel?: () => void;
}) {
  const today = new Date();
  return (
    <section className="max-w-xl" aria-labelledby="grade-question">
      <h2 id="grade-question" className="text-2xl font-[family-name:var(--font-heading)] text-text tracking-wide">
        What grade are you in?
      </h2>
      <p className="text-sm text-text-muted mt-1 mb-5">
        This tells the planner which years are already behind you. It&apos;s saved only on this device.
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {GRADES.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={current === g}
            onClick={() => onAnswer(g)}
            className={`rounded-xl border-2 bg-white py-4 text-center transition-colors hover:border-mountie-blue ${
              current === g ? 'border-mountie-blue' : 'border-border'
            }`}
          >
            <span className="block text-2xl font-semibold text-text">{g}</span>
            <span className="block text-xs text-text-muted">Class of {classOfForGrade(g, today)}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
        <button type="button" onClick={() => onAnswer(null)} className="py-2 text-sm font-medium text-mountie-blue hover:underline">
          Not yet at MHS
        </button>
        <button type="button" onClick={onCancel ?? (() => onAnswer(null))} className="py-2 text-sm text-text-muted hover:text-text hover:underline">
          {onCancel ? 'Cancel' : 'Skip'}
        </button>
      </div>
    </section>
  );
}
