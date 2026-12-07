# Hand-off Guide: UNC CS Classroom Scheduling

This guide is for the CS department: how to get the app, set it up, connect the department's real data, use
it every term, and run it on a server. No programming is needed for day-to-day use. Setup needs a terminal.

- **What it is**: a web app that shows every CS room and booking in one place. It flags double bookings and
  rooms that are too small, and replaces the planning spreadsheet with a term planner that checks every edit.
  It also keeps the room Google Calendars in step and writes change requests for the Registrar.
- **Code**: https://github.com/Taeyoon-J/COMP523-TeamH (public). Release `v1.0.0` is the version handed off.
- **Technical details** (stack, CLI, matching rules): [README.md](README.md).

Contents:

1. [Get the code](#1-get-the-code)
2. [Try it with dummy data](#2-try-it-with-dummy-data-about-10-minutes)
3. [Connect the real data](#3-connect-the-real-data)
4. [Using the app](#4-using-the-app)
5. [Each term](#5-each-term)
6. [Run it on a server](#6-run-it-on-a-server)
7. [Backups](#7-backups)
8. [Safety rules built into the app](#8-safety-rules-built-into-the-app)
9. [Troubleshooting](#9-troubleshooting)

---

## 1. Get the code

You need a Mac, Linux, or Windows with WSL, and:

- **Node.js 20 or newer**: https://nodejs.org (the "LTS" installer)
- **Docker Desktop**: https://www.docker.com/products/docker-desktop. Open it once so it is running.
- **Git**: already on macOS (it installs the first time you run `git`)

Then, in a terminal:

```bash
git clone https://github.com/Taeyoon-J/COMP523-TeamH.git
cd COMP523-TeamH
```

To get the exact hand-off version, run `git checkout v1.0.0`. Without Git, download the ZIP from the
repository page (green **Code** button → **Download ZIP**) or from the **Releases**/**Tags** page.

## 2. Try it with dummy data (about 10 minutes)

```bash
npm run setup
```

This one command checks Node and Docker, installs the packages, and starts the database in Docker. It also
creates the settings file `web/.env` and loads made-up data. It is safe to run again: it never replaces
an existing `web/.env` or wipes a database that already has data.

Then start the demo:

```bash
npm run demo
```

Open **http://localhost:3000**. Everything you see is made up (rooms, "Instructor A", and so on), and the
Google Calendar here is a fake one, so you can click anything. To put the dummy data back the way it
started, stop the app (Ctrl+C) and run:

```bash
npm run demo:reset
```

## 3. Connect the real data

The real data is set in `web/.env`, a plain text file. It holds passwords, so never commit it or email it.
Open it in any text editor. Each step below can be done on its own.

### 3a. Who can make changes

```
ADMIN_EMAILS="staff1@unc.edu,staff2@unc.edu"
```

Anyone can view. Only these emails can add, move, or cancel things. On your own computer you can skip
sign-in by setting `AUTH_DEV_ADMIN="you@unc.edu"`. This only works with `npm run dev`, never on a server.

### 3b. Google sign-in (needed on a server)

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project (a UNC-owned
   project is best).
2. Go to *APIs & Services* → *OAuth consent screen*. Choose **Internal** if UNC allows it, otherwise
   **External**, and add the staff as test users.
3. Go to *Credentials* → *Create credentials* → *OAuth client ID* → **Web application**. Add the
   authorized redirect URI `http://localhost:3000/api/auth/callback/google`, plus
   `https://<your-server>/api/auth/callback/google` once you have a server.
4. Copy the ID and secret into `web/.env`:
   ```
   AUTH_GOOGLE_ID="....apps.googleusercontent.com"
   AUTH_GOOGLE_SECRET="..."
   ```

### 3c. Room Google Calendars

The app reads each room's calendar. A calendar named like `FB009 seats 80` becomes room FB009. Seat counts
and room types are in `web/config/rooms.json`, which you can edit.

1. In the same Cloud project, go to *Library* and enable **Google Calendar API** and **Google Sheets API**.
2. Go to *Credentials* → *Create credentials* → *OAuth client ID* → **Desktop app**.
3. In `web/.env`:
   ```
   GOOGLE_CALENDAR_MODE="live"
   GOOGLE_OAUTH_CLIENT_ID="....apps.googleusercontent.com"
   GOOGLE_OAUTH_CLIENT_SECRET="..."
   ```
4. Sign in as an account that can see the room calendars. They must be in its Google Calendar list.
   ```bash
   npm run cli -- google login        # opens the browser; the token stays in web/.secrets/
   npm run cli -- google calendars    # lists the calendars it recognized as rooms
   ```

**Writing to the calendars is off** until you set `GOOGLE_CALENDAR_WRITE="true"` and run
`npm run cli -- google login` again. Leave it off until you have tried the app on the real data.

### 3d. 25Live courses

There is no 25Live API access, so the app reads the **export file** from ITS (the "Reservations by
Date" report, saved as CSV).

1. Save the file somewhere outside the repository, or in `web/data/` (that folder is never committed).
2. In `web/.env`:
   ```
   TWENTYFIVE_LIVE_MODE="file"
   TWENTYFIVE_LIVE_FILE="data/ResByDateExcel CompSci Reservations Fall26.csv"
   ```
3. Load it:
   ```bash
   npm run cli -- import --prune      # --prune only the first time, to drop the dummy courses
   ```

### 3e. The events spreadsheet (optional)

After every change, the app rewrites two tabs of a Google Sheet. The **Events** tab has every class and
booking, and the **Plan** tab has the term plan in the planning sheet's columns. The app is the source of
truth: edit in the app, not in those tabs.

```
SHEETS_MODE="live"
GOOGLE_SHEET_ID="<the long id in the sheet's URL>"
```

The signed-in Google account needs edit access to the sheet. Run `npm run cli -- google login` again
after turning this on.

### 3f. Load everything and start

```bash
npm run cli -- refresh     # rooms and bookings from Google Calendar, courses from 25Live
npm run cli -- problems    # quick check: conflicts and too-small rooms
npm run dev                # http://localhost:3000
```

## 4. Using the app

### Schedule page (`/`)

- **Problems** at the top lists double bookings, too-small rooms, and Google Calendar copies of a class
  that don't match 25Live. **Resolve…** keeps one side and moves the class to a free room, or cancels the
  booking. It checks first, then saves.
- **Find a room**: type a room (`SN014`, `FB`) or a need, such as
  `Wednesday 1:15 min class with capacity at least 50` or `TR at 2pm 40+ seats`.
- **Rooms by time** shows one day, one row per room. **Week calendar** shows a room's week. Click a booking
  for its details.
- **Reserve a room** books a room once or weekly, after checking that it's free. Click your booking to
  edit or cancel it.

### Term planner (`/planner`)

- Pick the term. Each row is one meeting of a section: course, section, meeting pattern, instructor,
  room, cap, status, and note. A blank room means **Registrar assigns**. You can also type a campus room
  such as `Carroll 0111`.
- **Add section**, or click a row to edit it. Conflicts, capacity, and differences from 25Live are shown
  as you type. A section with a conflict can be saved as a Draft, but not as Confirmed.
- **Week calendar** and **Rooms by time** edit the same plan. Drag a section to another time or room, or
  drag across empty time to add one. Nothing is saved until you click Save.
- **Import from sheet…**: copy rows from the old planning sheet, including the header row, and paste them.
  It shows what would be added or updated before saving.
- **New term plan…** copies an earlier term into a new one as Drafts. **Delete term plan…** removes a
  plan. Sections that 25Live already has are never deleted.
- **Status**: Draft → Confirmed → 25Live change requested → In 25Live. "In 25Live" is set by itself
  once an import shows 25Live has the section exactly as planned.

### Getting changes out

- **Update Google Calendar…** puts every section that is Confirmed or further along on its room's
  calendar. It shows a preview first. The department's own events for a class are updated, never
  duplicated or deleted.
- **Request 25Live change**: select rows and click the button. Before the Registrar's deadline, make the
  change in ConnectCarolina yourself. After the deadline, copy the text into the
  [Classroom Scheduling Request form](https://unc-ch.formstack.com/forms/classroom_scheduling_request_form),
  then click **Mark as requested**.

## 5. Each term

1. **New term plan…** (copy last year's same term), or **Import from sheet…**.
2. Fix the problems the planner shows. Mark sections Confirmed.
3. Enter the changes in ConnectCarolina before the deadline, or use **Request 25Live change** after it.
4. When ITS sends a new 25Live export, point `TWENTYFIVE_LIVE_FILE` at it and run
   `npm run cli -- import`. Sections 25Live now has as planned turn "In 25Live".
5. **Update Google Calendar…** once the plan is final.

## 6. Run it on a server

So staff can use it from a browser without running anything themselves. Our recommendation is
**Carolina CloudApps** (UNC ITS, free for UNC). Ask ITS for a project that runs a container and
PostgreSQL. A CS department server with Docker works the same way.

The repository includes a ready-to-run container (`web/Dockerfile`). On any machine with Docker:

```bash
cd web
# web/.env: fill in sections 3a–3e, then also set
#   AUTH_URL="https://<your-server>"
docker compose --profile app up -d --build
```

The app runs on port **8080**, with its own PostgreSQL. It applies database updates by itself when it
starts. To run CLI commands on the server, use
`docker compose exec app npm run cli -- <command>`. The Google token (`web/.secrets/`) and 25Live files
(`web/data/`) are shared with the container.

On a server, people must sign in with Google (section 3b). `AUTH_DEV_ADMIN` does nothing there.

To update to a newer version: `git pull`, then run `docker compose --profile app up -d --build` again.

## 7. Backups

```bash
cd web
docker compose exec -T db pg_dump -U comp523 -Fc scheduling > backup-$(date +%F).dump    # save
docker compose exec -T db pg_restore -U comp523 -d scheduling --clean < backup-2026-12-01.dump   # restore
```

Make a backup before importing a new 25Live file or deleting a term plan.

## 8. Safety rules built into the app

- Writing to the real Google Calendars stays off until you turn it on (`GOOGLE_CALENDAR_WRITE`).
- The app never deletes other people's Google Calendar events. Cancelling one only hides it in the app.
- Every bulk change (calendar update, sheet import, change request) shows a preview first.
- 25Live is never changed by the app. It only writes the request text.
- Every change is recorded with who made it (`npm run cli -- history`).

## 9. Troubleshooting

| Problem | Fix |
| --- | --- |
| `Docker is installed but not running` | Open Docker Desktop, wait until it says running, run the command again. |
| `Missing script: "dev:demo"` | Use `npm run demo` from the top folder, or `npm run dev:demo` from `web/`. |
| Port 3000 or 5432 already in use | Another app is using it. Stop it, or stop an old copy of this app with Ctrl+C. |
| Google says the app is blocked | UNC may limit third-party apps. Use a UNC-owned Cloud project with an "Internal" consent screen, or ask ITS. |
| A room calendar is missing | Add it to the signed-in account's Google Calendar list, then `npm run cli -- google calendars`. |
| "View only" in the planner | Sign in with an email listed in `ADMIN_EMAILS`. |
| Dummy data got changed | `npm run demo:reset`. Only the demo database is reset. |

Never run `npm run db:seed` on a computer that has real data: it wipes the main database and reloads
it from the sources in `web/.env`. Use `npm run demo:reset` for the demo.
