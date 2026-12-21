# Plan 4: Grades per marking period and GPA — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** For each course in a signed-in child's In progress and Completed years, a parent (or the linked student) enters a percentage per marking period; the app shows the letter, the running final grade the way Genesis works it out, and a projected and a finished-course GPA, per year and cumulative, labelled as estimates.

**Architecture:** One new table, `grades` (one row per enrollment per marking period), guarded through its enrollment by the existing `private.can_access_child()`. A few grading columns are added to `enrollments` (counts toward GPA, final-grade override, finished, which marking period a quarter course runs in, and two empty Genesis matching fields for the future extension). These are written by plain column-granted updates, never by `save_enrollments`, so a planner save can't reset them. All grade maths lives in one pure module whose assumptions are named constants with tests. A new flag-gated page, `/grades`, works on the active child like the planner does, with its own sync hook that joins the existing "unsaved" registry. The planner learns which courses have grades and treats them like Confirmed: autofill never removes them, and removing one by hand asks first.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind 4, Supabase (`@supabase/ssr`, supabase-js), Vitest 4.

**Spec:** `thoughts/shared/design/2026-12-20_parent-accounts-design.md` (sections "Grades", "GPA", "Data model", "Students", "Assumptions to confirm later"). GPA table: `gpaTable` in `src/data/graduation-requirements.ts` (from the Program of Studies).

## Global Constraints

- Production keeps accounts off. `/grades` returns 404 unless `NEXT_PUBLIC_ACCOUNTS_ENABLED === "true"`, using the `src/app/account/page.tsx` pattern (`next/dynamic` behind the inline check). With the flag unset, `npm run build` passes and `grep -rl GoTrueClient .next/static/chunks` finds nothing. Every task's verification includes this.
- Access is enforced by row-level security through `private.can_access_child(enrollment.child_id)`. Students linked to a child can read and write that child's grades (design: "enter and edit grades"); nobody else outside the family can see one.
- No silent data loss. A grade not yet saved stays on screen and retries; the page shows the same statuses as the planner ("Saved", "Saving…", "Not saved — retrying", failed with a plain reason) using `src/components/wizard/SyncStatus.tsx`. Leaving the page or signing out with unsaved grades asks first (the existing `anyUnsaved()` prompts).
- A planner save (`save_enrollments`) must never change grading columns. Deleting an enrollment deletes its grades (cascade), so the planner must never delete a graded course without the parent's explicit confirmation.
- Grade entry: percentage 0–100, at most two decimals. Empty clears that marking period. Anything else shows "Enter a percentage from 0 to 100." and saves nothing.
- Marking periods by term: full year MP1–MP4; semester 1 MP1, MP2; semester 2 MP3, MP4; quarter: the one period the parent picks for it.
- Grades are entered only for In progress and Completed years (`yearState` in `src/lib/journey/year-state.ts`). Planning years don't appear on `/grades`.
- Assumptions, each in exactly one named constant or function with a comment saying it is an assumption: B/C/D cutoffs 80/70/60 (A at 90 is confirmed); final grade = average of whole-number MP grades, half up; GPA weighted by credits; Resource weighted as Academic; school year rolls over July 1 (already `src/lib/school-year.ts`).
- Quality points come from `gpaTable` in `src/data/graduation-requirements.ts`; don't copy the numbers.
- Copy, verbatim: every GPA display carries "Estimate. MHS calculates the official GPA at the end of 11th and 12th grade." Labels "Projected GPA" and "GPA of finished courses". A course whose final grade was typed in shows "from Genesis". Switch label "Counts toward GPA". Page title "Grades".
- Each grade row records `source` (`manual` now; `genesis` reserved for the extension) and when it last changed.
- Fonts and style per the site: Bebas Neue headings, DM Sans body, light only. Deferred work goes in code as `// TODO(category): …`.
- Never `supabase link` or `supabase db push` in this plan. Local stack only. The controller applies the migration to the cloud after the final review (Tom's standing go-ahead for this project's migrations), with the pgpass method in CLAUDE.md's notes.

## Review Focus

1. **A course's term changes after grades exist** (full year → semester 1, or a quarter course's period is changed): grades in periods the term no longer has stay stored but are ignored by every calculation and not shown as inputs; nothing crashes. (Task 2 test, Task 4 test.)
2. **A planner edit would drop a graded course** (pathway swap, department clear, Clear all, Start over, moving years): the course and its grades survive; only an explicit remove with confirmation deletes them. (Task 5 tests.)
3. **Typing fast or offline:** several periods edited quickly, or the connection drops; each grade saves once (upsert on its primary key), retries without duplicates, and the final value on screen matches the database after a reload. (Task 3 tests.)
4. **Floating-point rounding at .5:** 87.50 → 88, 92.5 → 93, 89.5 → 90 (an A), 84.49 → 84, and a GPA of 3.875 shows as 3.88. (Task 2 tests.)
5. **A child with no grades, a pre-MHS child, or a year with only pass/fail courses:** the page shows an empty state, and GPA shows "No grades yet" rather than 0.00 or NaN. (Task 2 and Task 4 tests.)

---

### Task 1: `grades` table, grading columns, access tests, backups

**Files:**
- Create: `supabase/migrations/20261222000001_grades.sql`
- Create: `src/lib/supabase/grades.rls.test.ts`
- Modify: `src/lib/supabase/database.types.ts` (regenerate)
- Modify: `scripts/backup-supabase.sh` (manifest line), `scripts/restore-supabase.sh` (refusal count and message), `src/lib/supabase/backup-scripts.test.ts`

**Interfaces:**
- Produces, on `public.enrollments`: `counts_in_gpa boolean not null default true`, `final_override numeric(5,2) null check (final_override between 0 and 100)`, `finished boolean not null default false`, `quarter_period text null check (quarter_period in ('MP1','MP2','MP3','MP4'))`, `genesis_name text null check (char_length(genesis_name) <= 120)`, `genesis_code text null check (char_length(genesis_code) <= 20)`. Column grant `update (counts_in_gpa, final_override, finished, quarter_period, genesis_name, genesis_code)` to `authenticated`. `save_enrollments` is not changed and must not touch these columns.
- Produces `public.grades`: `enrollment_id uuid not null references public.enrollments(id) on delete cascade`, `period text not null check (period in ('MP1','MP2','MP3','MP4'))`, `percent numeric(5,2) not null check (percent between 0 and 100)`, `source text not null default 'manual' check (source in ('manual','genesis'))`, `updated_by uuid not null default auth.uid()`, `updated_at timestamptz not null default now()`, primary key `(enrollment_id, period)`.
- Grants on `grades`: start from `revoke all` (as the enrollments migration does); `select, delete` to authenticated; `insert (enrollment_id, period, percent, source)`; `update (percent, source)`; all to service_role.
- RLS on `grades`: select/insert/update/delete all `using`/`with check` `exists (select 1 from public.enrollments e where e.id = grades.enrollment_id and private.can_access_child(e.child_id))`.
- Trigger `grades_before_write` (BEFORE INSERT OR UPDATE): sets `updated_by := coalesce(auth.uid(), new.updated_by)` and `updated_at := now()`; refuses a period the enrollment's term doesn't have (`P0001`, message `This course has no <period>`) and a quarter course with no `quarter_period` (`P0001`, `Pick which marking period this quarter course runs in`). If the caller can't see the enrollment, it returns `new` and lets RLS refuse, so outsiders learn nothing (same pattern as `enrollments_enforce_limit`).

- [ ] **Step 1: Write the failing access tests** in `grades.rls.test.ts`, reusing `test-helpers.ts` (`createTestUser`, `seedStudent`, `serviceClient`, `anonClient`, cleanup). Tests:
  - `parent writes, reads, updates and clears a grade` (upsert MP1 = 91.25, read back `91.25`, update to 88, delete).
  - `another family cannot select, insert, update or delete a grade` (select returns 0 rows; insert/update/delete affect 0 rows or error 42501).
  - `anon is refused on grades` (42501).
  - `linked student writes their own child's grades but not a sibling's`.
  - `semester 1 course refuses MP3` and `quarter course without quarter_period refuses any grade`, then accepts its picked period after `quarter_period = 'MP2'` is set.
  - `percent outside 0–100 is refused` (100.01 and -1).
  - `updated_by is always the caller` (an insert that names another user's id in `updated_by` is refused by the column grant).
  - `deleting the enrollment deletes its grades`.
  - `a planner save keeps grading fields` (set `counts_in_gpa=false`, `final_override=93`, `finished=true`, then `save_enrollments` upserts the same row with a new position; all three survive).
  - `another family cannot update grading columns` on an enrollment it can't see (0 rows).
- [ ] **Step 2: Run** `npm run test:db -- grades` with the local stack up. Expected: FAIL (`relation "public.grades" does not exist`).
- [ ] **Step 3: Write the migration** with the interfaces above. End it with a `do` block that checks RLS is enabled on `grades` and that `authenticated` has no update grant on `child_id`, `course_id` or `updated_by` of either table (raise if wrong), like the enrollments migration's closing check.
- [ ] **Step 4: Apply and regenerate.** `supabase db reset`, then `supabase gen types typescript --local > src/lib/supabase/database.types.ts`.
- [ ] **Step 5: Run** `npm run test:db`. Expected: all pass, including the existing 61.
- [ ] **Step 6: Backups.** Add `echo "rows.grades: $(q public.grades)"` after the enrollments line in `backup-supabase.sh`. Add `(select count(*) from public.grades)` to the restore refusal sum and `grades` to its message list. Extend `backup-scripts.test.ts`: seed one grade, expect `rows.grades: 1` in the manifest and `grades` in the refusal message.
- [ ] **Step 7: Run** `npm run test:db -- backup`. Expected: PASS.
- [ ] **Step 8: Commit** `supabase/migrations/20261222000001_grades.sql src/lib/supabase/grades.rls.test.ts src/lib/supabase/database.types.ts scripts/backup-supabase.sh scripts/restore-supabase.sh src/lib/supabase/backup-scripts.test.ts` — `feat(accounts): grades table, grading columns and access rules`.

### Task 2: Grade and GPA maths

**Files:**
- Create: `src/lib/grades/grade-math.ts`
- Test: `src/lib/grades/grade-math.test.ts`

**Interfaces:**
- Consumes: `Term` from `src/lib/accounts/enrollments.ts` (import the type only: this module must stay free of Supabase imports so signed-out code could use it), `gpaTable` from `src/data/graduation-requirements.ts`, `Level` from `src/data/types.ts`.
- Produces:
  - `type Period = 'MP1' | 'MP2' | 'MP3' | 'MP4'`, `const PERIODS: readonly Period[]`.
  - `type Letter = 'A' | 'B' | 'C' | 'D' | 'F'`.
  - `const LETTER_CUTOFFS: readonly { letter: Exclude<Letter, 'F'>; min: number }[]` = A 90, B 80, C 70, D 60 (comment: only A is confirmed).
  - `roundHalfUp(n: number, decimals?: number): number`.
  - `letterFor(percent: number): Letter`.
  - `periodsForTerm(term: Term, quarterPeriod: Period | null): Period[]` (quarter with null → `[]`).
  - `parsePercent(input: string): { ok: true; value: number | null } | { ok: false }` (trimmed; `''` → `null`; 0–100, at most two decimals; `'90.'`, `'abc'`, `'100.5'`, `'-1'`, `'90.123'` fail).
  - `type GradeMap = Partial<Record<Period, number>>`.
  - `finalGrade(args: { grades: GradeMap; term: Term; quarterPeriod: Period | null; finalOverride: number | null }): { percent: number; letter: Letter; fromGenesis: boolean } | null` — override wins (`fromGenesis: true`); else average of `roundHalfUp` of each grade in an allowed period, then `roundHalfUp`; no allowed grades → `null`.
  - `type GpaLevel = 'hh' | 'h' | 'a'`, `gpaLevel(level: Level, levelOverride: Level | null): GpaLevel` (ap/high-honors → hh, honors → h, academic/resource → a; comment: Resource as Academic is an assumption).
  - `qualityPoints(letter: Letter, level: GpaLevel): number` (reads `gpaTable`).
  - `interface GpaCourse { grade: number; credits: number; level: Level; levelOverride: Level | null; final: { letter: Letter } | null; countsInGpa: boolean; finished: boolean }`.
  - `gpaOf(courses: GpaCourse[]): { gpa: number; credits: number } | null` — credit-weighted mean of quality points over courses with a final, `countsInGpa`, and credits > 0; none → `null`.
  - `gpaSummary(courses: GpaCourse[]): { projected: GpaBreakdown; finished: GpaBreakdown }` where `GpaBreakdown = { cumulative: { gpa: number; credits: number } | null; byGrade: Record<9 | 10 | 11 | 12, { gpa: number; credits: number } | null> }`. Projected uses every course with a final; finished uses only `finished` courses.
  - `formatGpa(g: { gpa: number } | null): string` → two decimals half up, or `'No grades yet'`.
  - `const GPA_NOTE = 'Estimate. MHS calculates the official GPA at the end of 11th and 12th grade.'`

- [ ] **Step 1: Write the failing tests.** Include at least:
  - `finalGrade` Art I H: `{ MP1: 97.10, MP2: 87.50 }`, full year → `{ percent: 93, letter: 'A', fromGenesis: false }`. Comment that the other three screenshot courses weren't recorded in numbers.
  - `letterFor(90.20)` → `'A'`, `letterFor(89.99)` → `'B'`, `letterFor(59.99)` → `'F'`, `letterFor(100)` → `'A'`.
  - Rounding: `roundHalfUp(87.5)` → 88, `roundHalfUp(92.5)` → 93, `roundHalfUp(89.5)` → 90, `roundHalfUp(84.49)` → 84, `roundHalfUp(3.875, 2)` → 3.88, `roundHalfUp(1.005, 2)` → 1.01.
  - Term filtering: semester 1 with `{ MP1: 80, MP3: 100 }` → 80; quarter with `quarterPeriod: null` → `null`; quarter `'MP2'` with `{ MP2: 77 }` → 77.
  - Override: `finalOverride: 91` with no grades → `{ percent: 91, letter: 'A', fromGenesis: true }`.
  - `gpaOf`: an Honors A (5 cr) and an Academic B (5 cr) → 3.75; an AP A (5 cr) and an Academic C (2.5 cr) → (5×5 + 2×2.5)/7.5 = 4.0; a Resource A → 4; a course with `countsInGpa: false` is ignored; all excluded → `null`.
  - `levelOverride: 'honors'` on an academic course weights as Honors.
  - `gpaSummary`: byGrade separates 9 and 10; a course without `finished` appears in projected only.
  - `formatGpa(null)` → `'No grades yet'`; `formatGpa({ gpa: 3.875 })` → `'3.88'`.
  - `parsePercent` cases listed above, plus `' 91.5 '` → 91.5.
- [ ] **Step 2: Run** `npm test -- grade-math`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `grade-math.ts`. `roundHalfUp` must give 1.01 for 1.005 (scale with `Number.EPSILON` or round from the decimal string); comment why.
- [ ] **Step 4: Run** `npm test -- grade-math`. Expected: PASS.
- [ ] **Step 5: Commit** `src/lib/grades/grade-math.ts src/lib/grades/grade-math.test.ts` — `feat(grades): final grade, letters and credit-weighted GPA`.

### Task 3: Loading and saving grades

**Files:**
- Create: `src/lib/accounts/grades.ts`, `src/lib/accounts/grades.test.ts`
- Create: `src/lib/grades/use-child-grades.ts`, `src/lib/grades/use-child-grades.test.ts`
- Modify: `src/lib/journey/use-child-plan.ts` (let a second kind of sync join `anyUnsaved()`)
- Create: `src/lib/supabase/grades.roundtrip.test.ts` (local stack)

**Interfaces:**
- Consumes: Task 1 columns and table; Task 2 `Period`, `GradeMap`, `parsePercent`; `classifySaveError`, `SAVE_MESSAGES`, `SaveError` from `src/lib/accounts/enrollments.ts`; `SyncStatus` type from `use-child-plan.ts`.
- Produces in `grades.ts`:
  - `interface GradingFields { countsInGpa: boolean; finalOverride: number | null; finished: boolean; quarterPeriod: Period | null }`.
  - `interface ChildGrades { grades: Map<string, GradeMap>; grading: Map<string, GradingFields>; updatedAt: Map<string, string> }` keyed by enrollment id (`updatedAt` keyed `${enrollmentId}:${period}`).
  - `loadChildGrades(childId: string): Promise<ChildGrades>` (one select of the child's enrollments' grading columns, one select of `grades` joined by `enrollments!inner(child_id)` filtered to the child).
  - `saveGrade(enrollmentId: string, period: Period, percent: number | null): Promise<void>` (null → delete; else upsert on `(enrollment_id, period)` with `source: 'manual'`).
  - `saveGrading(enrollmentId: string, patch: Partial<GradingFields>): Promise<void>` (one `update` of the snake_case columns; must not send any other column).
- Produces in `use-child-grades.ts`:
  - `useChildGrades(childId: string): { data: ChildGrades | null; status: SyncStatus; error: string | null; setGrade(enrollmentId: string, period: Period, percent: number | null): void; setGrading(enrollmentId: string, patch: Partial<GradingFields>): void; reload(): void }`.
  - Optimistic: the edit shows at once. Writes queue per `(enrollmentId, period)` and per enrollment for grading; the latest value for a key replaces an older queued one. Transient failures retry with the planner's backoff; permanent ones (per `classifySaveError`) stop and set `status: 'failed'` with the message.
  - `forgetChildGrades(childId: string): void` and `resetChildGradesSyncs(): void`, called wherever `forgetChildPlan` / `resetChildPlanSyncs` are called today.
- Change in `use-child-plan.ts`: export `registerUnsavedSource(source: { hasUnsaved(): boolean }): () => void`, and make `anyUnsaved()` also consult registered sources; grade syncs register themselves and call the existing emit on change. `useAnyUnsaved()` and every current caller keep working unchanged.

- [ ] **Step 1: Write the failing unit tests** (mock the Supabase client as `enrollments.test.ts` does):
  - `saveGrade(id, 'MP1', null)` issues a delete for that key; `saveGrade(id, 'MP1', 91.25)` upserts `{ enrollment_id, period, percent: 91.25, source: 'manual' }` with `onConflict: 'enrollment_id,period'`.
  - `saveGrading(id, { countsInGpa: false })` sends exactly `{ counts_in_gpa: false }`.
  - Hook: three quick edits to MP1 send one or two writes and end with the last value; an offline failure shows `retrying`, then `saved` after the next attempt succeeds, with one row's worth of writes; a permanent error shows `failed` and keeps the value on screen; `anyUnsaved()` is true while a grade is pending and false after it saves.
- [ ] **Step 2: Run** `npm test -- grades use-child-grades`. Expected: FAIL.
- [ ] **Step 3: Implement** `grades.ts`, `use-child-grades.ts` and the `registerUnsavedSource` change; call `forgetChildGrades` and `resetChildGradesSyncs` next to the existing plan calls (child delete in `FamilyPage`, sign-out in `AccountMenu`).
- [ ] **Step 4: Write the round-trip test** `grades.roundtrip.test.ts` against the local stack: a parent adds a child with one full-year and one quarter enrollment, saves MP1 and MP2 grades, sets `quarter_period` then a grade, sets `final_override`, reloads with `loadChildGrades`, and gets the same values back.
- [ ] **Step 5: Run** `npm test` and `npm run test:db`. Expected: all pass.
- [ ] **Step 6: Commit** the files above — `feat(grades): load, save and retry grades for a child`.

### Task 4: The Grades page

**Files:**
- Create: `src/app/grades/page.tsx`
- Create: `src/components/grades/GradesPage.tsx`, `GpaSummary.tsx`, `YearGrades.tsx`, `CourseGradeRow.tsx`, and tests `GradesPage.test.tsx`, `CourseGradeRow.test.tsx`
- Modify: `src/components/account/AccountMenu.tsx` (a "Grades" link next to "Your family"), `src/components/wizard/AccountPlanner.tsx` or its header (a "Grades" link for the active child)

**Interfaces:**
- Consumes: active child from `src/lib/accounts/active-child.ts` and `ChildSwitcher`; `useChildPlan` for the child's enrollments (names, credits, levels, terms, grade levels); `useChildGrades` (Task 3); `yearState`; Task 2 maths and `GPA_NOTE`; `SyncStatus` component.
- Produces: route `/grades` (404 with the flag off, `robots: { index: false }`, title "Grades | MHS Course Guide").

Layout (match the planner's card styling):

```
GRADES                               [child switcher]   Saved
┌ Projected GPA 3.88   GPA of finished courses 3.75 ┐
│ 9th 3.75 · 10th 4.00 (projected)                   │
│ Estimate. MHS calculates the official GPA at ...   │
└────────────────────────────────────────────────────┘
10TH GRADE · In progress
 Course          Level   MP1    MP2    MP3   MP4   Final      Counts toward GPA
 English II H    Honors  [91.5] [88  ] [   ] [   ]  90 A       [x]
 Health 10       Acad.   quarter: [MP2 v]  [77  ]   77 C       [ ]
 ▸ More: Type the final grade from Genesis [    ]  ·  Mark finished [ ]
9TH GRADE · Completed
 ...
```

- Years: In progress first, then Completed, newest first. Planning years are not shown. A child before 9th grade, or with no courses in those years, sees: "Grades start once your child is at MHS and has courses in this year's plan." with a link to the planner.
- Each row: inputs only for `periodsForTerm` periods; a quarter course shows a period picker first, and no input until one is picked. Typing commits on blur or Enter through `parsePercent`; an invalid value keeps the text, shows "Enter a percentage from 0 to 100." under the row, and saves nothing. The final column shows `finalGrade` (percent and letter) or "—", with "from Genesis" when overridden.
- "More" per row: final-grade override input (same validation; empty clears it), "Mark finished" (only shown for In progress years; Completed years count as finished automatically), and "Last changed <relative time>" from the newest `updatedAt`. `// TODO(auth): show who made the change ("by Mom") once Plan 5 gives members display names.`
- GPA summary: `formatGpa` for projected and finished cumulative, and per year; `GPA_NOTE` under it. A course is `finished` when its year is Completed or its `finished` flag is set. Level for GPA uses `level_override` when present.

- [ ] **Step 1: Write the failing component tests:**
  - `CourseGradeRow`: a semester 2 course shows MP3 and MP4 inputs only; typing `91.5` and blurring calls `setGrade(id, 'MP3', 91.5)`; typing `101` shows the error text and calls nothing; clearing an input calls `setGrade(id, 'MP3', null)`; a quarter course with no period shows the picker and no inputs; stored grades in periods the term doesn't have are not shown.
  - `GradesPage`: with a grade 10 child (class of 2029 on 2026-12-20) the 9th and 10th grade sections render and 11th/12th don't; the GPA card shows `GPA_NOTE`; a child with no grades shows "No grades yet" for both GPAs; a pre-MHS child shows the empty-state sentence.
- [ ] **Step 2: Run** `npm test -- grades`. Expected: FAIL.
- [ ] **Step 3: Implement** the page and components; add the two links behind the same flag pattern.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Browser check** against the local stack (CLAUDE.md "Accounts, locally"; the local test user cookie method from Plan 3): enter MP1/MP2 grades for two courses, reload, values and GPA unchanged; go offline, edit, see "Not saved — retrying", back online, "Saved"; console has no new errors. Screenshot the page to `.claude/shots/plan4-grades.png`.
- [ ] **Step 6: Flag-off check.** Build with the flag unset; `/grades` is 404; `grep -rl GoTrueClient .next/static/chunks` finds nothing.
- [ ] **Step 7: Commit** the files above — `feat(grades): Grades page with marking periods, final grades and GPA`.

### Task 5: Graded courses survive planner edits

**Files:**
- Modify: `src/lib/journey/use-child-plan.ts` (the keep rule), `src/components/journey/CourseSlot.tsx` (remove confirmation), `src/components/wizard/AccountPlanner.tsx` or `ChildPlanner` (load which enrollments have grades)
- Test: `src/lib/journey/use-child-plan.test.ts`, `src/components/journey/CourseSlot.test.tsx`

**Interfaces:**
- Consumes: `loadChildGrades` or a lighter `gradedEnrollmentIds(childId: string): Promise<Set<string>>` added to `src/lib/accounts/grades.ts` (one select of distinct `enrollment_id` for the child).
- Produces: `UseChildPlanOptions` gains `graded?: (enrollmentId: string) => boolean`; the existing `keepConfirmedOrCompleted` keeps graded entries too (rename it `keepProtected`). `CourseSlot` gets `hasGrades?: boolean`; removing such a course asks "This course has grades. Remove it and its grades?" with "Remove" and "Keep", and only "Remove" deletes it.

- [ ] **Step 1: Write the failing tests:** a pathway swap, a department clear, Clear all and Start over each leave a graded course in an In progress year in place; an ungraded neighbour is still removed; `CourseSlot` with `hasGrades` asks before removing and "Keep" changes nothing.
- [ ] **Step 2: Run** `npm test -- use-child-plan CourseSlot`. Expected: FAIL.
- [ ] **Step 3: Implement.** The planner reloads the graded set when it reloads the plan (mount, child switch, `visibilitychange`). `// TODO(ui): a graded course moved to another year keeps its grades; decide whether moving should ask too.`
- [ ] **Step 4: Run** `npm test` and `npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat(grades): the planner never drops a course that has grades without asking`.

### Task 6: Docs

**Files:**
- Modify: `CLAUDE.md` (Pages table: `/grades`; "How the planner stores data": the `grades` table, grading columns, who can write, the planner's graded-course rule; Commands unchanged)

- [ ] **Step 1:** Update CLAUDE.md in the existing voice; list the assumption constants and where they live (`src/lib/grades/grade-math.ts`).
- [ ] **Step 2: Commit** `CLAUDE.md` — `docs: CLAUDE.md covers grades and GPA`.

After the final review, the controller applies `20261222000001_grades.sql` to the cloud (dry run, then psql in one transaction with `ON_ERROR_STOP`, then compare functions, policies and columns with local), checks anon is refused on `grades`, and runs one Google sign-in round trip on a preview build that enters a grade and deletes the test child.
