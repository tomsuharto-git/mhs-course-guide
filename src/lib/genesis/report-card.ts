import { parseGrade, PERIODS, type GradeMap, type GradeValue, type Period } from '@/lib/grades/grade-math';
import { parseGradebook, type ParsedGradebook } from './gradebook';
import { parseHistory, type ParsedHistory } from './history';
import { parseSchedule, type PageText, type ParsedSchedule, type ScheduleCourse } from './schedule';

// Reads the MHS report card PDF from Genesis. Only course names, grades, the school year and
// the student's grade level leave this module: never the name, student ID, counselor, teachers,
// absences or comments.

/** One course's grades as the card prints them. */
export interface Marks {
  grades: GradeMap;
  /** The Final Grade column, taken only from an MP4 card: before that it could still change. */
  final: GradeValue | null;
}

export interface CardCourse extends Marks {
  name: string;
}

export interface ParsedCard {
  kind: 'report-card';
  courses: CardCourse[];
  /** The June its school year ends. */
  yearEnd: number | null;
  /** The grade level printed on it. */
  grade: number | null;
}

export type ParsedFile = ParsedSchedule | ParsedCard | ParsedHistory | ParsedGradebook;

const SAME_LINE = 4;
// The heading is up to two lines tall ("Final" over "Grade").
const HEADING = 12;
const NEXT_LINE = 12;

const has = (item: PageText, text: string) => item.text.trim().toLowerCase() === text.toLowerCase();

/** Reads whichever Genesis file this is. */
export function parseGenesis(all: PageText[]): ParsedFile {
  const gradebook = parseGradebook(all);
  if (gradebook) return gradebook;
  const history = parseHistory(all);
  if (history) return history;
  if (/interim/i.test(all.map((i) => i.text).join(' '))) return { kind: 'interim' };
  return parseReportCard(all) ?? parseSchedule(all);
}

export function parseReportCard(all: PageText[]): ParsedCard | null {
  const items = all.filter((i) => i.text.trim() !== '');
  if (!items.some((i) => /report\s*card/i.test(i.text))) return null;

  // The value printed to the right of a label, on its line.
  const labelled = (label: string) => {
    const at = items.find((i) => has(i, label));
    if (!at) return null;
    const right = items.filter((i) => i.page === at.page && Math.abs(i.y - at.y) <= SAME_LINE && i.x > at.x);
    return right.sort((a, b) => a.x - b.x)[0]?.text.trim() ?? null;
  };
  const year = /^20(\d{2})\s*[-–]\s*(?:20)?(\d{2})$/.exec(labelled('School Year:') ?? '');
  const level = /^\d{1,2}$/.exec(labelled('Grade:') ?? '');
  const lastCard = labelled('Marking Period:')?.toUpperCase() === 'MP4';

  const courses: CardCourse[] = [];
  for (const page of new Set(items.map((i) => i.page))) {
    const here = items.filter((i) => i.page === page);
    const title = here.find((i) => has(i, 'Course Name'));
    if (!title) continue;
    const heading = here.filter((i) => Math.abs(i.y - title.y) <= HEADING && i.x >= title.x);
    const teacher = heading.find((i) => has(i, 'Teacher'));
    // Every column from MP1 on, so an exam or absence is never taken for a grade.
    const columns = heading
      .filter((i) => i !== title && i !== teacher && !has(i, 'Final') && !has(i, 'Midterm') && !has(i, 'Class'))
      .map((i) => ({ x: i.x, name: i.text.trim().toUpperCase() }));
    const end = Math.min(...here.filter((i) => has(i, 'Grade Key')).map((i) => i.y), Infinity);
    const body = here.filter((i) => i.y > title.y + HEADING && i.y < end - SAME_LINE);

    let last: { course: CardCourse; y: number } | null = null;
    // Headings are centered and the names aren't, so a name starts left of its heading.
    for (const cell of body.filter((i) => i.x < title.x).sort((a, b) => a.y - b.y)) {
      const name = cell.text.replace(/\s+/g, ' ').trim();
      if (last && cell.y - last.y <= NEXT_LINE) {
        last.course.name += ` ${name}`;
        last.y = cell.y;
        continue;
      }
      const course: CardCourse = { name, grades: {}, final: null };
      for (const mark of body) {
        if (Math.abs(mark.y - cell.y) > SAME_LINE || mark.x <= (teacher?.x ?? title.x)) continue;
        const column = columns.reduce<{ x: number; name: string } | null>(
          (best, c) => (!best || Math.abs(c.x - mark.x) < Math.abs(best.x - mark.x) ? c : best),
          null,
        );
        // P, I, NC and the rest aren't grades here.
        const parsed = parseGrade(mark.text);
        if (!column || !parsed.ok || parsed.value === null) continue;
        if ((PERIODS as readonly string[]).includes(column.name)) course.grades[column.name as Period] = parsed.value;
        else if (column.name === 'GRADE' && lastCard) course.final = parsed.value;
      }
      courses.push(course);
      last = { course, y: cell.y };
    }
  }
  if (courses.length === 0) return null;
  return {
    kind: 'report-card',
    courses,
    yearEnd: year ? 2000 + Number(year[2]) : null,
    grade: level ? Number(level[0]) : null,
  };
}

const HALVES: Record<string, Period[]> = { S1: ['MP1', 'MP2'], S2: ['MP3', 'MP4'] };

/**
 * When the course meets, as far as its grades show it. A semester course is told from a
 * full-year one by the catalog, so this only says which half: S1, S2, a quarter, or unknown (FY).
 */
export function termOfMarks(grades: GradeMap): ScheduleCourse['term'] {
  const got = PERIODS.filter((p) => grades[p] !== undefined);
  if (got.length === 0) return 'FY';
  return Object.keys(HALVES).find((s) => got.every((p) => HALVES[s].includes(p))) ?? 'FY';
}
