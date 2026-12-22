# Plan 7: Already taken, and Still possible

**Goal:** planning starts from what the student has taken; one line shows what each choice still allows.
**Spec:** `thoughts/shared/design/2026-12-22_already-taken-and-still-possible.md`
**Method:** native, in one session; one fresh reviewer on the whole diff before the push.

## Global constraints
- No Supabase import from anything signed-out pages load. Flag-off build: `grep -rl GoTrueClient .next/static/chunks` finds nothing.
- Opening the planner or a share link writes nothing. Only a tap does.
- No grade set and no child: every step behaves exactly as today.
- Courses and rules come only from the Program of Studies.

## Tasks
1. **Data.** Fix physics prerequisites. `src/data/courses/prerequisite-rules.ts`: `NEEDS_ALL: Record<id, string[][]>` (each group is "any of"), `NOT_AFTER: Record<id, string[]>`.
2. **`lib/journey/still-possible.ts`.** `canTake(course, taken)`, `stillPossible(plan, department, throughGrade)` returning `{open, closed} | null`, `choiceEffect(plan, change)` returning `{opens, closes}`. Tests: hand-checked results for each starting math course, science, Spanish.
3. **`lib/journey/device-grade.ts`.** `mhs-class-of` holds a class year or `skipped`. `useDeviceGrade()`. A graduated year asks again.
4. **Protection.** `pathwayChanges(..., open)` never adds to a finished year. `PlannerCore` keeps the current year for grades 10 to 12, except what a pathway filled in this visit.
5. **`steps/AlreadyTaken.tsx`, `steps/GradeQuestion.tsx`.** `CoursePicker` gets `showAll(grade)`.
6. **`steps/FromTaken.tsx`.** Pathways that fit, "pick each year", "Show all". `PathwayCard` shows settled years as fixed.
7. **`steps/StillPossible.tsx`** on Math, Science and World Languages.
8. **Review.** Year states signed out, "Set grade", "Edit what you took".
9. Browser check (phone and desktop, signed out and as a child), CLAUDE.md, reviewer, push.

## Review focus
- Swapping pathways twice in one visit must still swap the current year if the pathway filled it.
- A course with grades or a Confirmed one must not change from the Already taken screen.
- A share link opened by a first-time visitor shows the shared plan, not the grade question.
- Blocked localStorage: the grade question still works for the visit.
- July 1 rollover: the stored class year moves the student up a grade.
