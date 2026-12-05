# Google Calendar rehearsal and department handoff

Verified on December 5, 2026. This record separates the browser pilot, application OAuth, and the isolated application rehearsal.

## What was verified

| Layer | Observed result |
| --- | --- |
| Real Google Calendar browser pilot | Arthur's personal Chrome created the private secondary calendar **ScheduleSync — COMP523 Sandbox**, using Eastern time with public sharing unchecked. Google confirmed **3 of 3** synthetic ICS events imported into that exact calendar. |
| Real browser readback | Google Calendar search results showed the imported **[DEMO] SN011 conflicting event hold** in that calendar: Tuesday January 12, 2027, **2–3 p.m. America/New_York**, location **SN011**. |
| Application OAuth | Presence-only inspection found no configured `GOOGLE_OAUTH_CLIENT_ID`, no `GOOGLE_OAUTH_CLIENT_SECRET`, and no saved application Google token. No credentials or token values were read or printed. |
| Application rehearsal | A separate disposable database and file-backed mock calendars passed insert, update, move, delete, readback, read-only conflict review, faculty denial and staff-confirmed resolution. No real Google API was called. |

The synthetic source is `calendar-pilot/ScheduleSync-sandbox-events.ics` in the local Final Demo folder. It contains a 55-student COMP 901 session in SN011, an overlapping SN011 hold, and an FB009 workshop. All are private demonstration events. Browser import/readback establishes that the file reached Google Calendar; application API authorization remains to be configured.

## Case-resolution rehearsal

The same three event facts were replayed as explicitly owned fictional application records in a new, isolated database. Their local time on January 12 is:

| Event | Room | Time | After staff confirmation in the mock application |
| --- | --- | --- | --- |
| COMP 901 classroom session | SN011 | 13:25–14:40 | Preserved unchanged |
| Conflicting event hold | SN011 | 14:00–15:00 | Cancelled locally; only its owned mock-calendar event removed |
| Workshop | FB009 | 15:00–15:50 | Preserved unchanged |

The initial staff review found one overlap and changed neither database records nor the mock calendar file. A faculty request to resolve that case returned **403**, with both stores unchanged. The explicit administrator confirmation returned **200**; a subsequent database/calendar readback verified cancellation, an actor-attributed audit record and the absence of the resolved conflict. The original bundled mock events were preserved. The three events in the real Google browser sandbox were unaffected by this mock rehearsal.

Six new controlled live-adapter tests verified that the actual `GOOGLE_CALENDAR_WRITE` gate blocks insert, update, move and delete before Google SDK writers run. Read-only listing remained available. OAuth and the SDK were mocked, so these tests establish application gate behavior, not successful Google authentication. Together with existing calendar adoption, metadata and booking checks, **53 targeted unit tests passed**.

The Resolve dialog shows the stored source, last sync, affected dates, course identity when available, and a link for a Google Calendar record with a valid Google Calendar URL. Four Chromium cases passed in the isolated app. They cover showing Google provenance before deciding, cancelling one conflicting booking, replacing both bookings, and moving a course to an available room.

## Connect the application in two phases

### 1. Read-only setup and verification

Use an authorized Google Cloud project, enable Calendar API, configure the consent audience/test user, and create the OAuth client expected by this application's installed-app flow. Google's [Node.js quickstart](https://developers.google.com/workspace/calendar/api/quickstart/nodejs) documents the desktop-client setup. Supply `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` through approved secure configuration; keep their values out of Git, documentation and logs.

Start with a new disposable application database, `GOOGLE_CALENDAR_MODE=live`, `GOOGLE_CALENDAR_WRITE=false`, and `SHEETS_MODE=off`. Authenticate as the intended calendar owner once approved credential-store storage is provisioned. The legacy `google login` implementation is a code reference: it expects `web/.secrets/google-token.json` and saves a gitignored token file with mode 0600. It was not run. Under the user's browser/OS credential-store instruction, that file-based CLI is not the authorized handoff procedure; provision a credential-store-backed token loader first. No token was generated in this rehearsal.

Read back only the explicitly identified pilot calendar and its fictional events before any API write. `npm run cli -- google calendars` also updates the disposable database's room mappings, so use it within that isolated database. It does not write events to Google. Calendar ownership and OAuth scope are independent: [Google's scope reference](https://developers.google.com/workspace/calendar/api/auth) defines read-only access separately from event/calendar editing.

The current automatic importer has **one calendar per room**. It discovers names such as `FB009 seats 80` and assigns an imported event to its calendar-bound room. It does not route events to different rooms using their `location` field. The mixed-room **ScheduleSync — COMP523 Sandbox** therefore needs either separate isolated room calendars or a separately implemented, validated location-based importer before application ingestion. Its current descriptive name is also outside automatic room-name discovery. Keep the existing mixed-room browser pilot as independent import evidence.

### 2. Explicit write rehearsal

After read-only verification, bind an explicitly approved isolated secondary calendar ID to the fictional room in the disposable database. Use fictional events created/owned by this application. Confirm the exact target calendar IDs before enabling `GOOGLE_CALENDAR_WRITE=true` and obtaining the necessary OAuth consent again. The flag alone does not grant Google permission.

The adapter currently has a global write gate and accepts the calendar ID supplied by the application; it has no built-in primary/UNC-calendar denylist or pilot-ID allowlist. A calendar-ID allowlist or a dedicated test identity is therefore a prerequisite to a safely bounded live write rehearsal. This run did not enable live writes.

Preview the proposed case, confirm it as authorized staff, perform one change, and independently read back the event and audit. Imported external or department-table bookings can be cancelled in the local app without deleting their source event; existing cancellation logic distinguishes those from app-owned local bookings. Ambiguous course-event identity also requires review before adoption. A local cancellation must not be presented as an official upstream cancellation.

The existing term-calendar update preview shares its write-capability gate with applying updates, even when `dryRun=true`. Phase-one verification should use calendar/event reads and the read-only domain conflict review. Separating that bulk preview permission is a possible later change, not part of this rehearsal.

## Department replacement and submission workflow

The operator verified Dr. Montek's December 2 Outlook reply: the team can add a read-only **Plan** tab to the department Google Sheet; changes before the relevant deadline are entered manually in ConnectCarolina, and later changes follow the [Registrar classroom scheduling request form](https://unc-ch.formstack.com/forms/classroom_scheduling_request_form) linked in that email. The exact cutoff date remains to be confirmed. Sheet permission does not grant Calendar OAuth or authority to change a room calendar.

For handoff, the department supplies the authoritative yearly CSV/Sheet, its update owner, the room-to-calendar mapping, the account authorized to read each calendar, and the approved submission workflow. The current annual CSV path already imports stored schedules without source API access. Start department calendar onboarding with read-only ingestion and a reviewed Plan tab; enable official writes only after the department has approved the target calendars and authority. ONYEN identity integration and access to 25Live are separate authorizations.

1. **Replace the pilot calendars.** Inventory the approved calendar ID for each room. Apply and verify the room mappings in a fresh staging database using an authorized integration identity. Read a known event for each room with writes off and compare its room, time, recurrence and source date. Switch the approved mappings after the department accepts the readback and decides how to retire imported pilot records.
2. **Upload and update courses.** Open **Courses & data → Yearly CSV import**, select the year, upload the supplied export, and review the term, observed dates, and proposed changes before confirming. Keep each dated import receipt. For edits to a working section, use **Plan → Open term planner**. Follow the Registrar process at the applicable cutoff.
3. **Update faculty profiles.** Open **Courses & data → Instructor preferences, room records and history** to edit the linked instructor and confirm UNC start date with its source. Faculty can edit their own preferences. An administrator manages role and identity linkage. Adding title tiers requires a verified source and department approval. See [UNC accounts and teaching history](UNC_ACCOUNTS_AND_TEACHING_HISTORY.md).

Creating a secondary calendar in Chrome is available from Google Calendar's **Other calendars → Add → Create new calendar** flow. This creates a calendar under the signed-in owner's account, as described in [Google Calendar Help](https://support.google.com/calendar/answer/37095?hl=en). The app's current adapter does not create calendars; API creation is a separate authenticated [Calendars: insert](https://developers.google.com/workspace/calendar/api/v3/reference/calendars/insert) operation.

## Evidence and inspected code

Operator-only evidence is outside Git under `Codex-Traces/COMP523/2026-12-05-google-rehearsal/`: `rehearsal-receipt.json` records the database/file-backed readback, and `mock-data/google-calendar.json` contains fictional mock events. The task-owned database is `comp523_fullcore_google_20261205_demo`; its fictional rows/audits are retained for inspection.

Relevant code: `web/src/integrations/google-calendar/{oauth,live,mock}.ts`, `web/src/services/google-calendar-sync.ts`, `web/src/services/bookings.ts`, and `web/src/app/api/conflicts/resolve/route.ts`. The new regression is `web/src/integrations/google-calendar/live.test.ts`. No application credential values, browser cookies, raw Outlook messages or unrelated project credentials are included in this document.
