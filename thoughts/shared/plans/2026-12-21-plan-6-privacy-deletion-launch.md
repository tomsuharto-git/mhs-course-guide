# Plan 6: Privacy, Account Deletion and Launch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Anyone signed in can download their data and delete their account, inactive accounts are deleted after four years, backups are encrypted, the privacy policy says exactly what is stored, and then accounts can be switched on in production.

**Architecture:** One migration adds a shared private deletion function, two RPCs (`delete_account_preview`, `delete_account`) and a daily `pg_cron` job for inactive accounts. The browser gets a download button and a two-step delete on `/account`. The mini's weekly job encrypts its backups and sweeps orphaned photos, because Supabase refuses to delete stored files from SQL. The privacy and terms pages switch text with the accounts flag, so production stays truthful before and after launch.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind 4, Supabase (Postgres RLS, Storage, `pg_cron`), `age` for backup encryption, Vitest 4 (`npm test`, `npm run test:db`).

**Spec:** `thoughts/shared/design/2026-12-20_parent-accounts-design.md` (family rules, step 6) and B6 in `thoughts/shared/design/2026-09-01_planner-accounts-spec.html`. Read `CLAUDE.md` first.

## Global Constraints

- "Launch gate: nothing goes to production signed-in until 6 is done." Only Task 7 switches production on, and only after Tom says so in the chat.
- "Deleting an account: the parent leaves the family. If they were the last member, the family and everything in it (children, plans, grades, photos) is deleted. Two steps, with a 'download first' offer."
- B6: the confirmation names the children, and the person types `delete` to confirm.
- "Accounts with no sign-in for four years are deleted automatically. The policy states this."
- "The privacy policy must be rewritten to describe exactly what is stored before this ships." Every sentence must be true of the code. If the code differs, stop and report it.
- "A student who leaves loses access; the child profile and its data stay with the family." The same holds when a student deletes their account.
- New account UI stays behind the inline `process.env.NEXT_PUBLIC_ACCOUNTS_ENABLED === "true"` check with `next/dynamic`. After a flag-off build, `grep -rl GoTrueClient .next/static/chunks` finds nothing.
- Database functions: `security definer`, `set search_path = ''`, RPCs executable by `authenticated` only. Keep the lock order documented at the top of `20261223000001_invites.sql`.
- Every page keeps the "not affiliated with the school" disclaimer. Copy is plain, with no em dashes.
- No secrets in argv, files or output. Tests run against the local stack only.
- `npm run lint` stays at 2 errors or fewer. Deferred work goes in code as `// TODO(category): …`.

## Decisions this plan makes

- **Last parent, with a linked student.** The design says "last member", but a family with only a student has nobody to manage it. The last *parent* deleting their account deletes the family, including the student's profile, plan and grades. The student's login survives with an empty family. The dialog says so first. Reason: a parent must be able to erase their child's data.
- **The server deletes only what the dialog named.** The browser sends the child ids it showed. If the set has changed since, nothing is deleted.
- **"No sign-in" means no activity.** `auth.users.last_sign_in_at` doesn't move while a session stays open, so someone who never signs out would look inactive. Activity is the latest of sign-in, account creation and session refresh.
- **An inactive last parent is kept while a linked student is active.** Otherwise the job would erase an active student's plan.
- **B6's "no backup is held anywhere" is no longer true.** Weekly backups exist. The copy says deleted data leaves them within 8 weeks, and pruning by age makes that true.
- **Backups are encrypted with `age`.** The mini's FileVault is off. The public key sits in the repo; the private key lives only in 1Password, so the weekly job can write backups but not read them.
- **Sign-in is for ages 13 and up.** Stated on the sign-in panel and in both policies. Parents may add a younger child's profile.
- **The download is one text file** with plans, grades and GPA. Photos aren't in it, and the page says so.

## Review Focus

1. **Someone deletes their account in one tab while another tab is still open.** Their token works for up to an hour. Nothing may recreate a family or save data. Test: Task 1, "a deleted user's old token can do nothing".
2. **A co-parent joins or adds a child while the delete dialog is open.** Refused; nothing is deleted. Test: Task 1, "a changed family refuses the delete".
3. **A parent who uploaded a photo deletes their account while a co-parent stays.** The photo and grades still load for the co-parent. Test: Task 1, "a co-parent's deletion leaves the family's data working".
4. **The orphan sweep runs when the children query fails or returns nothing.** It must not delete every photo. Tests: Task 2, "a failed query deletes nothing" and "more than 25 orphans is refused".
5. **A parent who stays signed in for four years and never signs in again.** Not deleted. Test: Task 1, "a refreshed session counts as activity".

---

### Task 1: Deletion and inactivity in the database

**Files:**
- Create: `supabase/migrations/20261224000001_account_deletion.sql`, `src/lib/supabase/deletion.rls.test.ts`
- Modify: `src/lib/supabase/database.types.ts` (regenerate)

**Interfaces:**
- Consumes: `private.lock_families(uuid[])`, `private.create_family_for(uuid, text, text)`.
- Produces:
  - `delete_account_preview() returns jsonb` → `{ "deletes_family": bool, "children": [{ "id": uuid, "name": text }], "student_logins": int }`. `children` is empty and `student_logins` is 0 when the family stays.
  - `delete_account(p_child_ids uuid[]) returns void`. Raises P0001 `Your family changed. Reload the page.` when the ids don't match what would be deleted.
  - `private.delete_user(p_user uuid) returns void`, `private.last_active(p_user uuid) returns timestamptz`, `private.purge_inactive_accounts() returns int`.

- [ ] **Step 1: Write the failing tests in `src/lib/supabase/deletion.rls.test.ts`**, in the style of `invites.rls.test.ts`. Read results back with `serviceClient()`; age timestamps through `psql` as the backup tests do.

```ts
test('a sole parent deletes everything')
  // families, children, enrollments, grades, invites, family_members, auth user and sessions all gone
test('preview names the children and counts student logins')
test('a co-parent\'s deletion leaves the family\'s data working')
  // the leaver uploaded the photo and typed a grade; the other parent still reads both;
  // the leaver's open invites are gone
test('a student\'s deletion keeps the child, plan and grades')
test('the last parent\'s deletion gives a linked student a new empty family')
test('a changed family refuses the delete')              // child added after preview; exact message; nothing changed
test('both parents deleting at once never leaves a family without a parent')
test('a deleted user\'s old token can do nothing')       // ensure_family errors, save_enrollments 42501, no families row created
test('auth audit entries for the user are removed')
test('anon cannot execute either RPC; authenticated cannot execute the private functions')
test('purge deletes an account inactive for four years and one day, and keeps one at three years 364 days')
test('a refreshed session counts as activity')
test('purge keeps an inactive last parent while a linked student is active')
test('purge removes only the inactive co-parent')
test('the purge job is scheduled once a day')            // one cron.job row, '17 9 * * *'
```

- [ ] **Step 2: Run** `supabase db reset && npm run test:db -- deletion`. Expected: FAIL, functions missing.

- [ ] **Step 3: Write the migration.** `private.delete_user` is the only place that deletes:
  1. Find the user's family. If they're its last parent, collect its student members.
  2. Take the user lock for the user and those students in one sorted pass, then `lock_families`. Re-read the membership; if it changed, raise the "family changed" error.
  3. Last parent: delete the family (cascades), then `create_family_for` each student with their stored name and email. Otherwise: delete only the membership row.
  4. Delete `auth.audit_log_entries` where `payload->>'actor_id'` or `payload->'traits'->>'user_id'` is the user, then delete the `auth.users` row (cascades sessions, identities and created invites).

  `delete_account` checks `auth.uid()`, takes the same locks, compares `p_child_ids` as a set with the children that would go, and calls it. Advisory locks are re-entrant, so taking them twice is safe.

  `private.last_active` is the greatest of `last_sign_in_at`, `created_at`, and the user's sessions' `updated_at` and `refreshed_at at time zone 'UTC'`. `private.purge_inactive_accounts` loops over at most 100 users where that is older than `now() - interval '4 years'`, skips a last parent whose family has a student active within four years, and handles each user in its own exception block so one failure doesn't stop the rest.

  End with `create extension if not exists pg_cron` and `cron.schedule('purge-inactive-accounts', '17 9 * * *', 'select private.purge_inactive_accounts()')`, revokes and grants, and the grant-check DO block used in the invites migration.

- [ ] **Step 4: Run** `supabase db reset && supabase gen types typescript --local > src/lib/supabase/database.types.ts && npm run test:db`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(accounts): delete an account, and inactive accounts after four years`

---

### Task 2: Encrypted backups and the photo sweep

**Files:**
- Create: `scripts/sweep-orphan-photos.sh`, `scripts/backup-recipient.txt` (the `age` public key; the controller supplies it)
- Modify: `scripts/_common.sh` (move `list_objects` here), `scripts/backup-supabase.sh`, `scripts/restore-supabase.sh`, `scripts/run-backup.sh`, `src/lib/supabase/backup-scripts.test.ts`

**Interfaces:**
- `backup-supabase.sh` writes `<BACKUP_ROOT>/<date>.tar.age` and `<date>.manifest.txt` (counts only, no personal data). Recipient file: `BACKUP_RECIPIENT_FILE`, default `scripts/backup-recipient.txt`.
- `restore-supabase.sh <date>.tar.age` reads the private key from the `BACKUP_AGE_KEY` environment variable and passes it to `age` through a file descriptor. It still accepts a plain directory.
- `sweep-orphan-photos.sh` uses the same environment as the backup. `MAX_ORPHANS` defaults to 25.

- [ ] **Step 1: Write the failing tests** (local stack, a throwaway key from `age-keygen` made in the test)

```ts
test('a backup leaves only an encrypted archive and a manifest')  // no data.sql, photos/ or .partial-* on disk
test('the archive cannot be opened without the key')
test('backup, reset, restore from the encrypted archive')          // the existing round trip, through .tar.age
test('a failed encryption leaves no plaintext and keeps older backups')
test('backups older than 56 days are pruned, but only after a good new one')
test('the sweep deletes a photo with no child row and keeps the others')
test('the sweep keeps an orphan younger than 24 hours')
test('a failed query deletes nothing')
test('more than 25 orphans is refused')                            // non-zero exit, nothing deleted
```

- [ ] **Step 2: Run** `npm run test:db -- backup-scripts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Build in the existing hidden temp folder (mode 700), then `tar -cf - | age -R <recipient> -o`, rename into place, delete the temp folder in the `EXIT` trap. Prune by both rules: keep the newest 8, and drop anything older than 56 days. The sweep matches each object path against `{family_id}/{id}.jpg` for every child row, not `photo_path`, so an upload whose row update failed isn't swept. `run-backup.sh` runs the sweep only after a good backup; a sweep failure notifies like a backup failure.
- [ ] **Step 4: Run** `npm run test:db`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(backups): encrypt backups and sweep orphaned photos`

---

### Task 3: Download your data

**Files:**
- Create: `src/lib/accounts/export.ts`, `src/lib/accounts/export.test.ts`, `src/components/account/DownloadData.tsx`, `src/components/account/DownloadData.test.tsx`
- Modify: `src/components/account/FamilyPage.tsx`

**Interfaces:**
- Consumes: `listChildren`, `loadChildPlan`, `loadChildGrades`, `finalGrade`, `gpaSummary`, `formatGpa`, `GPA_NOTE`.
- Produces: `buildExport(children: ExportChild[], today: Date): string`, `downloadMyData(): Promise<void>` (saves `mhs-course-guide-YYYY-MM-DD.txt`), `<DownloadData />`.

- [ ] **Step 1: Write the failing tests**

```ts
test('lists each child, year, course, credits, grades, final and GPA')
  // Art I H, MP1 97.10, MP2 87.50 → the course line contains 'MP1 97.10', 'MP2 87.50' and 'Final 93 A'
test('includes custom courses, Confirmed marks and a final typed from Genesis')
test('a child with no courses says "No courses saved."')
test('starts with the unofficial disclaimer and carries GPA_NOTE')
test('one child failing to load fails the whole download')  // no partial file; "Couldn't download. Check your connection and try again."
```

- [ ] **Step 2: Run** `npm test -- export DownloadData`. Expected: FAIL.
- [ ] **Step 3: Implement.** A section headed "Your data" at the bottom of `/account`, for parents and students: button "Download my data", with "Plans, grades and GPA as a text file. Photos aren't included." Row-level security already limits a student to their own child.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(accounts): download your data as a text file`

---

### Task 4: Delete your account

**Files:**
- Create: `src/lib/accounts/delete-account.ts`, `src/lib/accounts/delete-account.test.ts`, `src/components/account/DeleteAccount.tsx`, `src/components/account/DeleteAccount.test.tsx`
- Modify: `src/lib/accounts/children.ts` (export `removePhotoObject`), `src/components/account/FamilyPage.tsx`

**Interfaces:**
- Consumes: Task 1's RPCs, `DownloadData`, `nav` from `family.ts`, and the three reset functions `AccountMenu.signOut` calls.
- Produces: `previewDeletion(): Promise<{ deletesFamily: boolean; children: { id: string; name: string }[]; studentLogins: number }>`, `deleteAccount(preview): Promise<void>`, `<DeleteAccount role={Role} />`.

Copy, verbatim:

| Case | Text |
|---|---|
| Last parent | "This deletes your account and everything saved for {names}: plans, grades and photos. It can't be undone." |
| Last parent, no children | "This deletes your account. It can't be undone." |
| Last parent, linked students (added) | "{n} linked student login(s) will lose this too. They can still sign in, but start empty." |
| Co-parent stays | "This deletes your account. The children, their plans and grades stay with the other parent." |
| Student | "This deletes your login. Your profile, plan and grades stay with your family." |
| Always | "Backups keep a copy for up to 8 weeks. A plan saved on this device without signing in isn't affected." |
| Field and buttons | "Type delete to confirm" / "Delete permanently" / "Deleting…" / "Cancel" |
| Family changed | "Your family changed since you opened this. Reload the page and check again." |
| Other failure | "Your account wasn't deleted, but some photos may have been removed. Try again." The last clause shows only when a photo removal had started. |

- [ ] **Step 1: Write the failing tests**

```ts
test('each case shows its copy and names the children')   // "Zavien", "Zavien and Maya", "A, B and C"
test('the button stays disabled until the field says delete')  // trims, ignores case
test('photos go first, then the RPC with the ids shown')
test('a failed photo removal stops before the RPC')
test('a changed family shows the reload message')
test('success clears syncs before navigating')
  // resets run first so no "Leave site?" prompt, then local sign-out,
  // mhs-active-child:<id> removed, mhs-journey-plan untouched, nav.go('/')
test('the download is offered inside the confirmation')
```

- [ ] **Step 2: Run** `npm test -- delete-account DeleteAccount`. Expected: FAIL.
- [ ] **Step 3: Implement.** Quiet "Delete my account" button under "Your data". The local sign-out's result is ignored, since the user no longer exists on the server.
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`, then the flag-off build check. Expected: PASS and no `GoTrueClient`.
- [ ] **Step 5: Commit** `feat(accounts): delete your account from the family page`

---

### Task 5: Privacy policy, terms and the sign-in note

**Files:**
- Create: `src/components/legal/PrivacyWithAccounts.tsx`, `src/components/legal/PrivacyWithoutAccounts.tsx` (today's text, moved unchanged), `src/components/legal/privacy.test.tsx`
- Modify: `src/app/privacy/page.tsx` (picks one with `accountsEnabled`, drops the TODO), `src/app/terms/page.tsx`, `src/components/account/GoogleSignIn.tsx`

The new policy keeps today's layout, and keeps the sections "Who Runs This Site", "Anonymous Usage Statistics", "The Chat Assistant" and "Contact" word for word. The other sections say the following. The writer may smooth sentences but not add, drop or soften a fact.

- **The short version:** You can use this site without an account; then your plan stays in your browser. If you sign in, we store what you enter about your children: names, photos, courses and grades. Only your family can open it on the site. Nothing is sold, and there is no advertising. You can download or delete everything yourself.
- **Without an account:** today's "Your Course Plan" text.
- **If you sign in:** a list.
  - From Google: your name, email address, profile picture link and Google account ID. Never your password.
  - What you enter: each child's name or nickname, graduating class and photo; their courses; their grades; who last changed a grade.
  - Family links: who is in your family, and invites you create.
  - Technical: when you signed in, and the IP address and browser of each active session.
- **Who can see it:** Parents in a family see everything in it, including each other's names and email addresses. A linked student sees only their own profile. Someone opening an invite link sees the name of the person who sent it and, for a student invite, the child's name. The operator can technically access the database to run and repair the site, and does not look at family data otherwise. The school can't see it.
- **Where it is kept:** Supabase, in the United States (Virginia). Vercel hosts the site. Google handles sign-in. Weekly encrypted backups are kept on the operator's own computer for up to 8 weeks.
- **Cookies:** Signing in sets cookies that keep you signed in. No others. Your browser also remembers which child you last opened.
- **Students and children:** You must be 13 or older to sign in. A parent may add a profile for a younger child. Parents can remove a student's access or delete a child's profile at any time. If a child under 13 has signed in, write to us and we'll delete the account.
- **Downloading and deleting:** "Download my data" and "Delete my account" are on the Your family page. If you're the only parent, deleting removes the whole family's data. If another parent remains, the children's data stays with them. Photos are removed right away, or within about a week if that fails. Backups drop deleted data within 8 weeks.
- **Inactive accounts:** Accounts not used for four years are deleted automatically. We don't send a warning.
- **What this site does not do:** no advertising, no data sold or shared with advertisers, no cross-site tracking, no marketing email, no connection to Genesis or school records.
- **Changes:** this page and its date change before what we collect does.

Terms, only when accounts are on: a section "Accounts" saying you must be 13 or older, only add children you're a parent or guardian of (or yourself), keep invite links private, and that grades and GPA here are your own records and estimates, not school records.

`GoogleSignIn` note becomes: "For MHS families, ages 13 and up. Students can sign in too; a parent can link you to your profile. See the [privacy policy](/privacy)."

- [ ] **Step 1: Write the failing tests**

```ts
test('accounts off: the page still says there are no accounts')
test('accounts on: it lists every kind of data stored')   // email, photo, grades, IP address, invites
test('accounts on: it never claims there are no accounts, names or database')
test('accounts on: it states 13 or older, four years and 8 weeks')
test('the sign-in panel links to the privacy policy')
```

- [ ] **Step 2: Run** `npm test -- privacy GoogleSignIn`. Expected: FAIL.
- [ ] **Step 3: Implement**, then check each claim against the code and list the evidence (file and line) in the report.
- [ ] **Step 4: Run** `npm test && npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(privacy): policy and terms that cover accounts`

---

### Task 6: Project notes

**Files:** Modify `CLAUDE.md`

- [ ] **Step 1:** Document the deletion rules and purge job, encrypted backups and how to restore one, the photo sweep, the two privacy texts, and this warning: restoring an old backup brings back accounts deleted since it was made, so delete them again.
- [ ] **Step 2: Commit** `docs: CLAUDE.md covers deletion, encrypted backups and the privacy pages`

---

### Task 7: Launch (controller and Tom, not a subagent)

- [ ] **Step 1: Backup key, before Task 2.** `brew install age`. Generate a key pair with the private key going to a mode-600 temp file, save it to the 1Password item as `BACKUP_AGE_KEY` using a template file, check it by length, delete the temp file. Give Task 2 the public key.
- [ ] **Step 2: Cloud migration, after the final review.** Dry run, apply in one transaction, compare with local, confirm anon is refused. Confirm `cron.job` has the purge job.
- [ ] **Step 3: Backups.** Run the weekly job once, restore that archive into the local stack, then delete the unencrypted `2026-12-20` folder (it holds one account and no children).
- [ ] **Step 4: Preview check** with Tom's Google account: add a child with a photo and a grade, download, delete the account, confirm the database and storage are empty, sign in again and land on an empty family.
- [ ] **Step 5: Tom does the first real two-person join** on a preview build.
- [ ] **Step 6: Tom reads the policy and says to launch.** Stop here until he does.
- [ ] **Step 7: Google.** Add the homepage and `/privacy` links on the Branding page, then publish the consent screen.
- [ ] **Step 8: Switch on.** Set `NEXT_PUBLIC_ACCOUNTS_ENABLED=true` in Vercel Production and redeploy. Check sign-in, `/account` and `/privacy` on the live site, that signed-out pages make no Supabase calls, and that analytics still records.
- [ ] **Step 9: Rollback, if needed:** remove the variable and redeploy. Saved data stays in the database.
