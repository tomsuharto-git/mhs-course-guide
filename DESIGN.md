# Design guide

How the MHS Course Guide looks, and why. Approved by Tom on 2026-12-22 from mockups of the homepage and the planner's Review page. Follow it for every screen. If a screen needs something this doesn't cover, change the guide on purpose rather than adding a one-off.

**The idea:** the school's own pathway flowchart is a table of subjects by grade. So is a four-year plan. The site is a set of plain, ruled tables and lists that show real courses. Parents use it on a phone in the weeks before scheduling, and print it for a counselor.

## Type

- **Bebas Neue** (`--font-heading`): page titles, section titles and grade numbers. Never below 24px, never for labels, buttons or course names.
- **DM Sans**: everything else, course codes included. No third font.
- Body 16px, lists and tables 15px, small print 13 to 14px. Nothing smaller than 13px.
- Sentence case. No tracked capitals.

## Color

| Token | Use |
|---|---|
| `mountie-blue` #254093 | Things you can click, and nothing else. One exception: the homepage banner |
| `text` #1a1a1a | Text, course and department names |
| `text-muted` #64635e | Secondary text |
| `border` #e3e3e0 | Rules between rows |
| `warn-bg` #fff3d1 with `warn` #7a4b00 | Something the parent still has to do |
| red | Deleting, and errors |

The page is white. Green means "met" or "saved".

**Department colors** are a code, not decoration. They appear only as a small dot beside the name (`DeptDot`), never as text, borders or fills. The nine shades live in `DEPARTMENT_META` (`src/data/types.ts`). They were picked to stay apart from each other and from the blue. The name is always next to the dot, because nine colors can't be told apart by everyone.

## Lines, not boxes

- Separate rows with a hairline, and head a table with a 2px dark rule.
- A box is only for something that sits on top of the page or interrupts it: a dialog, a picker, a confirm, a form field, or a choice you select.
- No shadows (dialogs and menus aside), color bars, icon tiles, gradients or decorative motion.
- In a list or table of courses, names stay dark and underline in blue on hover: the whole list is links. Everywhere else a link is blue.
- One solid blue button per screen. Everything else is a text link in blue.

## Words

- Name the courses. "Global Studies H, U.S. History I H" beats "Honors sequence".
- Show a course's level only when its name doesn't say it (`LevelNote`). Academic is the default and isn't shown. The course page states the level once, in its facts line.
- No intro that only describes the screen. Give the fact that matters, or nothing.
- The site is unofficial, and copy never implies otherwise.

## Phone and print

- A plan is a table on a wide screen and on paper, and one short list per grade on a phone. It's the same markup (`PlanTable`).
- Touch targets are at least 40px tall.

## The Claude design system

The same rules as a Claude design system, for flyers, slides and handouts: https://claude.ai/artifact/2oNA1SJVWZ1ktkGAAf2Ch5 (private to Tom's personal account, slug `0e9263b6-2621-4c99-a5d7-a11c40410188`). Made from this site on 2026-12-22. It doesn't update itself: when a color, type size or rule changes here, change it there too.
