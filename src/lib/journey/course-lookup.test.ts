import { describe, it, expect } from 'vitest';
import type { Course } from '@/data/types';
import { graduationRequirements } from '@/data/graduation-requirements';
import {
  CATALOG_LOOKUP,
  CUSTOM_PREFIX,
  isCustomKey,
  withExtraCourses,
} from './course-lookup';
import { calculateProgress, creditsForGrade, totalCredits } from './credit-calculator';

const custom: Course = {
  id: `${CUSTOM_PREFIX}abc`,
  code: '',
  name: 'Robotics Club Seminar',
  department: 'custom',
  level: 'academic',
  grades: [9, 10, 11, 12],
  credits: 2.5,
  duration: 'semester',
  description: '',
  prerequisites: [],
  tags: [],
  fulfills: [],
};

describe('CourseLookup', () => {
  it('catalog lookup finds catalog courses only', () => {
    expect(CATALOG_LOOKUP.get('world-lit-h')?.id).toBe('world-lit-h');
    expect(CATALOG_LOOKUP.get(custom.id)).toBeUndefined();
  });

  it('withExtraCourses adds custom keys and keeps catalog ids', () => {
    const lookup = withExtraCourses([custom]);
    expect(lookup.get(custom.id)).toBe(custom);
    expect(lookup.get('world-lit-h')?.id).toBe('world-lit-h');
    expect(lookup.all.length).toBe(CATALOG_LOOKUP.all.length + 1);
  });

  it('extra wins on a key clash', () => {
    const clash = { ...custom, id: 'world-lit-h', name: 'Retired copy' };
    const lookup = withExtraCourses([clash]);
    expect(lookup.get('world-lit-h')?.name).toBe('Retired copy');
    expect(lookup.all.length).toBe(CATALOG_LOOKUP.all.length);
  });

  it('isCustomKey recognises the prefix', () => {
    expect(isCustomKey('custom:abc')).toBe(true);
    expect(isCustomKey('world-lit-h')).toBe(false);
  });

  it('counts a custom course in grade and total credits', () => {
    const lookup = withExtraCourses([custom]);
    const plan = { 9: [custom.id], 10: [], 11: [], 12: [] };
    expect(creditsForGrade(plan, 9, lookup)).toBe(2.5);
    expect(totalCredits(plan, lookup)).toBe(2.5);
    expect(creditsForGrade(plan, 9)).toBe(0);
  });

  it('custom credits count toward no specific requirement; stored fulfills do', () => {
    const lookup = withExtraCourses([custom]);
    // A retired course whose stored department the app no longer knows shows as 'custom'
    // but keeps its stored fulfills, which still count.
    const retired = { ...custom, id: 'retired-course', fulfills: ['ELA'] };
    const both = withExtraCourses([custom, retired]);
    const plan = { 9: [retired.id], 10: [], 11: [], 12: [] };
    const ela = calculateProgress(plan, both, graduationRequirements).find((p) => p.area === 'English Language Arts');
    expect(ela?.earned).toBe(2.5);
    expect(totalCredits(plan, both)).toBe(2.5);
    const plan2 = { 9: [custom.id], 10: [], 11: [], 12: [] };
    const progress = calculateProgress(plan2, lookup, graduationRequirements);
    expect(progress.every((p) => p.earned === 0)).toBe(true);
  });

  it('an unknown key contributes nothing and does not throw', () => {
    const plan = { 9: ['nope', 'custom:gone'], 10: [], 11: [], 12: [] };
    expect(() => calculateProgress(plan, CATALOG_LOOKUP, graduationRequirements)).not.toThrow();
    expect(creditsForGrade(plan, 9, CATALOG_LOOKUP)).toBe(0);
    expect(totalCredits(plan, CATALOG_LOOKUP)).toBe(0);
  });
});
