# Class Scheduler

A fast, private, zero-build web app for scheduling class sections with OSUIT's **Banner Excel template** and your department's **anchor times**.

**Live:** https://michaelwilliams1589.github.io/class-scheduler/

Drop in your Banner `.xlsx`, place every section on a weekly grid (drag it, or click a time slot), watch room and instructor conflicts light up in real time, then export the finished file in the exact same 34-column Banner format.

## Privacy

Everything runs **in your browser**. Your spreadsheet is never uploaded, and this repository contains **no real school data** (only fake `DEMO` courses for the demo button). Work auto-saves to this browser's `localStorage` only.

> Never commit a real schedule spreadsheet, student data, or instructor IDs to this public repo.

## Features

- **Import** `.xlsx`, `.xls` or `.csv` (drag and drop anywhere, or the Import button). All 34 columns are kept in their original order; only the scheduling columns are edited.
- **Weekly grid** (Mon–Fri, Sat/Sun optional) with dashed lines on every anchor time, zoom, and blocks colored by course, room, instructor or campus.
  - Filter the grid by **Room**, **Instructor** or **Campus** to inspect one room's or one person's whole week.
  - **Drag** a section from the list onto a day, **drag a block** to move it (dropping on another day swaps that day), or select a section and **click a time slot**.
  - Drops snap to the nearest anchor (within a configurable tolerance) or to 5-minute steps. Hold **Shift** to skip anchor snapping.
- **Sidebar**: progress counter ("8 / 22 scheduled"), Unscheduled / All / Scheduled / Issues tabs, search, and Campus + Subject filters.
- **Quick editor** for each section:
  - Day presets `MW`, `TR`, `MWF`, `MTWR`, `M`, `T`, `W`, `R`, `F`, plus individual M/T/W/R/F/S/U toggles.
  - One-click **anchor start chips**, a custom start time (for evening classes such as 6:00 PM), **duration presets** (50, 75, 90, 110, 145 = 2h 25m, 180 = 3h), a custom end time or minutes, and **snap end to an anchor**.
  - Building and Room with autocomplete and one-click chips for rooms already in the schedule. Red, struck-through chips are busy at that time.
  - Instructor chips (from instructors already in the schedule, with busy markers) or type First / Last / ID / % responsibility (defaults to 100).
  - Meeting type, start and end dates, **Copy these dates to all sections**, Major Restriction, Special Permission.
  - **Clear time & room**, **Duplicate to new section**, **Add 2nd meeting (same CRN)**, and previous / next section buttons for fast passes.
- **Conflict detection**: room conflicts (same building + room), instructor conflicts, shown on blocks, in the sidebar, in the editor, and in a header badge that lists them and jumps to the sections. Back-to-back classes are not conflicts; sections whose term dates do not overlap are not conflicts. Rooms named Online / TBA / Web are ignored.
- **Off-anchor notice**: a soft warning (dashed block border, "off-anchor" tag) when a class starts away from an anchor time. It never blocks anything.
- **Export Banner .xlsx**: same sheet name, same 34 columns in the same order, day flags as `M`/`T`/`W`/`R`/`F`/`S`/`U`, and times as Banner 4-digit 24-hour `HHMM` (`0730`, `1510`). An export dialog also offers `HH:MM` (`07:30`) and a choice of date format (`MM/DD/YYYY` default).
- **Print / Save PDF**: a clean landscape weekly grid (respecting the current Room / Instructor / Campus filter) followed by a table of every section.
- **Auto-save, undo / redo** (Ctrl+Z, Ctrl+Shift+Z), JSON **backup / restore**, clear schedule, remove data, reset everything.
- **Light / dark / match-device** theme. Responsive for tablets and phones.
- **Load synthetic demo** to try everything with fake courses.

## Anchor times (as of 9/9/26)

`7:30 AM, 8:45 AM, 9:15 AM, 9:25 AM, 9:55 AM, 10:00 AM, 10:55 AM, 11:15 AM, 12:20 PM, 12:30 PM, 12:45 PM, 1:00 PM, 1:45 PM, 2:30 PM, 3:00 PM, 4:15 PM`

Change them any time in **Settings → Anchor times** (comma-separated; `1:00` without AM/PM is read as school hours: 7–11 = AM, 12–6 = PM). **Reset to 9/9/26 anchors** restores this list. The defaults live in `js/core.js` (`DEFAULT_ANCHORS_TEXT`).

## Banner column format

The 34 template columns are, in order: `COLLEGE, ACADEMIC_PERIOD, COURSE_REFERENCE_NUMBER, SUBJECT, COURSE_NUMBER, TITLE_SHORT_DESC, STATUS_DESC, CAMPUS_DESC, SCHEDULE_DESC, INSTRUCTION_METHOD_DESC, SUB_ACADEMIC_PERIOD, SUB_ACADEMIC_PERIOD_DESC, MAXIMUM_ENROLLMENT, MEETING_TYPE, START_DATE, END_DATE, M, T, W, R, F, S, U, BEGIN_TIME, END_TIME, BUILDING, ROOM, PRIMARY_INSTRUCTOR_ID, PRIMARY_INSTRUCTOR_FIRST_NAME, PRIMARY_INSTRUCTOR_LAST_NAME, PERCENTAGE_OF_RESPONSIBILITY, Major Restriction ? (Y or N), If yes, what major?, Special Permission Needed to Enroll?`

Edited by the app: `MEETING_TYPE`, `START_DATE`, `END_DATE`, `M`–`U`, `BEGIN_TIME`, `END_TIME`, `BUILDING`, `ROOM`, the three instructor columns, `PERCENTAGE_OF_RESPONSIBILITY`, and the three restriction columns. Everything else passes through untouched (including numeric `MAXIMUM_ENROLLMENT`).

Notes:
- The free SheetJS build writes values and column widths but not cell styling, so the exported header row is plain (no gray fill).
- If an imported file is missing one of the edited columns, it is appended at the end and you are told.
- Imported times and dates in other formats (`7:30`, `0730`, `7:30 AM`, `01/11/2027`, `11-JAN-2027`, Excel serials) are understood and re-exported in the format you choose.

## File structure

```
index.html        App shell (header, sidebar, grid, editor, dialogs)
css/styles.css    Themes, layout, grid, print styles
js/core.js        Pure logic: time/date parsing, Banner model, conflicts, export rows
js/demo.js        Fake demo data (DEMO courses, made-up people)
js/app.js         UI: import/export, grid, drag and drop, editor, settings, storage
assets/           Favicon
tests/core.test.js  Dependency-free tests for js/core.js (node tests/core.test.js)
.nojekyll         Tells GitHub Pages to serve files as-is
```

SheetJS 0.20.3 is loaded from `https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js` (needed only for Excel import and export; JSON backup and everything else work without it).

## Run locally

No build step. Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000   # then visit http://localhost:8000
node tests/core.test.js       # optional: run the logic tests
```

## Deploy

Push to GitHub and enable **Pages** on the `main` branch (root). The site updates within a minute or two of each push.

## Storage keys

`class_scheduler_state_v1` (schedule), `class_scheduler_settings_v1` (settings). **Settings → Backup & data** can download, restore or erase them.
