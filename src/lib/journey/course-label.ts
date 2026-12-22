import { plannableCourses } from '@/data/courses';
import type { Course } from '@/data/types';

const LEVELS: Record<Course['level'], string> = {
  academic: 'Academic', honors: 'Honors', ap: 'AP', 'high-honors': 'High Honors', resource: 'Resource',
};

const seen = new Map<string, number>();
for (const c of plannableCourses) seen.set(c.name, (seen.get(c.name) ?? 0) + 1);

/** The course's name for a plain list, with its level when two courses share the name. */
export function courseLabel(course: Course): string {
  return (seen.get(course.name) ?? 0) > 1 ? `${course.name} (${LEVELS[course.level]})` : course.name;
}
