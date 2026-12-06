# Google Calendar rehearsal and department handoff

Updated on December 6, 2026. The live student booking result is recorded below. The earlier rehearsal describes the December 5 baseline.

## December 5 baseline

| Layer | Observed result |
| --- | --- |
| Real Google Calendar browser pilot | Arthur's personal Chrome created the private secondary calendar **ScheduleSync — COMP523 Sandbox**, using Eastern time with public sharing unchecked. Google confirmed **3 of 3** synthetic ICS events imported into that exact calendar. |
| Real browser readback | Google Calendar search results showed the imported **[DEMO] SN011 conflicting event hold** in that calendar: Tuesday January 12, 2027, **2–3 p.m. America/New_York**, location **SN011**. |
| Application OAuth | Presence-only inspection found no configured `GOOGLE_OAUTH_CLIENT_ID`, no `GOOGLE_OAUTH_CLIENT_SECRET`, and no saved application Google token. No credentials or token values were read or printed. |
| Application rehearsal | A separate disposable database and file-backed mock calendars passed insert, update, move, delete, readback, read-only conflict review, faculty denial and staff-confirmed resolution. No real Google API was called. |

The synthetic source is `calendar-pilot/ScheduleSync-sandbox-events.ics` in the local Final Demo folder. It contains a 55-student COMP 901 session in SN011, an overlapping SN011 hold, and an FB009 workshop on the private test calendar. For the subsequent API write, see the December 6 result below.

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

The general calendar adapter uses a global write gate. Live student-request publication additionally requires an explicit calendar-ID allowlist. The December 6 rehearsal used the separate single-request launcher below with the global write gate closed.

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

## December 6 live student booking result

In Chrome, the fictional student submitted **ScheduleSync student booking test** for **FB007**, February 16, 2027, **3:00–3:30 p.m. America/New_York**. Staff approved that request in the application. Google Calendar API returned the confirmed event on the private **ScheduleSync — COMP523 Sandbox** calendar, the same event ID was recorded on the application reservation, and Google Calendar Web showed the matching event, room and time. The slot changed from free to busy. Exactly one matching event was observed. No attendees were added or invited.

The service account can edit the test calendar's ordinary events and see only free/busy for private events. The first insertion using event-level private visibility received HTTP 403. The successful retry used the same request and event ID and inherited the private calendar's permissions. The application shows a confirmed publication only after readback matches the booking.

### Reproduce the live sandbox test

The optional loopback pilot publishes one selected demo request to **ScheduleSync — COMP523 Sandbox**. The student and staff accounts in this rehearsal are fictional. All ordinary demo Calendar operations still use the mock.

1. With the calendar owner's approval, use a dedicated service account with `writerWithoutPrivateAccess` on this private secondary calendar only. Keep its private credential in the operating-system secret store. On macOS the launcher looks for the generic-password service `ScheduleSync Google Calendar Pilot`, account equal to the service account email. If the CLI cannot access the trusted item, a local supervisor can read it through the OS credential store and inject `BOOKING_REQUEST_PILOT_SERVICE_ACCOUNT_JSON` into the server process. Use a short-lived signing credential. There is no domain-wide delegation.
2. Start the ordinary role demo on a migrated local `_demo` database with `BOOKING_REQUEST_ROOM_NAMES=FB007`. As the demo student submit one **ScheduleSync student booking test** request for FB007, choosing the agreed single date and start/end time in New York. Leave it pending. In the local staff queue its form includes the immutable request ID.
3. From `web`, run `npm run dev:booking-pilot` with the same `COMP523_DEMO_DATABASE_URL`, that request's `BOOKING_REQUEST_PILOT_REQUEST_ID`, the exact secondary `BOOKING_REQUEST_PILOT_CALENDAR_ID` from the owner's calendar settings, and `BOOKING_REQUEST_PILOT_SERVICE_EMAIL`. The launcher binds to 127.0.0.1, defaults to port 3196 and accepts a port override through `BOOKING_REQUEST_PILOT_PORT`. It has its own build directory and leaves the room's ordinary calendar mapping in place.
4. Sign in again as the local demo administrator. Open **Review room requests** and verify the date, interval and title. Select **Approve and publish to Google test calendar** for that request. The server verifies the calendar ID, canonical name and New York time zone. It looks up the exact event ID, checks free/busy, inserts the event without notifications and reads it back. The request page displays **Published to the Google test calendar.** only after confirmation. Retrying the same request reconciles the same provider ID. A local cancellation leaves the Google event intact.

### Approvals for an online department test

The department scheduling owner needs to confirm eligible rooms, who can request them, the staff approver, and whether app approval constitutes an official booking. For each approved Google Calendar ID, its owner should grant the approved application identity only the access required: `freeBusyReader` for availability, `reader` for permitted event details, or `writerWithoutPrivateAccess` for creating and verifying ordinary events. The [calendar ACL](https://developers.google.com/workspace/calendar/api/v3/reference/acl) and the [API authorization scopes](https://developers.google.com/workspace/calendar/api/auth) are both required.

Ask CS Unit IT to confirm the managed Google identity or OAuth client, approved HTTPS host, PostgreSQL and secret storage. If the department uses UNC ONYEN, request separate [UNC IAM service-provider integration](https://tdx.unc.edu/TDClient/33/Portal/Requests/Service/275/Service-Provider-Integration) with the department sponsor. [Carolina CloudApps](https://cloudapps.unc.edu/) lists a departmental project request and its [requirements for sensitive data](https://cloudapps.unc.edu/terms-of-service). On December 6 its console timed out and no team staging database or hosted URL was verified. The tested pilot runs locally and its synthetic test identity stays in the local credential store.
