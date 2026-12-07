# Final Presentation Script — COMP 523 Team H

Target length: about 15 minutes. The slide deck is `final-presentation.pptx` (16 slides).
Speaker roles are placeholders (Speaker 1–4). Split them however your team likes.

| Part | Slides | Speaker | Time |
| --- | --- | --- | --- |
| Intro and problem | 1–3 | Speaker 1 | 2:30 |
| Live demo | 4 (5–7 are backups) | Speaker 2 | 5:30 |
| AI Assistant | 8 | Speaker 2 | 0:55 |
| Platform, architecture, changes, testing | 9–12 | Speaker 3 | 3:30 |
| Lessons learned and department rollout | 13–15 | Speaker 4 | 2:20 |
| Thanks | 16 | All | 0:15 |

---

## Before you record

1. Start Docker Desktop, install Node.js 22 or newer, and open a terminal at the repository root.
2. Run `npm run setup` once. The setup command prepares the isolated demo database and fixtures.
3. Run `COMP523_DEMO_ASSISTANT=true npm run demo`. If setup has already been completed and you want to restore the demo data, stop the server and run `npm run demo:reset` before starting it again. Reset removes the disposable demo's edits.
4. Open http://localhost:3000/demo in regular Chrome. Choose **Continue as demo administrator** for the term-planner chapter. For the AI examples, use Faculty for room queries and Administrator for course planning.
5. Follow [the Assistant recording guide](../handoff/assistant-recording-guide.md) for the exact prompts and expected training results. The snapshot is refreshed at demo startup.
6. Open the slide deck in a second window. Share the screen in Zoom and record. Keep the questions and results readable.

---

## Slide 1 — Title (Speaker 1, 0:30)

> Hi, we're Team H. Our client is Professor Montek Singh in the Computer Science department.
> Every term, the department has to decide which classroom each CS section meets in, and keep that in
> sync with the university's schedule and with the room calendars the department uses every day.
> We built a web app that puts all of that in one place.

## Slide 2 — The problem (Speaker 1, 1:00)

> Today that information lives in three places that don't talk to each other.
> First, a planning spreadsheet, where next term's sections are typed in by hand. There are no conflict
> checks, so nothing stops two classes from going into the same room at the same time.
> Second, 25Live and ConnectCarolina. That's the official university schedule. It's run by the
> Registrar, and the department can't edit it directly.
> Third, Google Calendar. The department keeps one calendar per room, with seminars, faculty meetings,
> and copies of the classes.
> Our users are the department staff and faculty who plan each term and book these rooms. Right now, a
> double-booked room, or a 48-student class in a 21-seat room, gets found by eye, and often late.

## Slide 3 — What the client asked for (Speaker 1, 1:00)

> At our first meeting, Professor Singh drew four goals on the whiteboard.
> One: get 25Live's classes onto the room Google Calendars. That's done.
> Two: send changes back to 25Live. Nobody outside the Registrar can write to 25Live, so instead the app
> writes the change request for you, ready to paste into ConnectCarolina or the Registrar's form.
> Three: a course calendar inside our app. That became the term planner, which replaces the spreadsheet.
> Four: check the plan against 25Live. Every section in the planner shows whether it matches.
> Now let's see it working.

---

## Slide 4 — Live demo (Speaker 2, 6:00)

Switch to the browser. Keep the six steps on the slide as your checklist.

### Step 1: Schedule page (0:45)

On the home page:

> This is the schedule page. Every room in Sitterson and Brooks is one row, and every class or booking is
> a block on that row, a bit like 25Live's daily grid. The data comes from 25Live and the room calendars.
> At the top is the Problems list. The app found three room conflicts, one room that's too small, and
> one case where the Google Calendar copy of COMP 301 doesn't match 25Live: the calendar says 2:00, but
> 25Live says 1:25. Before, someone would have to compare those by hand.

Optionally click the red COMP 301 block to show its details, then close it.

### Step 2: Find a room (0:45)

Type `Wednesday 1:15 min class with capacity at least 50` in the search box.

> Say I need a room for a 75-minute class on Wednesdays with at least 50 seats. I can just type that.
> The app reads it as Wednesday, 75 minutes, 50 or more seats, and lists every room that's free on every
> Wednesday this term, with the times it's free.

Clear the search.

### Step 3: Term planner (1:30)

Click **Term planner**.

> This is the term planner, which replaces the department's planning spreadsheet. It has the same
> columns: course, section, meeting pattern, instructor, room, cap, and a status and a note.
> Each row also shows whether it matches 25Live and any problems. COMP 301 and COMP 550 overlap in SN011,
> and COMP 421 has a cap of 48 in a 21-seat room.
> You can also paste rows straight from the old spreadsheet with **Import from sheet**, and the app
> checks them before saving anything.

Click **Add section**. Type course `COMP 590`, title `Special Topics`, room `SN011`, days Mon and Wed,
start `1:25 PM`, end `2:40 PM`.

> When I add a section, it's checked as I type. If I put it in SN011 on Monday and Wednesday at 1:25,
> it immediately tells me that conflicts with COMP 301 and COMP 550.

Change the start time to `6:00 PM` and the end time to `7:15 PM`.

> If I move it to 6 PM, the room is free. It also tells me this section isn't in 25Live yet, so it
> needs to go through ConnectCarolina.

Click **Cancel** (keep the demo data simple).

### Step 4: Drag to fix a conflict (1:00)

Click **Rooms by time** (it shows Monday).

> The same plan as rooms by time. Let's fix the COMP 301 conflict. SN014 is free on Monday afternoon,
> so I'll drag COMP 301 from SN011 down to SN014.

Drag COMP 301 to the SN014 row at the same time. The edit dialog opens.

> Dragging opens the edit form, already checked: SN014 is free then, and it now differs from 25Live,
> because 25Live still has it in SN011.

Save it.

> The conflict is gone from the Problems column.

Optionally switch to **Week calendar** for a few seconds: "Same plan as a week calendar. Click to edit,
or drag across empty time to add a section."

### Step 5: Update Google Calendar (1:00)

Click **Update Google Calendar…**.

> Once the plan looks right, we put it on the room calendars. This is always a preview first. It lists
> what it will add, which events move to another room's calendar, and which times change. COMP 301
> already had a copy that the department typed by hand. We update that copy in place, and we never
> delete anyone else's events.
> In this demo it writes to a fake calendar. With the client's access it writes to the real room calendars.

Click **Apply**.

### Step 6: Request a 25Live change (1:00)

In the table, tick COMP 301 and click **Request 25Live change**.

> Last step: 25Live. We can't change it, but the app writes the request. Before the Registrar's
> deadline, you edit it in ConnectCarolina yourself. After the deadline, you paste this text into the
> Classroom Scheduling Request form.
> When I mark it requested, the status changes, and when a later 25Live import shows the new room, it turns
> "In 25Live" by itself.

Click **Mark 1 as requested**. Switch back to the slides.

> So that's the full loop: plan, check, publish to the calendars, and request the official change.

---

## Slide 8 — AI Assistant live demo (Speaker 2, 0:55)

Switch to the browser and follow the three prompts in the recording guide. The first two use a Faculty account. Return to the demo role picker and select Administrator for the third.

> Faculty can ask when a room is next free. If they do not know the room, they can give a month and the number of people. The Assistant returns candidate openings with the room capacity and the dates checked.
> Staff can also describe a proposed course schedule. The Assistant returns a room draft and explains why it fits. It checks capacity and meeting dates, and can use recorded preferences and eligible historical evidence.
> These three requests use validated scheduling tools directly. A configured OpenRouter model supports broader conversations through the same permission-checked tools. Every room proposal needs staff review and a current availability check.

Show **Why this room?** on the COMP 541 draft. The packaged example gives FB008 with 21 seats for 20 students across three dates. Imported pending history can change the suggestion after explicit opt-in. See the source status before describing any prior-room evidence.

## Slide 9 — Platform (Speaker 3, 1:00)

> A quick reminder of the platform. It's a web app that runs in any browser, so there's nothing to
> install. Department staff sign in with their UNC Google account, and only people on an admin list can
> make changes. There's also a command-line tool with the same features, which we used a lot for
> testing and scripting.
> Everything is written in TypeScript. We used VS Code, GitHub with GitHub Actions for reviews and CI,
> Docker Desktop for the database, Prisma Studio to look at data, Vitest and Playwright for tests, and
> Chrome DevTools for debugging.

## Slide 10 — Final architecture (Speaker 3, 1:15)

> Here's the final architecture. On the left are the two ways in: the browser and the CLI. Sign-in uses
> Auth.js with Google.
> In the middle is one Next.js 16 app. React pages and API routes are on top, with FullCalendar for the
> calendars, Tailwind for styling and Zod for validating input. Below that is a services layer with all
> the scheduling logic: the planner, bookings, sync, and conflict checks. The CLI and the web app share
> that layer.
> At the bottom of the app are adapters for each outside system. Each one has a live mode and a mock
> mode, and anything that writes shows a dry-run preview first.
> Data is in PostgreSQL 16 through Prisma, running in Docker.
> On the right are the three outside systems. We read 25Live from the export file that ITS gives us. We read
> and write the room calendars through the Google Calendar API, and we export to Google Sheets.
> It runs locally today. Our hand-off plan recommends Carolina CloudApps, which is free for UNC and run by ITS.

## Slide 11 — What changed since the midterm (Speaker 3, 0:45)

> Compared with the midterm, a few big things changed. We planned to use the 25Live web API, but access
> never came through, so we switched to the export file. Google Calendar was read-only, and now we write
> to it, with previews. The biggest change is the term planner. We learned the department's real
> workflow lives in a spreadsheet, so we brought that workflow into the app instead of asking them to
> change it.

## Slide 12 — How we know it works (Speaker 3, 0:30)

> The current integrated version passed 1,389 unit and service tests, with 13 conditional tests skipped.
> We retested the three Assistant workflows and ran booking and search checks in Chromium and Firefox.
> CI runs type checks, lint, and browser checks. This rehearsal uses training records and test calendars.
> Deployment requires the department to verify its data, permissions, and room calendars.

---

## Slide 13 — Lessons: what worked (Speaker 4, 1:00)

> What worked well? First, building every integration with a live and a mock version. We could keep
> working while we waited for access, and demos were never risky.
> Second, showing the client working software early and often. Almost every demo changed our plan. The
> term planner itself came out of one of those meetings.
> Third, putting the logic first. Because the CLI and the web app share one services layer, we could
> test features before the UI existed.
> And fourth, a preview before every write. That's what made the client comfortable letting our app
> touch his calendars.

## Slide 14 — Surprises and what we'd change (Speaker 4, 1:15)

> Some things surprised us. The 25Live API access we expected never arrived. An export file from ITS
> saved us. We also assumed 25Live was the center of the workflow, but the real planning happened in a
> spreadsheet. Real data was messy. The same class shows up on calendars as "COMP 301 001" or
> "COMP 455.001 - FB007", so matching took real work. And only the Registrar can change 25Live, which
> shaped the whole request feature.
> Next time, we'd ask for real sample files, like the spreadsheet and the export, in the first week. We'd
> watch the client actually do the job before designing the data model. We'd request hosting from ITS
> early instead of at hand-off. And we'd write browser tests from the start. Our flaky tests taught us
> to keep tests from sharing state.

## Slide 15 — Hand-off and department rollout (Speaker 4, 0:30)

> The README and handoff guide cover setup. The Assistant now supports room queries, conflict explanations,
> and reviewable planning drafts. The remaining rollout work is confirming the approved host, institutional
> sign-in, department calendar permissions, source coverage, and allocation policy with the client.

## Slide 16 — Thank you (All, 0:15)

> Thank you to Professor Singh and the CS department staff. Our code, documentation, and this deck are
> on our project website. Thanks for watching.
