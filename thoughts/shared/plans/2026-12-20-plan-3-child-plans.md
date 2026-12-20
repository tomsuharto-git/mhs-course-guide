# Plan 3: A child's saved plan — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in parent picks a child and the existing planner (wizard + year columns) reads and writes that child's courses in Supabase, with year states, Confirmed locks, custom courses, Honors-by-contract, and a way to bring a device or shared plan in as a new child.

**Architecture:** One new table, `enrollments` (one row per course per child per grade), guarded by the existing `can_access_child()` helper. A single security-invoker RPC applies a batch of adds/removes/updates in one transaction so wizard steps that swap several courses are atomic. On the client, the wizard keeps its `CoursePlan` shape (course keys per grade); a child's plan adds per-key metadata and is persisted by a `useChildPlan` hook that queues writes, retries, and reports a sync status. Course lookups go through a `CourseLookup` that merges the catalog with the child's custom courses, so credit maths and year columns handle both.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind 4, Supabase (`@supabase/ssr`, supabase-js), Vitest 4.

**Spec:** `thoughts/shared/design/2026-12-20_parent-accounts-design.md` (sections "A child's plan", "Data model", "Signing in", "Share links"). Locked spec screens for year states and Confirmed: `thoughts/shared/design/2026-09-01_planner-accounts-spec.html` (A2, A3, A4).

## Global Constraints

- Production keeps accounts off: every new UI path is reachable only when `accountsEnabled()` (`src/lib/accounts-enabled.ts`) is true. With the flag off the planner behaves exactly as today, makes no Supabase calls, and `npm run build` still produces the static pages.
- With the flag off the browser bundle must carry no Supabase code. Any component that imports `@/lib/supabase/*` or account helpers is loaded with `next/dynamic` behind an inline `process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === "true"` check (the pattern in `AccountButton.tsx`, see CLAUDE.md). Importing the shared `accountsEnabled` constant is not enough. Every task's verification includes: build with the flag unset, `grep -rl GoTrueClient .next/static/chunks` finds nothing.
- Signed out, `/planner` is unchanged: one plan in localStorage key `mhs-journey-plan`.
- Never replace an existing child's plan from the device-plan offer or a share link. Both only create a **new** child.
- No silent data loss: an edit that hasn't reached the server stays in memory and is retried; the UI says so ("Not saved — retrying"). Signing out with unsaved edits asks first.
- Courses are stored by catalog **id**, never by code. Each enrollment stores its own copy of `name`, `credits`, `level` at the time it was added.
- Access is enforced by row-level security using `public.can_access_child(child_id)`; app code never relies on its own checks for safety.
- Max 6 children per family (existing). Max **60** enrollments per child (my call: 4 years × ~10 courses, with headroom).
- School year rolls over July 1, New Jersey time: use `src/lib/school-year.ts`, never `new Date().getFullYear()`.
- Copy: "Confirmed" (not "Locked"); "Add a course that isn't listed"; "Taking it at Honors level"; sync status "Saved", "Saving…", "Not saved — retrying"; offer bar "Add the plan on this device as a child?" with buttons "Add as a new child" and "Not now"; shared view button "Save as a new child".
- Fonts and style per the site: Bebas Neue headings, DM Sans body, light only.
- Deferred work goes in code as `// TODO(category): …`.
- Never `supabase link` / `db push` to the cloud in this plan. Local stack only. The controller applies the migration to the cloud after the final review, with Tom's existing go-ahead.

## Review Focus

1. **A save fails mid-wizard** (offline, Supabase paused, 5xx): the edit stays on screen, status shows "Not saved — retrying", retries succeed without creating duplicate rows (client-generated enrollment ids, insert is idempotent).
2. **Two tabs or two parents edit the same child:** a remove deletes by enrollment id, so it can't delete a row the other side re-added; switching back to a tab (`visibilitychange`) reloads the child's plan when nothing is pending.
3. **Switching child, or leaving the page, with writes pending:** writes for the old child still finish; `beforeunload` warns while anything is unsaved; sign-out asks first.
4. **A saved catalog course disappears from next year's catalog:** it still shows, using its stored name/credits/level, and still counts toward credits; it never crashes a lookup.
5. **Wizard autofill and Clear all with Confirmed courses:** Confirmed courses are never removed by a pathway swap, a department clear, Clear all or Start over; only an explicit second tap removes one.

---

### Task 1: `enrollments` table, batch-save RPC, access tests

**Files:**
- Create: `supabase/migrations/20261221000001_enrollments.sql`
- Modify: `src/lib/supabase/database.types.ts` (regenerate)
- Test: `src/lib/supabase/enrollments.rls.test.ts` (runs under `npm run test:db`, reuse `test-helpers.ts`)

**Interfaces:**
- Produces (SQL):
  - `public.enrollments(id uuid pk, child_id uuid not null → children(id) on delete cascade, grade_level int 9–12, position int ≥ 0, course_id text null, name text 1–120 chars, credits numeric(4,2) 0–40, level text in ('academic','honors','high-honors','ap','resource'), term text in ('full-year','s1','s2','quarter') default 'full-year', confirmed bool default false, level_override text null (same set as level), updated_by uuid not null default auth.uid(), created_at, updated_at)`.
  - Unique `(child_id, grade_level, course_id)` where `course_id is not null` (partial unique index).
  - `public.save_enrollments(p_child uuid, p_removes uuid[], p_upserts jsonb) returns void`, **security invoker**, `search_path=''`, executable by `authenticated` only. Deletes `p_removes` (scoped to `child_id = p_child`), then inserts/updates each object in `p_upserts` (`{id, grade_level, position, course_id, name, credits, level, term, confirmed, level_override}`) with `on conflict (id) do update` of the mutable columns, all with `child_id = p_child`. One transaction.
- Produces (TS): regenerated `Database['public']['Tables']['enrollments']` and `Functions['save_enrollments']`.

- [ ] **Step 1: Write the failing RLS tests** in `enrollments.rls.test.ts`, using two families (A, B) each with one child, signed in as their parent:
  - `parent A can save, read, update and remove an enrollment for A's child` via `rpc('save_enrollments')` and `from('enrollments').select()`.
  - `parent B cannot read A's enrollments` (select returns 0 rows) and `cannot write them`: `save_enrollments(childA, …)` raises 42501 or affects nothing; a direct `insert` with `child_id = childA` is refused.
  - `parent B cannot move an enrollment into A's child`: upsert with an existing B enrollment id and `p_child = childA` is refused.
  - `retrying the same save is idempotent`: calling `save_enrollments` twice with the same upsert ids leaves one row each.
  - `child_id cannot change on update` and `updated_by is set from auth.uid() and cannot be supplied`.
  - `a child is limited to 60 enrollments` (61st insert raises P0001).
  - `deleting a child deletes its enrollments`.
  - `anon has no access` to the table or the function.
- [ ] **Step 2:** `supabase db reset && npm run test:db` → the new tests FAIL (relation does not exist).
- [ ] **Step 3: Write the migration.** Follow the patterns of `20261220000001_families_children.sql`: revoke everything from anon/authenticated/public, then grant `select, delete` and column-level `insert (id, child_id, grade_level, position, course_id, name, credits, level, term, confirmed, level_override)` and `update (grade_level, position, name, credits, level, term, confirmed, level_override)` to authenticated. RLS: select/insert/update/delete all `using/with check (public.can_access_child(child_id))`. A BEFORE INSERT trigger enforces the 60 cap with a per-child advisory lock (same shape as `children_enforce_limit`, including the skip for callers who can't access the child). A BEFORE INSERT OR UPDATE trigger sets `updated_by := auth.uid()` (fall back to the existing value for service-role writes), `updated_at := now()`, and on update refuses a changed `child_id` or `id`. Index on `child_id`.
- [ ] **Step 3b: Move the two policy helpers out of the API.** In the same migration, create schema `private` (no grants to anon), move `is_family_parent` and `can_access_child` into it (`alter function … set schema private`; keep `search_path=''`, security definer, execute granted to `authenticated` only so policies still evaluate), and update every policy and the storage policies that call them. Supabase's Security Advisor flags them as callable over the API today. Add a test: `rpc('can_access_child')` as a signed-in user now returns a not-found error.
- [ ] **Step 4:** `supabase db reset && npm run test:db` → all PASS (old and new). `supabase gen types typescript --local > src/lib/supabase/database.types.ts`; `npm run build` passes.
- [ ] **Step 5: Commit** `feat(accounts): enrollments table with family-only access and batch save`.

### Task 2: `CourseLookup` — catalog plus custom and retired courses

**Files:**
- Create: `src/lib/journey/course-lookup.ts`, `src/lib/journey/course-lookup.test.ts`
- Modify: `src/lib/journey/credit-calculator.ts`, `src/lib/journey/prerequisite-engine.ts`, `src/components/journey/YearColumn.tsx`, `src/components/journey/CourseSlot.tsx`, `src/components/journey/GraduationProgress.tsx`, `src/components/wizard/CreditSummaryBar.tsx`, `src/components/wizard/steps/ReviewStep.tsx` (and any other planner component that calls `getCourseById` on a plan key)

**Interfaces:**
- Produces:
  ```ts
  export interface CourseLookup { get(key: string): Course | undefined; all: Course[] }
  export const CATALOG_LOOKUP: CourseLookup;            // catalog only (signed-out default)
  export function withExtraCourses(extra: Course[]): CourseLookup; // catalog + extra; extra wins on key clash
  export const CUSTOM_PREFIX = 'custom:';
  export function isCustomKey(key: string): boolean;
  ```
  Custom and retired courses are represented as `Course` objects with `department: 'custom'`. Add `'custom'` to the `Department` union and a `DEPARTMENT_META.custom` entry (label "Other", a neutral grey).
- Every planner function or component that today takes `allCourses: Course[]` or calls `getCourseById` for a plan key takes an optional `lookup: CourseLookup` (default `CATALOG_LOOKUP`). Signatures keep their current parameter order with `lookup` appended.

- [ ] **Step 1: Failing tests** in `course-lookup.test.ts`: `CATALOG_LOOKUP.get('english-9-h')` returns the catalog course; `withExtraCourses([custom])` finds `custom:…` keys and still finds catalog ids; `creditsForGrade(plan, 9, lookup)` counts a custom course's credits; `calculateProgress` counts a custom course toward total credits but toward no specific requirement; an unknown key contributes nothing and does not throw.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implement** and thread `lookup` through the files above. No behaviour change for signed-out users: existing `npm test` (112 tests) still pass unchanged.
- [ ] **Step 4:** `npm test` and `npm run build` PASS.
- [ ] **Step 5: Commit** `refactor(planner): course lookup that can include custom courses`.

### Task 3: Child plan data layer and `useChildPlan`

**Files:**
- Create: `src/lib/accounts/enrollments.ts`, `src/lib/accounts/enrollments.test.ts`, `src/lib/journey/use-child-plan.ts`, `src/lib/journey/use-child-plan.test.ts`
- Modify: `src/lib/journey/use-plan.ts` (extract the shared edit operations so both hooks expose the same API)

**Interfaces:**
- Consumes: `save_enrollments` RPC and `enrollments` row type (Task 1); `CourseLookup`, `withExtraCourses`, `CUSTOM_PREFIX` (Task 2).
- Produces:
  ```ts
  // enrollments.ts
  export type Enrollment = Database['public']['Tables']['enrollments']['Row'];
  export interface EntryMeta { id: string; name: string; credits: number; level: CourseLevel; term: Term; confirmed: boolean; levelOverride: CourseLevel | null; courseId: string | null }
  export type Term = 'full-year' | 's1' | 's2' | 'quarter';
  export interface ChildPlanState { plan: CoursePlan; meta: Record<string /*grade:key*/, EntryMeta> }
  export function keyFor(e: Enrollment): string;        // course_id, or `custom:${id}`
  export function toChildPlanState(rows: Enrollment[]): ChildPlanState;
  export function diffChildPlan(before: ChildPlanState, after: ChildPlanState, childId: string): { removes: string[]; upserts: EnrollmentUpsert[] };
  export async function loadChildPlan(childId: string): Promise<ChildPlanState>;
  export async function saveChildPlanDiff(childId: string, d: { removes: string[]; upserts: EnrollmentUpsert[] }): Promise<void>;
  export function lookupFor(state: ChildPlanState): CourseLookup; // retired catalog ids and custom keys become Course objects from meta

  // use-child-plan.ts — same edit API as usePlan(), plus:
  export type SyncStatus = 'saved' | 'saving' | 'retrying';
  export function useChildPlan(childId: string): {
    plan: CoursePlan; meta: ChildPlanState['meta']; lookup: CourseLookup; loaded: boolean; status: SyncStatus; hasUnsaved: boolean;
    addCourse; removeCourse; clearGrade; clearAll; batchUpdate;           // same signatures as usePlan
    setConfirmed(grade: number, key: string, confirmed: boolean): void;
    setLevelOverride(grade: number, key: string, level: CourseLevel | null): void;
    addCustomCourse(grade: number, c: { name: string; credits: number; level: CourseLevel; term: Term }): void;
  }
  ```
- Behaviour pinned by tests:
  - New catalog adds copy `name`, `credits`, `level` from the catalog; `term` is `full-year` for full-year courses, `s1` for semester courses, `quarter` for quarter courses (my call; Plan 4's grade screen lets the parent change it).
  - Enrollment ids are generated on the client (`crypto.randomUUID()`) so a retried save is idempotent.
  - `clearGrade`, `clearAll` and `batchUpdate` removes skip Confirmed entries. `removeCourse` on a Confirmed entry is a no-op (the UI's second tap first calls `setConfirmed(…, false)`).
  - Writes are serialized: one in flight at a time; edits made meanwhile are merged into the next diff. A failed save keeps the edit, sets `status: 'retrying'`, and retries with backoff 1s, 2s, 4s … capped at 30s. Success sets `'saved'`.
  - On `visibilitychange` to visible with nothing pending, reload from the server.
  - Changing `childId` flushes pending writes for the old child (they keep retrying) and loads the new one.
  - `hasUnsaved` is true while anything is pending or retrying.

- [ ] **Step 1: Failing tests:** `diffChildPlan` (add, remove, reorder → position updates, confirmed flip → one upsert, nothing changed → empty diff); `toChildPlanState` sorts by `position`; `lookupFor` turns a retired id into a Course with its stored name/credits; `useChildPlan` with a mocked client: an add calls the RPC once with a client id; a failing RPC shows `retrying` then `saved` after the mock recovers, and the second call sends the same id; Clear all keeps a Confirmed course; switching `childId` mid-save still completes the old save.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `npm test` PASS. `npm run test:db` gains one integration test: `loadChildPlan` after `saveChildPlanDiff` round-trips a custom course and a Confirmed flag.
- [ ] **Step 5: Commit** `feat(accounts): load and save a child's plan with retrying sync`.

### Task 4: Active child, header switcher, planner on the child

**Files:**
- Create: `src/lib/accounts/active-child.ts` (+ test), `src/components/account/ChildSwitcher.tsx`, `src/components/wizard/SyncStatus.tsx`
- Modify: `src/components/account/AccountButton.tsx` (show the switcher when signed in), `src/components/wizard/PlannerWizard.tsx`, `src/components/wizard/WizardContent.tsx`, `src/components/wizard/WizardLayout.tsx`, `src/app/planner/page.tsx` if needed

**Interfaces:**
- Consumes: `listChildren`, `childPhotoUrl` (Plan 2); `useChildPlan` (Task 3); `gradeLabel` (school-year.ts).
- Produces:
  ```ts
  export function getActiveChildId(userId: string): string | null;   // localStorage key `mhs-active-child:${userId}`
  export function setActiveChildId(userId: string, childId: string | null): void;
  export function useActiveChild(): { userId: string | null; children: Child[] | null; active: Child | null; setActive(id: string): void };
  ```
  `PlannerWizard` gets its plan from either `usePlan()` (signed out, flag off, or signed in with no children) or `useChildPlan(active.id)`, through one small adapter so the rest of the wizard is unchanged.
- Behaviour:
  - Flag off or signed out: `useActiveChild` returns nulls without any network call; planner exactly as today.
  - Signed in, ≥1 child: active child is the stored one if it still exists, else the first child. Header shows the switcher (photo, name, grade label) listing every child and "Manage family" → `/account`.
  - Signed in, 0 children: planner works on the device plan and shows a slim bar "Add a child to save this plan to your account" linking to `/account`.
  - The planner header shows "Planning for {name}" and the `SyncStatus` text.
  - `beforeunload` warns while `hasUnsaved`. The account menu's Sign out asks "Some changes haven't saved yet. Sign out anyway?" while `hasUnsaved` (expose `hasUnsaved` through a small context).
  - Start over on a child plan clears non-Confirmed courses only.

- [ ] **Step 1: Failing tests:** `active-child` storage per user and fallback to first child; `PlannerWizard` renders with a mocked `useChildPlan` and shows "Planning for Sam" and "Saved"; signed-out render makes no Supabase call (spy on `createClient`).
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `npm test`, `npm run build` PASS. Controller browser check (local stack, flag on): sign in, add two children, plan for one, switch, plan for the other, reload: each child keeps its own plan; stop the local API mid-edit and see "Not saved — retrying", restart it and see "Saved" with no duplicate rows.
- [ ] **Step 5: Commit** `feat(accounts): plan for the active child, with a child switcher`.

### Task 5: Year states, Confirmed, custom courses, Honors by contract

**Files:**
- Create: `src/lib/journey/year-state.ts` (+ test), `src/components/journey/CustomCourseForm.tsx`
- Modify: `src/components/journey/YearColumn.tsx`, `src/components/journey/CourseSlot.tsx`, `src/components/wizard/steps/ReviewStep.tsx`, `src/components/wizard/PlannerWizard.tsx` (autofill paths skip Confirmed)

**Interfaces:**
- Produces:
  ```ts
  export type YearState = 'completed' | 'in-progress' | 'planning';
  export function yearState(grade: number, classOf: number, today: Date): YearState; // uses gradeForClassOf
  ```
- Behaviour (spec A2/A3, design "A child's plan"):
  - Year columns on a child plan show a state label: "Completed", "In progress", "Planning". Credit warnings show only for in-progress and planning years. Completed years stay editable.
  - A child who is "Not yet at MHS" has four planning years; a graduated child has four completed years.
  - Each course slot on a child plan has a Confirmed toggle drawn as a lock (`aria-pressed`, label "Confirmed"). Removing a Confirmed course takes two taps: the first shows "Confirmed. Tap again to remove." for 4 seconds.
  - Wizard autofill (`applyPathway`, `setGradeChoice`, `clearDepartmentCourses`) never removes or replaces a Confirmed course; if a pathway would replace one, the Confirmed course stays and the pathway's course for that grade is not added.
  - "Add a course that isn't listed" in each child year column opens `CustomCourseForm`: name (required, ≤120), credits (default 5, 0.5–40 in 0.5 steps), level (Academic / Honors / High Honors / AP / Resource), term (Full year / Semester 1 / Semester 2 / Quarter).
  - A catalog course with `contractHonors: true` at Academic level shows a checkbox "Taking it at Honors level" that sets `levelOverride: 'honors'`; the slot then shows an "Honors (contract)" tag.
  - None of these controls appear on the signed-out planner.

- [ ] **Step 1: Failing tests:** `yearState` across the July 1 rollover (use 2027-06-30 and 2027-07-01 NJ time) for class of 2029, and for pre-MHS and graduated; `applyPathway` with a Confirmed course in grade 10 keeps it and skips that grade's add; `CustomCourseForm` validation (empty name, credits 0.25 rejected, 2.5 accepted); `CourseSlot` two-tap remove for a Confirmed course.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `npm test`, `npm run build` PASS. Browser check: a junior's 9th and 10th grade show "Completed" with no credit warnings; Confirm a course, run the math pathway step, the course stays; add "Freshman Writing" (2.5 cr, Academic, Semester 1) and see the year's credits rise by 2.5.
- [ ] **Step 5: Commit** `feat(accounts): year states, Confirmed courses, custom courses, Honors by contract`.

### Task 6: Bring a device plan or a shared plan in as a new child

**Files:**
- Create: `src/components/account/DevicePlanOffer.tsx`, `src/lib/accounts/import-plan.ts` (+ test)
- Modify: `src/components/wizard/PlannerWizard.tsx`, `src/components/journey/SharedPlanView.tsx`, `src/components/account/ChildForm.tsx` (reusable "name + class" step without photo)

**Interfaces:**
- Consumes: `addChild` (Plan 2), `saveChildPlanDiff` and `diffChildPlan` (Task 3), `setActiveChildId` (Task 4).
- Produces:
  ```ts
  export async function createChildFromPlan(input: { displayName: string; classOf: number; plan: CoursePlan }): Promise<Child>;
  export function deviceOfferKey(userId: string, plan: CoursePlan): string; // dismissal is per user and per plan content
  ```
  `createChildFromPlan` adds the child, then saves every catalog course in the plan as enrollments (unknown ids are skipped and counted). If the enrollment save fails, the child stays and the error says "The profile was created but the courses didn't save. Try again from the planner." with a retry button; it never deletes the new child.
- Behaviour:
  - Signed in, on `/planner`, when the device plan (`mhs-journey-plan`) has courses and this user hasn't dismissed this exact plan: bar "Add the plan on this device as a child?" with "Add as a new child" (default, opens the name + class step) and "Not now" (stores the dismissal under `deviceOfferKey`). The device plan is never modified or cleared.
  - At 6 children the offer says "Your family already has 6 children." and only offers "Not now".
  - Shared link, signed in: `SharedPlanView` adds "Save as a new child" next to "Save to this device"; it opens the same name + class step, calls `createChildFromPlan`, makes the new child active and closes the shared view. "Save to this device" keeps its current behaviour.

- [ ] **Step 1: Failing tests:** `createChildFromPlan` with a mocked client saves one enrollment per catalog course with the right grade and position and skips an unknown id; failed enrollment save keeps the child and surfaces the retry copy; `deviceOfferKey` changes when the plan changes; `SharedPlanView` signed in shows "Save as a new child" and signed out does not.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `npm test`, `npm run build` PASS. Browser check: with a device plan, sign in, accept the offer, the new child holds the same courses and the device plan is untouched; open a share link signed in, "Save as a new child" creates a second child with the shared courses.
- [ ] **Step 5: Commit** `feat(accounts): add a device or shared plan as a new child`.

---

## After the tasks (controller)

- Whole-plan review on the most capable model.
- Apply `20261221000001_enrollments.sql` to the cloud project with `supabase db push --db-url` (URL from 1Password, never in argv: use `op run` with the env template), dry run first, then verify RLS with a read as anon.
- Preview-build check signed in with Google: plan for a child, reload, switch device.
- Update CLAUDE.md (code map: enrollments, `useChildPlan`, active child) and the deck-registry note.
- Then Plan 4: grades and GPA.
