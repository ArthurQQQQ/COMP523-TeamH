# ScheduleSync hand-off guide

ScheduleSync gives UNC Computer Science faculty and scheduling staff one place to check classroom
availability, review conflicts, and plan next term. This guide covers setup, day-to-day use, and the
department's data connections. Team H's original hand-off instructions and the updated demo follow
the same workflow. This integrated revision includes the team’s v1.0.1 hand-off baseline and the
Assistant extension. [Team H repository](https://github.com/Taeyoon-J/COMP523-TeamH)

## 1. Access and setup

Use macOS, Linux, or Windows with WSL. Install Node.js 22 or newer, Git, and Docker Desktop. Open
Docker Desktop before running setup. People who only use the hosted app need a browser and an
approved department account.

Download the supplied source ZIP and unpack it, or clone the team repository and check out the
revision listed with the delivery. Open a terminal in the folder containing this guide.

```bash
npm run setup
npm run demo
```

Open **http://localhost:3000/demo**. Select **Continue as demo faculty** or **Continue as demo
administrator**. The local demo uses fictional courses and test calendars. Setup installs pinned
packages and migrates the disposable `scheduling_demo` database. It loads fixtures on an empty
schedule and keeps existing demo edits on later runs. The demo commands use a separate local mock
calendar file for each database and do not create a production settings file.

If you already run PostgreSQL 16 locally, create an empty database with a name ending in `_demo`.
In the same terminal, set `COMP523_DEMO_DATABASE_URL` to its loopback URL, then run the commands
above. Set this variable in each terminal that should use that particular demo.

Stop the demo with Ctrl+C before resetting it. **`npm run demo:reset` deletes the selected demo's edits,
requests, and mock events** and restores its fixtures. It checks for a setup receipt before resetting.
Use the same checkout and database setting used for setup.

To try the planning-sheet example, start the demo with
`COMP523_DEMO_SHEETS=true npm run demo`. It uses the bundled 2027SP rows in a local mock
`Plan Input` tab and generates a local mock `Plan` export. It does not authorize a Google account.

To rehearse the Assistant demo, start with `COMP523_DEMO_ASSISTANT=true npm run demo`. Follow
the [recording guide](docs/handoff/assistant-recording-guide.md) for the prompts and roles. The [Assistant quick guide](docs/handoff/D4-AI-Assistant-Quick-Guide-2026-12-06.md) explains the Faculty and Administrator workflows.

## 2. Connect approved department data

Complete this section with the department's application administrator. Start read-only and compare
known section and booking examples before enabling any write. Keep credentials in the approved
deployment secret store or local operating-system credential store. Inject those credentials into the
process for the staging run. Use `web/.env.example` as a non-secret configuration reference and run
`npx prisma migrate deploy` from `web/` against the approved staging database.

### Access and roles

Use a department-approved Google authentication application and its configured callback, or follow
the university approval process for ONYEN. The signed-in account needs a workspace grant. Bootstrap
the first Google-verified administrator with `ADMIN_EMAILS`. That administrator manages Faculty,
Scheduler, Administrator, and Viewer access in **Email access and departments**. Scheduling staff
can edit the term plan and handle reports. Faculty can review available data and manage their own
eligible local bookings. ONYEN production onboarding requires a separate IAM approval.
[ONYEN onboarding](docs/ONYEN_SSO_ONBOARDING.md)

### One Google Calendar per room

Use the department's calendar identity and the approved calendar map. A visible room calendar named
like `FB009 seats 80` is matched to FB009. Confirm each room's ID, name, capacity, and time zone with
the department. Configure `GOOGLE_CALENDAR_MODE=live` and inject the approved OAuth settings through
the secret store. Once the integration identity is configured, `npm run cli -- google calendars` verifies
its recognized room mappings in the isolated staging database.

Keep `GOOGLE_CALENDAR_WRITE=false` during read-only verification. For authorized write tests, use a
separate test calendar, the approved scope, and **Update Google Calendar…** to preview changes.
Read the result back in the target room's calendar. The archived real API test verified one fictional
booking in a private sandbox. Department calendar coverage and write acceptance are separate checks.
[Google Calendar hand-off](docs/GOOGLE_CALENDAR_HANDOFF.md)

### 25Live and the annual schedule

For the ITS **Reservations by Date** CSV, set `TWENTYFIVE_LIVE_MODE=file` and point
`TWENTYFIVE_LIVE_FILE` at the approved, locally stored export. Use `npm run cli -- import` for the
25Live snapshot. It loads course meetings and other exported timed events into the scheduling
database. Record its capture date and covered rooms. Direct 25Live API access still requires
university approval. The app prepares Registrar change requests for staff to submit manually.

For the supported yearly department schedule file, open **Administration → Yearly CSV import**,
choose the year and upload the approved CSV. Review the identified terms, rows, courses, bookings
and source coverage before confirming. [Yearly CSV guide](docs/ANNUAL_CSV.md)

### The department's planning sheet

The app's **Term planner** is the editing workspace. On the authorized deployment, set
`SHEETS_MODE=live`, the approved `GOOGLE_SHEET_ID`, and `GOOGLE_SHEET_PLAN_TAB=Plan`.
Use `GOOGLE_SHEET_PLAN_ONLY=true` to publish only the generated Plan tab after saved edits or imports.
The editable source tab is optional. Set `GOOGLE_SHEET_PLAN_INPUT_TAB=Plan Input` to read staff's
proposed rows. Keep it separate from both generated tabs, `Plan` and `Events`. Include the usual
planning columns and a `Term` column, such as `2027SP`. The Google identity needs read access to
preview the source and edit access to publish the generated tab.

To move next-term work in from the old sheet, copy the header and rows into **Import from sheet…**
or choose **Connected Google Sheet** for the configured input tab. Enter the term and its first and
last class dates if it has no meetings yet. Click **Check rows**, check what will be added, changed or skipped,
and confirm the preview. If the sheet or plan changed in the meantime, review a fresh preview.
Saved edits in the app refresh the generated Plan tab when publishing is enabled. Sheet edits
reach the app after staff review and import. Use a separate fictional sheet or the mock adapter
for training.

## 3. Use the workspace

| Task | Steps |
| --- | --- |
| Check a room | Start in Calendar. Search by room, building, time, or seating need. Use **Rooms by time** or **Week calendar** and open a booking to see the source. Check coverage before treating a time as available. |
| Reserve or change a booking | Use **Reserve a room** for a date or recurrence, review any clash, then save. Eligible local bookings offer edit or cancel. |
| Review conflicts and capacity | Open **Problems** or a flagged calendar event. Choose **Resolve conflict…** for available moves or cancellations. Check both source records when the Calendar and 25Live disagree. |
| Plan next term | Open **Plan → Open term planner**. Select the term and switch between **Table**, **Week calendar**, and **Rooms by time**. Copy a prior term as drafts, paste planning-sheet rows, or **Add section**. The term, course, section, room, and time identify the proposed meeting. |
| Edit a section | Click a row or event to open the editor. In a calendar view, drag an existing meeting to propose a move or drag across free time to open a new-section draft. Review overlap, capacity, and changes against 25Live before saving. **Cap** records expected enrollment. A blank room means **Registrar assigns**. Enter a campus room such as Carroll 0111 if already assigned. |
| Update room calendars | Mark the reviewed section **Confirmed**. Use **Update Google Calendar…** to preview term publication. Choose **Include 25Live room holds** to add recorded non-course occupancy in the selected term. Check unmapped rooms, unsupported dates, and errors. Verify the resulting events in the mapped calendars. |
| Request a Registrar change | Before the applicable cutoff, use ConnectCarolina. After the cutoff, select the section, choose **Request 25Live change**, and copy the prepared text into the Registrar's form. Mark the request submitted after sending it through the approved channel. A later source import can confirm the match. [Registrar request form](https://unc-ch.formstack.com/forms/classroom_scheduling_request_form) |
| Ask the Assistant | Check a time, look up a course, or explain a conflict. An available recorded slot can open a prefilled booking form for review. For COMP 301-001 in 2026FA, compare same-time rooms, then preview and send a short report. Scheduling staff find reports under **Requests** and can ask the Assistant for an allocation draft from the term planner. |

## 4. Each term

1. Copy the previous term as drafts or review imported planning-sheet rows.
2. Check course and section identity, room size, availability, source differences and exceptions.
3. Confirm the plan and publish its reviewed Plan tab when the department uses that sheet.
4. Submit required changes through the Registrar's process and import the next approved 25Live export.
5. Preview and publish the approved room calendar updates, then verify the affected event or section.

## 5. Host, maintain and back up

The included Docker recipe is a starting point for a department-controlled host. Confirm the
approved HTTPS host, database, backups, and secret storage with UNC IT. In `web/`, the Compose
app profile uses the server's configured environment and publishes its application port on
loopback. Configure the approved HTTPS proxy in front of that port. Keep demo access and external
writes disabled until the deployment administrator approves the respective settings.

```bash
cd web
docker compose --profile app up -d --build
```

The app container applies migrations at startup. Take an approved PostgreSQL backup before a
migration or bulk import. Use a separate staging database to verify restores. Refer to the
department's backup and troubleshooting process for actual production or cloud credentials.
[Installation and technical reference](README.md)

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Setup cannot find or start Docker | Start a local Docker Desktop context or use the documented local PostgreSQL option. |
| Port 3000 or 5432 is busy | Check which local service uses it. Avoid stopping or resetting any department database. |
| Demo reset cannot find its receipt | Use the checkout and disposable database that initialized the demo. A separately provisioned database keeps its own reset procedure. |
| View-only plan | Sign in with the correct approved workspace role. Ask an Administrator to verify your grant. |
| Room calendar missing | Have the integration identity check its authorized calendar list and confirm the room-to-calendar mapping. |
| Sheet unavailable or update fails | Verify the configured sheet/tab and permission with the sheet owner. Continue editing in the app and review the failure before repeating a publication. |
| Source does not establish current occupancy | Check its date and coverage with the scheduling office. Use the report to request verification. |
