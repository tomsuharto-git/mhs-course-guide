# Plan 2: Accounts Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A parent can sign in with Google, gets a family automatically, and can add, edit and remove children with a private photo, with family-only access enforced and tested in the database. All of it hidden from production behind a flag.

**Architecture:** Supabase (Auth + Postgres + Storage). SQL migrations in `supabase/migrations/`, run locally with the Supabase CLI and pushed to a new cloud project. Row-level security does all access control; the app talks to Supabase directly from client components with the publishable key. A Next 16 `proxy.ts` refreshes the session only on account routes, so catalog pages stay static.

**Tech Stack:** Supabase CLI 3.x (local stack on Docker via colima), `@supabase/supabase-js`, `@supabase/ssr`, Vitest (from Plan 1).

**Spec:** `thoughts/shared/design/2026-12-20_parent-accounts-design.md` (Signing in, Family and co-parents, Students, Children, Data model, Where it lives in the app, Testing).

**Depends on:** Plan 1 merged (Vitest exists).

## Global Constraints

- Cloud project: **new** project named `mhs-course-guide` in the personal Supabase organization "Playbook" (`ntxejzjihqrtkbhcmnmd`, Pro plan), region `us-east-2`. Never put tables in the Playbook project. Creating it costs ~$10/month: confirm with Tom immediately before creating.
- Env vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_ACCOUNTS_ENABLED`. Cloud values go in 1Password, Automation vault, item `env: mhs-course-guide (.env.local)` (add fields; never pass secrets as command arguments) and as `op://` refs in `.env.local.tpl`. The cloud secret key is not used by the app in this plan.
- `NEXT_PUBLIC_ACCOUNTS_ENABLED` is `"true"` locally and on Vercel Preview only. Production stays unset until Plan 6 (privacy policy) is done. When unset, no sign-in UI renders and `/account` returns 404.
- A parent belongs to at most one family. Max 6 children per family.
- Child fields: `display_name` 1–40 chars (required), `class_of` 2026–2040 (required), `photo_path` (optional).
- Photos: bucket `child-photos`, private, object path `{family_id}/{child_id}.jpg`, JPEG only, max 1 MB stored (client resizes to a 512 px centre-cropped square, quality 0.85). Input accepted: any image the browser can decode, up to 10 MB; otherwise show "That photo couldn't be read. Try a JPEG or PNG."
- Grade from class year: school year rolls over on **July 1**.
- Sign-in copy: button "Sign in"; under the Google button: "For MHS families. Students can sign in too; a parent can link you to your profile."
- Google OAuth app (Google Cloud console) and the Supabase dashboard Google provider are set up by Tom; the plan lists his exact steps. Redirect URLs: `http://localhost:3000/auth/callback` and the Vercel preview pattern.

## Review Focus

1. A user in family A tries to read/write family B's child, photo or membership by guessing ids. Must get nothing / an error. (Task 2 tests.)
2. A student member (role `student`, linked to child X) tries to read sibling Y, rename X, delete X, or upload X's photo. Must fail. (Task 2 tests, using a seeded student member since invites arrive in Plan 5.)
3. Signing in twice, or two tabs calling `ensure_family()` at once, must not create two families. (Task 2 test: call twice in parallel, one family.)
4. Signed-out visitor on `/planner` and `/courses`: no Supabase network call, no proxy work, pages still statically generated. (Task 3: build output still lists them as static; network panel check.)
5. Huge or odd photos (12 MB, HEIC on Chrome, PNG with transparency, portrait): rejected with the message above or stored as a ≤1 MB square JPEG. (Task 4 browser check.)

---

### Task 1: Local Supabase and schema

**Files:**
- Create: `supabase/config.toml` (via `supabase init`), `supabase/migrations/20261220000001_families_children.sql`, `src/lib/supabase/database.types.ts` (generated)
- Modify: `.gitignore` (add `supabase/.temp`, `supabase/.branches`), `CLAUDE.md` (Commands: `colima start`, `supabase start`, `npm test`)

**Interfaces:**
- Produces (SQL, used by every later plan):
  - Tables `families(id uuid pk default gen_random_uuid(), created_at timestamptz default now())`, `family_members(family_id uuid fk → families on delete cascade, user_id uuid fk → auth.users on delete cascade, role text check in ('parent','student'), child_id uuid null fk → children on delete cascade, joined_at, primary key (family_id, user_id), unique (user_id), check ((role = 'student') = (child_id is not null)))`, `children(id uuid pk, family_id uuid fk → families on delete cascade, display_name text check (char_length between 1 and 40), class_of int check (between 2026 and 2040), photo_path text null, created_at, updated_at)`
  - `is_family_parent(fid uuid) returns boolean`
  - `can_access_child(cid uuid) returns boolean`
  - `ensure_family() returns uuid` (RPC)
  - Storage bucket `child-photos` with policies

Policies (the security-critical part, exact):

```sql
-- helpers: security definer, stable, search_path = public
create function is_family_parent(fid uuid) returns boolean ... as $$
  select exists (select 1 from family_members
                 where family_id = fid and user_id = auth.uid() and role = 'parent') $$;
create function can_access_child(cid uuid) returns boolean ... as $$
  select exists (select 1 from children c join family_members m on m.family_id = c.family_id
                 where c.id = cid and m.user_id = auth.uid()
                   and (m.role = 'parent' or m.child_id = cid)) $$;

alter table families enable row level security;        -- select: is_family_parent(id). No client insert/update/delete.
alter table family_members enable row level security;  -- select: user_id = auth.uid() or is_family_parent(family_id). No client writes.
alter table children enable row level security;
  -- select: can_access_child(id)
  -- insert: with check is_family_parent(family_id)
  -- update: using is_family_parent(family_id) with check is_family_parent(family_id)
  -- delete: using is_family_parent(family_id)
-- trigger: before insert on children → raise if family already has 6 children
-- trigger: before update on children → raise if family_id changed; set updated_at = now()

-- ensure_family(): security definer. Take pg_advisory_xact_lock(hashtext(auth.uid()::text)),
-- return the caller's family_id if a family_members row exists, else insert a family and a
-- 'parent' member row and return the new id. Raise if auth.uid() is null.

-- storage: bucket 'child-photos' (public = false, file_size_limit 1048576, allowed_mime_types {image/jpeg})
-- object name '{family_id}/{child_id}.jpg'
-- select on storage.objects: bucket_id = 'child-photos'
--   and can_access_child(split_part(split_part(name, '/', 2), '.', 1)::uuid)
-- insert/update/delete: bucket_id = 'child-photos'
--   and is_family_parent(split_part(name, '/', 1)::uuid)
--   and exists (select 1 from children where id = split_part(split_part(name,'/',2),'.',1)::uuid
--               and family_id = split_part(name, '/', 1)::uuid)
```

Wrap the `::uuid` casts so a malformed object name returns false instead of erroring (a `try_uuid(text)` helper returning null on failure).

- [ ] **Step 1:** `colima start`, `supabase init`, `supabase start`. Expected: local API at `http://127.0.0.1:54321`, Studio at `:54323`.
- [ ] **Step 2:** Write the migration above. `supabase db reset` → applies cleanly.
- [ ] **Step 3:** `supabase gen types typescript --local > src/lib/supabase/database.types.ts`.
- [ ] **Step 4: Commit** `feat(accounts): families and children schema with row-level security`

### Task 2: Access-rule tests

**Files:**
- Create: `src/lib/supabase/rls.test.ts`, `src/lib/supabase/test-helpers.ts`
- Modify: `package.json` (script `"test:db": "vitest run src/lib/supabase"`), `vitest.config.ts` (exclude `src/lib/supabase/**` from the default `npm test` run, since it needs the local stack)

**Interfaces:**
- Consumes: local stack and the SQL from Task 1.
- Produces: `createTestUser(email: string): Promise<{ client: SupabaseClient<Database>; userId: string }>` (admin API with the local service key from `supabase status -o env`, password sign-in; local config enables email/password for tests only), `seedStudent(familyId: string, childId: string): Promise<SupabaseClient<Database>>` (inserts a `student` member row with the service client).

- [ ] **Step 1: Write the failing tests:**
  - `ensure_family creates one family per user, even in parallel`: `Promise.all` of two `rpc('ensure_family')` calls → same id; `families` count for the user = 1.
  - `parent sees only their own family's children`: A adds child; B `select * from children` → 0 rows; B `select` by A's child id → 0 rows.
  - `parent cannot write into another family`: B inserts a child with A's `family_id` → error; B updates/deletes A's child → 0 rows affected.
  - `seventh child is refused`: A inserts 6 → ok, 7th → error.
  - `family_id can't be moved`: A updates own child's `family_id` to B's → error.
  - `student sees only their own child`: student linked to X: select returns only X; update X `display_name` → 0 rows; delete X → 0 rows; select family_members → only own row.
  - `photos are family-only`: A uploads `{A}/{X}.jpg` → ok; B download → error; B upload to `{A}/{X}.jpg` → error; A upload to `{A}/{random-uuid}.jpg` → error; student linked to X downloads X → ok, uploads → error; object name `garbage` → error, not a 500.
- [ ] **Step 2: Run** `npm run test:db` → FAIL until the migration is right; fix the migration, not the tests.
- [ ] **Step 3: Run** `npm run test:db` → all PASS.
- [ ] **Step 4: Commit** `test(accounts): family and student access rules`

### Task 3: Sign-in wiring behind a flag

**Files:**
- Create: `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/proxy.ts`, `src/proxy.ts`, `src/app/auth/callback/route.ts`, `src/app/auth/error/page.tsx`, `src/lib/accounts-enabled.ts`, `src/components/account/AccountButton.tsx`
- Modify: `src/components/layout/Header.tsx` (render `<AccountButton />` at the end of desktop and mobile nav), `package.json` (`@supabase/supabase-js`, `@supabase/ssr`), `.env.local.tpl`

**Interfaces:**
- Produces:
  - `createClient(): SupabaseClient<Database>` in `client.ts` (browser, `createBrowserClient`)
  - `createClient(): Promise<SupabaseClient<Database>>` in `server.ts` (`createServerClient` with `cookies()` getAll/setAll)
  - `updateSession(request: NextRequest): Promise<NextResponse>` in `lib/supabase/proxy.ts`: follow the current Supabase Next.js example (create client, call `auth.getClaims()` immediately, return the response with cookies). **No redirect to a login page**: signed-out visitors may browse.
  - `src/proxy.ts`: `export async function proxy(req)` → `updateSession(req)`; `config.matcher = ['/account/:path*', '/kids/:path*', '/invite/:path*', '/auth/:path*']`
  - `accountsEnabled: boolean` = `process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === 'true'`
  - `AccountButton`: returns null unless `accountsEnabled`. Signed out: "Sign in" → `signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(location.pathname)}` } })`. Signed in: Google avatar (or initial) opening a menu with "Your family" (→ `/account`) and "Sign out".
  - `/auth/callback`: exchange code (Supabase example; `next` must start with `/`), then `rpc('ensure_family')`, then redirect to `next` (default `/account`). Failure → `/auth/error` ("Sign-in didn't complete. Try again.").
- Verify the Next 16 proxy file convention and the `@supabase/ssr` API against current docs (Context7) before writing; they changed in 2025–26.

- [ ] **Step 1: Tom's setup steps** (list these for him; don't do them): create a Google Cloud OAuth client (Web), authorised redirect `http://127.0.0.1:54321/auth/v1/callback` for local and `https://<ref>.supabase.co/auth/v1/callback` for cloud; paste client id/secret into the local `supabase/config.toml` env refs (`SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID/SECRET` via `op run`) and later the cloud dashboard.
- [ ] **Step 2: Implement** the files above.
- [ ] **Step 3: Verify:**
  - `npm run build`: `/`, `/courses`, `/courses/[id]`, `/tracks/[id]`, `/planner` still listed as static (○/●).
  - Browser, flag off: no "Sign in" anywhere; `/account` 404.
  - Browser, flag on, local stack: Sign in → Google → back on the page you started from, avatar shows; `family_members` has one row; sign in again → still one family. Sign out → "Sign in" again.
  - `/courses` signed out: no request to `127.0.0.1:54321` in the network list.
- [ ] **Step 4: Commit** `feat(accounts): Google sign-in behind NEXT_PUBLIC_ACCOUNTS_ENABLED`

### Task 4: Family page with children and photos

**Files:**
- Create: `src/lib/school-year.ts`, `src/lib/school-year.test.ts`, `src/lib/photo.ts`, `src/app/account/page.tsx`, `src/components/account/ChildCard.tsx`, `src/components/account/ChildForm.tsx`, `src/lib/accounts/children.ts`

**Interfaces:**
- Consumes: `createClient()` (browser), `accountsEnabled`, tables from Task 1.
- Produces:
  - `schoolYearEnd(today: Date): number` (year the current school year ends; rollover July 1)
  - `gradeForClassOf(classOf: number, today: Date): 9 | 10 | 11 | 12 | 'pre' | 'graduated'` (`12 - (classOf - schoolYearEnd(today))`, below 9 → `'pre'`, above 12 → `'graduated'`)
  - `resizeToSquareJpeg(file: File, size = 512, quality = 0.85): Promise<Blob>` (decode with `createImageBitmap`, centre-crop, canvas → `image/jpeg`; reject on decode failure or file > 10 MB)
  - `listChildren(): Promise<Child[]>`, `addChild(input: { displayName: string; classOf: number }): Promise<Child>`, `updateChild(id: string, input: Partial<{ displayName: string; classOf: number }>): Promise<Child>`, `deleteChild(id: string): Promise<void>` (also removes the photo), `setChildPhoto(child: Child, file: File): Promise<Child>`, `removeChildPhoto(child: Child): Promise<Child>`, `childPhotoUrl(child: Child): Promise<string | null>` (signed URL, 1 hour) — all in `children.ts`; `type Child = Database['public']['Tables']['children']['Row']`

- [ ] **Step 1: Write the failing tests** in `school-year.test.ts`:

```ts
expect(gradeForClassOf(2029, new Date('2026-06-30'))).toBe(9);
expect(gradeForClassOf(2029, new Date('2026-07-01'))).toBe(10);
expect(gradeForClassOf(2029, new Date('2026-12-20'))).toBe(10);
expect(gradeForClassOf(2031, new Date('2026-12-20'))).toBe('pre');
expect(gradeForClassOf(2026, new Date('2026-12-20'))).toBe('graduated');
expect(gradeForClassOf(2027, new Date('2027-06-30'))).toBe(12);
```

- [ ] **Step 2: Run** `npm test` → FAIL. Implement `school-year.ts`. **Run** → PASS.
- [ ] **Step 3: Build `/account`.** 404 when the flag is off. Signed out: "Sign in to save plans for your children" + Sign in. Signed in: "Your family" heading, a card per child (photo or initial, name, "Grade 10 · Class of 2029" / "Not yet at MHS · Class of 2031"), "Add a child" (hidden at 6). `ChildForm` fields: "Name or nickname — only your family sees it" (required), "What grade are they in?" as buttons 9/10/11/12 with their class year under each, plus "Not yet at MHS" which reveals a class-year select (current+4 … current+8), and an optional photo picker with a round preview. Edit and delete on each card; delete asks "Delete {name}'s profile? This removes their plan, grades and photo. It can't be undone." Style per CLAUDE.md conventions.
- [ ] **Step 4: Verify in the browser** (flag on, local stack): add 2 children with photos (one large JPEG, one PNG, one portrait phone photo); edit a name and class year; replace and remove a photo (old file gone from the bucket in Studio); delete a child (row and file gone); try a 12 MB file and a non-image → the error copy. Network: photo URLs are signed (`token=` param), the bucket isn't public.
- [ ] **Step 5: Run** `npm test`, `npm run test:db`, `npm run build` → all pass.
- [ ] **Step 6: Commit and push** `feat(accounts): family page with children and private photos`. Flag is off in production, so the live site is unchanged.

### Task 5: Cloud project (free plan, Tom's call 2026-12-20)

**Files:**
- Modify: `.env.local.tpl` (add `op://Automation/env: mhs-course-guide (.env.local)/NEXT_PUBLIC_SUPABASE_URL` and `.../NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`)
- Create: `src/app/api/keepalive/route.ts`, `vercel.ts` or `vercel.json` schedule entry, `scripts/backup-supabase.sh`, a launchd plist on the mini (outside the repo; documented in CLAUDE.md)

- [ ] **Step 1 (Tom):** create a free Supabase organization "MHS Course Guide". Then create project `mhs-course-guide` in it, region `us-east-2`, after `get_cost` confirms $0. **Done 2026-12-20:** ref `udyyndzkkppbzjcrilco`, region `us-east-1` (ruling: same region as the site's Vercel functions, iad1), migrations pushed, email sign-in off, redirect allow-list set, Vercel env set, backup scheduled.
- [ ] **Step 2:** `supabase link --project-ref <ref>`, `supabase db push` (Tom's go-ahead given with "Proceed with the free plan"). Check in the dashboard that RLS is on for all three tables and the bucket is private; run `get_advisors` (security) → no RLS warnings.
- [ ] **Step 3 (Tom):** enable the Google provider in the dashboard with the OAuth client; redirect allow-list uses wildcard patterns because `redirectTo` carries `?next=`: `https://mhs-course-guide.vercel.app/auth/callback**`, the Vercel preview pattern `https://mhs-course-guide-*-<team>.vercel.app/auth/callback**`, `http://localhost:3000/**`, `http://localhost:3100/**`.
- [ ] **Step 4:** save URL and publishable key into the 1Password item (template-file method, never as arguments); add them plus `NEXT_PUBLIC_ACCOUNTS_ENABLED=true` to Vercel **Preview** env only. Add the URL and key (not the flag) to Production too, so the keep-alive can run.
- [ ] **Step 5: Keep-alive.** `GET /api/keepalive` makes one head-only count request on `families` with the publishable key (RLS returns 0 rows; the request still reaches the database) and returns 204; it works with the accounts flag off. Daily schedule (Vercel Schedules, Hobby allows daily). Unit-test the route with a mocked client. `// TODO(perf): drop this if the project moves to Pro`.
- [ ] **Step 6: Weekly backup on the mini.** `scripts/backup-supabase.sh`: `supabase db dump --data-only` and `--schema-only` plus a download of every `child-photos` object, into `~/Backups/mhs-course-guide/<date>/` (chmod 700), keep the last 8. DB password and service key read from 1Password Automation at run time, never stored. launchd weekly; logs to `~/Library/Logs/mhs-backup.log`. Run it once by hand and check the files.
- [ ] **Step 7:** open a preview deployment, sign in with Google, add a child with a photo. Confirm production shows no sign-in and `/api/keepalive` returns 204.
- [ ] **Step 8: Commit and push** `chore(accounts): free cloud project, keep-alive and weekly backup`

---

## Plans still to write (after this one lands)

- **Plan 3:** a child's saved plan: enrollments table (with name/credits/level copies), wizard and year columns writing to the active child, child switcher in the header, year states, Confirmed, custom courses, contract-honors level, "add this device's plan as a child" offer, shared link "Save as a new child".
- **Plan 4:** grades and GPA: grades table with `updated_by`, entry UI per term, final-grade rule and GPA with the screenshot examples as tests, projected vs finished GPA.
- **Plan 5:** co-parent and student invites (invite links, joining with an existing family, leaving, parent removes student).
- **Plan 6:** privacy policy rewrite, account deletion and download, four-year inactivity cleanup job, turn the flag on in production.
