"use client";

import { useState, useEffect, useCallback, useRef } from 'react';
import { CoursePlan, EMPTY_PLAN, loadPlan, savePlan, getShareUrl } from './plan-state';

export function usePlan() {
  const [plan, setPlan] = useState<CoursePlan>(EMPTY_PLAN);
  const [loaded, setLoaded] = useState(false);
  // Set by edits only. Loading the stored plan never writes it back, so merely
  // opening the planner (or a share link) leaves localStorage untouched.
  const dirty = useRef(false);

  // Load from localStorage on mount
  useEffect(() => {
    const restored = loadPlan();
    setPlan(restored);
    setLoaded(true);
  }, []);

  // Persist edits
  useEffect(() => {
    if (dirty.current) {
      dirty.current = false;
      savePlan(plan);
    }
  }, [plan]);

  const edit = useCallback((update: (prev: CoursePlan) => CoursePlan) => {
    dirty.current = true;
    setPlan(update);
  }, []);

  const addCourse = useCallback((grade: number, courseId: string) => {
    edit((prev) => {
      if (prev[grade]?.includes(courseId)) return prev;
      return { ...prev, [grade]: [...(prev[grade] ?? []), courseId] };
    });
  }, [edit]);

  const removeCourse = useCallback((grade: number, courseId: string) => {
    edit((prev) => ({
      ...prev,
      [grade]: (prev[grade] ?? []).filter((id) => id !== courseId),
    }));
  }, [edit]);

  const clearGrade = useCallback((grade: number) => {
    edit((prev) => ({ ...prev, [grade]: [] }));
  }, [edit]);

  const clearAll = useCallback(() => {
    edit(() => ({ 9: [], 10: [], 11: [], 12: [] }));
  }, [edit]);

  // Atomic batch: remove courseIds from specified grades, then add new ones
  const batchUpdate = useCallback(
    (removes: { grade: number; courseId: string }[], adds: { grade: number; courseId: string }[]) => {
      edit((prev) => {
        const next = { ...prev };
        for (const { grade, courseId } of removes) {
          next[grade] = (next[grade] ?? []).filter((id) => id !== courseId);
        }
        for (const { grade, courseId } of adds) {
          if (!next[grade]?.includes(courseId)) {
            next[grade] = [...(next[grade] ?? []), courseId];
          }
        }
        return next;
      });
    },
    [edit]
  );

  /** Saves synchronously. Returns false (and changes nothing) if the browser refused the write. */
  const replacePlan = useCallback((next: CoursePlan): boolean => {
    if (!savePlan(next)) return false;
    setPlan(next);
    return true;
  }, []);

  const shareUrl = useCallback(() => {
    return getShareUrl(plan);
  }, [plan]);

  return { plan, loaded, addCourse, removeCourse, clearGrade, clearAll, batchUpdate, replacePlan, shareUrl };
}
