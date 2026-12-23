# MHS Course Guide

An unofficial, parent-built course catalog and four-year planner for Montclair High School (NJ), 2026–27. Built by Tom for families. Not affiliated with the school: every page carries that disclaimer, and copy should never imply otherwise.

Live: https://mhs-course-guide.vercel.app. Pushing `main` deploys to production (Vercel, personal account).

## Stack

Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind 4. Vercel Web Analytics. AI SDK 6 with `@ai-sdk/anthropic` for the chat. Supabase (`@supabase/ssr`) for optional accounts, on in production since 2026-12-23 (see "Accounts, locally"). Pages are static; the dynamic routes are `/api/chat`, `/api/keepalive` and `/auth/callback`.

## Commands

```sh
npm run dev      # dev server
npm run build    # must pass before any commit (generates ~283 static pages)
npm run lint     # NOT part of the build. Currently fails (1 error); don't make it worse
npm test         # unit tests (vitest)
npm run test:db  # access-rule tests against the local Supabase stack (needs `supabase start`)
```

Local Supabase (accounts, Plan 2). Docker runs through colima:

```sh
colima start                 # once per boot
supabase start               # local stack: API :54321, DB :54322, Studio :54323
supabase db reset            # re-apply supabase/migrations from scratch
supabase gen types typescript > src/lib/supabase/database.types.ts   # after schema changes
```

Never `supabase link` or `supabase db push` without Tom's go-ahead: that touches the cloud project. The local `supabase/config.toml` enables email/password sign-in for tests; cloud never does.

Secrets: the only one is `ANTHROPIC_API_KEY` (chat). It lives in 1Password, Automation vault, item `env: mhs-course-guide (.env.local)`. `.env.local.tpl` holds the `op://` reference. Run with secrets injected:

```sh
op run --env-file=.env.local.tpl -- npm run dev
```

A plaintext `.env.local` may exist locally (gitignored). Don't rely on it and never commit it.

### Accounts, locally

Sign-in is behind `NEXT_PUBLIC_ACCOUNTS_ENABLED` (must be exactly `true`). It is on in Production and Preview (launched 2026-12-23). **To roll back:** remove Production from the variable in Vercel and redeploy; saved data stays. Unset, there is no sign-in UI and `/auth/*`, `/account`, `/grades` and `/invite` return 404. To run with accounts against the local stack, export the local URL and publishable key from `supabase status` (local defaults, never commit them), then start as usual:

```sh
eval "$(supabase status -o env | grep -E '^(API_URL|PUBLISHABLE_KEY)=')"
export NEXT_PUBLIC_SUPABASE_URL="$API_URL" NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$PUBLISHABLE_KEY" NEXT_PUBLIC_ACCOUNTS_ENABLED=true
op run --env-file=.env.local.tpl -- npm run dev
```

Google sign-in needs the OAuth client in the stack's environment when it starts (`supabase/config.toml` reads `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `..._SECRET`; with them empty the stack still boots but Google sign-in fails). The values live as fields of the same 1Password item. Config changes need a restart; `supabase stop` keeps the data, `db reset` does not:

```sh
supabase stop
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID="op://Automation/env: mhs-course-guide (.env.local)/SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID" \
SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET="op://Automation/env: mhs-course-guide (.env.local)/SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET" \
op run -- supabase start
```

Code: `src/lib/accounts-enabled.ts` (the flag), `src/lib/supabase/{client,server,proxy}.ts`, `src/proxy.ts` (session refresh, account routes only so catalog pages stay static), `src/app/auth/callback` (code exchange, `ensure_family`, back to `next`), `src/components/account/AccountButton.tsx` (header gate) loading `AccountMenu.tsx` (reads the cookie session only, so signed-out pages make no Supabase calls).

With the flag off, the browser bundle carries no Supabase code. `next.config.ts` always inlines the flag (empty when unset), and `AccountButton` and `src/app/account/page.tsx` load their Supabase parts with `next/dynamic` behind an inline `process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === "true"` check. Keep new account UI behind the same pattern; a static import from a shared component puts the Supabase client on every page. Check: build with the flag unset, then `grep -rl GoTrueClient .next/static/chunks` finds nothing.

## Backups and keep-alive

The cloud project is `mhs-course-guide` (ref `udyyndzkkppbzjcrilco`, us-east-1), alone in the free Supabase organization "MHS Course Guide" (created 2026-12-20). The Supabase MCP connector and the `Supabase Access Token` in 1Password can't see that organization: manage it in the dashboard, and push migrations with `supabase db push --db-url` using `SUPABASE_DB_URL` from 1Password. Email sign-in is off there; Google is the only provider. The Google OAuth client lives in Google Cloud project `mhs-course-guide` (tomsuharto@gmail.com), consent screen "MHS Course Guide (unofficial)", External, published 2026-12-23: anyone with a Google account can sign in. `public/googlecde0919da0be4362.html` proves to Google that Tom owns the site (Search Console, needed for the approved app name): don't delete it. It has no logo on purpose: adding one, or asking for more than name and email, means a Google review. Its client ID and secret are in the 1Password item (`SUPABASE_AUTH_EXTERNAL_GOOGLE_*`). Vercel has the URL, the publishable key and `NEXT_PUBLIC_ACCOUNTS_ENABLED=true` in Production and Preview. Supabase's allowed sign-in return addresses are the live site and this project's Vercel previews; a new domain has to be added there and on Google's Branding page. It pauses after 7 days without activity and has no automatic backups.

- **Keep-alive:** `vercel.json` schedules `GET /api/keepalive` daily (12:00 UTC). The route (`src/app/api/keepalive/route.ts`) calls `rpc('keepalive')` with the publishable key and returns 200 `ok` when it pinged, 204 when it skipped (no Supabase env), 503 on error. Production has the URL and key, so it pings daily. `public.keepalive()` is a security-invoker function returning 1 that anon may execute: anon has no select on any table, so a table count would be refused (42501). It reveals nothing, so it has no secret.
- **Weekly backup (on the mini):** `scripts/backup-supabase.sh` writes `~/Backups/mhs-course-guide/<date>.tar.age` (encrypted with age; holds `schema.sql` for reference, `data.sql`, `photos/`, `manifest.txt`) and `<date>.manifest.txt` (counts and sizes only, readable). The public key is `scripts/backup-recipient.txt`; the private key is the `password` field of its own Automation item, `mhs-course-guide backup key` (id `46drdh7obitjmkmshsrwcm2tb4`), never on disk and not in the item the job reads. The job's service-account token can still read the whole Automation vault (`TODO(security)` in `run-backup.sh`). Pruning, only after a good new backup: keeps the newest 8 and drops any 56 days or older. It fails if a photo that a child row points to is missing from the bucket, or if auth users are missing. Extra bucket objects (orphans) only log a warning and are kept in the backup. Needs `libpq` and `age` (`brew install libpq age`), `jq`, `curl`. Secrets come from 1Password via `scripts/backup.env.tpl` (fields `SUPABASE_DB_URL`, `SUPABASE_SECRET_KEY` in the Automation item; refs use the item ID because op rejects the ":" in the title). `SUPABASE_DB_URL` must be the **pooler in session mode (port 5432)**, not 6543 (transaction mode) and not the IPv6-only direct host. Connections use `PGSSLMODE=require`; set `PGSSLMODE=prefer` to test against the local stack.
- **Restore:** apply the repo migrations to a fresh project, then `BACKUP_AGE_KEY="$(op read 'op://Automation/46drdh7obitjmkmshsrwcm2tb4/password')" TARGET_DB_URL=... SUPABASE_URL=... SUPABASE_SERVICE_KEY=... scripts/restore-supabase.sh ~/Backups/mhs-course-guide/<date>.tar.age --yes` (decrypts into a private temp folder, loads `data.sql` in one transaction, uploads `photos/` with upsert; refuses a non-empty target). Proven locally: seed, back up, `supabase db reset`, restore; the user still signs in and the photo is byte-identical. **An old backup brings back accounts deleted since it was made. After restoring, delete them again** (a person who asked to be deleted must not come back).
- **Schedule (installed on the mini 2026-12-20, first unattended run passed):** `cp scripts/com.tomsuharto.mhs-backup.plist ~/Library/LaunchAgents/ && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.tomsuharto.mhs-backup.plist`. Sundays 04:00; log at `~/Library/Logs/mhs-backup.log`. The plist runs `scripts/run-backup.sh`, which loads the 1Password service-account token from the Keychain (as `~/.zshenv` does for Claude shells), enforces a 15-minute limit, and on failure writes a `BACKUP FAILED` log line and shows a macOS notification. It must be a LaunchAgent in Tom's logged-in GUI session (the Keychain is locked over ssh), so don't install it over ssh.
- **Photo sweep:** `run-backup.sh` runs `scripts/sweep-orphan-photos.sh` after a good backup (SQL can't delete storage objects, so photos left by a deletion or purge go here). It deletes photos with no child row and keeps any younger than 24 hours. It deletes nothing and fails (with the notification) on a failed listing or query, on more than 25 orphans (`MAX_ORPHANS`, up to 1000: check why, then rerun once with more), and on an empty children table while orphans exist (a wiped table looks the same; if every family really left, `ALLOW_EMPTY_CHILDREN=1`).
- **Inactive-account purge:** pg_cron job `purge-inactive-accounts`, daily 09:17 UTC, created by migration `20261224000001` (on the cloud since December 2026; its December 22 run succeeded). It runs `private.purge_inactive_accounts()` (`20261224000001_account_deletion.sql`). It first records each user's last use in `public.user_activity` (signing out deletes sessions, so live data alone would erase active users; the table is in backups), then deletes up to 100 accounts unused for four years, longest first. A last parent is spared while any linked student was active inside the four years. A failing account only raises a warning and is retried tomorrow, so the cron run looks green either way: to check it, look for warnings in the database log, not just `cron.job_run_details`.

## Pages

| Route | What |
|---|---|
| `/` | Home: stats and department links |
| `/tracks`, `/tracks/[id]` | Department pathway flowcharts (7 tracks) |
| `/courses`, `/courses/[id]` | Searchable catalog (263 courses). Filters live in the URL (`?q=&dept=&grade=&level=`) |
| `/planner` | Four-year planner wizard (the main feature) |
| `/programs` | Special programs |
| `/requirements` | Graduation requirements (122 credits) |
| `/account` | Flag-gated. Family, children and members; "Your data": download and delete account |
| `/grades` | Signed-in only (flag-gated like `/account`, 404 otherwise). Marking-period grades, final grades and a GPA estimate per child |
| `/invite` | Flag-gated (404 when off), not signed-in only: signed-out visitors land here and are asked to sign in. Preview and accept a family invite; the token is in the URL fragment, so the server never sees it |
| `/details` | Scheduling and policy details |
| `/source` | Embedded official Program of Studies PDF (`public/program-of-studies-2026-2027.pdf`) |
| `/privacy`, `/terms` | Legal. Each has two texts, picked by the accounts flag. Privacy: `PrivacyWithAccounts` and `PrivacyWithoutAccounts` in `src/components/legal/`, chosen in `src/app/privacy/page.tsx`. Terms: both texts switch inline in `src/app/terms/page.tsx`. The flag-off text is what a rollback would show and is locked by snapshots (`__snapshots__/`); don't edit it. (Styling may change: check that only `class` attributes differ before updating a snapshot.) The flag-on date is `ACCOUNTS_POLICY_DATE` in `src/components/legal/dates.ts` (December 23, 2026, launch day; change it whenever the text changes). Every sentence must stay true of the code: change the policy before changing what is collected |
| `/api/chat` | Course advisor chat (Claude Haiku). The button shows only when `NEXT_PUBLIC_CHAT_ENABLED` is exactly `true`; on in Production since 2026-12-21. The key is on prepaid Anthropic credit; if that runs out, visitors see an error, so unset the flag and redeploy. `ReplyText.tsx` renders the replies' bold, headings and lists. Opened from the floating button (hidden on phones on `/planner`, `/grades`, `/account`, `/invite`, where it covered controls). `src/lib/chat/guard.ts` checks the messages and limits each visitor (in memory, per server instance: not a hard cap) |

## Code map

- `src/data/courses/*.ts`: one file per department. `Course` type in `src/data/types.ts` (id, code, grades, credits, prerequisites, fulfills…). `DEPARTMENT_META` there holds department colours.
- `src/data/tracks/*.ts`: flowchart nodes and edges per department.
- `src/data/graduation-requirements.ts`: credit requirements and GPA table.
- `src/data/wizard/`: wizard step definitions (`steps.ts`) and pathways (math, languages, `health-auto.ts`). `languages.ts` is unused leftover.
- `src/components/wizard/`: the planner UI. `PlannerWizard` → `WizardContent` → `steps/*`. Eight steps: English, Math, Science, Social Studies, World Languages, Health & PE (auto-filled), Electives, Review.
- `src/components/journey/`: `PlanTable` (the four-year plan on Review, in shared links and on paper: a subject-by-grade table on a wide screen, a list per grade on a phone, one markup, laid out by `.plan` in `globals.css`), course picker, graduation progress, share/print actions.
- `src/components/shared/`: `DeptDot` (the only place a department color appears) and `LevelNote` (a level only when the course name doesn't say it).
- `src/lib/journey/`: plan state (`plan-state.ts`), the `usePlan` hook, prerequisite engine, credit calculator.
- `src/lib/accounts/family.ts`: members, invites, join/leave RPC wrappers, `changedByLabel`, `familyErrorMessage`. `createInvite` returns `{id, url, expiresAt}`. `use-membership.ts`: `useMembership` (role, family and child, loads once, `reload()`).
- `src/components/account/`: `FamilyPage` (parents: children and members; students: their profile), `FamilyMembers` (members, invites, remove, leave), `InvitePage` (the `/invite` flow), `Confirm` (shared confirm dialog).
- `src/lib/search.ts`: catalog filtering, ranking and URL params. Treats 1 to 5 as Roman numerals and knows a few aliases (APUSH, phys ed).
- `src/lib/journey/restore-wizard.ts`: works the pathway picks back out of a saved plan. `entry-rules.ts`: Review's missing-course warning and entry rules. `credit-load.ts`: the yearly credit limits.
- `src/lib/journey/still-possible.ts`: "Still possible by 12th grade" (`stillPossible`, `choiceEffect`). `prerequisites.ts` is the one place that decides whether earlier courses allow a course (`canTake`, `orderProblem`); the Add Course list, Electives, Review and "Still possible" all use it. `src/data/courses/prerequisite-rules.ts` holds what `prerequisites` can't say (that field means "any one of"): `NEEDS_ALL` and `NOT_AFTER`. Update it with the catalog each year.
- `src/lib/journey/watch-list.ts` + `src/data/courses/entry-needs.ts`: Review's "What to watch for". The entry rules (minimum grades, same-year courses, recommendations, auditions) as data, checked against the plan and listed by the year they have to be earned in; compared with the child's grades when some are entered. Update `entry-needs.ts` with the catalog each year (a test fails if a course states a rule it doesn't cover, or a printed number differs). UI: `WatchList.tsx`.
- `src/lib/journey/from-taken.ts`: which pathways follow on from the courses already taken. `device-grade.ts`: the signed-out grade.
- `src/lib/genesis/`: the Genesis PDF import. **Courses are the core; grades are an optional extra** (Tom, 2026-12-23). Two pages from Genesis, both web pages printed to a PDF, each its own step saying why we ask: **Gradebook › Grade Summary** (`gradebook.ts`: every course this year, second semester included, with exact percentages; the default for everyone) and **Grading › Grade History** (`history.ts`: finished years with final grades, 10th to 12th graders). In the planner grades are kept only if the parent ticks the box; on the Grades page they're the point. Percentages from the Gradebook replace older numbers and agreeing letters (`exact` in `compare-marks.ts`); its FG column is a running average, so it's never stored. The List schedule (`schedule.ts`) and report card (`report-card.ts`, letters only) are no longer asked for, but the this-year step still reads them. `parseGenesis` recognizes the file; each step refuses the other's by name. `read-pdf.ts` (pdf.js, loaded only once a file is chosen; the file never leaves the browser); the parsers read by position and return nothing personal; `match.ts` (exact names only, H = Honors; no guessing); `apply-import.ts` (the edits). Not yet seen on a real file: a Grade History with high school rows, and either page printed from a computer or Android. `saveMarks` in `use-child-grades.ts` holds grades until the plan save that creates their courses is done. `sample-pdf.ts` and `sample-gradebook.ts` make made-up students for tests: never put a real file in the repo. UI: `src/components/genesis/` (`GenesisGuide` the walkthrough, `ImportReview`). Its pictures in `public/genesis/` are Tom's own screens with everything personal painted over before blurring: do the same with any new one.
- `src/data/marking-periods.ts`: when each marking period ends, so the Grades page can say one is still open. Add each year's dates.
- `src/lib/course-context.ts` + `compressed-descriptions.ts`: the catalog text sent to the chat as its system prompt.

## How the planner stores data

Signed out:

- One plan per browser, in localStorage key `mhs-journey-plan`: `{ 9: [courseId…], 10: […], 11: […], 12: […] }`. Only the plan (and the grade, below) is saved, not the wizard's pathway picks. A return visit opens on Review, with the picks worked out from the plan (`restoreWizard`); a department changed by hand matches no pathway and says so.
- The student's grade is kept as a class year in `mhs-class-of` (or `skipped`), asked once when the plan is empty and changed from Review. Signed in, the child's Class of answers it.
- `/planner?add=<course id>` (the "Add to plan" button on course pages) asks which year, then adds it. Nothing is saved until a year is picked.
- Share links carry course **ids**: `/planner#s=id,id|…|…|…` (grades 9–12). Older `#p=CODE…` and `#plan=<base64>` links still open; code `1108` (Journalism I and Philosophy & Composition share it in the PDF) asks which course was meant.
- Opening a link saves nothing. It shows the shared plan read-only with Discard / Save to this device (which asks before replacing a plan) and clears the hash.

Already taken (10th to 12th grade, signed out and in): `AlreadyTaken` takes the courses for finished years and this year, with no prerequisite filter. After that autofill and pathways never add to, remove from or change a finished year, and leave this year's courses alone except ones a pathway filled in during the same visit (`suggested` in `PlannerCore`). Subject steps then show `FromTaken`, which says which years to choose for ("Choose English for 10th to 12th grade"), lists only those years on each path, and offers "Skip to Math" until something is chosen. A step is ticked once the years ahead have a course in it, not for what was already taken. `AlreadyTaken`'s main button says where it goes: on to planning, or back to the step it was opened from. With no grade set, or in 9th grade, the steps work as they always did. A 9th grader can fill in this year from the planner's first step ("Add this year's courses") or from Review's "Edit this year"; 9th grade is then settled for that visit (`ninth` in `PlannerCore`).

Signed in (Plan 3), each child's plan lives in the database, not the browser:

- Table `enrollments` (migration `20261221000001`): one row per course per child, with a snapshot of name, credits, level, term, department and `fulfills`, so a finished year's credits and GPA don't change when the catalog does. Custom courses have no `course_id` (key `custom:<uuid>`). Max 60 per child.
- Writes go only through `save_enrollments(p_child_id, p_upserts, p_deletes, p_moves)`. Client-made ids make retries safe; `p_moves` changes position only, so a stale tab can't undo another parent's edit. Access helpers live in schema `private` (not exposed by the API).
- Client: `src/lib/accounts/enrollments.ts` (load, diff, save, error wording), `src/lib/journey/use-child-plan.ts` (`useChildPlan`: optimistic edits, retry, "Saved / Not saved — retrying / failed" status, leave-page warning), `src/lib/accounts/active-child.ts` (active child per user, localStorage `mhs-active-child:<userId>`). The signed-in planner is `AccountPlanner` → `ChildPlanner` → `PlannerCore`, loaded with `next/dynamic`.
- Year states come from the child's Class of: Completed / In progress / Planning, rolling over July 1 (New Jersey time). Autofill, pathway swaps, Clear all and Start over never remove Confirmed courses or anything in a Completed year.
- A device plan or a shared link can be brought in as a **new** child; neither ever replaces an existing child's plan or touches `mhs-journey-plan`.
- Grades (Plan 4, migration `20261222000001`): table `grades` (`enrollment_id`, `period` MP1 to MP4, `percent` numeric(5,2) 0 to 100, `source` manual or genesis, `updated_by`, `updated_at`; primary key enrollment + period; cascades when the enrollment is deleted). A trigger refuses a period the course's term doesn't have. Access is the same rule as enrollments, through `private.can_access_child`: parents and the linked student can read and write. Enrollments also carry grading columns (`counts_in_gpa`, `final_override`, `finished`, `quarter_period`, `genesis_name`, `genesis_code`), written by plain column-granted updates, never by `save_enrollments`. The same migration replaces `save_enrollments` with a 5-argument version: `p_confirmed_removes uuid[]` (default empty) lists the removes the parent confirmed, and removing any other enrollment that has grades refuses the whole save (P0001, `This course has grades. Reload the plan.`). That stops a stale tab from deleting grades entered elsewhere.
- Letter grades (migration `20261226000001`): the report card shows letters only, so a grade is a percentage or a letter (`GradeValue`), stored in `percent` or `letter`, never both; the typed final likewise in `final_override` or `final_letter`. A letter is never turned into a percentage: any letter among a course's grades makes its final a letter. That migration also holds the current `save_enrollments`.
- Grades client: `src/lib/accounts/grades.ts` (load, save, `gradedEnrollmentIds`), `src/lib/grades/use-child-grades.ts` (sync hook with retry; counts toward the leave-page warning through `registerUnsavedSource`). UI is `src/app/grades/page.tsx` and `src/components/grades/*` (`GradesView` is the page to read and print: this year by marking period, finished years' finals; `YearGrades` holds the boxes, behind Edit grades, and opens first when nothing is entered), linked from `AccountMenu` and the signed-in planner header.
- All grade and GPA maths lives in `src/lib/grades/grade-math.ts`, and so do the assumptions, as named constants and functions. The cutoffs (`LETTER_CUTOFFS`, A 90 to D 60) are printed on the MHS report card. Not confirmed by the school: final = average of the whole-number marking-period grades rounded half up (`finalGrade`), credit-weighted GPA, and Resource counted as Academic (`gpaLevel`). how letters average (A 4 to F 0, half up), and leaving out midterm and final exams (the report card has columns for them; their weight is unknown). Change them there, nowhere else. The page labels the GPA an estimate (`GPA_NOTE`) and says how it was worked out (`GPA_HOW`, built from the same constants).
- "Has grades" is defined once, `hasGrades` in `src/lib/accounts/grades.ts`: any grade row, or a final typed from Genesis (`final_override` or `final_letter` not null). The server guard uses the same rule.
- A course with grades is protected like a Confirmed one (`keepProtected` in `use-child-plan.ts`): autofill, pathway swaps, Clear all and Start over never remove it. Removing it by hand asks "This course has grades. Remove it and its grades?"; only that answer sends it as confirmed (`removeCourse(grade, key, { withGrades: true })`). While the graded set is still loading, In progress and Completed courses count as graded. If the server refuses a save for an unconfirmed graded remove, the planner reloads the plan and the graded set and says the change wasn't saved; it doesn't retry.
- Backups include `rows.grades`; restore counts them, and `data.sql` starts with `session_replication_role = replica` so stale grades restore cleanly.

Invites and members (Plan 5, migration `20261223000001`):

- Table `family_invites`: stores only the SHA-256 hash of the token (clients can't read `token_hash`), expires after 7 days, single use, at most 10 open per family. Only parents read it; clients never write it. Roles: parent, or student for one child.
- Six functions, executable by `authenticated` only: `create_invite`, `invite_preview`, `accept_invite`, `revoke_invite`, `leave_family`, `remove_student`. All take locks in one fixed order (documented at the top of the migration); keep it when adding more.
- Joining never mixes families. Someone who shares a family must leave first. A sole member brings their children, with their plans and grades, into the new family, and the old family is deleted. A family can't pass 6 children. The browser re-uploads moved children's photos (storage paths change); not for student joins. A failed re-upload doesn't undo the join: it leaves a one-time notice on `/account` (sessionStorage `mhs-join-notice`).
- The last parent can't leave. Parents can remove students only. Leaving or being removed cancels that person's open invites. A removed student gets a new family of their own.
- `family_members` carries `display_name` and `email`, copied from the Google sign-in metadata (`ensure_family`, `accept_invite`). Grades show "by X" from them (`changedByLabel`); a student whose parent isn't listed sees "by a parent".
- Students see only their own profile: the menu and the child switcher say "Your profile" where parents see "Your family" and "Manage family".
- Deleting an account (Plan 6, migration `20261224000001`): `delete_account(p_child_ids)` and `delete_account_preview()` (authenticated only) both end in `private.delete_user`, the one function that removes an account (the purge uses it too). The family's last parent deletes the family with its children, plans, grades and invites; linked students keep their login and get new empty families. A co-parent or a student removes only themselves. The server compares the child ids the confirmation named with the ones that exist and refuses with "Your family changed. Reload the page." Locks: user locks (`private.lock_users`, sorted by key), then family locks, then invite rows, then auth rows; the purge takes them all up front.
- Deleting, browser side (`src/lib/accounts/delete-account.ts`, `DeleteAccount.tsx`): rechecks the preview before removing any photo (photos can't be deleted from SQL, and storage policies need the child row, so they go first), retries a deadlock (40P01/40001) without removing photos again, and treats a user who no longer exists as success. A refusal after photos went tells the parent some photos may be gone. "Download my data" (`export.ts`, `DownloadData.tsx`) is one text file of plans, grades and GPA.
- Agreeing to the terms (migration `20261225000001`): `TermsGate` (in the root layout through `TermsGateLoader`, flag-gated) covers every page except `/terms` and `/privacy` until a signed-in person ticks the box. Table `terms_acceptances` keeps user, version and date; the only write is the RPC `accept_terms(p_version)`. Raise `TERMS_VERSION` in `src/components/legal/dates.ts` when the terms or privacy policy change in a way that matters, and everyone is asked again. Declining deletes the login only for someone who never agreed and has an empty family; anyone else is just signed out. It is a screen, not a database rule: the access policies don't check it.
- Database test files run one at a time (`fileParallelism: false` in `vitest.db.config.ts`): they share one database.

Credit rules in code (`credit-load.ts`): warn below 35 (grades 9–11) or 30 (grade 12), both from the PDF; heavy above 40 (the February 2026 info night said students take 35 to 40); overloaded above 45 (nine periods × 5 cr).

Health & PE is owed every year (`perYear` in `graduation-requirements.ts`): 3.75 credits in each of four years, 15 in all, and extra credits in one year don't cover another. The planner adds one health course and one `pe-year-<grade>` (3.75 cr, `src/data/courses/pe-years.ts`) per year. Those PE years are planner-only: `getCourseById` and `plannableCourses` include them, `allCourses` (the catalog, the 263 count, course pages) doesn't. `src/data/courses/unlisted.ts` works the same way for courses students really take that the PDF doesn't list (Freshman Writing, seen on a 2026-27 schedule; its 2.5 credits, level and not counting as ELA are assumptions, noted there).

## Data rules

- The source of truth is the 2026–27 Program of Studies PDF (`/source`; the original and a Markdown copy are in the vault at `Notion/LIFE/School/MHS/`). Don't invent courses, codes, prerequisites or credit values. If something can't be confirmed from the PDF, say so and ask Tom.
- The wizard's pathway labels (e.g. language "tracks", math entry points) are our own framing of the PDF, not the school's. Keep them clearly framed as guidance.
- `prerequisiteNote` holds prerequisite rules that course IDs can't express (auditions, portfolio reviews).

## Locked spec: student model and accounts

`thoughts/shared/design/2026-09-01_planner-accounts-spec.html` (also published as the "MHS Planner Accounts" artifact) is **locked**. Tom approved it as acceptance tests, not a mood board. The parent-accounts design (`thoughts/shared/design/2026-12-20_parent-accounts-design.md`) revised it: Supabase instead of Clerk. The share-link fix (B5), the student model and accounts (Plans 1 to 5) and Plan 6 (privacy and terms for accounts, account deletion, inactive-account purge, encrypted backups) are built and live since 2026-12-23. Original build order:

1. Share-link fix (B5): a link must save nothing until the visitor chooses. Live data-loss bug.
2. Print / PDF.
3. Student model (A1–A4): grade question stored as Class-of year, completed/in-progress years, Confirmed locks, multiple students, schema-2 migration that reads the current plan format.
4. Accounts (B1–B4, B6): Google first then Apple (built on Supabase, not Clerk). Optional, sync-only.

Build planner, student or account features screen by screen against the spec: states, copy and layout. If part of it turns out wrong or impossible, say so and revise the spec deliberately rather than diverging in code.

## Conventions

- **Look: follow `DESIGN.md`** (approved 2026-12-22). Lines not boxes, blue only for things you can click, department colors only as dots.
- Year labels read Finished / This year / Planned (`YEAR_STATE_LABELS`), a deliberate change from the locked spec's Completed / In progress / Planning.
- Fonts (files in `src/app/fonts`, not fetched from Google): Bebas Neue for headings (`font-[family-name:var(--font-heading)]`), DM Sans for body. The site is light-only.
- Session notes go in `thoughts/shared/sessions/`, designs in `thoughts/shared/design/`.
- Deferred work goes in code as `// TODO(category): …`, not in separate notes.
- Tests: `npm test` (unit, jsdom for components) and `npm run test:db` (access rules, local stack). Both must pass before a commit. Also verify UI changes in a browser (the dev server plus the planner flow), and check the console.
