"use client";

import { useState } from 'react';
import { getCourseById, isCatalogCourse } from '@/data/courses';
import { entryRuleOf } from '@/lib/journey/entry-rules';
import type { CoursePlan } from '@/lib/journey/plan-state';

const GRADES = [9, 10, 11, 12] as const;

/** The course an "Add to plan" link on a course page asked for (/planner?add=<id>), if it's real. */
export function readAddParam(): string | null {
  if (typeof window === 'undefined') return null;
  const id = new URLSearchParams(window.location.search).get('add');
  return id && isCatalogCourse(id) ? id : null;
}

/** Asks which year the course goes in. Adds nothing until a year is picked. */
export function AddFromCatalog({
  courseId,
  plan,
  onAdd,
  onClose,
}: {
  courseId: string;
  plan: CoursePlan;
  onAdd: (grade: number) => void;
  onClose: () => void;
}) {
  const [addedTo, setAddedTo] = useState<number | null>(null);
  const course = getCourseById(courseId);
  if (!course) return null;
  const inGrade = GRADES.find((g) => (plan[g] ?? []).includes(courseId));
  const rule = entryRuleOf(course);

  return (
    <section
      aria-label="Add a course"
      className="mb-5 rounded-lg border border-mountie-blue/30 bg-mountie-blue/5 p-4 print:hidden"
    >
      {inGrade !== undefined ? (
        <p role="status" className="text-[15px] text-text">
          <span className="font-semibold">{course.name}</span>{' '}
          {addedTo === inGrade ? 'was added to' : 'is already in'} grade {inGrade}.
        </p>
      ) : (
        <>
          <p className="text-[15px] text-text">
            Add <span className="font-semibold">{course.name}</span> to which year?
          </p>
          {rule && <p className="mt-1 text-[13px] text-text-muted">{rule}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {course.grades.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setAddedTo(g);
                  onAdd(g);
                }}
                className="px-4 py-2 rounded-lg bg-mountie-blue text-white text-[15px] font-medium hover:bg-mountie-dark transition-colors"
              >
                Grade {g}
              </button>
            ))}
          </div>
        </>
      )}
      <button type="button" onClick={onClose} className="mt-3 text-[15px] font-medium text-mountie-blue hover:underline">
        {inGrade !== undefined ? 'Close' : 'Cancel'}
      </button>
    </section>
  );
}
