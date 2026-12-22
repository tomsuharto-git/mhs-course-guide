// How full a year is. The Program of Studies sets the minimums (35 credits in grades 9 to 11,
// 30 in grade 12) and a nine-period schedule. The school told families that students take 35 to
// 40 credits a year. Nine 5-credit periods is 45, so nothing past that fits.

export const TYPICAL_MAX = 40;
export const SCHEDULE_MAX = 45;

export const minCredits = (grade: number): number => (grade <= 11 ? 35 : 30);

export type CreditLoad = 'low' | 'ok' | 'heavy' | 'overloaded';

export function creditLoad(grade: number, credits: number): CreditLoad {
  if (credits > SCHEDULE_MAX) return 'overloaded';
  if (credits > TYPICAL_MAX) return 'heavy';
  return credits < minCredits(grade) ? 'low' : 'ok';
}
