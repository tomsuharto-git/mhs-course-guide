import type { Period } from '@/lib/grades/grade-math';

// Marking periods as Genesis prints them on Gradebook > Grade Summary. Add each year's when
// it starts; without them the site just doesn't say which period is still open.
const ENDS: Record<number, Record<Period, string>> = {
  // 2026–27
  2027: { MP1: '2026-11-13', MP2: '2027-02-01', MP3: '2027-04-14', MP4: '2027-06-22' },
};

const NJ_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });

/** The marking period this day falls in and its last day, when we have the year's dates. */
export function openPeriod(yearEnd: number, today: Date): { period: Period; ends: string } | null {
  const day = NJ_DAY.format(today);
  const found = Object.entries(ENDS[yearEnd] ?? {}).find(([, ends]) => day <= ends);
  if (!found) return null;
  const [year, month, date] = found[1].split('-').map(Number);
  const ends = new Date(Date.UTC(year, month - 1, date)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });
  return { period: found[0] as Period, ends };
}
