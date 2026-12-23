import { describe, expect, it } from 'vitest';
import { compareMarks, marksText } from './compare-marks';
import { parseGenesis, termOfMarks } from './report-card';
import type { PageText } from './schedule';

// A made-up student on the real card's layout: names left of a centered heading, two-line headings.
const at = (x: number, y: number, text: string, page = 1): PageText => ({ page, x, y, text });
function card(rows: PageText[], { period = 'MP4', year = '2026-27', title = 'REPORT CARD' } = {}): PageText[] {
  return [
    at(612, 47, title), at(628, 66, 'School Year:'), at(614, 77, 'Marking Period:'),
    at(36, 115, 'Student Name:'), at(334, 115, 'Student ID:'), at(464, 115, 'Grade:'), at(527, 115, 'Counselor:'),
    at(93, 115, 'Sam Example'), at(378, 115, '000000'), at(495, 115, '09'), at(572, 115, 'Counselor, Pat'),
    at(680, 78, period), at(680, 67, year),
    at(76, 139, 'Course Name'), at(194, 139, 'Teacher'), at(256, 139, 'MP1'), at(286, 139, 'MP2'),
    at(311, 134, 'Midterm'), at(315, 143, 'Exam'), at(347, 139, 'MP3'), at(378, 139, 'MP4'),
    at(408, 134, 'Final'), at(407, 143, 'Exam'), at(438, 134, 'Final'), at(437, 143, 'Grade'),
    at(466, 134, 'Credits'), at(466, 143, 'Earned'), at(499, 134, 'Class'), at(493, 143, 'Absences'), at(623, 139, 'Comments'),
    ...rows,
    at(93, 447, 'Grade Key'), at(36, 457, 'A'), at(49, 457, '90 – 100'), at(469, 457, 'MP1'),
  ];
}
const full = (y: number, name: string) => [
  at(35, y, name), at(171, y, 'Teacher'), at(259, y, 'A'), at(289, y, 'B'), at(318, y, 'F'), at(350, y, 'C'), at(381, y, 'P'),
  at(410, y, 'D'), at(441, y, 'B'), at(470, y, '5.0'), at(500, y, '0.0'), at(525, y, 'Good work'),
];

describe('parseGenesis on a report card', () => {
  it('reads names and grades, and not exams, credits, absences or P', () => {
    expect(parseGenesis(card(full(153, 'GEOMETRY  H')))).toEqual({
      kind: 'report-card', yearEnd: 2027, grade: 9,
      courses: [{ name: 'GEOMETRY H', grades: { MP1: 'A', MP2: 'B', MP3: 'C' }, final: 'B' }],
    });
  });

  it('takes the final only from an MP4 card', () => {
    const p = parseGenesis(card(full(153, 'GEOMETRY H'), { period: 'MP2' }));
    expect(p.kind === 'report-card' && p.courses[0].final).toBeNull();
  });

  it('returns nothing personal', () => {
    expect(JSON.stringify(parseGenesis(card(full(153, 'GEOMETRY H'))))).not.toMatch(/Sam|000000|Pat|Teacher|Good/);
  });

  it('joins a name on two lines, keeps a course with no grade yet, and ignores comment lines', () => {
    const p = parseGenesis(card([...full(153, 'AP ENGLISH LITERATURE'), at(35, 161, '& COMPOSITION'), at(525, 160, 'More'), at(35, 177, 'CHESS')]));
    expect(p.kind === 'report-card' && p.courses.map((c) => [c.name, Object.keys(c.grades).length])).toEqual([
      ['AP ENGLISH LITERATURE & COMPOSITION', 3], ['CHESS', 0],
    ]);
  });

  it('tells an interim report from a report card, and gives up on an empty one', () => {
    expect(parseGenesis(card(full(153, 'GEOMETRY H'), { title: 'INTERIM REPORT' })).kind).toBe('interim');
    expect(parseGenesis(card([])).kind).toBe('unreadable');
  });

  it('knows which half a course ran in', () => {
    expect([{ MP1: 'A' }, { MP3: 'A', MP4: 90 }, { MP2: 'A', MP3: 'A' }, {}].map((g) => termOfMarks(g as never))).toEqual(['S1', 'S2', 'FY', 'FY']);
  });
});

describe('compareMarks', () => {
  it('fills gaps, keeps grades that agree and sets aside ones that do not', () => {
    const r = compareMarks({ grades: { MP1: 'A', MP2: 'B', MP3: 'C' }, final: null }, { grades: { MP1: 97, MP2: 71 }, final: null });
    expect([marksText(r.missing), marksText(r.different), marksText(r.mine)]).toEqual(['MP3 C', 'MP2 B', 'MP2 71']);
  });

  it('keeps the printed final only when it is not what we would work out', () => {
    const final = (f: 'A' | 'B') => compareMarks({ grades: { MP1: 'A', MP2: 'A' }, final: f }, null).missing.final;
    expect([final('A'), final('B')]).toEqual([null, 'B']);
  });
});
