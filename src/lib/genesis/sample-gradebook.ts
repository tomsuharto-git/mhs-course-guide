import type { PageText } from './schedule';

// Test helper: Gradebook > Grade Summary for a made-up student, placed like the printed page,
// menu and all. Not used by the site.

const X = { MP1: 69, MP2: 181, MP3: 293, MP4: 405 };
type Period = keyof typeof X;
const MEETS: Record<string, Period[]> = {
  FY: ['MP1', 'MP2', 'MP3', 'MP4'], S1: ['MP1', 'MP2'], S2: ['MP3', 'MP4'], Q1: ['MP1'], Q2: ['MP2'], Q3: ['MP3'], Q4: ['MP4'],
};

export function gradebookPages(rows: [term: string, name: string | [string, string], grades: Partial<Record<Period, string>>][], perPage = 5): PageText[] {
  const out: PageText[] = [
    { page: 1, x: 166, y: 219, text: 'Example, Sam' },
    { page: 1, x: 238, y: 252, text: 'Print Assignments this Week' },
    // The menu and the tab bar print over the first page.
    ...['Summary', 'Attendance', 'Grading', 'Gradebook', 'Documents'].map((text, i) => ({ page: 1, x: 78, y: 175 + i * 100, text })),
    { page: 1, x: 34, y: 652, text: 'Grade Summary' },
  ];
  rows.forEach(([term, name, grades], i) => {
    const page = 1 + Math.floor(i / perPage);
    const y = 280 + (i % perPage) * 100;
    const at = (x: number, dy: number, text: string) => out.push({ page, x, y: y + dy, text });
    const [first, second] = Array.isArray(name) ? name : [name, null];
    at(30, 0, term); at(52, 0, '|'); at(61, 0, first); at(473, 0.5, 'Teacher, Pat');
    if (second) at(61, 13, second);
    for (const p of MEETS[term]) {
      at(X[p], 24, p); at(X[p] - 14, 37, '9/03 to 11/13');
      if (grades[p]) at(X[p] - 13, 59, grades[p]); else at(X[p] + 9, 59, '---');
    }
    at(521, 30, 'FG'); at(513, 59, '12.00 (F)');
  });
  return out;
}
