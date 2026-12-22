// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GradeMap } from '@/lib/grades/grade-math';

const { listChildren, loadChildPlan, loadChildGrades } = vi.hoisted(() => ({
  listChildren: vi.fn(),
  loadChildPlan: vi.fn(),
  loadChildGrades: vi.fn(),
}));
vi.mock('@/lib/accounts/children', () => ({ listChildren }));
vi.mock('@/lib/accounts/enrollments', async (orig) => ({
  ...(await orig<typeof import('@/lib/accounts/enrollments')>()),
  loadChildPlan,
}));
vi.mock('@/lib/accounts/grades', () => ({ loadChildGrades }));

import { buildExport, downloadMyData, DOWNLOAD_ERROR, exportFileName, type ExportChild } from './export';
import { GPA_NOTE } from '@/lib/grades/grade-math';
import type { ChildPlanState, EntryMeta } from './enrollments';
import type { ChildGrades } from './grades';

const today = new Date(2026, 11, 21, 12);

function meta(id: string, over: Partial<EntryMeta> = {}): EntryMeta {
  return {
    id, name: 'Art I H', credits: 5, level: 'honors', term: 'full-year', confirmed: false,
    levelOverride: null, courseId: 'art-1', department: 'visual-performing-arts', fulfills: [], ...over,
  };
}
function plan(entries: Array<[number, string, EntryMeta]>): ChildPlanState {
  const state: ChildPlanState = { plan: { 9: [], 10: [], 11: [], 12: [] }, meta: {} };
  for (const [grade, key, m] of entries) {
    state.plan[grade].push(key);
    state.meta[`${grade}:${key}`] = m;
  }
  return state;
}
function grades(g: Record<string, GradeMap> = {}, grading: ChildGrades['grading'] = new Map()): ChildGrades {
  return { grades: new Map(Object.entries(g)), grading, updatedAt: new Map(), updatedBy: new Map() };
}
function exportChild(over: Partial<ExportChild> = {}): ExportChild {
  return {
    name: 'Sam', classOf: 2029,
    plan: plan([[10, 'art-1', meta('e1')]]),
    grades: grades({ e1: { MP1: 97.1, MP2: 87.5 } }),
    ...over,
  };
}

describe('buildExport', () => {
  it('lists each child, year, course, credits, grades, final and GPA', () => {
    const text = buildExport([exportChild()], today);
    expect(text).toContain('Sam');
    expect(text).toContain('Class of 2029');
    expect(text).toContain('Grade 10');
    const line = text.split('\n').find((l) => l.includes('Art I H'))!;
    expect(line).toContain('Honors');
    expect(line).toContain('5 credits');
    expect(line).toContain('MP1 97.10');
    expect(line).toContain('MP2 87.50');
    expect(line).toContain('Final 93 A');
    expect(text).toMatch(/All graded courses: \d\.\d\d \(5 credits\)/);
  });

  it('includes custom courses, Confirmed marks and a final typed from Genesis', () => {
    const c = exportChild({
      plan: plan([
        [10, 'custom:abc', meta('e2', { name: 'Robotics Club', courseId: null, department: 'custom', confirmed: true })],
      ]),
      grades: grades({}, new Map([['e2', { countsInGpa: true, finalOverride: 88, finished: true, quarterPeriod: null }]])),
    });
    const line = buildExport([c], today).split('\n').find((l) => l.includes('Robotics Club'))!;
    expect(line).toContain('Custom course');
    expect(line).toContain('Confirmed');
    expect(line).toContain('Final 88 B');
    expect(line).toContain('from Genesis');
  });

  it('notes a course left out of the GPA', () => {
    const c = exportChild({
      grades: grades({ e1: { MP1: 90 } }, new Map([['e1', { countsInGpa: false, finalOverride: null, finished: false, quarterPeriod: null }]])),
    });
    expect(buildExport([c], today)).toContain('not counted in GPA');
  });

  it('a child with no courses says "No courses saved."', () => {
    const c = exportChild({ plan: plan([]), grades: grades() });
    const text = buildExport([c], today);
    expect(text).toContain('No courses saved.');
    expect(text).toContain('No grades yet');
  });

  it('starts with the unofficial disclaimer and carries GPA_NOTE', () => {
    const text = buildExport([exportChild()], today);
    expect(text.split('\n')[0]).toMatch(/unofficial/i);
    expect(text).toMatch(/not affiliated with Montclair High School/i);
    expect(text).toContain(GPA_NOTE);
    expect(text).toContain('2026-12-21');
    expect(text).not.toContain('\u2014');
  });

  it('with no children, says so', () => {
    expect(buildExport([], today)).toContain('No children saved.');
  });

  it('carries no ids', () => {
    expect(buildExport([exportChild()], today)).not.toContain('e1');
  });
});

describe('letter grades', () => {
  it('are written as letters, with no percentage', () => {
    const text = buildExport([exportChild({ grades: grades({ e1: { MP1: 'A', MP2: 'B' } }) })], today);
    expect(text).toContain('MP1 A; MP2 B; Final A');
  });
});

describe('exportFileName', () => {
  it('uses the local date', () => {
    expect(exportFileName(new Date(2026, 0, 5, 23, 30))).toBe('mhs-course-guide-2026-01-05.txt');
  });
});

describe('downloadMyData', () => {
  const create = vi.fn(() => 'blob:x');
  const revoke = vi.fn();
  let clicked: { download: string; href: string } | null;

  beforeEach(() => {
    vi.clearAllMocks();
    clicked = null;
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked = { download: this.download, href: this.href };
    });
    listChildren.mockResolvedValue([
      { id: 'c1', display_name: 'Sam', class_of: 2029 },
      { id: 'c2', display_name: 'Ana', class_of: 2031 },
    ]);
    loadChildPlan.mockResolvedValue(plan([]));
    loadChildGrades.mockResolvedValue(grades());
  });
  afterEach(() => vi.restoreAllMocks());

  it('saves one dated text file and revokes the URL later, not during the click', async () => {
    vi.useFakeTimers();
    try {
      await downloadMyData();
      expect(clicked?.download).toMatch(/^mhs-course-guide-\d{4}-\d{2}-\d{2}\.txt$/);
      expect(create).toHaveBeenCalledTimes(1);
      // Some browsers start the download after click() returns: revoking at once can cancel it.
      expect(revoke).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(revoke).toHaveBeenCalledWith('blob:x');
    } finally {
      vi.useRealTimers();
    }
  });

  it('one child failing to load fails the whole download', async () => {
    loadChildGrades.mockImplementation(async (id: string) => {
      if (id === 'c2') throw new Error('boom');
      return grades();
    });
    await expect(downloadMyData()).rejects.toThrow(DOWNLOAD_ERROR);
    expect(create).not.toHaveBeenCalled();
    expect(clicked).toBeNull();
  });

  it('DOWNLOAD_ERROR is the agreed copy', () => {
    expect(DOWNLOAD_ERROR).toBe("Couldn't download. Check your connection and try again.");
  });
});
