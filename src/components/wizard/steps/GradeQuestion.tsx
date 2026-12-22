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
      <h2 id="grade-question" className="text-4xl leading-none font-[family-name:var(--font-heading)]">
        What grade are you in?
      </h2>
      <p className="mt-3 mb-6 text-text-muted">
        This tells the planner which years are already behind you. It&apos;s saved only on this device.
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {GRADES.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={current === g}
            onClick={() => onAnswer(g)}
            className={`rounded-lg border bg-white py-4 text-center hover:border-mountie-blue ${
              current === g ? 'border-mountie-blue ring-1 ring-mountie-blue' : 'border-border'
            }`}
          >
            <span className="block font-[family-name:var(--font-heading)] text-4xl leading-none">{g}</span>
            <span className="block text-[13px] text-text-muted">Class of {classOfForGrade(g, today)}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
        <button type="button" onClick={() => onAnswer(null)} className="py-2 text-[15px] font-medium text-mountie-blue hover:underline">
          Not yet at MHS
        </button>
        <button type="button" onClick={onCancel ?? (() => onAnswer(null))} className="py-2 text-[15px] text-text-muted hover:text-text hover:underline">
          {onCancel ? 'Cancel' : 'Skip'}
        </button>
      </div>
    </section>
  );
}
