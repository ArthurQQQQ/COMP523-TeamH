# COMP 523 Team H — Calendar Integration & Classroom Scheduling

A web app for the UNC Computer Science department to view course/classroom schedules in one place,
catch room conflicts and capacity problems, and keep the department Google Calendar in sync with
classroom assignments. Requirements: [docs/D1-specifications.md](docs/D1-specifications.md).

**Department staff: start with [HANDOFF.md](HANDOFF.md)**. It covers how to get the app, set it up
(`npm run setup`), try it with dummy data (`npm run demo`), connect the real data, and run it on a server.

## Stack

| Layer | Choice |
| --- | --- |
| App | [Next.js](https://nextjs.org) 16 (App Router, TypeScript), Tailwind CSS |
| Database | PostgreSQL 16 (Docker) via [Prisma](https://www.prisma.io) |
| Auth | [Auth.js](https://authjs.dev) with Google sign-in; admin allowlist in `ADMIN_EMAILS` |
| Calendar | Google Calendar API (`googleapis`), signed in as you (OAuth) |
| Schedule UI | [FullCalendar](https://fullcalendar.io) v7 |
| Tests | Vitest |

## Getting started

Prerequisites: Node 20+ and Docker Desktop.

```bash
cd web
cp .env.example .env         # then fill in values (see below)
openssl rand -base64 32      # paste the output into AUTH_SECRET in .env
npm install
npm run db:up                # start Postgres in Docker
npm run db:migrate           # apply migrations
npm run db:seed              # load the dummy 25Live + Google Calendar data
npm run dev                  # http://localhost:3000
```

Other scripts: `npm test`, `npm run lint`, `npm run db:studio` (browse the DB).

Shortcuts: `npm run setup` does all of the above with dummy data, and also creates the demo database.
`npm run demo:reset` reloads the demo database (dummy data only). The production container is in
`web/Dockerfile`; see [HANDOFF.md](HANDOFF.md#6-run-it-on-a-server).

## Web app

`npm run dev`, then http://localhost:3000.

- **Find a room**: the search box takes a room name or fragment (`SN014`, `SN`, `FB`, `009`) or a
  class you need to place (`Wednesday 1:15 min class with capacity at least 50`, `TR at 2pm 40+ seats`).
  Filters and results open over the schedule while you search. "Free" means free on every matching
  weekday in the loaded date range, or on one date if you pick one.
- **Rooms by time**: one day, one row per room (like 25Live's daily availability grid). Click a room
  for its week, or a booking for its details.
- **Week calendar**: the same data as a weekly calendar.
- Bookings that a room declined in Google Calendar (struck through there) are not imported.
- **Reserve a room**: books a room for one date or weekly, after checking it's free. Click a booking to
  edit or cancel it.
- **Resolve a conflict**: the Problems box (or a red booking's details) opens a dialog: keep one side and
  move the course to a free room / cancel the booking, or replace both with a new booking.
- Every change is written to the **events spreadsheet** (see below). Bookings that came from Google
  Calendar are only cancelled *in this app*; their Google event belongs to someone else and is never
  deleted. With `GOOGLE_CALENDAR_WRITE=true`, bookings made here are also added to the room's calendar.
- Editing needs an admin. Until Google sign-in is set up, set `AUTH_DEV_ADMIN="you@unc.edu"` in `.env`
  (development only).

## CLI

Everything the app does is also available from the terminal, which is the quickest way to try it
without Google credentials. Run from `web/`:

```bash
npm run cli -- help
npm run cli -- refresh                 # rooms + bookings from Google Calendar, courses from 25Live
npm run cli -- rooms                   # rooms, seats, linked calendars
npm run cli -- search FB               # rooms by name: SN014, SN, FB, 009, "fred brooks", "classroom"
npm run cli -- search "Wednesday 1:15 min class with capacity at least 50"
npm run cli -- problems                # conflicts, rooms too small, courses with no room
npm run cli -- schedule --day TR       # also --room "SN 011", --course COMP523
npm run cli -- availability --day TR --start 14:00 --end 15:15 --min-capacity 45
npm run cli -- availability --date 2026-10-05 --start 9:00 --end 9:55
npm run cli -- assign "COMP 421-001" --room "FB 008" --dry-run   # preview; drop --dry-run to save
npm run cli -- calendar --room SN014    # events on a room calendar this week
npm run cli -- calendar diff           # where the room calendars disagree with the course schedule
npm run cli -- push                    # write course meetings to their room calendars
npm run cli -- history
npm run cli -- status
npm run cli -- reset --yes             # start over
```

### Events spreadsheet

The client keeps a Google Sheet of events. After every change (and every `pull`, `import`, `push`) the
app rewrites an **Events** tab in it: one row per course or booking series, CSV-style columns (Event ID,
Type, Title, Room, Days, Dates, Start, End, Description, Booked by / Instructor, Source, Status, Last
updated).

- `SHEETS_MODE="mock"` (default) writes `web/.mock-data/events-sheet.csv` instead.
- `SHEETS_MODE="live"` writes the sheet in `GOOGLE_SHEET_ID`. Enable the **Google Sheets API** in the
  same Cloud project, then run `npm run cli -- google login` again so the token includes spreadsheet
  access. Your account needs edit access to the sheet.
- `npm run cli -- sheet push` rewrites it on demand; `npm run cli -- watch` pulls from Google Calendar
  every 5 minutes and keeps the sheet current.

### Dummy data (mock mode)

By default both integrations use fake data in [`web/fixtures/`](web/fixtures/), shaped like the real
thing. Edit those JSON files to try other scenarios.

- **Google Calendar** ([`fixtures/google-calendar/`](web/fixtures/google-calendar/)): like the department's
  setup, one calendar per room, named `FB009 seats 80` etc., plus a few non-room calendars. Writes from
  `push`/`assign` go to `web/.mock-data/google-calendar.json` (gitignored); `reset --yes` deletes it.
- **25Live** ([`fixtures/25live/`](web/fixtures/25live/)), picked with `TWENTYFIVE_LIVE_FIXTURE`:
  - `demo`: 10 made-up course sections, for use with the mock Google Calendar.
  - `fall2026`: 40 sections built from the course events in the real room calendars by
    `npx tsx scripts/generate-25live-fixture.ts` (codes, rooms and times only; instructors and enrollments
    are made up), with 3 sections deliberately put in an already-booked room. Use it with
    `GOOGLE_CALENDAR_MODE="live"`. Calendar events like "COMP 562 - FB009 (…)" are recognized as the same
    course, so they don't count as conflicts.

How a calendar event is matched to a course: its title must name the course — "COMP 301", "COMP301",
"COMP 301.001 - SN011 (…)", "COMP 301-001", or 25Live-style "COMP 301 001 0243" (anything else after the
course number, like "COMP 301 Office Hours", makes it a different event). An event like that in the
course's room at the course's time is the calendar's copy. One on a day the course meets but at another
time (same room) or in another room (same time) is reported as **"Calendar doesn't match 25Live"**, not
as a room conflict, so the department can fix the calendar.

Scenarios built into the data:

| What | Where it shows up |
| --- | --- |
| COMP 301 and COMP 550 both in SN011 on Wednesday afternoon | `problems` (room conflict) |
| Two meetings double-booked in FB220 on Fri 10/2 | `problems` (conflict between calendar bookings) |
| A one-time colloquium in SN014 on Mon 10/5 during COMP 110 | `problems` (course vs. calendar booking) |
| COMP 421 has 48 students in FB008 (21 seats) | `problems` (too small) |
| COMP 560 has no room in 25Live | `problems` (unassigned) |
| COMP 210's event sits on SN014's calendar, but 25Live says FB009 | `calendar diff` → `push` moves it |
| The department's "COMP 301 001" event says Mon/Wed 2:00–3:15; 25Live says 1:25–2:40 | `problems` (calendar doesn't match 25Live) |
| The department's own "COMP 455.001 - FB007" event | Move COMP 455 in the planner as Confirmed: that event is updated and moved |
| SN011/SN014/SN115 calendar names disagree with `config/rooms.json` on seats | warning on `pull` |

### Rooms

Rooms come from the room calendars: any calendar named like `FB009 seats 80 (...)` becomes room FB009.
Seat counts in [`web/config/rooms.json`](web/config/rooms.json) win over the calendar name (`pull` warns
when they differ); that file also sets Classroom vs Conference Room. Room names are stored without
spaces (`SN011`), and lookups ignore spaces, hyphens and case.

### How the sources interact

- **Google Calendar room calendars** give us the rooms and everything booked in them. `pull` stores every
  event occurrence in the window (default: this week + 16 weeks; `--from/--to` to change) as a room
  reservation, which counts for conflicts and availability.
- **25Live gives us courses** (enrollment, instructor, official room). A meeting an admin changed here
  (`assign`) becomes `LOCAL`, and `import` leaves it alone unless you pass `--overwrite`.
- **`push`** writes each course meeting as a weekly event on its room's calendar, tagged with a private
  `managedBy` property so `pull` doesn't count it twice. It moves the event if the room changed.

## Term planner

`/planner` (the "Term planner" button) replaces the department's planning spreadsheet. Each row is one
meeting of a section: course, title, instructor, cap (the section's enrollment cap), days, time, room, a
**status** and a **note**.

- **Rooms**: one of our rooms; blank, meaning the Registrar assigns a campus classroom (not a problem); or
  a **pre-assigned campus room** such as Carroll 0111, typed in. We can't see a campus room's other
  bookings, so it is only checked against our own sections in it.
- **Table, week calendar, or rooms by time**: all three edit the same plan. On the calendar, click a
  section to edit it or drag across empty time to add one. On rooms by time (one day, every room), drag a
  section to another time or room, or drag across a room's empty time to add one; either opens the edit
  dialog with the new place filled in and checked, so nothing moves until you save.
- **Google Calendar**: a section that is Confirmed or further along goes on its room's Google Calendar when
  it is added, moved, or leaves Draft; Drafts never do, and one going back to Draft comes off. If the
  department already has its own event for the course on the room calendar (e.g. "COMP 301.001 - SN011
  (…)"), that event is updated (and moved to the new room's calendar) instead of adding a second one; the
  app never deletes the department's events. Needs `GOOGLE_CALENDAR_WRITE=true` with a live calendar;
  the demo (`npm run dev:demo`) writes to its fake calendar, so this can be tried safely.
  **Update Google Calendar…** does the same for a whole term at once (e.g. after **Import from sheet…**,
  which never writes to the calendar itself): it first lists what would be added, moved, or changed, and
  applies it only when you confirm. Department events already at the right time are left untouched.
- **Import from sheet…**: copy the planning sheet's rows (with the header row: Course Num, Sec, Meeting
  pattern, Instructor, Room, Cap, TODO, Status) and paste them in. The dialog shows what would be added
  or updated before anything is saved; a row with a conflict comes in as a Draft. Nothing is deleted.
  The same from the CLI: `npm run cli -- plan import plan.csv --term "Spring 2027" --dry-run`.

- **Checked as you type**: the add/edit dialog shows room conflicts, rooms that are too small, and how the
  row differs from 25Live. A conflicting row can be saved as a Draft (rearranging often passes through
  one) but not marked Confirmed or requested.
- **Status**: Draft → Confirmed → 25Live change requested → In 25Live. "In 25Live" is set by the app
  when 25Live has the row exactly as planned (room, days, time); dates are not compared.
- **Request 25Live change**: we can't write to 25Live. Before the Registrar's change deadline, the
  department edits the course in ConnectCarolina; after it, select rows and the app writes the request for
  the [Classroom Scheduling Request form](https://unc-ch.formstack.com/forms/classroom_scheduling_request_form)
  (copy, paste, then "Mark as requested").
- **Comparing with 25Live**: every import stores what 25Live has for each meeting. A planned row that
  25Live now has as planned turns "In 25Live" by itself; one that still differs keeps its plan. A section
  added in the planner is linked to 25Live's copy once it appears, not added twice.
- **New term plan…** copies an earlier term's sections into a new term as Drafts.
- Sections that only exist in the plan can be deleted; 25Live's need a change request.
- The plan is copied to a **Plan** tab of the events spreadsheet (`plan-sheet.csv` in mock mode), in the
  planning sheet's own column layout first, then ours (term, title, room seats, 25Live differences,
  problems). Edit the plan in the app, not in that tab: the tab is rewritten after every change.

## Real 25Live data from an export file

Until there's API access, ITS sends a one-time 25Live export ("Reservations by Date" report, saved as
CSV). Keep the file out of git (`*Reservations*.csv` is ignored), then in `web/.env`:

```
TWENTYFIVE_LIVE_MODE="file"
TWENTYFIVE_LIVE_FILE="../ResByDateExcel CompSci Reservations Fall26.csv"
```

```bash
npm run cli -- import --prune   # --prune deletes the old dummy 25Live meetings first time
```

- Course sections become weekly meetings. Combined sections that share a room and time all term
  (e.g. ENGL 268 and 268H) become one meeting.
- Everything else (meetings, workshops, finals) becomes one 25Live booking per date.
- Rows with no location (mostly COMP 991 independent study) and rows in rooms outside
  `config/rooms.json` are left out; `import` prints how many.
- Running `import` again with the same file changes nothing. A booking cancelled in the app stays cancelled.
- Known gap: a course's weekly pattern runs from its first to last date, so holidays (Labor Day, fall
  break) still count as class days.

## Connecting Google Calendar

This reads the real room calendars as *you*, with read-only access. Nothing is written unless you
explicitly turn writes on.

1. **Create an OAuth client** (once per team) in [Google Cloud Console](https://console.cloud.google.com/):
   - Create a project → *APIs & Services* → *Library* → enable **Google Calendar API**.
   - *OAuth consent screen*: User type **External** (or Internal if UNC allows), app name anything,
     add yourselves under **Test users**.
   - *Credentials* → *Create credentials* → *OAuth client ID* → Application type **Desktop app**.
2. **Configure `web/.env`**:
   ```
   GOOGLE_CALENDAR_MODE="live"
   TWENTYFIVE_LIVE_MODE="off"
   GOOGLE_OAUTH_CLIENT_ID="...apps.googleusercontent.com"
   GOOGLE_OAUTH_CLIENT_SECRET="..."
   ```
3. **Sign in and load the data** (from `web/`):
   ```bash
   npm run cli -- google login        # opens the browser; token saved to web/.secrets/ (gitignored)
   npm run cli -- google calendars    # check which calendars were recognized as rooms
   npm run cli -- reset --yes && npm run cli -- pull
   npm run cli -- problems
   ```

Notes:
- The room calendars must be in your Google Calendar list ("Other calendars"); only those are visible.
- If Google says the app is blocked, UNC's Workspace admin may restrict third-party apps. Try an
  "Internal" consent screen from a UNC-owned Cloud project, or ask the client/ITS.
- **Writes stay off for the real calendars.** `push`/`assign` refuse to touch Google unless
  `GOOGLE_CALENDAR_WRITE=true`, which also needs a new `google login`. Only turn it on with test calendars.

## Project layout

```
web/
  prisma/schema.prisma        data model: Room, Course, Meeting, ChangeLog, SyncRun
  prisma/seed.ts              reset + load dummy data
  fixtures/                   dummy 25Live + Google Calendar data
  config/rooms.json           room list: seats and type (authoritative)
  src/integrations/           25Live and Google Calendar clients (mock + live, Google OAuth login)
  src/services/               business logic shared by the CLI and the web API
    twentyfive-live-import.ts   25Live -> DB
    google-calendar-sync.ts     room calendars <-> DB (pull rooms + bookings / push / diff)
    assignments.ts              change a room/time with conflict + capacity checks
    availability.ts             free rooms for a time slot
  src/lib/scheduling.ts       conflict detection, capacity checks, day/time parsing (pure, unit-tested)
  src/lib/calendar-events.ts  meeting <-> Google Calendar event mapping (pure, unit-tested)
  src/lib/rooms.ts            room calendar name parsing + config/rooms.json
  src/cli/                    `npm run cli`
  src/auth.ts                 Auth.js config + admin check
  src/app/page.tsx            main schedule view
  src/app/planner/page.tsx    term planner
  src/app/api/
    schedule/                 GET    schedule, conflicts, capacity issues
    meetings/[id]/            PATCH  change room/time (admin); { dryRun: true } previews conflicts
    sync/25live/              POST   import from 25Live (admin)
    sync/google/              POST   { direction: "push" | "pull" } (admin)
```

## Requirement coverage (starting point)

| Requirement | Where |
| --- | --- |
| FR-1, FR-3, I-2 | `page.tsx`, `ScheduleCalendar.tsx`, `GET /api/schedule`, `cli schedule` |
| FR-2 | `services/availability.ts`, `cli availability` (no web UI yet) |
| FR-4, FR-8 | `services/assignments.ts`, `PATCH /api/meetings/[id]`, `cli assign` (no web editing UI yet) |
| FR-5, FR-6, I-7 | `lib/scheduling.ts`, red in the UI, `cli problems` |
| FR-7, FR-9 | `services/google-calendar-sync.ts`, `cli push / pull / calendar diff` |
| FR-10 | `services/twentyfive-live-import.ts` against mock data, `cli import` |
| FR-12 | `cli schedule --room/--day/--course` |
| FR-11 | `dryRun` option on the PATCH endpoint (drag-and-drop UI still to build) |
| FR-13, NFR-9 | `ChangeLog` table, written on every change |
| Term planning | `/planner`, `services/planner.ts`, `lib/plan.ts` (status, 25Live comparison, change requests) |
| I-8 | "last synced" line in the header, from `SyncRun` |
| NFR-4 | `Meeting.source` (LOCAL / TWENTYFIVE_LIVE / GOOGLE_CALENDAR) |
| NFR-6, I-5 | `auth.ts` + `ADMIN_EMAILS` |

**Not started yet:** web UI for availability, editing, and filtering (FR-2, I-6, FR-12); the real 25Live
client; writing changes back to 25Live.

## Workflow

- Branch off `main` (`feature/<short-name>`), open a PR, get one review before merging.
- CI runs typecheck, lint, and tests on every PR.
- Schema changes: edit `schema.prisma`, run `npm run db:migrate -- --name <what-changed>`, commit the migration.
