# Plan 5: Co-parent and Student Invites Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A parent can invite a second parent into the family, or link a student's own Google login to one child's profile, with a single-use link; linked students see and edit only their own child.

**Architecture:** One migration adds member names, a `family_invites` table and six server functions (`create_invite`, `invite_preview`, `accept_invite`, `revoke_invite`, `leave_family`, `remove_student`). Every invite rule (token, expiry, single use, who may join, moving children) lives in those functions, tested against the local stack. The browser gets a small family library, an `/invite` page, member and invite controls on `/account`, a student view without parent controls, and "by <name>" on grade changes.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind 4, Supabase (`@supabase/ssr`, Postgres RLS, Storage), Vitest 4 (`npm test`, `npm run test:db`).

**Spec:** `thoughts/shared/design/2026-12-20_parent-accounts-design.md` (sections "Family and co-parents", "Students", "Data model"). Read `CLAUDE.md` first: it describes the flag, the bundle rule and the existing account code.

## Global Constraints

- Production keeps accounts off. All new UI sits behind `process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === "true"` with `next/dynamic`, like `src/app/account/page.tsx`. Check after the build with the flag unset: `grep -rl GoTrueClient .next/static/chunks` finds nothing.
- "The link is single-use and expires in 7 days." "An open invite can be revoked." Student invites are for a specific child, same rules.
- "A member cannot remove another member in this version." Exception: "Parents can remove a student member, unlike other parents."
- "A parent belongs to one family in this version." (`family_members.user_id` is unique.)
- "Invited parent already has a family: joining moves the invitee's children into the inviting family. Nothing is deleted. If the same child now appears twice, both stay. The invitee's old, now-empty family is removed." The same rule applies to a student who made their own family first.
- "A linked student can: see their own child profile only (plan, grades, GPA, photo); edit their plan; enter and edit grades." "A linked student cannot: see siblings, see family settings or members, invite or remove anyone, delete the child profile, or delete the family."
- "A student who leaves (or is removed by a parent) loses access; the child profile and its data stay with the family."
- Anti-goal: "One family can ever see another family's child, grades or photo. Access is enforced in the database, not only in page code."
- Anti-goal: "A parent loses data silently. No sign-in, merge, invite or sync step overwrites a plan or grades without an explicit choice."
- Max 6 children per family (existing trigger and `MAX_CHILDREN`).
- Database functions: `security definer`, `set search_path = ''`, executable by `authenticated` only (revoke from `public, anon`). Policy helpers stay in schema `private`. Grants start from nothing (see the families migration).
- Copy: plain, no em dashes. Fonts and colours follow the existing account pages.
- Deferred work goes in code as `// TODO(category): …`.

## Decisions this plan makes (the design leaves them open)

- **The token travels in the URL fragment, not the path:** `/invite#<token>`. A fragment never reaches the server, Vercel logs or a Referer header. The page moves it into `sessionStorage` (`mhs-invite-token`) and clears the address bar before anything else, so sign-in (whose `next` carries the hash) never carries the token. Only a SHA-256 hash is stored in the database; the plain token is shown once, at creation.
- **Tokens use built-ins only:** two `gen_random_uuid()` values with dashes removed (64 hex characters), hashed with `sha256()`. No pgcrypto dependency.
- **Who can be moved:** joining moves the caller's old family only when the caller is its sole member. Anyone sharing a family with someone else is refused and nothing changes; they leave first.
- **Photos on a move:** child photos live at `{family_id}/{child_id}.jpg`, which changes on a move, and storage can't be renamed from SQL. The browser downloads the caller's own children's photos before accepting and re-uploads them to the new path after. If a re-upload fails, the child keeps no photo and the page says so. The old object stays behind unreadable (no child row matches its path); it joins the existing `TODO(security)` for orphaned photos.
- **Leaving:** the last parent of a family cannot leave in this version (account deletion is Plan 6). Leaving gives the caller a new empty family at once (inside `leave_family`), so no page meets a user without a family.
- **Names:** `family_members` gains `display_name` and `email`, copied from the sign-in token by `ensure_family` (refreshed on every sign-in) and by `accept_invite`. Parents see every member; a student sees only their own row, so a student's grade page says "by you" or "by a parent".
- **Open invites per family:** at most 10.
- **One page reload after joining or leaving** (`location.assign`), so the per-child plan and grade caches start clean.

## Review Focus

1. **The same link opened twice, or in two tabs at once.** One join succeeds; the other gets "already used" and changes nothing. Test: Task 1, "accepting the same token twice concurrently admits one user".
2. **A parent who already shares a family with a co-parent opens a new invite.** Refused with nothing moved or deleted, in either family. Test: Task 1, "a caller who shares a family is refused and nothing moves".
3. **A removed or departed student keeps an old tab open.** Every read and write of the child, its enrollments, grades and photo is refused from then on. Test: Task 1, "a removed student loses access to the child, its plan, grades and photo".
4. **A move would push the inviting family past 6 children.** Refused before anything changes. Test: Task 1, "joining that would exceed 6 children is refused".
5. **A student opening `/account` or the planner.** No add, edit, delete, invite, member list or "new child" offers appear, and the database would refuse them anyway. Tests: Task 4, "a student sees only their child and no parent controls" and "the planner shows no new-child offers to a student"; Task 1 covers the database side.

---

### Task 1: Invites in the database

**Files:**
- Create: `supabase/migrations/20261223000001_invites.sql`
- Create: `src/lib/supabase/invites.rls.test.ts`
- Modify: `src/lib/supabase/database.types.ts` (regenerate)
- Modify: `scripts/backup-supabase.sh` (manifest line `rows.family_invites`), `scripts/restore-supabase.sh` (count it like the others), `src/lib/supabase/backup-scripts.test.ts` if it lists the manifest keys
- Modify: `src/lib/supabase/test-helpers.ts` only if a helper is needed (for example a client signed in as a given user with a `full_name`)

**Interfaces:**
- Consumes: `private.is_family_parent(uuid)`, `private.can_access_child(uuid)`, `public.ensure_family()`, tables `families`, `family_members`, `children`.
- Produces (RPC names, argument names and return shapes the browser uses):
  - `create_invite(p_role text, p_child_id uuid default null) returns jsonb` → `{ "id": uuid, "token": text, "expires_at": timestamptz }`
  - `invite_preview(p_token text) returns jsonb` → `{ "role": "parent"|"student", "inviter_name": text|null, "child_name": text|null, "moves_children": int, "status": "ok"|"expired"|"used"|"revoked"|"invalid"|"already_member"|"shared_family"|"too_many_children" }`
  - `accept_invite(p_token text) returns jsonb` → `{ "family_id": uuid, "role": text, "child_id": uuid|null, "moved_child_ids": uuid[] }`
  - `revoke_invite(p_invite_id uuid) returns void`
  - `leave_family() returns uuid` (the caller's new family id)
  - `remove_student(p_user_id uuid) returns void`
  - Table `family_invites` readable by parents of the family, columns `id, family_id, role, child_id, created_by, created_at, expires_at, used_by, used_at, revoked_at` (never `token_hash`).
  - Columns `family_members.display_name text null`, `family_members.email text null`.

Error messages, raised `P0001` with exactly this text (the browser maps them):

| Message | When |
|---|---|
| `This invite link is not valid.` | No invite has that token |
| `This invite link has expired.` | `expires_at <= now()` |
| `This invite link has already been used.` | `used_at` is set |
| `This invite was cancelled.` | `revoked_at` is set |
| `You are already in this family.` | Caller is already a member of the invite's family. The invite is not used up |
| `You share a family with someone else. Leave it before joining another.` | Caller's current family has another member |
| `Joining would give the family more than 6 children.` | Moved children plus the family's would exceed 6 |
| `A family can have at most 10 open invites.` | Creating an 11th open (unused, unrevoked, unexpired) invite |
| `You are the only parent in this family.` | `leave_family` by the last parent |
| `That student is not in your family.` | `remove_student` on anyone who isn't a student member of the caller's family |

A caller who isn't a parent of the family gets `42501` from `create_invite`, `revoke_invite` and `remove_student`, before anything else is checked, and learns nothing about the invite or the other user.

- [ ] **Step 1: Write the failing access tests in `src/lib/supabase/invites.rls.test.ts`**

Follow the style of `grades.rls.test.ts` (real local stack, users from `test-helpers.ts`, cleanup after). Each test name below is a `test(...)`; assert both the error and that nothing changed (read back with `serviceClient()`).

```ts
// create
test('a parent creates a parent invite: 64-hex token, 7-day expiry, only the hash stored')
  // token matches /^[0-9a-f]{64}$/; expires_at within a minute of now()+7 days;
  // service read of family_invites.token_hash = sha256 hex of the token, and no column holds the token
test('a student invite needs a child in the same family')            // other family's child → 42501 or P0001, nothing inserted
test('a student, an outsider and anon cannot create invites')        // 42501 / anon no execute
test('an 11th open invite is refused')                               // 'A family can have at most 10 open invites.'
test('parents read their invites without token_hash; students and outsiders read none')
  // select('token_hash') by a parent errors (no column grant)

// preview
test('invite_preview reports ok with inviter and child names, and changes nothing')
test('invite_preview reports expired, used, revoked and invalid')

// accept
test('a new user joins as a parent and sees the family, its children and members')
test('a new user joins as a student and sees only that child')       // sibling invisible; family_members shows own row only; families row invisible
test('accepting the same token twice concurrently admits one user')  // Promise.all of two users; exactly one success, other 'already been used'
test('expired, revoked and used tokens are refused and change nothing')
test('a member of the family is refused and the invite stays open')  // 'You are already in this family.'; used_at still null
test('joining moves the sole member\'s children and deletes the old family')
  // invitee had 2 children with enrollments and grades → all now under the new family_id,
  // enrollments and grades intact, old families row gone, moved_child_ids lists both
test('a caller who shares a family is refused and nothing moves')    // invitee family has a co-parent
test('a linked student in another family is refused')                // same message
test('joining that would exceed 6 children is refused')              // target has 5, invitee has 2
test('accept records the joiner\'s name and email from the sign-in token')

// revoke, remove, leave
test('a parent revokes an open invite; it can no longer be accepted')
test('a parent cannot remove another parent')                        // remove_student on a parent → 'That student is not in your family.'
test('a removed student loses access to the child, its plan, grades and photo')
  // after remove_student: select child, enrollments, grades → empty; save_enrollments → 42501;
  // storage download of the photo → error; the student now has their own empty family
test('a student leaves: access ends, the child and its data stay')
test('the last parent cannot leave')
test('a parent leaves a two-parent family and gets a new empty family')
test('ensure_family refreshes the caller\'s display name and email')
```

- [ ] **Step 2: Run them to see them fail**

Run: `supabase db reset && npm run test:db -- invites`
Expected: FAIL (functions and table don't exist).

- [ ] **Step 3: Write `supabase/migrations/20261223000001_invites.sql`**

Contents, in order:

1. `family_members`: add `display_name text null check (char_length(display_name) <= 80)` and `email text null check (char_length(email) <= 320)`. Backfill from `auth.users` (`raw_user_meta_data->>'full_name'`, else `->>'name'`, and `email`). No client grants change on `family_members` (still select only).
2. Replace `public.ensure_family()` so that, after finding or creating the membership, it sets the caller's own `display_name` and `email` from `auth.jwt()` (`user_metadata.full_name`, else `user_metadata.name`; `email`). Keep its lock and return value.
3. Table `public.family_invites`:
   `id uuid pk default gen_random_uuid()`, `family_id uuid not null references families on delete cascade`, `role text not null check (role in ('parent','student'))`, `child_id uuid null`, composite FK `(child_id, family_id)` → `children (id, family_id)` `on delete cascade`, `check ((role = 'student') = (child_id is not null))`, `token_hash text not null unique`, `created_by uuid not null references auth.users on delete cascade`, `created_at timestamptz not null default now()`, `expires_at timestamptz not null`, `used_by uuid null references auth.users on delete set null`, `used_at timestamptz null`, `revoked_at timestamptz null`. Index on `family_id`.
   RLS on. Policy: parents of the family select (`private.is_family_parent(family_id)`). Grants: revoke all from `anon, authenticated, public`; `grant select (id, family_id, role, child_id, created_by, created_at, expires_at, used_by, used_at, revoked_at)` to `authenticated`; all to `service_role`. No client insert, update or delete.
4. `children_before_update`: allow a `family_id` change only when `current_setting('mhs.moving_children', true) = 'on'`, which only `accept_invite` sets (`set_config(..., true)`, transaction-local). Clients can't reach it: they have no update grant on `family_id`. When moving, also set `photo_path = null` (the old path would break `children_photo_path_check`).
5. Functions (all `security definer`, `set search_path = ''`, `language plpgsql`):
   - `private.invite_token_hash(p_token text) returns text` = `encode(sha256(convert_to(p_token, 'UTF8')), 'hex')`. Not exposed.
   - `create_invite`: 42501 unless the caller is a parent of their family; validate role and child (student invite: child must be in the caller's family, else 42501); count open invites (lock per family as in `children_enforce_limit`); token = `replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')`; insert with `expires_at = now() + interval '7 days'`; return id, token, expires_at.
   - `invite_preview`: signed-in only; looks up by hash; returns the status the accept would hit (same order of checks as below, but no lock and no writes). `inviter_name` = the creator's `family_members.display_name` (null if they left); `child_name` = the child's `display_name` for student invites; `moves_children` = how many children the caller's family holds when the caller is its sole member, else 0.
   - `accept_invite`, in this order:
     1. Caller signed in (else 42501).
     2. Find the invite by hash `for update` (row lock: this is what makes concurrent accepts single-use). Not found → `not valid`; revoked → `cancelled`; used → `already been used`; expired → `expired`.
     3. Caller's current membership (`for update`). Same family → `already in this family` (the invite stays open).
     4. Caller's old family has any other member → `share a family with someone else`.
     5. Count the old family's children; if the target family's count plus that exceeds 6 → `more than 6 children`. Lock the target family the same way `children_enforce_limit` does.
     6. Move children: `set_config('mhs.moving_children', 'on', true)`, update `children.family_id` to the target, collect their ids.
     7. Delete the caller's old membership row and old family (now empty).
     8. Insert the membership (`role` and `child_id` from the invite; `display_name`, `email` from `auth.jwt()`).
     9. Mark the invite used (`used_by`, `used_at = now()`).
     10. Return family id, role, child id, moved ids.
   - `revoke_invite`: 42501 unless the caller is a parent of the invite's family; set `revoked_at = now()` if not used and not already revoked; otherwise do nothing.
   - `leave_family`: refuse the last parent; delete the caller's membership; create and return a new family with the caller as parent (reuse the body of `ensure_family`, refreshing name and email).
   - `remove_student`: 42501 unless the caller is a parent; target must be a `student` member of the caller's family, else `That student is not in your family.`; delete that membership and give the removed user a new empty family (same as `leave_family` does for itself).
6. Grants: revoke all on each function from `public, anon`; grant execute to `authenticated` (not `private.invite_token_hash`).
7. A `DO` block that fails the migration if any of the new public functions is executable by `anon` (same pattern as the earlier migrations' checks).

- [ ] **Step 4: Regenerate types and run the tests**

Run: `supabase db reset && supabase gen types typescript --local > src/lib/supabase/database.types.ts && npm run test:db`
Expected: all access tests pass, including the 86 from earlier plans.

- [ ] **Step 5: Backups count invites**

Add `rows.family_invites` to the manifest in `scripts/backup-supabase.sh` and its count in `scripts/restore-supabase.sh`. Run `npm test -- backup-scripts` and the local backup/restore test if it exists.
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20261223000001_invites.sql src/lib/supabase/invites.rls.test.ts src/lib/supabase/database.types.ts scripts/backup-supabase.sh scripts/restore-supabase.sh src/lib/supabase/backup-scripts.test.ts src/lib/supabase/test-helpers.ts
git commit -m "feat(invites): family invites, joining, leaving and removing students in the database"
```

---

### Task 2: Family library and membership hook

**Files:**
- Create: `src/lib/accounts/family.ts`, `src/lib/accounts/family.test.ts`
- Create: `src/lib/accounts/use-membership.ts`, `src/lib/accounts/use-membership.test.ts`

**Interfaces:**
- Consumes: Task 1 RPCs and columns; `createClient` from `@/lib/supabase/client`; `listChildren`, `childPhotoPath`, `Child` from `children.ts`.
- Produces:
  ```ts
  export type Role = 'parent' | 'student';
  export type Membership = { userId: string; familyId: string; role: Role; childId: string | null };
  export type Member = { userId: string; role: Role; childId: string | null; name: string | null; email: string | null; joinedAt: string };
  export type OpenInvite = { id: string; role: Role; childId: string | null; createdAt: string; expiresAt: string };
  export type InvitePreview = { role: Role; inviterName: string | null; childName: string | null; movesChildren: number;
    status: 'ok' | 'expired' | 'used' | 'revoked' | 'invalid' | 'already_member' | 'shared_family' | 'too_many_children' };
  export type JoinResult = { familyId: string; role: Role; childId: string | null; photosLost: number };

  export async function getMembership(): Promise<Membership>          // own family_members row
  export async function listMembers(): Promise<Member[]>              // parents: all; students: themselves
  export async function listOpenInvites(): Promise<OpenInvite[]>      // unused, unrevoked, unexpired, newest first
  export async function createInvite(role: Role, childId?: string): Promise<{ url: string; expiresAt: string }>
  export async function revokeInvite(id: string): Promise<void>
  export async function removeStudent(userId: string): Promise<void>
  export async function leaveFamily(): Promise<void>
  export async function previewInvite(token: string): Promise<InvitePreview>
  export async function acceptInvite(token: string): Promise<JoinResult>
  export function inviteUrl(origin: string, token: string): string   // `${origin}/invite#${token}`
  export function familyErrorMessage(err: unknown): string
  export const INVITE_TOKEN_KEY = 'mhs-invite-token';

  // use-membership.ts
  export function useMembership(): { membership: Membership | null; loading: boolean; error: boolean; reload: () => Promise<void> }
  ```

- [ ] **Step 1: Write the failing tests** (mock the Supabase client the way `children.test.ts` and `grades.test.ts` do)

```ts
test('inviteUrl puts the token in the fragment', () => {
  expect(inviteUrl('https://x.test', 'ab12')).toBe('https://x.test/invite#ab12');
});
test('createInvite returns a fragment URL and the expiry')
test('familyErrorMessage passes the database messages through unchanged')
  // each P0001 text from the Task 1 table maps to itself
test('familyErrorMessage turns 42501 into "Only parents can do that." and anything else into "Something went wrong. Try again."')
test('acceptInvite downloads own photos first, then re-uploads them to the new path and saves photo_path')
  // before: child {id:'c1', family_id:'old', photo_path:'old/c1.jpg'}; rpc returns moved_child_ids ['c1'], family_id 'new'
  // expect download('old/c1.jpg') called before rpc('accept_invite'); upload('new/c1.jpg', blob, {upsert:true});
  // update children set photo_path 'new/c1.jpg' where id 'c1'; result.photosLost === 0
test('acceptInvite counts a failed re-upload in photosLost and does not throw')
test('acceptInvite does not download photos when the preview says nothing moves')  // movesChildren 0 → no listChildren call
test('useMembership loads the caller\'s row and reports errors without throwing')
```

- [ ] **Step 2: Run to see them fail**

Run: `npm test -- src/lib/accounts/family src/lib/accounts/use-membership`
Expected: FAIL (modules missing).

- [ ] **Step 3: Implement both files**

`acceptInvite(token)`: call `previewInvite` first; if `movesChildren > 0`, list the caller's children with a `photo_path` and download each blob (a failed download counts toward `photosLost`, keep going). Then call `accept_invite`. Then for each moved child that had a blob, upload to `childPhotoPath({ family_id: newFamilyId, id })` with `upsert: true` and update its `photo_path`; count failures in `photosLost`. Never retry the RPC. When the invite is a student invite, skip the re-upload (a student can't write photos or child rows) and count each moved photo in `photosLost`.

- [ ] **Step 4: Run the tests**

Run: `npm test -- src/lib/accounts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/accounts/family.ts src/lib/accounts/family.test.ts src/lib/accounts/use-membership.ts src/lib/accounts/use-membership.test.ts
git commit -m "feat(invites): browser library for members, invites, joining and leaving"
```

---

### Task 3: The `/invite` page

**Files:**
- Create: `src/app/invite/page.tsx` (flag-gated, `robots: { index: false }`, title "Join a family | MHS Course Guide")
- Create: `src/components/account/InvitePage.tsx`, `src/components/account/InvitePage.test.tsx`

**Interfaces:**
- Consumes: `previewInvite`, `acceptInvite`, `familyErrorMessage`, `INVITE_TOKEN_KEY` (Task 2); `GoogleSignIn`.
- Produces: the page `/invite`. Nothing else depends on it.

States and exact copy (heading in Bebas Neue like `/account`):

| State | Heading | Body | Actions |
|---|---|---|---|
| No token in hash or session storage | This link isn't complete | Ask the person who invited you to send the whole link again. | none |
| Signed out | You've been invited | Sign in with Google to see the invite. | `GoogleSignIn` |
| `ok`, parent invite | Join {inviterName}'s family | You'll see and edit the same children's plans and grades. (`inviterName` null → "Join this family") | Join · Not now |
| `ok`, student invite | Link your login to {childName}'s profile | You'll see your own plan, grades and GPA, and can edit them. {inviterName} and other parents in the family will see your changes. | Link my login · Not now |
| `ok` and `movesChildren > 0` | (as above) plus: | The {n} profile(s) you made will move into this family, with their plans and grades. Nothing is deleted. | (as above) |
| `expired` / `used` / `revoked` / `invalid` | This invite can't be used | The matching message from the Task 1 table, then: Ask for a new link. | none |
| `already_member` | You're already in this family | | Go to your family (link `/account`) |
| `shared_family` / `too_many_children` | You can't join yet | The matching message from the Task 1 table. | Go to your family |
| Joined | (navigates) | `location.assign('/account')` for a parent, `/planner` for a student. If `photosLost > 0`, first store a one-line notice in `sessionStorage` (`mhs-join-notice`): "{n} photo(s) couldn't be moved. Add them again from Your family." `/account` shows and clears it. | |

"Not now" goes to `/` and clears the stored token. A failed accept shows `familyErrorMessage(err)` in a `role="alert"` line and keeps the buttons.

- [ ] **Step 1: Write the failing tests in `InvitePage.test.tsx`** (mock `family.ts` and the Supabase session)

```ts
test('moves the token from the hash into session storage and clears the address bar before rendering')
  // location.hash '#ab…'; after mount: sessionStorage[INVITE_TOKEN_KEY] === token, history.replaceState called with '/invite'
test('signed out: shows the sign-in button and the token is not in the address bar')
test('a parent invite shows the inviter name and Join')
test('a student invite names the child')
test('says how many profiles will move when movesChildren > 0')
test('each refused status shows its message and no Join button')
test('Join calls acceptInvite once, clears the token and navigates by role')   // double click → one call
test('a lost photo leaves the join notice for /account')
test('Not now clears the token and goes home')
```

- [ ] **Step 2: Run to see them fail**

Run: `npm test -- InvitePage`
Expected: FAIL.

- [ ] **Step 3: Implement `InvitePage` and the route**

The route mirrors `src/app/account/page.tsx` (inline flag check, `next/dynamic`, `notFound()` when off). `src/proxy.ts`'s matcher already includes `/invite/:path*`; confirm it matches `/invite` and leave it.

- [ ] **Step 4: Run the tests and the flag-off check**

Run: `npm test -- InvitePage && env -u NEXT_PUBLIC_ACCOUNTS_ENABLED npm run build && ! grep -rl GoTrueClient .next/static/chunks`
Expected: PASS, build passes, grep finds nothing.

- [ ] **Step 5: Commit**

```bash
git add src/app/invite/page.tsx src/components/account/InvitePage.tsx src/components/account/InvitePage.test.tsx
git commit -m "feat(invites): /invite page to preview and accept an invite"
```

---

### Task 4: Members, invites and the student view

**Files:**
- Create: `src/components/account/FamilyMembers.tsx`, `src/components/account/FamilyMembers.test.tsx`
- Modify: `src/components/account/FamilyPage.tsx`, `src/components/account/FamilyPage.test.tsx`
- Modify: `src/components/account/ChildCard.tsx` (hide Edit and Delete when `canEdit` is false)
- Modify: `src/components/account/AccountMenu.tsx`, `src/components/account/AccountMenu.test.tsx`
- Modify: `src/components/wizard/AccountPlanner.tsx`, `src/components/wizard/AccountPlanner.test.tsx`

**Interfaces:**
- Consumes: Task 2 (`useMembership`, `listMembers`, `listOpenInvites`, `createInvite`, `revokeInvite`, `removeStudent`, `leaveFamily`, `familyErrorMessage`, types).
- Produces: `ChildCard` prop `canEdit?: boolean` (default true). `FamilyMembers` props `{ membership: Membership; children: Child[] }`.

What a parent sees on `/account`, below the children (headings in Bebas Neue, same sizes as "Your family"):

- **Family members**: one row per member: name (or email when no name), email in muted text, "Parent", or "Student · {child name}", "(you)" on the caller's row. Students have a "Remove" button; confirm text: "Remove {name}? They lose access to {child}'s profile. The profile and its data stay." Buttons: Remove · Cancel.
- **Invite**: "Invite a parent" button, and a select of children with "Link a student login" button. After creating: a box with the URL in a read-only field, a "Copy link" button ("Copied" for 2 s), and: "Send this link to the person you're inviting. It works once and expires in 7 days. You won't see it again here; if it's lost, cancel it and make a new one."
- **Open invites**: one row each: "Parent invite" or "Student invite · {child name}", "expires {date}", and "Cancel invite" (calls `revokeInvite`, then reloads the list). Hidden when there are none.
- **Leave this family** (only when there are at least two parents): confirm "Leave this family? You'll lose access to these children. They stay with the family." Then `leaveFamily()` and `location.assign('/account')`.
- If `sessionStorage['mhs-join-notice']` is set, show it once in the existing notice box and remove it.

What a student sees on `/account`:

- Heading "Your profile" instead of "Your family".
- Their one child card, with no Edit and no Delete. No "Add a child", no members, no invites.
- "Unlink my login": confirm "Unlink your login from {child}'s profile? You'll lose access to it. The profile and its data stay with your family." Then `leaveFamily()` and `location.assign('/account')`.

Elsewhere for a student:

- `AccountMenu`: the first link reads "Your profile".
- `AccountPlanner`: no `DevicePlanOffer`, no `NewChildFromPlan` (the shared-plan "Save as a new child" action is not offered), and no `AddChildBar`. While membership is loading, show none of them.

Remove the `TODO(auth)` in `FamilyPage.tsx` that this task resolves.

- [ ] **Step 1: Write the failing tests**

```ts
// FamilyMembers.test.tsx
test('lists members with role, child and (you)')
test('Remove appears only on student rows and asks first')
test('Invite a parent shows a copyable fragment link once')
test('Link a student login sends the chosen child')
test('Cancel invite revokes and reloads the list')
test('Leave this family appears only with two or more parents')
// FamilyPage.test.tsx
test('a student sees only their child and no parent controls')   // heading "Your profile"; no Add/Edit/Delete; no members
test('the join notice shows once and is cleared')
// AccountMenu.test.tsx
test('a student\'s menu says Your profile')
// AccountPlanner.test.tsx
test('the planner shows no new-child offers to a student')
```

- [ ] **Step 2: Run to see them fail**

Run: `npm test -- src/components/account src/components/wizard/AccountPlanner`
Expected: FAIL.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run all unit tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/account src/components/wizard/AccountPlanner.tsx src/components/wizard/AccountPlanner.test.tsx
git commit -m "feat(invites): members and invites on the family page; students see only their profile"
```

---

### Task 5: Who changed a grade

**Files:**
- Modify: `src/lib/accounts/family.ts` and `family.test.ts` (`changedByLabel`)
- Modify: `src/lib/accounts/grades.ts` (load `updated_by` with each grade if it doesn't already), `src/lib/grades/use-child-grades.ts` only if it drops the field
- Modify: `src/components/grades/CourseGradeRow.tsx`, `src/components/grades/GradesPage.tsx`, and their tests

**Interfaces:**
- Consumes: `useMembership`, `listMembers` (Task 2).
- Produces: `changedByLabel(updatedBy: string | null, me: string, members: Member[]): string | null` in `src/lib/accounts/family.ts`.

Rules for the label after "Last changed {time}":
- `updatedBy === me` → "by you".
- A member in `members` with a name → "by {first word of name}"; with only an email → "by {email}".
- Otherwise (a student viewing a parent's change, or a member who left) → "by a parent" if the caller is a student, else no label.
- `updatedBy` null → no label.

- [ ] **Step 1: Write the failing tests**

```ts
test('changedByLabel: me, a named member, an email-only member, unknown for a student, unknown for a parent, null')
  // ('u1','u1',[]) → 'by you'; ('u2','u1',[{userId:'u2',name:'Jane Doe',…}]) → 'by Jane';
  // ('u3','u1',[{userId:'u3',name:null,email:'p@x.test',…}]) → 'by p@x.test'
test('the grade row shows "Last changed … by Jane" for the newest grade')
```

- [ ] **Step 2: Run to see them fail**

Run: `npm test -- src/lib/accounts/family src/components/grades`
Expected: FAIL.

- [ ] **Step 3: Implement.** The label uses the `updated_by` of the newest grade row, the one "Last changed" already uses. `GradesPage` loads members once and passes them down. Replace the `TODO(auth)` in `CourseGradeRow.tsx` with the feature; add `// TODO(ui): show who changed a course in the planner (design: "every grade and course change records who made it").` in `CourseSlot.tsx`.

- [ ] **Step 4: Run all unit tests**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/accounts src/lib/grades src/components/grades src/components/journey/CourseSlot.tsx
git commit -m "feat(grades): say who made the latest grade change"
```

---

### Task 6: Docs

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1:** Add `/invite` to the Pages table ("Signed-in only, flag-gated. Preview and accept a family invite; the token is in the URL fragment"). Under "How the planner stores data", add a short Invites paragraph: table `family_invites` (hash only, 7 days, single use, max 10 open), the six functions, the move rule (sole member only, children and their plans and grades move, photos re-uploaded by the browser, old family deleted), last parent can't leave, parents can remove students only, member names copied from Google at sign-in. Under the code map, add `src/lib/accounts/family.ts` and `use-membership.ts`.

- [ ] **Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: CLAUDE.md covers invites, members and students"
```

---

After the final review, the controller applies `20261223000001_invites.sql` to the cloud (dry run, then psql in one transaction with `ON_ERROR_STOP`, then compare functions, policies and columns with local) and checks that anon can't execute the new functions or read `family_invites`. Then a preview check with Tom's Google account: create a parent invite, see it listed, cancel it, and confirm the cancelled link shows "This invite can't be used". Joining needs a second Google account on the test list, which Claude can't sign in as, so the join itself is proven by the local access tests; Tom does the first real two-person join.
