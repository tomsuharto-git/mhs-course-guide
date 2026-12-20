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
      // Validate shape
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed[9])) {
        return { 9: parsed[9] ?? [], 10: parsed[10] ?? [], 11: parsed[11] ?? [], 12: parsed[12] ?? [] };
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
