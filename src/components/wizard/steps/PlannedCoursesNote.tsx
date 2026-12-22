import { getCourseById } from '@/data/courses';
import type { CoursePlan } from '@/lib/journey/plan-state';
import { departmentCourses } from '@/lib/journey/restore-wizard';

/**
 * Shown when the plan already has this department's courses but they match no pathway (they
 * were changed by hand): what's there, and that picking a pathway replaces it.
 */
export function PlannedCoursesNote({ plan, department }: { plan: CoursePlan; department: string }) {
  const planned = departmentCourses(plan, department);
  if (planned.length === 0) return null;
  return (
    <div className="mb-4 px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
      <p className="font-semibold">Already in your plan</p>
      <ul>
        {planned.map(({ grade, courseId }) => (
          <li key={`${grade}:${courseId}`}>
            Grade {grade}: {getCourseById(courseId)?.name}
          </li>
        ))}
      </ul>
      <p className="mt-1">Press Next to keep these. Picking an option below replaces them.</p>
    </div>
  );
}
