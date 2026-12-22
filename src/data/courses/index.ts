import { Course, Department } from '../types';
import { englishCourses } from './english';
import { mathCourses } from './math';
import { scienceCourses } from './science';
import { socialStudiesCourses } from './social-studies';
import { worldLanguageCourses } from './world-languages';
import { vpaCourses } from './visual-performing-arts';
import { careerTechnicalCourses } from './career-technical';
import { healthPeCourses } from './health-pe';
import { specialEducationCourses } from './special-education';
import { peYearCourses } from './pe-years';
import { unlistedCourses } from './unlisted';

export {
  englishCourses,
  mathCourses,
  scienceCourses,
  socialStudiesCourses,
  worldLanguageCourses,
  vpaCourses,
  careerTechnicalCourses,
  healthPeCourses,
  specialEducationCourses,
};

export const allCourses: Course[] = [
  ...englishCourses,
  ...mathCourses,
  ...scienceCourses,
  ...socialStudiesCourses,
  ...worldLanguageCourses,
  ...vpaCourses,
  ...careerTechnicalCourses,
  ...healthPeCourses,
  ...specialEducationCourses,
];

export const coursesByDepartment: Record<Department, Course[]> = {
  english: englishCourses,
  math: mathCourses,
  science: scienceCourses,
  'social-studies': socialStudiesCourses,
  'world-languages': worldLanguageCourses,
  'visual-performing-arts': vpaCourses,
  'health-pe': healthPeCourses,
  'career-technical': careerTechnicalCourses,
  'special-education': specialEducationCourses,
  custom: [], // custom courses live in an account, never in the catalog
};

/** Everything a plan can hold: the catalog plus the planner-only PE years and unlisted courses. */
export const plannableCourses: Course[] = [...allCourses, ...peYearCourses, ...unlistedCourses];

/** Any course a plan can hold, planner-only ones included. */
export function getCourseById(id: string): Course | undefined {
  return plannableCourses.find((c) => c.id === id);
}

/** Whether the course has a catalog page (/courses/[id]). */
export function isCatalogCourse(id: string): boolean {
  return allCourses.some((c) => c.id === id);
}
