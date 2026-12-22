import { Course } from '../types';

/**
 * Courses MHS students take that the Program of Studies doesn't list. Planner only: they
 * aren't in the catalog or the course count. Add one only when it's on a real MHS schedule.
 */
export const unlistedCourses: Course[] = [
  {
    // On a 2026-27 9th grade schedule (one semester) and report card.
    // Assumed: 2.5 credits, as for every semester course in the Program of Studies; Academic,
    // since the schedule shows no H; and total credits only, since nothing says it counts as ELA.
    id: 'freshman-writing',
    code: 'UNLISTED-FW',
    name: 'Freshman Writing',
    department: 'english',
    level: 'academic',
    grades: [9],
    credits: 2.5,
    duration: 'semester',
    description: 'A one-semester 9th grade writing course. The Program of Studies does not list it.',
    prerequisites: [],
    tags: ['elective'],
    fulfills: [],
    notes: 'Not in the Program of Studies. Ask your counselor how its credits count.',
  },
];

export const isUnlisted = (id: string): boolean => unlistedCourses.some((c) => c.id === id);
