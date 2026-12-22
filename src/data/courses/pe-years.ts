import { Course } from '../types';

/**
 * A year of gym, as one plan entry. Planner only: it isn't in the catalog or the course count.
 *
 * The Program of Studies lists PE as 1.25-credit quarter activities (Archery, Yoga…). Health or
 * Driver's Ed takes one quarter a year and PE the other three, so a year of PE is 3.75 credits.
 * A plan needs the credits, not which activities.
 */
export const peYearCourses: Course[] = [9, 10, 11, 12].map((grade) => ({
  id: `pe-year-${grade}`,
  code: `HPE-PE${grade}`,
  name: `Physical Education - Grade ${grade}`,
  department: 'health-pe',
  level: 'academic',
  grades: [grade],
  credits: 3.75,
  duration: 'full-year',
  description: 'Three quarters of physical education activities.',
  prerequisites: [],
  tags: ['pe', 'required'],
  fulfills: ['Health & PE'],
}));
