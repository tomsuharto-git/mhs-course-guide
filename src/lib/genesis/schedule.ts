import { schoolYearEnd } from '@/lib/school-year';

// Reads the student schedule PDF that Genesis gives parents. Pure: read-pdf.ts turns the file
// into text with positions. Only the course names, terms and print date leave this module; the
// student's name, locker, homeroom, rooms and teachers on the page are never returned.

/** One piece of text, placed as the page looks on screen (rotation applied, y going down). */
export interface PageText {
  page: number;
  x: number;
  y: number;
  text: string;
}

export interface ScheduleCourse {
  /** As printed: "GEOMETRY H". */
  name: string;
  /** FY, S1, S2, Q1 to Q4. */
  term: string;
}

export type ParsedSchedule =
  | { kind: 'schedule'; courses: ScheduleCourse[]; /** The June its school year ends. */ yearEnd: number | null }
  | { kind: 'report-card' }
  | { kind: 'interim' }
  | { kind: 'unreadable' };

const SAME_ROW = 4;
const NEXT_LINE = 16;
const HEADINGS = ['Per', 'Course', 'Sem', 'Days', 'Room', 'Teacher'];
const TERM = /^(FY|S[12]|Q[1-4])$/i;

interface Row {
  page: number;
  y: number;
  cells: PageText[];
}

function toRows(items: PageText[]): Row[] {
  const rows: Row[] = [];
  for (const item of [...items].sort((a, b) => a.page - b.page || a.y - b.y)) {
    const last = rows[rows.length - 1];
    if (last && last.page === item.page && item.y - last.y <= SAME_ROW) last.cells.push(item);
    else rows.push({ page: item.page, y: item.y, cells: [item] });
  }
  for (const row of rows) row.cells.sort((a, b) => a.x - b.x);
  return rows;
}

/** Where each column starts, when this row is the table's heading. */
function columnsOf(row: Row): { name: string; x: number }[] | null {
  const found = HEADINGS.flatMap((name) => {
    const cell = row.cells.find((c) => c.text.trim().toLowerCase() === name.toLowerCase());
    return cell ? [{ name, x: cell.x }] : [];
  });
  const names = found.map((c) => c.name);
  return names.includes('Per') && names.includes('Course') && names.includes('Sem') ? found : null;
}

function printedYearEnd(items: PageText[]): number | null {
  for (const { text } of items) {
    const m = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/.exec(text);
    if (m) return schoolYearEnd(new Date(Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]), 17)));
  }
  return null;
}

export function parseSchedule(all: PageText[]): ParsedSchedule {
  const items = all.filter((i) => i.text.trim() !== '');
  let columns: { name: string; x: number }[] | null = null;
  const courses: ScheduleCourse[] = [];
  let last: { page: number; y: number } | null = null;

  for (const row of toRows(items)) {
    const heading = columnsOf(row);
    if (heading) {
      columns = heading;
      last = null;
      continue;
    }
    if (!columns) continue;
    const cell = (name: string) =>
      row.cells
        .filter((c) => [...columns!].reverse().find((col) => col.x <= c.x + SAME_ROW)?.name === name)
        .map((c) => c.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    const name = cell('Course');
    const term = cell('Sem');
    if (name && TERM.test(term)) {
      courses.push({ name, term: term.toUpperCase() });
      last = { page: row.page, y: row.y };
    } else if (name && !term && !cell('Per') && last && last.page === row.page && row.y - last.y <= NEXT_LINE) {
      // A long name carried onto a second line.
      courses[courses.length - 1].name += ` ${name}`;
      last = { page: row.page, y: row.y };
    } else {
      last = null;
    }
  }

  if (courses.length > 0) return { kind: 'schedule', courses, yearEnd: printedYearEnd(items) };
  const text = items.map((i) => i.text).join(' ');
  if (/interim/i.test(text)) return { kind: 'interim' };
  if (/report\s*card/i.test(text)) return { kind: 'report-card' };
  return { kind: 'unreadable' };
}
