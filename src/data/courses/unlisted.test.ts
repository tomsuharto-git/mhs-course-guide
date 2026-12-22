import { describe, expect, it } from 'vitest';
import { allCourses, getCourseById, isCatalogCourse } from '@/data/courses';
import { graduationRequirements } from '@/data/graduation-requirements';
import { calculateProgress } from '@/lib/journey/credit-calculator';
import { restoreWizard } from '@/lib/journey/restore-wizard';
import { decodeShareHash, encodeShareHash } from '@/lib/journey/share-link';
import { pathwayChanges } from '@/lib/journey/wizard-edits';
import { englishPathways } from '@/data/wizard/pathways';
import type { CoursePlan } from '@/lib/journey/plan-state';

const pathway = englishPathways[0];
const base: CoursePlan = Object.fromEntries([9, 10, 11, 12].map((g) => [g, pathway.courses[g] ? [pathway.courses[g]] : []]));
const plan: CoursePlan = { ...base, 9: [...base[9], 'freshman-writing'] };

describe('Freshman Writing', () => {
  it('can be planned, but is not in the catalog', () => {
    expect(getCourseById('freshman-writing')).toMatchObject({ credits: 2.5, grades: [9], duration: 'semester' });
    expect(isCatalogCourse('freshman-writing')).toBe(false);
    expect(allCourses.some((c) => c.id === 'freshman-writing')).toBe(false);
  });
  it('does not count toward the English requirement', () => {
    const ela = (p: CoursePlan) =>
      calculateProgress(p, [...allCourses, getCourseById('freshman-writing')!], graduationRequirements).find(
        (r) => r.area === 'English Language Arts',
      )!.earned;
    expect(ela(plan)).toBe(ela(base));
  });
  it('stays when an English pathway is picked, and does not hide which one was picked', () => {
    expect(pathwayChanges(plan, 'english', pathway.courses).removes.map((r) => r.courseId)).not.toContain('freshman-writing');
    expect(restoreWizard(plan).selections.english).toBe(restoreWizard(base).selections.english);
    expect(restoreWizard(plan).selections.english).toBeTruthy();
  });
  it('survives a share link', () => {
    expect(decodeShareHash(encodeShareHash(plan))!.plan).toEqual(plan);
  });
});
