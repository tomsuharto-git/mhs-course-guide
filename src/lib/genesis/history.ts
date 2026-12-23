import { parseGrade, type GradeValue } from '@/lib/grades/grade-math';
import type { PageText } from './schedule';

// Reads the Grade History page from Genesis, printed to a PDF. Each course is a small block:
//
//   Grade 09     Montclair High School          Attempted 5.00
//   2025-26      GEOMETRY H                 94  Earned    5.00
//
// The site's menu prints over the first pages, so everything is found by its place beside
// "Grade NN". Only high school years, course names, final grades and whether credit was earned
// leave this module.

export interface HistoryCourse {
  grade: number;
  /** As printed: "GEOMETRY H". */
  name: string;
  final: GradeValue | null;
  /** False when credits were attempted and none earned. */
  earned: boolean;
}

export interface ParsedHistory {
  kind: 'history';
  courses: HistoryCourse[];
}

const ROW = /^Grade\s+(\d{1,2})$/;
// Within a block, lines sit up to this far above and below "Grade NN".
const ABOVE = 20;
const BELOW = 34;

/** Null when this isn't a grade history. An empty list means it has no high school years. */
export function parseHistory(all: PageText[]): ParsedHistory | null {
  const items = all.filter((i) => i.text.trim() !== '').map((i) => ({ ...i, text: i.text.replace(/\s+/g, ' ').trim() }));
  const rows = items.flatMap((i) => {
    const grade = ROW.exec(i.text);
    const year = items.some(
      (o) => o.page === i.page && o.y > i.y && o.y - i.y <= ABOVE && Math.abs(o.x - i.x) <= ABOVE && /^20\d{2}-\d{2}$/.test(o.text),
    );
    return grade && year ? [{ ...i, grade: Number(grade[1]) }] : [];
  });
  if (rows.length === 0) return null;

  const courses: HistoryCourse[] = [];
  for (const row of rows) {
    if (row.grade < 9 || row.grade > 12) continue;
    const near = items.filter((i) => i.page === row.page && i.x > row.x && i.y >= row.y - ABOVE && i.y <= row.y + BELOW);
    const attempted = near.find((i) => i.text === 'Attempted');
    const earned = near.find((i) => i.text === 'Earned');
    if (!attempted) continue;
    // The school's name, then the course under it, starting a touch further right.
    const school = near.filter((i) => /\b(School|Academy|Sch|HS)\b/i.test(i.text) && i.x < attempted.x).sort((a, b) => a.y - b.y)[0];
    if (!school) continue;
    const name = near
      .filter((i) => i.y > school.y + 4 && i.x >= school.x - 2 && i.x <= school.x + 10)
      .sort((a, b) => a.y - b.y)
      .map((i) => i.text)
      .join(' ');
    if (!name) continue;
    const mark = near
      .filter((i) => i.x > school.x + 100 && i.x < attempted.x - 10)
      .map((i) => parseGrade(i.text))
      .find((g) => g.ok && g.value !== null);
    const credits = (label: PageText | undefined) => {
      const value = label && near.find((i) => i.y > label.y && i.y - label.y <= 16 && i.x >= label.x && /^\d+(\.\d+)?$/.test(i.text));
      return value ? Number(value.text) : 0;
    };
    courses.push({
      grade: row.grade,
      name,
      final: mark?.ok ? mark.value : null,
      earned: !(credits(attempted) > 0 && credits(earned) === 0),
    });
  }
  return { kind: 'history', courses };
}
