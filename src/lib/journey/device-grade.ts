"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { classOfForGrade, gradeForClassOf, type Grade } from '@/lib/school-year';
import { yearState, type YearState } from './year-state';

// Signed out, the student's grade is kept on this device as a class year (spec A1), so it
// moves up by itself each July 1. "skipped" covers Skip and "Not yet at MHS".

const KEY = 'mhs-class-of';

export function loadClassOf(today = new Date()): number | 'skipped' | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === 'skipped') return 'skipped';
    const year = Number(raw);
    // Anything but a current student (graduated since, or junk): ask again.
    return raw && Number.isInteger(year) && typeof gradeForClassOf(year, today) === 'number' ? year : null;
  } catch {
    return null;
  }
}

const noSubscription = () => () => {};

export interface DeviceGrade {
  /** Answered or skipped, so it isn't asked again. */
  answered: boolean;
  grade: Grade | null;
  /** Null: skipped, or not yet at MHS. */
  setGrade: (grade: Grade | null) => void;
}

export function useDeviceGrade(): DeviceGrade & { loaded: boolean; yearState?: (grade: number) => YearState } {
  // False while the static page hydrates, then true: storage is read only in the browser.
  const loaded = useSyncExternalStore(noSubscription, () => true, () => false);
  const stored = useMemo(() => (loaded ? loadClassOf() : null), [loaded]);
  const [answer, setAnswer] = useState<number | 'skipped' | null>(null);
  const saved = answer ?? stored;
  const setGrade = useCallback((grade: Grade | null) => {
    const value = grade === null ? 'skipped' : classOfForGrade(grade, new Date());
    setAnswer(value);
    try {
      localStorage.setItem(KEY, String(value));
    } catch {
      // Storage blocked: the answer still holds for this visit.
    }
  }, []);
  return useMemo(() => {
    const classOf = typeof saved === 'number' ? saved : null;
    const today = new Date();
    return {
      loaded,
      answered: saved !== null,
      grade: classOf === null ? null : (gradeForClassOf(classOf, today) as Grade),
      setGrade,
      yearState: classOf === null ? undefined : (g: number) => yearState(g, classOf, today),
    };
  }, [loaded, saved, setGrade]);
}
