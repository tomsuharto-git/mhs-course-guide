# Parent accounts, children, grades and GPA: design

**Date:** 2026-12-20
**Status:** Draft for Tom's approval
**Supersedes:** Part B (accounts) of the locked spec `2026-09-01_planner-accounts-spec.html`, and adapts its Part A. See "Changes to the locked spec" below.

## Why

MHS families plan four years of courses on this site, but the plan lives in one browser and holds one student. Tom wants parents to sign in, keep a profile for each child, save each child's courses, and track their real grades through the year with a GPA. Later, a Chrome extension will read the parent's Genesis gradebook and fill those grades in automatically, so the data has to be shaped the way Genesis shows it.

## Goals

1. A parent signs in with Google. No passwords and no email forms.
2. A parent creates a profile per child: name or nickname, photo, graduating class.
3. A parent can invite a second parent into the family. Both see and edit the same children.
4. Each child has a saved four-year course plan, built with the existing wizard and year columns.
5. A parent can add courses that aren't in the catalog (e.g. "Freshman Writing", which is real but missing from the Program of Studies).
6. For each course a child takes, the parent records a percentage per marking period. The app shows the letter and the running final grade the way Genesis does.
7. The app shows a GPA: a projected GPA during the year and the GPA of finished courses, weighted by course level and credits.
8. Grades and courses are stored in a shape a future Chrome extension can fill from Genesis without a second format.

## Non-goals (this version)

- The Chrome extension itself.
- Apple sign-in (later; same pattern as Google).
- Sharing a child with anyone outside the family (teachers, counselors).
- Notifications, reminders, email of any kind.
- Class rank, weighted-vs-unweighted toggles, or college GPA recalculation.

## Anti-goals (would be a failure even if it works)

- **One family can ever see another family's child, grades or photo.** Access is enforced in the database, not only in page code.
- **The site becomes login-walled.** Browsing the catalog, tracks and the signed-out planner keep working exactly as today.
- **A parent loses data silently.** No sign-in, merge, invite or sync step overwrites a plan or grades without an explicit choice.
- **The GPA looks official.** It is an estimate. Every GPA display says so and says how it was worked out.

## Constraints

- Existing stack: Next.js 16 App Router, React 19, Tailwind 4, deployed on Vercel from `main` (push = production). Pages are static today; only `/api/chat` is dynamic.
- Children's names, photos and grades are personal data about minors. The privacy policy must be rewritten to describe exactly what is stored **before** this ships (the TODO in `src/app/privacy/page.tsx` already says so).
- Secrets live in 1Password (Automation vault), injected with `op run`. New Supabase keys go there too.
- Course codes are not unique, and that's the school's doing: the 2026–27 Program of Studies itself gives `1108` to both Journalism I and Philosophy & Composition. Don't invent a code to fix it. Anything new identifies courses by the app's catalog id (see Share links and Data model).

## Approaches considered

| | A. Supabase for everything (**chosen**) | B. Clerk login + Supabase data (old spec) | C. Auth.js + Postgres + Vercel Blob |
|---|---|---|---|
| Login | Supabase Auth, Google provider | Clerk | Auth.js |
| Families + invites | Built by us (~1 day) | Clerk Organizations, built in | Built by us |
| Access rules | In the database (row-level security) | In the database, trusting Clerk tokens | In app code, every query |
| Services to run | One | Two | Two to three |
| Main risk | Rules must be tested; a mistake leaks | More moving parts and two bills | One missed check leaks |

**Tom picked A.** One service for login, data and private photo storage; database-enforced family-only access, which is the right protection for minors' grades and photos; Tom already runs Supabase elsewhere.

**Where it runs:** a **new free project** in its own free Supabase organization ("MHS Course Guide"), not in the Pro "Playbook" organization. Tom's call (2026-12-20): the site isn't worth ~$10/month. Not inside the Playbook project either: children's data stays in its own database. Free-plan gaps and how they're covered: the project pauses after 7 days without activity, so a daily Vercel schedule makes one small database request; there are no automatic backups, so a weekly job on the mini dumps the database and the photo bucket to a private local folder. Free limits (500 MB database, 1 GB storage, 50,000 monthly active users) are far above what Montclair families need. Revisit Pro if real use grows or a backup ever matters more than $10/month.

**Domain: deferred (Tom).** Development and testing use the default `<ref>.supabase.co` auth address, so Google's sign-in screen names that address. Before wide launch, revisit: own domain (~$15/yr) plus Supabase custom domain add-on (~$10/mo, needs a paid plan) so sign-in shows the site's name.

## What Tom decided

- Google login first. Apple later.
- Login is for parents, and students may sign in too. Parents create child profiles; a parent links a student's login to their child profile with an invite, the same way a co-parent joins.
- Each child: photo upload, saved course selections, grades per marking period.
- Grades calculate a GPA.
- Co-parent invites are in the first version.
- Supabase for everything (approach A).
- Grades follow Genesis: percentage per marking period (MP1–MP4) plus a final grade (FG).
- The site stays usable signed out (confirmed: "all correct so far").
- Data is shaped for a future Genesis Chrome extension.
- Students may sign in. A parent links a student to their child profile with an invite. Linked students see only their own profile and can edit its plan and grades.
- New free project in a separate free Supabase organization, kept awake by a daily request and backed up weekly from the mini.
- Custom domain waits until before wide launch.

## How it works

### Signed out (unchanged)

Catalog, tracks, requirements and the planner wizard work as today. The planner keeps its single in-browser plan (`localStorage`). The header gains a "Sign in" link. Nothing prompts sign-in on arrival.

### Signing in

- "Sign in" opens Google sign-in (Supabase Auth). Returning parents land where they were.
- **First sign-in** creates a family with this parent as its first member, then goes to "Add your first child".
- **If the browser holds a signed-out plan** with courses in it, offer once: "Add the plan on this device as a child?" Choices: *Add as a new child* (default) or *Not now*. Never replace an existing child's plan from here. If dismissed, the device plan stays in the browser untouched.

### Family and co-parents

- A family has members (parents) and children. All members have equal rights over the children.
- **Invite:** a member creates an invite link from the family menu. The link is single-use and expires in 7 days. The other parent opens it, signs in with Google, and joins. The family menu lists members and open invites; an open invite can be revoked.
- A member can leave a family. A member cannot remove another member in this version (keeps it simple, avoids disputes). *Builder: if this proves necessary, make it the family creator only.*
- A parent belongs to one family in this version.
- **Invited parent already has a family** (both parents signed up separately first): joining moves the invitee's children into the inviting family. Nothing is deleted. If the same child now appears twice, both stay, side by side, and a parent deletes the one they don't want. The invitee's old, now-empty family is removed. *(My call: additive, matches "nothing destroyed silently".)*
- A parent who leaves a family gets a new empty family of their own on next sign-in.
- **Deleting an account:** the parent leaves the family. If they were the last member, the family and everything in it (children, plans, grades, photos) is deleted. Two steps, with a "download first" offer (spec B6 pattern).

### Students

- Anyone can sign in with Google; the app can't tell a parent from a student. The sign-in screen says it's for families and that students can be linked by a parent.
- **Linking:** a parent creates a student invite *for a specific child*. The student opens it, signs in, and becomes a **student member** tied to that child. Single-use, 7-day expiry, revocable, like co-parent invites.
- **A linked student can:** see their own child profile only (plan, grades, GPA, photo); edit their plan; enter and edit grades.
- **A linked student cannot:** see siblings, see family settings or members, invite or remove anyone, delete the child profile, or delete the family.
- Every grade and course change records who made it; the UI shows "entered by Zavien" / "by Mom" so parents can tell.
- **A student who signs in without an invite** gets their own empty family, like a parent. If later invited as a student, joining follows the same additive rule as co-parents (anything they made moves in; nothing is deleted).
- A student who leaves (or is removed by a parent) loses access; the child profile and its data stay with the family. *(Parents can remove a student member, unlike other parents.)*

### Children

- Fields: display name (first name or nickname, required, shown only to the family), graduating class year (required, e.g. 2029; grade is derived from it and today's date), photo (optional).
- Grade derivation: the school year rolls over on **July 1**. A child with class of 2029 is in grade 10 from July 1 2026 to June 30 2027. Before grade 9 they are "Not yet at MHS" and all four years are planning years.
- **Photo:** JPEG/PNG/HEIC/WebP up to 10 MB in; resized in the browser to a 512 px square (crop to centre) and saved as JPEG. Stored privately; shown through short-lived signed links. Never at a public URL. Replacing or removing the photo deletes the old file.
- A header switcher shows the active child (photo, name, grade), matching the spec's A4 switcher. The family can have up to 6 children.

### A child's plan

- Each child's plan uses the existing wizard and year columns, writing to that child instead of `localStorage`.
- **Year states** (from spec A2): years before the current one show as Completed, the current one In progress, later ones Planning. Credit warnings only apply to the current and future years. Past years stay editable (a junior signing up has to enter what they already took).
- Courses can be marked **Confirmed** (spec A3: drawn as a lock). Confirmed courses are skipped by wizard autofill and by "Clear all", and removing one takes a second tap.
- **Custom courses:** "Add a course that isn't listed" takes name, credits (default 5), level (Academic / Honors / High Honors / AP / Resource) and term (full year / semester 1 / semester 2 / quarter). Custom courses count toward credits and GPA but not toward specific graduation requirements (the app can't know which requirement they meet). *Builder: let the parent tag a requirement area if it's cheap; otherwise leave it.*
- **Level override per course** for "Honors by contract" (`contractHonors` courses): the parent can mark the course as taken at Honors level, which changes its GPA weight.

### Grades

- Grades attach to a course in a child's plan for a given school year. A parent can enter grades for the current and past years only.
- **Entry:** percentage 0–100, up to two decimals, per marking period. Which periods apply depends on term:
  - Full year: MP1, MP2, MP3, MP4
  - Semester 1: MP1, MP2. Semester 2: MP3, MP4
  - Quarter: the one MP it runs in (parent picks)
- **Letter for a percentage:** A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, F below. Only the A cutoff is confirmed (90.20 shows as A in Genesis); the others are an assumption held in one constant.
- **Running final grade (FG):** round each entered MP percentage to a whole number (half up), average those, round half up. This reproduces all four courses in Tom's Genesis screenshot (e.g. Art I H: 97.10 and 87.50 → 97 and 88 → 92.5 → 93). It is inferred from four examples, so:
  - the parent can type an FG override per course (when Genesis shows something different, the parent's number wins and the course shows "from Genesis");
  - the rule lives in one function with its examples as tests.
- Exams: none on the Grade Summary for 9th grade. Not modelled. *If midterm/final exam columns appear for older grades, add them as optional extra periods later.*
- Each grade records its **source** (`manual` now, `genesis` later) and when it was last changed.

### GPA

- Quality points per final letter, by level, from the Program of Studies (`gpaTable` in `src/data/graduation-requirements.ts`):
  - High Honors / AP: A 5, B 4, C 3, D 2, F 0
  - Honors: A 4.5, B 3.5, C 2.5, D 1.5, F 0
  - Academic: A 4, B 3, C 2, D 1, F 0
- Resource level: not in the table. **Assumption:** weighted as Academic. Flag it in the GPA explanation.
- **Credit-weighted:** each course counts in proportion to its credits (a 2.5 cr semester course counts half a 5 cr course). Assumption; the PDF doesn't say.
- Pass/fail courses are excluded. Each course has a "counts toward GPA" switch, defaulting on, so parents can exclude ones the school treats as pass/fail.
- Two numbers:
  - **Projected GPA:** all courses with at least one grade, using running FGs.
  - **GPA of finished courses:** only courses whose school year has ended (or that the parent marks finished).
- Shown per year and cumulative. Every GPA display carries: "Estimate. MHS calculates the official GPA at the end of 11th and 12th grade."

### Share links (fix the live bug first)

Opening a `#p=` share link must never overwrite anything (spec B5). It shows a read-only shared plan with: *Discard*, *Save to this device* (signed out: replaces the device plan only after a confirm) or *Save as a new child* (signed in). The hash is cleared from the address bar once handled. This ships before accounts.

New share links identify courses by catalog id, not code (e.g. `#s=world-lit-h,geom-h|…`), because codes repeat. Old `#p=` code links still open; a repeated code (`1108`) is shown as "Journalism I or Philosophy & Composition: pick one" instead of guessed. *(My call.)*

## Data model (Postgres, Supabase)

Builder may adjust names and types; the shape and the access rule are what matter.

```
families        id, created_at
family_members  family_id, user_id (auth.users), role ('parent'|'student'), child_id (students only), joined_at
                -- PK (family_id, user_id); user in at most one family
family_invites  id, family_id, role ('parent'|'student'), child_id (student invites), token_hash, created_by, expires_at, used_by, used_at, revoked_at
children        id, family_id, display_name, class_of, photo_path, created_at, updated_at
enrollments     id, child_id, grade_level (9–12), position,
                course_id (catalog id, nullable: null = custom course), name, credits, level, term,
                confirmed bool, level_override, counts_in_gpa bool default true,
                final_override numeric(5,2), finished bool,
                genesis_name text, genesis_code text,                -- for the extension's matching
                created_at, updated_at
grades          enrollment_id, period ('MP1'..'MP4'), percent numeric(5,2), source ('manual'|'genesis'), updated_by, updated_at
                -- PK (enrollment_id, period)
```

- Courses are stored by the app's **catalog id**, not by code (codes aren't unique; ids are).
- **Each saved course keeps its own copy of name, credits and level** at the time it was added (`name`, `credits`, `level` columns, filled from the catalog or typed for custom courses). The catalog id is kept as a link only. Next year's catalog will rename and drop courses, and a finished year's GPA must not change when it does. *(My call.)*
- One row per course and per grade, so two parents editing different courses never overwrite each other. Same-row edits: last write wins, and the UI shows "edited by X, time" so a surprise is visible.
- **Access rule (row-level security):** parents can read and write every row in their family. Students can read and write only rows for their own child (that child, its enrollments and grades, its photo), and nothing in family settings, members or invites. Two SQL helpers, `is_family_parent(family_id)` and `can_access_child(child_id)` (parent of the family, or the student linked to that child), used by every policy. Enrollments also record `updated_by`. Invites are accepted through a server function that checks token, expiry and single use.
- **Photos:** private storage bucket, path `family_id/child_id.jpg`, storage policy using the same membership check. Displayed via signed URLs.

## Where it lives in the app

- Supabase client via `@supabase/ssr` with cookie sessions. Session refresh in Next 16's request proxy, limited to the routes that need it, so the catalog and course pages stay static.
- New pages: `/account` (family, members, invites, delete), `/kids/[id]` (child's plan, grades, GPA), `/invite/[token]`.
- `/planner` keeps working signed out. Signed in, it works on the active child.
- Keys: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (public by design), service key only if a server function needs it. All in 1Password Automation, referenced from `.env.local.tpl`.

## Changes to the locked spec

The spec is locked; this design changes it deliberately. Once approved, the spec file and its artifact get a revision that matches.

| Spec | Was | Now |
|---|---|---|
| Rule 01 | Every feature works signed out | Planning works signed out. Children, saved plans, grades and photos need an account |
| Rule 03 | Accounts add sync, nothing else | Accounts add children, grades, GPA, photos and co-parents |
| A1 grade question | Asked on first planner visit, stored in browser | Asked when adding a child (class year). Signed-out planner unchanged for now |
| A2 year states | Signed-out and signed-in | Signed-in children only, this version |
| A3 Confirmed locks | Kept | Kept, per enrollment |
| A4/A5 multiple students | Stored in browser, account optional | Children live in the family account |
| B1 save offer | Bar on 4th course | Kept, text "Sign in to save this plan for your child" |
| B2 sign-in | Clerk, Google + Apple | Supabase Auth, Google now, Apple later |
| B3 merge on sign-in | Add device plan as new student | Kept (add as a new child, never replace) |
| B4 account menu | Sync status, students, download, delete | Kept, plus family members and invites |
| B5 share-link fix | First in build order | Still first |
| B6 delete account | Deletes everything | Deletes everything only if last family member |
| Storage | Clerk user metadata (8 KB) | Supabase Postgres + private storage |

## Build order

1. Share-link fix (B5) and the duplicate course code. Standalone, no accounts.
2. Supabase project, Google sign-in, families, children with photos, family-only access rules with tests.
3. A child's saved plan (wizard and year columns on the child; year states; Confirmed; custom courses).
4. Grades and GPA.
5. Co-parent and student invites, with student-only access.
6. Privacy policy rewrite, account deletion, download, and inactive-account cleanup: accounts with no sign-in for four years are deleted automatically (spec B6; a scheduled database job). The policy states this. **Launch gate: nothing goes to production signed-in until 6 is done.** (Steps 2–5 can sit behind a flag or on a preview deployment.)

Print / PDF (step 2 of the locked spec's build order) is not part of this project. It's independent and can ship any time; the existing Print button stays as is. *(My call.)*

## Testing

There is no test suite today. This work adds one (Vitest), at least for:
- Access rules: user in family A cannot read, write or list anything in family B, including photos and invites. A student cannot see a sibling, family members, invites, or delete anything. Run against a real local Supabase.
- Final grade rule (the four screenshot examples), letter cutoffs, GPA weighting.
- Grade derivation from class year across the July 1 rollover.
- Share-link handling never writes to storage without a choice.

## Assumptions to confirm later (each in one constant or function)

- B/C/D cutoffs at 80/70/60.
- FG = average of whole-number MP grades (from 4 examples).
- GPA weighted by credits.
- Resource level weighted as Academic.
- School year rolls over July 1.

## Left to the builder

Component structure, exact copy beyond what's quoted here, UI styling (follow the site: Bebas Neue headings, DM Sans body, department colours, light only), how the wizard is refactored to write to a child, migration tooling, and whether removing other family members is worth adding.
