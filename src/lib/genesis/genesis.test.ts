import { describe, expect, it } from 'vitest';
import { plannableCourses } from '@/data/courses';
import { matchSchedule, nameKey, scheduleGrade, tidyName } from './match';
import { parseSchedule, type PageText } from './schedule';

// A made-up student. The layout (columns, spacing, header lines) follows the Genesis PDF.
const COLUMNS = { Per: 47, Course: 77, Sem: 307, Days: 347, Room: 397, Teacher: 444 };

function page(rows: [string, string, string][], { date = '12/22/2026', n = 1 } = {}): PageText[] {
  const items: PageText[] = [
    { page: n, x: 187, y: 36, text: 'Student Schedule for Sam Example' },
    { page: n, x: 283, y: 56, text: date },
    { page: n, x: 36, y: 80, text: 'Your locker number is Z000.' },
    { page: n, x: 36, y: 105, text: 'Homeroom: 100 Teacher, Pat' },
    ...Object.entries(COLUMNS).map(([text, x]) => ({ page: n, x, y: 130, text })),
  ];
  rows.forEach(([per, course, sem], i) => {
    const y = 144 + i * 14;
    const cell = (x: number, text: string) => text && items.push({ page: n, x, y: y + (i % 2 ? 0.4 : 0), text });
    cell(53, per);
    cell(77, course);
    cell(312, sem);
    if (sem) {
      cell(347, 'ABCD');
      cell(402, '100');
      cell(444, 'Teacher, Pat');
    }
  });
  return items;
}

const names = (items: PageText[]) => {
  const p = parseSchedule(items);
  return p.kind === 'schedule' ? p.courses.map((c) => `${c.name}|${c.term}`) : p.kind;
};

describe('parseSchedule', () => {
  it('reads course and term, whatever order the text comes in', () => {
    const items = page([['1', 'GEOMETRY H', 'FY'], ['2', 'HEALTH  9', 'Q2'], ['6', 'FILM MAKING', 'S2']]);
    expect(names([...items].reverse())).toEqual(['GEOMETRY H|FY', 'HEALTH 9|Q2', 'FILM MAKING|S2']);
  });

  it('returns nothing personal from the page', () => {
    const out = JSON.stringify(parseSchedule(page([['1', 'GEOMETRY H', 'FY']])));
    expect(out).not.toMatch(/Sam|Pat|Z000|100/);
  });

  it('joins a name split into pieces or carried onto a second line', () => {
    const items = page([['1', 'AP ENGLISH LITERATURE', 'FY'], ['', '& COMPOSITION', ''], ['2', 'BIOLOGY', 'FY']]);
    items.push({ page: 1, x: 140, y: 172, text: 'H' });
    expect(names(items)).toEqual(['AP ENGLISH LITERATURE & COMPOSITION|FY', 'BIOLOGY H|FY']);
  });

  it('reads a second page and ignores text below the table', () => {
    const items = [...page([['1', 'GEOMETRY H', 'FY']]), ...page([['2', 'BIOLOGY H', 'FY']], { n: 2 })];
    items.push({ page: 2, x: 77, y: 400, text: 'Questions? Call the office.' });
    expect(names(items)).toEqual(['GEOMETRY H|FY', 'BIOLOGY H|FY']);
  });

  it('takes the school year from the printed date', () => {
    const year = (date: string) => (parseSchedule(page([['1', 'BIOLOGY', 'FY']], { date })) as { yearEnd: number | null }).yearEnd;
    expect(year('12/22/2026')).toBe(2027);
    expect(year('6/30/2026')).toBe(2026);
    expect(year('no date')).toBeNull();
  });

  it('says what the wrong file is', () => {
    const line = (text: string) => [{ page: 1, x: 10, y: 10, text }];
    expect(parseSchedule(line('REPORT CARD')).kind).toBe('report-card');
    expect(parseSchedule(line('INTERIM REPORT CARD')).kind).toBe('interim');
    expect(parseSchedule(line('A recipe')).kind).toBe('unreadable');
    expect(parseSchedule([]).kind).toBe('unreadable');
    expect(parseSchedule(page([])).kind).toBe('unreadable');
  });
});

describe('matchSchedule', () => {
  const match = (...list: string[]) => matchSchedule(list.map((name) => ({ name, term: 'FY' })));

  it('gives every course its own key, apart from the regular and Resource pairs', () => {
    const groups = new Map<string, string[]>();
    for (const c of plannableCourses) groups.set(nameKey(c.name), [...(groups.get(nameKey(c.name)) ?? []), c.level]);
    const shared = [...groups.values()].filter((g) => g.length > 1);
    expect(shared).toHaveLength(12);
    for (const levels of shared) expect([...levels].sort()).toEqual(['academic', 'resource']);
  });

  it('knows H, spacing, punctuation and number styles', () => {
    const ids = match('GEOMETRY  H', 'US HISTORY I H', 'AP CALCULUS BC', 'SPANISH 2 H', 'FRESHMAN WRITING', 'FILM MAKING').map((l) =>
      l.kind === 'match' ? l.course.id : l.kind,
    );
    expect(ids).toEqual(['geom-h', 'us-hist-1-h', 'ap-calc-bc', 'spanish-2-h', 'freshman-writing', 'film-making']);
  });

  it('never guesses at a near match', () => {
    expect(match('GEOMETRY HON', 'POETRY WORKSHOP H')).toEqual([
      { kind: 'unknown', name: 'Geometry Hon', term: 'full-year', level: 'academic' },
      { kind: 'unknown', name: 'Poetry Workshop H', term: 'full-year', level: 'honors' },
    ]);
  });

  it('asks about a name that comes in two versions, regular first', () => {
    const [line] = match('SPANISH I');
    expect(line.kind === 'choice' && line.options.map((c) => c.id)).toEqual(['spanish-1', 'spanish-1-r']);
  });

  it('turns gym quarters and health into one line, and skips lunch and repeats', () => {
    const lines = match('PHYSICAL EDUCATION 9', 'HEALTH 9', 'PHYSICAL EDUCATION  9', 'YOGA', "DRIVER'S EDUCATION 10", 'LUNCH 9', 'BIOLOGY H', 'BIOLOGY H');
    expect(lines.map((l) => l.name)).toEqual(['Health and gym', 'Biology H']);
  });

  it('reads the grade the schedule names, unless it disagrees with itself', () => {
    const grade = (...list: string[]) => scheduleGrade(list.map((name) => ({ name, term: 'FY' })));
    expect(grade('PHYSICAL EDUCATION 9', 'LUNCH 9', 'ENGLISH 12')).toBe(9);
    expect(grade('PHYSICAL EDUCATION 9', 'LUNCH 10')).toBeNull();
    expect(grade('BIOLOGY')).toBeNull();
  });

  it('tidies capitals', () => {
    expect(tidyName('POETRY  WORKSHOP II H')).toBe('Poetry Workshop II H');
  });
});
