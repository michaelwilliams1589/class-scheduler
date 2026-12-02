# Class Scheduler

A fast, private, zero-build web app for scheduling class sections with OSUIT's **Banner Excel template** and your department's **anchor times**.

**Live:** https://michaelwilliams1589.github.io/class-scheduler/

A magnetic scheduling board: **drag classes into anchor time slots, then drag instructor names and rooms right onto the classes**. Start from scratch by typing a class, or import a Banner `.xlsx` or a Revised master teaching schedule (`.txt` / paste). Imports exclude Tulsa classes and sections assigned to Tadd Schowengerdt. Room and instructor conflicts light up in real time, and the finished file exports in the exact same 34-column Banner format.

## Privacy

Everything runs **in your browser**. Your own names, rooms and classes live only in `localStorage` (and in files you export). Your spreadsheet is never uploaded, and this repository contains **no real school data** (only fake `DEMO` courses for the demo button). Work auto-saves to this browser's `localStorage` only.

> Never commit a real schedule spreadsheet, student data, or instructor IDs to this public repo.

## The magnetic board

The left side is a four-part **drag palette** (Instructors, Rooms, **Course palette**, Classes); the main area is a board of anchor-time slots.

| Tray | What it holds | Add one | Drag it to |
|---|---|---|---|
| 👤 **Instructors** | Name pills with a count of assigned classes. Filled from any imported or demo sheet, plus names you add (saved in `localStorage`). | Type `Pat Example` (or `Example, Pat`, optionally followed by an ID) and press Enter. | Any class card or block (assigns immediately), a class in the tray, or an empty slot (opens a quick card pre-filled with that instructor). |
| 🏫 **Rooms** | Room pills (`CEC 104`, `SET 11B`) with a usage count. Filled from the sheet, plus rooms you add. | Type `SET 11B` and press Enter (last word = room, the rest = building). | Any class card or block (assigns the building and room), or an empty slot. |
| 📚 **Classes** | Every section as a draggable card. | Type `ETDE 2113 Intro to PLCs` and press Enter. Works with no file imported. | Any `(day, anchor time)` cell. Drag a placed card back to the tray (or click `×`) to unschedule it. |

**Anchor Slots Board (default view).** Each row is an anchor time (7:30 AM … 4:15 PM) plus an **Evening / Custom** row for any other start time; columns are Mon–Fri (Sat/Sun optional). Every cell is a drop zone.
- **Drop mode** (`MWF` | `TR` | `MW` | `Single day`): `MWF` is the default, so dropping a class on 9:25 AM puts it on Monday, Wednesday, **and** Friday at 9:25 AM in one drop. `TR` is Tuesday and Thursday; `MW` (Monday and Wednesday only) and `Single day` are still available when you pick them. If a saved or imported schedule still has MW-only sections, a **Convert N MW → MWF** button appears next to Drop Mode — one click flips them all to Mon/Wed/Fri, recalculates end times (when auto-calc is on), and offers **Undo**. You can also type “convert MW to MWF” in **✨ Ask Schedule**.
- Each card shows course, title, CRN (or a muted “No CRN” in the tray/table when blank), instructor, room, start → end time, and quick `MWF` / `TR` / **Full-Time** / **Hybrid** / `✎` / `×` buttons. Clicking `MWF` or `TR` flips the meeting days and, when auto-calc is on, recalculates the end time (shorter sessions for 3 days/wk than for 2). Blank CRNs are safe: unique IDs, instructor hours, and course counts never collapse two different sections that both lack a CRN.
- Dropping an instructor or room onto a card assigns it. A clash turns the card red, tags the offending name or room with ⚠, and shows a toast naming the other class.
- Dropping a class on Evening / Custom asks for the start time.
- Click a card to open the Quick Editor drawer (end time, duration, CRN, dates, restrictions).

**Timeline view.** The proportional time grid. Instructor and room pills can be dropped on blocks, and you can **drag a block's bottom edge to resize it** (snaps to anchors; hold Shift for free 5-minute steps).

**Feedback.** While you drag, valid targets highlight (class → slots; instructor/room → class cards with a "Drop to assign" label). Every draggable has a `⋮⋮` grip.

**Touch and keyboard-friendly alternative.** Tap a name or room pill to "arm" it, then tap a class card (or an empty slot). `Esc` cancels. Dragging with a mouse works everywhere; touch screens can use tap-to-assign.

## Instructor hours, catalog hours and seat time (automatic)

- **Instructor hours strip** (above the board): the department instructors (Amanda Cullum, Carlos Ize, Matthew Williams, Michael Williams, Darrel Cunningham) start in the Instructors tray (names only; double-click a name to edit it, × to remove it, add more any time; names in an imported schedule appear automatically). Each shows live teaching hours, a bar and *under / at target / over / OVERLOAD* against the target in Settings (default 15, overload above 18). Click a name to show only that person's calendar blocks and open a compact list of *all* of their classes (including internships, online sections, and unscheduled / To-place rows), grouped with counts and hours (for example `2 × AC/DC Circuits I (ETDE 1283) — 6 hrs`). Click a group or section to open the Quick Editor; click the name again or **Show all instructors** to return.
- **Teaching load** = catalog credit hours × `PERCENTAGE_OF_RESPONSIBILITY` / 100 (blank = 100%), each CRN counted once per instructor. Lab credits can be weighted in Settings. **Internships** count their **catalog credit hours × % responsibility** toward teaching load by default: **`ETDE 2809` Electrical/Electronics Internship** is **9 hours** (AAS Electrical/Electronics Option; mapped to the **AAS Electrical/Electronics** cohort), and **`ETDE 4112` Electrical/Electronics Instrumentation Internship** is **12 hours** (BT Semester 9). The **AAS Instrumentation & Automation Option has no internship**. Under **⚙ Settings → Internship load hours**, leave the box blank to keep catalog hours, type **0** to exclude internships from the total, or enter a flat credit such as 1–3. Hover an instructor's hours card for the breakdown (e.g. `ETDE 1363 (3h), ETDE 2809 (9h intern)`). A muted `2 interns (0h)` tag appears only when internships are explicitly set to 0.
- **📊 Course counts** lives in the left sidebar as a collapsible, scrollable tray (alongside Instructors, Rooms, the Course palette, and Classes), so it no longer sits above the calendar. Each compact row shows the course code, short title and a count (e.g. `ETDE 1293 · AC/DC Circuits II [2]`). The tray summary reads like `(26 · 11 courses)`. Click a row to filter the board, sidebar and table to that course; click again or **Show all** (or **Clear filters**) to return. Hover a row for the campus, seat and instructor breakdown. The Print / Send package still includes a **Course Section Counts** summary (checked by default).
- **🎓 Student cohorts:** A cohort is one semester’s group of students (they usually take 3 or 4 classes together). The official **2026–27 OSUIT Instrumentation & Automation Plan of Study** (revised 11/6/26) is pre-loaded out of the box: **Semester 1 (AAS)** through **Semester 5 (AAS)**, then **Semester 6 (BT)** through **Semester 9 (BT)**, with required `ETD` / `ETDE` / `ETDG` courses already mapped (for example `ETDE 1293`, `ETDE 1343`, and `ETDE 2253` are all **Semester 2 (AAS)**). `ETDE 2183` Fiber Optic Fundamentals is the Associate-level (AAS) technical elective and is pre-mapped to **Semester 5 (AAS)**. The in-app **❓ How-To Guide** has a full **Student cohorts** chapter listing all nine semesters and how to use them.
- **Cohort conflicts & view:** The scheduler flags a **student-cohort conflict** when two *different* courses in the same cohort overlap and a student has no other section they could take instead (two sections of the *same* course may overlap). The Conflicts badge lists Instructor / Room / Student Cohort separately; cards show a purple **🎓 Sem 2** tag. Use the **Cohort** filter or **Color by → Cohort** to see that group’s student timetable. Auto-place and ✨ Ask Schedule avoid instructor, room, *and* student-cohort clashes. Ask Schedule remembers the last class it placed, so you can say “give it to Matthew”, “move it to TR”, or “remove it,” and the calendar plus instructor hours update immediately. Short names work in Ask Schedule: “Show Semester 2 schedule” means **Semester 2 (AAS)**; you can also ask “Any cohort conflicts?” or “Assign ETDE 2183 to Semester 5.” Edit any row in **⚙ Settings → Student Cohorts** or the Quick Editor. If a saved map in this browser is empty, the official plan is seeded automatically; **Reset to OSUIT 2026–27 degree plan** reloads it in one click. Custom names like “Summer Cohort” are still welcome. Cohort assignments live in this browser and in JSON backups, not in the 34 Banner `.xlsx` columns.

- **👥 Cohort sizes & auto-sync:** Enter the student headcount for each cohort in **👥 Cohort Sizes** (header or next to the Cohort filter) or under **⚙ Settings → Student Cohorts**. Face-to-face classes default to a cap of **12**, so 20 students need 2 sections (30 need 3; 12 need 1). **Online and Internship classes are uncapped** and are never auto-trimmed for headcount. Changing a count (or pressing **🔄 Apply & Refresh Calendar** / toolbar **🔄 Refresh**) both *adds and places* missing daytime sections and *trims* extra latest daytime sections — instructor hours update immediately. **Evening 6:00–9:00 PM classes**, Online/Internships, and **protected instructors** are never auto-removed. **Carlos** can only work after **9:00 AM** and is protected from auto-trim by default (edit or add rules under **⚙ Settings → Instructor availability & protection**). Auto-place and Ask Schedule will not suggest a start before that time; a manual earlier start shows an **⏰ Availability** warning. Every sync offers 1-click **Undo**.
- **🔗 Combine sections:** If an instructor quits or is fired last minute, open the section you want to keep in the Quick Editor and use **🔗 Combine with another section…**, or click the departing instructor’s name and use **🔗 Combine this section into** a colleague’s section of the same course. The surviving section keeps its days, time, room, instructor, and CRN; enrollment caps and headcounts are added together; the absorbed section is removed (hours and the room/time slot are freed). **Undo** is offered.

- **⛶ Whole calendar** in the view toolbar hides the left sidebar and tightens the header, hours bar and grid so the entire Mon–Fri week (all populated anchor rows plus Evening) fits on one screen. Empty anchor rows slim to ~26px; check **Hide empty slots** to drop them entirely. **✕ Exit whole calendar** or **Esc** returns to the editing layout. Drag-and-drop still works.
- **Catalog hours**: `js/core.js` has the OSUIT ETDE course list (public catalog/plan of study). Credits = last digit of the course number (OSU catalog rule). The lecture/lab split comes from the section's Banner `SCHEDULE_DESC` ("Combined lecture and lab" = 2 lec + 1 lab for a 3-credit course, "Lecture" = all lecture, internships have no seat time). Override credit / lecture / lab hours per course in the editor.
- **Seat time** = (lecture credits × 50 min + lab credits × 150 min) per week × 16 standard weeks = term minutes, spread over the section's real term weeks (from its start/end dates) and multiplied by the face-to-face share (Online = 0, Blended = 50% by default, or a per-section %). Every class card, the table, the Issues tab and the editor show "✓ Seat time met: 250/250 min/wk" or "⚠ Short 25 min/wk". **Auto-fill end** sets the end time from the start time and days per week; with "Auto-set end time" on (default), dropping a class on a slot does it automatically. All constants are editable in Settings; the header **⏱ Seat time** button is a standalone calculator.
- **🖨 Print / Send schedule** prints a "Complete Course Schedule" package (header with term, department, date and section count; instructor workload table; full schedule table with CRN, course, title, days, times, room, instructor, hours, seat time, campus, max enrollment, restrictions; optional weekly grid). Choose *Save as PDF* to send it off.

## Auto-place on the calendar

- **Banner Class Search paste** now auto-places every timed class on the calendar as soon as you hit Import (on by default, along with snap-to-anchor). Daytime classes go to `MWF` or `TR` (Monday/Wednesday/Friday or Tuesday/Thursday, whichever avoids a room or instructor clash); evening classes (5:00 PM or later) go to a single night (`M`, `T`, `W`, or `R`). Internships stay in **To place**. Cards get a small `auto` badge until you click MWF/TR, drag, or edit them. Undo is on the toast.
- **✨ Auto-place classes** in the toolbar (and on the empty board) does the same for a blank Excel import: it spreads classes across 9/9/26 anchors on MWF/TR using catalog seat-time length (shorter per-session times for MWF than TR), avoiding clashes, so you can see everything at once and drag from there.
- **Instructors** and **Rooms** in the left sidebar are collapsible (Rooms starts collapsed when there are many rooms) so the **Classes** list always has the majority of the height.

## Banner Class Search paste and snap to anchors

- **Paste from Excel / Banner / master schedule:** The paste box auto-detects text copied from Banner Class Search, a Banner Excel/TSV table, or a **Revised master teaching schedule** (instructor blocks with Course, CRN, Time, Room, and Enrolled). Course titles are mapped to official ETDE catalog codes (including AAS Internship `ETDE 2809` at 9 cr and BT Internship `ETDE 4112` at 12 cr). Days are not in that file, so Auto-place assigns `MWF` or `TR` (and a single evening night) to avoid overlaps while keeping the imported times. Imports exclude Tulsa classes and sections assigned to Tadd Schowengerdt. It fills in course, CRN, credit hours, instructor, building/room, start/end times, dates, campus and max enrollment. Banner Class Search copies every row as `SMTWTFS` with no highlight, so **Import auto-places** every timed class on the calendar (MWF or TR for daytime, a single night for evening, skipping internships) and, by default, snaps daytime starts to the nearest 9/9/26 anchor. Drag any card or click **MWF** / **TR** to adjust. A blank Excel sheet (no days or times) stays in **To place** until you click **✨ Auto-place classes**.
- **ETDE 2809 Electrical/Electronics Internship** is 9 credit hours (AAS Electrical/Electronics Option). **ETDE 4112 Electrical/Electronics Instrumentation Internship** is 12 credit hours (BT Semester 9). The Instrumentation AAS option has no internship. **ETDE 2183 Fiber Optic Fundamentals** is in the catalog as 3 credits (2 lecture + 1 lab). The Banner building **Health & Environmental Tech** maps to `HET` (e.g. Capstone in HET 140).
- **Blended Banner rows:** If Class Search lists a classroom meeting and a second `Type: Web/Online` line, paste keeps the classroom time, building and room and sets `INSTRUCTION_METHOD_DESC` to `Blended` (it will not overwrite the room with Online). A `Term: Spring 2027` line at the top of the paste is saved as the schedule’s term name.
- **Clear CRNs for a new schedule:** Pasting has a **Clear CRN numbers (new schedule)** checkbox (on by default). File import uses the Settings option **Clear CRNs when importing a past schedule** (default on) and the import toast offers **Undo** plus **Keep CRNs**. **⚙ Settings → Backup & data → Clear all CRNs** strips them anytime. Banner `.xlsx` export leaves the CRN column blank.
- **📦 Course palette:** Drag a catalog chip (ETDE number + name, e.g. `ETDE 2113 · Intro to PLCs`) onto an Anchor Slot to spawn a new section with a blank CRN and the current Drop Mode (`MWF` / `TR` / `MW` / Single day). The chip stays in the palette so you can drop several sections of the same course. End time is calculated from days/week, lecture/lab split, term length, and Full-Time vs Hybrid %, then rounded to 5 minutes.
- **Full-Time ↔ Hybrid:** One-click toggle on every scheduled card (and Full-Time 100% / Hybrid 75–25% / Online 0% plus a custom % in the editor’s **Delivery & Seat Time** box). Toggling updates the instruction method, in-person %, required weekly minutes, and end time, then rechecks conflicts and seat time. Settings: **Auto-calculate end time when dropping or changing days/hybrid** (default on) and editable seat-time rules (minutes per lecture/lab credit, standard weeks, default hybrid %).
- **🧭 Smart planner** (toolbar **Start / Smart planner**) reviews schedule health, then offers three daytime timetable options (Minimum changes, Morning preference, Afternoon preference). Evening classes, internships, online sections, and protected faculty are left alone. You can also compare a saved backup against the current semester.
- **👥 Faculty rebalance** (toolbar **Faculty rebalance**, or from Ask Schedule) previews replacement assignments when an instructor is leaving, with Minimum-changes and Balanced-workload strategies. Nothing is applied until you confirm; the departing instructor is then hidden from the palette. Use **Undo** to roll back.
- **✨ Ask Schedule** (toolbar, welcome screen, or `Ctrl+/`) opens a chat drawer on the right so you can watch the calendar update. The **Offline Smart Engine** needs no API key, can audit schedule health, compare faculty workloads, and preview replacement plans, prefers **MWF** and **TR** for daytime placements (it still honors an explicit “MW” or “Monday Wednesday” without Friday), and answers questions like “Where can Fiber Optics fit for Amanda Cullum?”, “Add a Fiber Optics class for Amanda”, “Who has room under 15 hours?”, “What rooms are open TR 9:15?”, “Show conflicts,” “How many sections do we need for 20 students?”, “When can Carlos work?”, and “Add a Circuits I class” (which creates and places the section on the calendar — including when Gemini is connected — and updates instructor hours). **Review calendar edits** before applying. You can opt into automatic additions for explicit add requests. Ask “What does Carlos teach on Monday?” and follow up with “What about Tuesday?” to keep the instructor filter. Ask “Show enrollment for CRN 12345” or “Any classroom conflicts on Thursday?” for details from the loaded schedule. Optional **Full AI** (Gemini, OpenAI, Claude, or Grok) lives under **⚙ Settings → AI Assistant**. The Ask Schedule drawer and **⚙ Settings → ✨ AI Assistant** show a 3-step **Connect free Google Gemini** box with a prominent [Open Google AI Studio API Keys ↗](https://aistudio.google.com/app/apikey) link (free tier available): sign in, create a key, paste it, leave **Model** at the default `gemini-3.5-flash-lite` (or pick `gemini-3.8-flash`), and click **🔌 Test & Connect**. You can also choose OpenAI, Claude, or Grok — the key-page link updates with the provider ([OpenAI](https://platform.openai.com/api-keys), [Anthropic](https://console.anthropic.com/settings/keys), or [xAI](https://console.x.ai/)). The Model control is a dropdown (plus Custom…) so a password manager cannot autofill “Gemini API Key” into the model name; invalid saved names fall back to the default. A green **✓ Connected** badge (saved as non-secret metadata in `class_scheduler_ai_meta`) stays after a reload until you change the key or click **Disconnect**. The API key itself is stored only in this browser (`class_scheduler_ai_key`) and is never written into JSON backups or the GitHub repo. If an AI call fails (CORS, bad key, or no network), the Offline Smart Engine answers and explains why. **📋 Copy for any AI** in the Ask Schedule drawer copies your question plus a stripped schedule summary (no CRNs or IDs) so you can paste it into ChatGPT, Grok, Claude, or Gemini where you are already signed in.
- **❓ How-To Guide** in the header (and on the welcome screen) opens an in-app, plain-English handbook covering import, Banner paste, the Course palette, drag-and-drop, add/delete, Full-Time/Hybrid and seat time, Ask Schedule, and print/export, plus a one-page cheat sheet. It works offline and can be printed from the guide window.
- **Snap to 9/9/26 anchors:** Pasted summer times often don't match the current anchors. Daytime classes (before 5:00 PM) that start off an anchor get a one-click **→ 7:30 AM** (nearest anchor) button on the tray, the card and the editor. It moves the start and shifts the end by the same amount so the length stays the same. Evening classes (5:00 PM or later) are never auto-snapped. Use **Snap daytime to anchors** in the toolbar (with Undo), or check *Snap daytime start times to nearest 9/9/26 anchor* in the paste dialog.

## Features

- **Import** `.xlsx`, `.xls`, `.csv`, `.txt`, or `.tsv` (drag and drop anywhere, or the Import button). Banner files keep all 34 columns in their original order; a Revised master teaching schedule is recognized and converted automatically. Imports exclude Tulsa classes and sections assigned to Tadd Schowengerdt.
- **Paste from Excel**: the **Paste from Excel** button (also on the welcome screen) opens a box where you can Ctrl+V rows copied from Excel, with or without the header row. A live preview shows “Detected 22 sections, 34 columns.” Choose **Replace** the current schedule or **Append** extra classes to it. Tab-separated (Excel) and comma-separated (CSV, including quoted fields) both work.
- **Copy for Excel (TSV)** in the Export dialog copies the 34-column tab-separated table to the clipboard so you can paste it straight back into Excel. The usual **Export Banner .xlsx** download is still there.
- **Timeline grid** (Mon–Fri, Sat/Sun optional) with dashed lines on every anchor time, zoom, and blocks colored by course, room, instructor or campus.
  - Filter the grid by **Room**, **Instructor** or **Campus** to inspect one room's or one person's whole week.
  - **Drag** a section from the list onto a day, **drag a block** to move it (dropping on another day swaps that day), or select a section and **click a time slot**.
  - Drops snap to the nearest anchor (within a configurable tolerance) or to 5-minute steps. Hold **Shift** to skip anchor snapping.
- **Classes tray extras**: progress counter ("8 / 22 scheduled"), To place / All / Placed / Issues tabs, search, and Campus + Subject filters. A **🗑 Delete class** button on each card in the tray, in the table view, and in the Quick Editor removes the section completely (different from **×** on a board card, which only unschedules the time). A toast offers **Undo**.
- **Add class inherits term defaults**: a class you add by hand (or with “+ Add class”) copies `COLLEGE`, `ACADEMIC_PERIOD`, `CAMPUS_DESC`, `SUB_ACADEMIC_PERIOD`, `SUB_ACADEMIC_PERIOD_DESC`, `START_DATE` and `END_DATE` from the loaded schedule, so a new Summer 2026 section is ready for Banner export.
- **Quick editor** for each section:
  - Day presets `MWF`, `TR`, `MW`, `MTWR`, `M`, `T`, `W`, `R`, `F`, plus individual M/T/W/R/F/S/U toggles.
  - One-click **anchor start chips**, a custom start time (for evening classes such as 6:00 PM), **duration presets** (50, 75, 90, 110, 145 = 2h 25m, 180 = 3h), a custom end time or minutes, and **snap end to an anchor**.
  - Building and Room with autocomplete and one-click chips for rooms already in the schedule. Red, struck-through chips are busy at that time.
  - Instructor chips (from instructors already in the schedule, with busy markers) or type First / Last / ID / % responsibility (defaults to 100).
  - Class details (subject, number, title, CRN, max enrollment, campus, term, schedule type) so a from-scratch class is complete.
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
js/app.js         UI: palette trays, anchor board, timeline, drag and drop, editor, import/export, settings, storage
assets/           Favicon
tests/core.test.js  Dependency-free tests for js/core.js (node tests/core.test.js)
.nojekyll         Tells GitHub Pages to serve files as-is
```

SheetJS 0.20.3 is shipped as `js/xlsx.full.min.js` so Excel import/export works offline (in the zip and on GitHub Pages). If that local file is missing, the page falls back automatically to cdn.sheetjs.com, then jsDelivr, then cdnjs. JSON backup and everything else work without it.

## Run locally

No build step. Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000   # then visit http://localhost:8000
node --test tests/*.test.js   # run all repository tests
```

## Workload and conflict review

Open **Faculty rebalance → Balance current faculty** to preview qualified reassignments
toward the default 15-hour target. Review each instructor's before-and-after hours
and apply the plan when it fits your department's needs. Use **Smart planner** to
preview timetable changes for instructor, room, cohort, and availability conflicts.

## Standalone HTML

Build the single-file edition from the same sources as GitHub Pages:

```sh
python3 scripts/build-standalone.py /tmp/class-scheduler-standalone.html
```

Open the generated file directly in a browser. It includes the styles, application,
and Excel library, so local scheduling and Excel import/export work offline.
Rebuild it whenever the hosted source changes. Browser storage for a local file is
separate from the hosted site. Use JSON backup and restore to move a schedule between editions.

## Browser regression smoke test

Run `node tests/browser-smoke.mjs DEBUG_ENDPOINT HOSTED_URL STANDALONE_URL` with
Node 24 and an isolated Chromium instance exposing a local DevTools endpoint.
Start Chromium with a temporary profile and one `about:blank` tab. Pass the URL
of a locally served repository, and open the generated file directly or serve
it from a separate local URL. The smoke test uses a tablet viewport and fictional
data to check import filters, Undo, drag-and-drop, Carlos's availability, Excel
export, offline Ask follow-ups, AI setup, reload persistence, and rebalance.

## Deploy

Push to GitHub and enable **Pages** on the `main` branch (root). The site updates within a minute or two of each push.

## Storage keys

`class_scheduler_state_v1` (schedule), `class_scheduler_settings_v1` (settings), `class_scheduler_palette_v1` (instructor names and rooms you added). **Settings → Backup & data** can download, restore or erase them.
