# Schedule import and letter grades

Status: approved by Tom 2026-12-22. Sections 1 (schedule import) and 2 (letter grades) are built. Revised 2026-12-23 with Tom: courses are the core. The planner imports the schedule (this year) and the printed Grade History (past years, section 3, built from a middle school printout), courses only. Grades stay as an optional page, filled in by hand or from a report card. Each is its own numbered step that says why we ask, with a walkthrough and screenshots; past final grades come along only if the parent ticks a box.

## Why

Parents shouldn't have to pick ten courses one by one when Genesis already has the list. And the MHS report card shows letters, while our Grades page only takes percentages, so a parent working from it is stuck.

## Rules for both

- **Optional.** Everything can be entered by hand. No upload step, no reminders.
- Nothing is saved until the parent presses the button on the review list. Anything imported can be edited like anything typed.
- Never ask for a Genesis login.

## 1. Schedule import (signed out and signed in)

**Source:** Genesis › Scheduling, the schedule PDF. One page, real text: Per, Course, Sem, Days, Room, Teacher.

**Where:** one line on "What have you already taken?": `Have the schedule PDF from Genesis? Fill this in for me`. 9th graders skip that screen today, so they get the same line after the grade question. If they use it, the screen opens with 9th grade only. If they don't, nothing changes for them. (Built: their line reads "Fill in 9th grade for me", since it sits on the English step.)

**Review list (made-up student):**

    FROM THE SCHEDULE            GRADE 10
    Geometry H                   Geometry Honors
    Chemistry                    [Academic v]  comes in two versions
    Physical Education 10, Health   Health and gym
    Freshman Writing             Freshman Writing
    Poetry Workshop              Not in our list. Left out.
    [Add 7 courses]   Cancel

**How it reads the file**
- In the browser, with pdf.js loaded only when a file is chosen. The file is never uploaded.
- By position on the page, after applying the page's own rotation (the schedule is stored upside down), not by text order.
- Uses course name and term. Name, locker, homeroom, room and teacher are never stored, logged or shown.
- It goes into the planner's "This year". If the date printed on the file is from another school year, say so and add nothing.

**Matching**
- By name: ignore case and spacing, H = Honors. No guessing: a near match is shown as not found.
- PE quarters and Health become the "health and gym" tick. Lunch is skipped.
- Same name in a regular and a Resource version: the parent chooses.
- Trust the schedule over our grade limits (Film Making is listed for 10 to 12 but 9th graders take it).
- Not in the catalog: signed in, offered as a custom course, with the parent entering credits. Signed out, left out and said so (the browser plan holds catalog ids only).
- Adds only. Never removes or replaces a course already in the plan; duplicates are skipped.

**When it can't**
- Report card or interim report: "This is a report card. Choose the schedule PDF."
- A scan, a photo, a locked file or anything unreadable: "We couldn't read this file. You can still add courses by hand."

## 2. Letter grades by hand (signed in)

- A grade box takes `97`, `97.5` or `A` to `F`. It shows back what was typed. We never turn a letter into a made-up percentage.
- Final when every grade is a number: unchanged.
- Final when any grade is a letter: average the letters (A 4, B 3, C 2, D 1, F 0), round half up, show a letter only. GPA already works from letters, so it needs no change.
- P, I, M, NC and the rest are not accepted: leave blank, or switch off "Counts toward GPA".
- Needs a database change: `grades` gets a `letter` column, and each row holds either a percent or a letter. The final typed from Genesis gets the same. Pushing it to the live database needs Tom's go-ahead.
- Backups, restore and "Download my data" must carry letters.

## 3. Grade History import (after 1 and 2)

For 10th to 12th graders: finished years' courses, and final grades when signed in. It uses the same review list.

**Source:** Genesis › Grading › Grade History. It is a web page, so the parent prints it to a PDF. Tried on an iPhone 2026-12-22: six pages, real text. Read by position, each course block gives grade level, school year, school, course, final grade, and credits attempted and earned. The Genesis menu prints over the first two pages but sits at its own positions, so it can be ignored.

**Instructions shown to parents (iPhone; check every tap on a real phone before shipping):**

1. In Genesis, open Grading, then Grade History.
2. Tap Share, then Print.
3. In the print preview, tap Share again, then Save to Files.
4. Come back here and choose that file.

On a computer: File, Print, Save as PDF. Only shown to 10th to 12th graders.

**Rules:** skip middle school rows. A course block can split across two pages, and "Totals" rows aren't courses. A row we can't read whole is listed as unread, never guessed.

**Still needed:** a printout with high school rows. The only sample has middle school years, where every credit is 0.

## Corrections this turned up

- The A 90, B 80, C 70, D 60 scale is on the MHS report card. Drop "our assumption" from the GPA note.
- The report card has Midterm Exam and Final Exam columns. How much they count is unknown, so the GPA note must say exams aren't included.

## Policy text

Both privacy texts and the terms say there is no connection to Genesis. Still true (the parent brings a file), but add: "If you choose a schedule PDF, it is read on your device and never sent to us. We keep only the courses you add." This changes the live page, so its snapshot is updated on purpose.

## Not in this version

- **Report card import:** letters only and about eight entries, so typing is enough until parents ask.
- The nicer grades view: approved from a mockup on 2026-12-22 (Tom: no arrows for changes) and built.
- Chrome extension, interim reports, state test reports.

## Approaches considered

1. **Read the PDF in the browser (chosen).** Private, free, works signed out. The PDF reader is a large download, so it loads only on use.
2. Read it on our server. Simpler code, but children's school files would pass through us.
3. Send a photo to AI. Handles any format, but shares a child's records with another company and can misread.

## Tests

Made-up schedules and students only. The real files stay out of the project. Check on an iPhone-size screen and with a file picked from the phone's Files app.

## Change, 2026-12-23: Gradebook replaces the schedule and the report card

Tom asked for a better page than the report card, whose letters can't settle cutoffs such as 87 or 91. Gradebook › Grade Summary has every course of the year (one that starts in February included) with exact percentages, so one file now covers this year's courses and, if the parent ticks a box, the grades. Past years still come from Grade History. Our final-grade average matched Genesis's FG on all nine graded courses in Tom's file.
