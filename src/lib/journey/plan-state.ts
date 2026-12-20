import { encodeShareHash, isPlanEmpty } from './share-link';

export interface CoursePlan {
  [grade: number]: string[];
}

export const EMPTY_PLAN: CoursePlan = { 9: [], 10: [], 11: [], 12: [] };

const STORAGE_KEY = 'mhs-journey-plan';

/** Writes the plan to localStorage. Returns false if the browser refused (full, blocked, private mode). */
export function savePlan(plan: CoursePlan): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(plan));
    return true;
  } catch {
    return false;
  }
}

export function loadPlan(): CoursePlan {
  // localStorage only: opening a share link must never replace the saved plan
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Clean every grade in memory only: a grade that isn't an array becomes [],
      // non-string entries are dropped. Storage is not rewritten here.
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const grade = (v: unknown): string[] =>
          Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string') : [];
        return { 9: grade(parsed[9]), 10: grade(parsed[10]), 11: grade(parsed[11]), 12: grade(parsed[12]) };
      }
    }
  } catch {
    // Corrupted data — start fresh
  }

  return { ...EMPTY_PLAN, 9: [], 10: [], 11: [], 12: [] };
}

/** Whether this device has a non-empty saved plan right now (read fresh: another tab may have saved). */
export function hasSavedPlan(): boolean {
  return !isPlanEmpty(loadPlan());
}

export function getShareUrl(plan: CoursePlan): string {
  const base = typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';
  return base + encodeShareHash(plan);
}
