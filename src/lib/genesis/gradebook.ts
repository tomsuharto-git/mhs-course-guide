import { parseGrade, PERIODS, type GradeMap, type GradeValue, type Period } from '@/lib/grades/grade-math';
import type { PageText } from './schedule';

// Reads Gradebook > Grade Summary from Genesis, printed to a PDF. Each course is a box:
//
//   FY | GEOMETRY H                                      Example, Pat
//      MP1            MP2           MP3          MP4          FG
//   9/03 to 11/13  11/14 to 2/01  ...
//    97.70 (A)      94.10 (A)       ---          ---       96.00 (A)
//
// It has every course of the year, ones that haven't started included. The site's menu prints
// over the first page. Only course names, terms and marking-period grades leave this module:
// never the student's name or a teacher's. FG isn't read: it's a running average until June.

export interface GradebookCourse {
  /** As printed: "GEOMETRY H". */
  name: string;
  /** FY, S1, S2, Q1 to Q4. */
  term: string;
  grades: GradeMap;
  final: null;
}

export interface ParsedGradebook {
  kind: 'gradebook';
  courses: GradebookCourse[];
}

const TERM = /^(FY|S[12]|Q[1-4])$/i;
/** "97.70 (A)", "97.70" or "A". */
const MARK = /^(\d{1,3}(?:\.\d{1,2})?|[A-F])(?:\s*\([A-F]\))?$/;
const SAME_LINE = 4;
const SAME_COLUMN = 8;

/** Null when this isn't a grade summary. */
export function parseGradebook(all: PageText[]): ParsedGradebook | null {
  const items = all
    .filter((i) => i.text.trim() !== '')
    .map((i) => ({ ...i, text: i.text.replace(/\s+/g, ' ').trim() }))
    .sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);

  const heads = items.flatMap((term) => {
    if (!TERM.test(term.text)) return [];
    const line = items
      .filter((i) => i.page === term.page && Math.abs(i.y - term.y) <= SAME_LINE && i.x > term.x)
      .sort((a, b) => a.x - b.x);
    return line[0]?.text === '|' && line[1] ? [{ term, line: line.slice(1) }] : [];
  });
  if (heads.length === 0) return null;

  const after = (a: PageText, b: PageText) => a.page > b.page || (a.page === b.page && a.y > b.y + SAME_LINE);
  const courses: GradebookCourse[] = [];
  heads.forEach(({ term, line }, n) => {
    const next = heads[n + 1]?.term;
    const box = items.filter((i) => after(i, term) && (!next || after(next, i)));
    const columns = box.filter((i) => (PERIODS as readonly string[]).includes(i.text));
    const total = box.find((i) => i.text === 'FG');
    if (!total) return;
    // The teacher is last on the line. A long name carries on below, above the headings.
    const first = columns[0] ?? total;
    const wrapped = box.filter(
      (i) => i.page === term.page && i.page === first.page && i.y < Math.min(first.y, total.y) - SAME_LINE && Math.abs(i.x - line[0].x) <= SAME_COLUMN,
    );
    const name = [...(line.length > 1 ? line.slice(0, -1) : line), ...wrapped].map((i) => i.text).join(' ');
    const grades: GradeMap = {};
    for (const cell of box) {
      const mark = MARK.exec(cell.text);
      if (!mark || !after(cell, first)) continue;
      const column: PageText = [...columns, total].reduce((a, b) => (Math.abs(b.x - cell.x) < Math.abs(a.x - cell.x) ? b : a));
      const parsed = parseGrade(mark[1]);
      if (column !== total && parsed.ok && parsed.value !== null) grades[column.text as Period] = parsed.value as GradeValue;
    }
    courses.push({ name, term: term.text.toUpperCase(), grades, final: null });
  });
  return courses.length > 0 ? { kind: 'gradebook', courses } : null;
}
