# Plan 1: Share-Link Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Opening a share link never overwrites the visitor's saved plan; it shows a read-only shared plan with explicit choices, and new links identify courses by catalog id.

**Architecture:** Move share-link encoding/decoding out of `plan-state.ts` into a pure module (`share-link.ts`) with unit tests. `loadPlan()` stops reading the URL hash. A new `useSharedPlan()` hook reads and clears the hash once; the planner page shows a `SharedPlanView` (read-only year columns + Discard / Save to this device) instead of the wizard while a shared plan is open.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind 4; adds Vitest + jsdom for tests.

**Spec:** `thoughts/shared/design/2026-12-20_parent-accounts-design.md` (section "Share links"), and the locked spec B5 in `thoughts/shared/design/2026-09-01_planner-accounts-spec.html`.

## Global Constraints

- Never write to `localStorage` (`mhs-journey-plan`) because a link was opened. Only an explicit "Save to this device" writes, and if the device plan is non-empty that needs a confirm.
- New links: `#s=` + grades 9–12 separated by `|`, catalog ids separated by `,`. Example: `#s=world-lit-h,geom-h|eng-10-h||ap-eng-lit`.
- Old links keep working: `#p=` (course codes) and `#plan=` (base64 JSON).
- A repeated code (`1108` → `philosophy-comp`, `journalism-1`) is never guessed: the viewer asks "Journalism I or Philosophy & Composition: pick one".
- After the hash is read, clear it with `history.replaceState(null, '', location.pathname)` for every format.
- Don't invent course codes. The duplicate 1108 is the school's.
- `npm run build` passes; no new lint errors (lint already fails with 2 pre-existing errors).

## Review Focus

1. A link opened in a tab where the visitor already has a full plan: the plan must be byte-identical in `localStorage` afterwards unless they press Save and confirm. (Task 2 test + Task 3 browser check.)
2. Refresh after opening a link: the address bar no longer has the hash, so refresh shows the visitor's own plan. (Task 2 test.)
3. Malformed or truncated hashes (`#s=`, `#p=a|b`, `#plan=!!!`, unknown ids): no crash, no write; treated as "no shared plan" or the known courses only. (Task 1 tests.)
4. Shared plan with only unknown ids (old link after catalog change): shows an empty shared plan with a note, not an error. (Task 1 test + Task 3.)
5. Hash-only navigation (pasting a link into the same tab already on `/planner`): `hashchange` must be handled the same way as a fresh load. (Task 2 test.)

---

### Task 1: Share-link codec with tests

**Files:**
- Create: `vitest.config.ts`, `src/lib/journey/share-link.ts`, `src/lib/journey/share-link.test.ts`
- Modify: `package.json` (add `vitest`, `jsdom` dev deps; script `"test": "vitest run"`), `src/lib/journey/plan-state.ts` (delete `encodePlanToHash`, `decodePlanFromHash`, `idToCode`, `codeToId`; `getShareUrl` uses `encodeShareHash`)

**Interfaces:**
- Produces:
  - `encodeShareHash(plan: CoursePlan): string` → `"#s=..."`
  - `type AmbiguousCourse = { grade: number; code: string; candidates: string[] }` (candidates = catalog ids in `allCourses` order)
  - `type SharedPlan = { plan: CoursePlan; ambiguous: AmbiguousCourse[]; unknownCount: number }`
  - `decodeShareHash(hash: string): SharedPlan | null` (null = no recognisable share hash)
  - `resolveAmbiguous(shared: SharedPlan, choices: Record<string, string>): CoursePlan` (key `${grade}:${code}`, value chosen id; unresolved ones are left out)

- [ ] **Step 1: Add Vitest.** `npm i -D vitest jsdom`. `vitest.config.ts`: `resolve.alias { '@': path.resolve(__dirname, 'src') }`, `test.environment: 'node'` (per-file `// @vitest-environment jsdom` where needed). Add `"test": "vitest run"`.

- [ ] **Step 2: Write the failing tests** in `share-link.test.ts`:

```ts
const plan = { 9: ['world-lit-h', 'geom-h'], 10: ['eng-10-h'], 11: [], 12: ['ap-eng-lit'] };
it('round-trips catalog ids', () => {
  expect(encodeShareHash(plan)).toBe('#s=world-lit-h,geom-h|eng-10-h||ap-eng-lit');
  expect(decodeShareHash('#s=world-lit-h,geom-h|eng-10-h||ap-eng-lit'))
    .toEqual({ plan, ambiguous: [], unknownCount: 0 });
});
it('drops unknown ids and counts them', () => {
  expect(decodeShareHash('#s=world-lit-h,not-a-course|||')!.unknownCount).toBe(1);
});
it('reads legacy #p= codes', () => {
  expect(decodeShareHash('#p=1001H|||')!.plan[9]).toEqual(['world-lit-h']);
});
it('never guesses a repeated code', () => {
  const s = decodeShareHash('#p=1001H|1108||')!;
  expect(s.plan[10]).toEqual([]);
  expect(s.ambiguous).toEqual([{ grade: 10, code: '1108', candidates: ['philosophy-comp', 'journalism-1'] }]);
  expect(resolveAmbiguous(s, { '10:1108': 'journalism-1' })[10]).toEqual(['journalism-1']);
});
it('reads legacy #plan= base64', () => {
  const b64 = btoa(JSON.stringify(plan));
  expect(decodeShareHash('#plan=' + b64)!.plan).toEqual(plan);
});
it.each(['', '#', '#s=', '#s=a|b', '#p=a|b', '#plan=!!!', '#other=1'])('rejects malformed %s', (h) => {
  expect(decodeShareHash(h)).toBeNull();
});
```

(`#s=` and `#p=` need exactly 4 `|`-separated grades; anything else → null.)

- [ ] **Step 3: Run** `npm test` → FAIL (module not found).
- [ ] **Step 4: Implement `share-link.ts`.** Build the code→ids map once from `allCourses`; a code with more than one id goes to `ambiguous`. `#plan=` validates that `[9]` is an array (current behaviour) and drops unknown ids.
- [ ] **Step 5: Run** `npm test` → PASS. `npm run build` → passes.
- [ ] **Step 6: Commit** `feat(planner): share links use catalog ids; never guess repeated codes`

### Task 2: Stop links overwriting the saved plan

**Files:**
- Create: `src/lib/journey/use-shared-plan.ts`, `src/lib/journey/use-shared-plan.test.ts`
- Modify: `src/lib/journey/plan-state.ts` (`loadPlan` reads only `localStorage`), `src/lib/journey/use-plan.ts` (remove the hash cleanup; add `replacePlan(plan: CoursePlan): void`)

**Interfaces:**
- Consumes: `decodeShareHash`, `SharedPlan` (Task 1)
- Produces:
  - `useSharedPlan(): { shared: SharedPlan | null; dismiss: () => void }` — reads `location.hash` on mount and on `hashchange`; if it decodes, sets `shared` and clears the hash with `history.replaceState`. `dismiss()` sets `shared` to null.
  - `usePlan().replacePlan(plan: CoursePlan)` — sets the whole plan (persisted by the existing effect).

- [ ] **Step 1: Write the failing tests** (`// @vitest-environment jsdom`):
  - `loadPlan ignores the hash`: set `localStorage['mhs-journey-plan']` to `{9:['geom-h'],10:[],11:[],12:[]}`, `location.hash = '#s=eng-10-h|||'`; `loadPlan()[9]` equals `['geom-h']` and `localStorage` is unchanged.
  - `useSharedPlan reads then clears the hash` (use `renderHook` from `@testing-library/react`; add it as a dev dep): after mount `shared.plan[9]` = `['eng-10-h']` and `location.hash` = `''`.
  - `useSharedPlan handles hashchange`: start with no hash, then set `location.hash = '#s=geom-h|||'` and dispatch `hashchange`; `shared.plan[9]` = `['geom-h']`.
  - `useSharedPlan never writes localStorage`: storage snapshot before equals after.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement** the hook and the `loadPlan` / `usePlan` changes.
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit** `fix(planner): opening a share link no longer replaces the saved plan`

### Task 3: Shared-plan view on the planner

**Files:**
- Create: `src/components/journey/SharedPlanView.tsx`
- Modify: `src/components/wizard/PlannerWizard.tsx` (if `shared` is set, render `SharedPlanView` instead of the wizard), `src/components/journey/YearColumn.tsx` (add optional `readOnly?: boolean`: hides "+ Add Course", remove buttons and credit warnings)

**Interfaces:**
- Consumes: `useSharedPlan()` (Task 2), `resolveAmbiguous` (Task 1), `usePlan().plan` / `replacePlan` (Task 2), `YearColumn` with `readOnly`.
- Produces: `SharedPlanView({ shared, devicePlanIsEmpty, onDiscard, onSave }: { shared: SharedPlan; devicePlanIsEmpty: boolean; onDiscard: () => void; onSave: (plan: CoursePlan) => void })`

Copy (exact):
- Banner: "You're viewing a shared plan. Nothing has been saved. Your own plan is untouched."
- Buttons: "Discard" and "Save to this device".
- Confirm when the device plan isn't empty: "This replaces the plan saved on this device. Replace it?" with "Replace" / "Cancel".
- Ambiguous course: "{Name A} or {Name B}: pick one" with one button per candidate, inside the year column it belongs to.
- Unknown courses: "{n} course(s) in this link aren't in the current catalog and were left out."

- [ ] **Step 1: Build `SharedPlanView`** with four read-only `YearColumn`s (same grid as `ReviewStep`), the banner on top, the ambiguous pickers and the unknown note. "Save" is disabled until every ambiguous course is picked or the parent chooses "Leave it out" on each.
- [ ] **Step 2: Wire it in `PlannerWizard`.** `onDiscard` → `dismiss()`. `onSave(plan)` → `replacePlan(plan)` then `dismiss()`.
- [ ] **Step 3: Verify in the browser** (gc-browser, `op run --env-file=.env.local.tpl -- npm run dev`):
  - Build a plan with the wizard. Open `/terms`, then `/planner#p=1001H|1108|1003H|1004H`. Shared view shows; the 10th-grade column asks Journalism I or Philosophy & Composition; `localStorage['mhs-journey-plan']` is unchanged; the address bar has no hash.
  - Navigate away and back to `/planner`: your own plan shows.
  - Discard → wizard with your own plan. Re-open the link, pick Journalism I, Save, confirm → plan replaced and shows Journalism I in grade 10.
  - Paste `#s=geom-h|||` into the address bar while on `/planner` (hash-only change) → shared view appears.
  - Console: no new errors.
- [ ] **Step 4: Run** `npm test` and `npm run build` → both pass.
- [ ] **Step 5: Commit and push** `feat(planner): read-only shared-plan view with explicit save`. Push deploys to production; this is intended (fixes a live bug).
