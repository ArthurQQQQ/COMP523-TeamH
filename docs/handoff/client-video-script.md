# Client Video Script: Access, Setup, and Use

A screen recording for Prof. Singh and the department showing how to get, set up, and use the app. It
follows [HANDOFF.md](../../HANDOFF.md), so viewers can pause and follow along. Target length: 8–10
minutes. No slides.

## Before recording

- Record on a computer **without** the project already set up, or rename your copy, so setup runs from
  scratch on camera. Docker Desktop and Node 20+ should already be installed. Mention them, but don't
  install them on camera.
- Use dummy data only. Don't open your real `web/.env`, `web/.secrets/`, or the department's real calendars
  on camera.
- Make the terminal font large (18pt+) and zoom the browser to 110–125%.
- Close notifications and other windows.
- Zoom (share screen and record) or QuickTime (File → New Screen Recording) both work.

---

## Part 1: Access (1 min)

Show the GitHub repository page.

> This is the hand-off video for the CS classroom scheduling app. Everything is in this GitHub
> repository, which is public. The file to start with is HANDOFF.md. It covers everything in this video,
> step by step. The version we're handing off is tagged v1.0.1.

Scroll HANDOFF.md briefly, then show the green **Code** button.

> You can clone it with Git, or download a ZIP from here.

## Part 2: Setup (2–3 min)

Terminal:

```bash
git clone https://github.com/Taeyoon-J/COMP523-TeamH.git
cd COMP523-TeamH
npm run setup
```

> You need Node.js 20 or newer and Docker Desktop running. Then it's one command: npm run setup. It checks
> both, installs the packages, starts the database in Docker, creates the settings file, and loads
> made-up data so you can try everything safely.

While it runs (skip ahead in editing if it's long):

> It's safe to run again later. It never overwrites your settings or wipes a database that already has data.

When it prints "Done":

```bash
npm run demo
```

> npm run demo starts the app with the made-up data and a fake Google Calendar. Open localhost:3000.

## Part 3: Using the app (4 min)

Follow these demo steps. They are the same ones as the final presentation, so you can reuse the narration
from `docs/final-presentation/final-presentation-script.md`.

1. **Schedule page**: the Problems list (conflicts, a too-small room, a calendar copy that doesn't
   match 25Live). Click **Resolve…** on one to show the options, then cancel.
2. **Find a room**: type `Wednesday 1:15 min class with capacity at least 50`.
3. **Reserve a room**: book a room for one date, then click the booking and cancel it.
4. **Term planner**: the table, **Add section** with a live conflict check, then **Rooms by time** and
   drag COMP 301 from SN011 to SN014 and save.
5. **Import from sheet…**: paste a few rows (use `docs/handoff/sample-plan-rows.tsv`), click **Check
   rows**, and show the preview. Cancel.
6. **Update Google Calendar…**: show the preview, then apply it (fake calendar).
7. **Request 25Live change**: select COMP 301 and show the request text and the ConnectCarolina / form
   instructions.

> If you change the made-up data and want it back, stop the app and run npm run demo:reset.

## Part 4: Connecting the real data (1–2 min)

Open `HANDOFF.md` section 3 (not your real `.env`).

> To use the department's real data, you fill in one settings file, web/.env. Section 3 walks through it:
> who can make changes, Google sign-in, the room calendars, the 25Live export file from ITS, and the
> optional spreadsheet. Writing to the real Google Calendars stays off until you turn it on, so you can
> try everything on real data first.

## Part 5: Running it on a server (1 min)

Show `HANDOFF.md` section 6.

> For staff to use it in a browser without running anything, it can run on a server. We recommend
> Carolina CloudApps from ITS. The repository includes a container, so on any server with Docker, it's
> one command: docker compose --profile app up --build. On a server, people sign in with their UNC Google
> account, and only listed admins can make changes.

## Closing (15 s)

> Backups and troubleshooting are at the end of HANDOFF.md. Thanks!
