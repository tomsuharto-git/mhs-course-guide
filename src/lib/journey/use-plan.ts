"use client";

import { useState, useEffect, useCallback, useRef } from 'react';
import { CoursePlan, EMPTY_PLAN, loadPlan, savePlan, getShareUrl } from './plan-state';
import { addToPlan, batchApply, clearAllOf, clearGradeOf, removeFromPlan, type PlanChange } from './plan-edits';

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
    edit((prev) => addToPlan(prev, grade, courseId));
  }, [edit]);

  const removeCourse = useCallback((grade: number, courseId: string) => {
    edit((prev) => removeFromPlan(prev, grade, courseId));
  }, [edit]);

  const clearGrade = useCallback((grade: number) => {
    edit((prev) => clearGradeOf(prev, grade));
  }, [edit]);

  const clearAll = useCallback(() => {
    edit((prev) => clearAllOf(prev));
  }, [edit]);

  // Atomic batch: remove courseIds from specified grades, then add new ones
  const batchUpdate = useCallback(
    (removes: PlanChange[], adds: PlanChange[]) => {
      edit((prev) => batchApply(prev, removes, adds));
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
