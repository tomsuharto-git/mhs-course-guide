# Already taken, and Still possible: short design

Status: approved by Tom 2026-12-22. Revises the locked spec's A1 (grade question) by adding a screen after it; builds A1 for signed-out visitors, which was never done.

## Why

A 10th to 12th grader's plan starts from middle school math. The planner should start from what the student has really taken, then show simply what each choice still allows by senior year.

Found on 2026-12-22:
- The course picker hides courses whose prerequisite isn't in the plan. On an empty plan that hides 28 of 124 ninth-grade courses (Geometry, Algebra II Honors, Spanish II Honors), so a finished year can't be entered.
- Pathways ignore what was taken. With Geometry Honors in 9th, all 8 math pathways are offered; 2 fit.

## Approaches

1. **Ask first, then suggest only what fits.** Most work, fixes both problems. **Picked by Tom.**
2. Pick a pathway, correct it on Review. Still starts from middle school math.
3. Only unhide the courses. Pathways still ignore what was taken.

## Part 1: Already taken

**Grade question (spec A1).** Signed out, first visit with no saved plan: "What grade are you in?" 9, 10, 11, 12, Not yet at MHS. Skippable. Stores the class year in localStorage (`mhs-class-of`), never the grade. A returning visitor with a plan isn't interrupted: Review has a "Set grade" link. Signed in, the child's Class of answers it, so it isn't asked.

**The screen.** Grades 10 to 12 only. One column per finished year plus the current year; on phones the years stack.
- Rows: English, Math, Science, Social Studies, World Language. Each is a list of every course offered in that grade, with no prerequisite filter. A second course can be added to a row.
- Health & PE: one ticked box per year, "Took health and gym".
- "Add an elective" opens the course picker, also unfiltered. "Not listed" is the existing custom course, signed in only.
- Continue, or Skip for now. Reachable later from Review ("Edit what you took").

**Afterward.**
- Autofill and pathways never write to a finished year. In the current year they fill only subjects left blank. Signed out follows the same rule once a grade is set.
- Math, Science and the other pathway steps show pathways that match what was taken. The rest sit behind "Show all".
- If none fits, the step keeps the courses taken and offers each remaining year as a list of courses whose prerequisites are met.
- Year states (Completed, In progress, Planning) and quiet warnings for finished years now apply signed out too, as the spec shows.

## Part 2: Still possible

One line under the choice on the Math, Science and World Languages steps. No new page, chart or score.

> **Still possible by 12th grade:** AP Calculus AB, AP Statistics
> **Out of reach at one math class a year:** AP Calculus BC, Calculus III

Changing a course adds what changed: "Switching to Geometry closes AP Calculus BC and Calculus III."

- Lists AP and High Honors courses only.
- Worked out from the catalog's prerequisites and grade levels: walk forward from the courses in the plan, one course a year in that subject. Always says "at one class a year", because doubling up can reopen a door.
- "Possible" is about the course order only. The line ends "This only checks the usual order of courses. Many also need a minimum grade or a teacher's recommendation, and families can ask the school to move a student up a level." (Tom asked what the first wording meant, 2026-12-22.) Entry rules stay on Review.
- Some courses need two earlier courses (AP Biology: Honors Biology and Honors Chemistry), but `prerequisites` means "any one of". The walk needs the "both" rules from the Program of Studies too.
- Nothing is typed by hand, so next year's catalog updates it.

Checked against the Program of Studies: regular Geometry in 9th still reaches AP Calculus AB (Algebra II Honors, then Precalculus Honors or AP Precalculus). It does not reach BC, which needs AP Precalculus/Intro. to Calculus or AP Calculus AB first.

## Not doing

Admission odds, college search, a college unit check (separate, later), electives or English in "Still possible", doubling-up advice, grades on the Already taken screen.

## Left to the builder

Exact spacing and list styling, using the planner's existing cards. How the forward walk is cached.

## Done when

- A signed-out 10th grader can enter Geometry Honors for 9th and Algebra II Honors for 10th, and sees only math that follows.
- No autofill, pathway swap or step visit changes a finished year, signed in or out.
- Existing saved plans and share links open exactly as today.
- For every starting math course, the "Still possible" line matches a hand check against the Program of Studies.
