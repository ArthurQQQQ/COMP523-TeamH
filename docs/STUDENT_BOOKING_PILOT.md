# Student room request pilot

## Where UNC students book today

- **CSXL study rooms:** Open [CSXL Room Reservations](https://csxl.unc.edu/coworking/new-reservation), sign in with UNC ONYEN, and choose **Coworking → Room Reservations**. Pick a date and open slots in a listed room, then choose **Select → Confirm**. Use **Upcoming Reservations** to check the result. [CSXL workflow](https://github.com/unc-csxl/csxl.unc.edu/blob/main/docs/specs/room-reservation.md#how-do-i-reserve-a-room).
- **Campus event spaces:** [Reserve Carolina](https://reservecarolina.unc.edu/25live/25live-requester-training-access/) provides 25Live access for trained requesters booking on behalf of a registered student organization or University department. For a CS classroom, verify the booking rules with the room owner. [Registrar scheduling](https://registrar.unc.edu/scheduling/).

## ScheduleSync student flow

From **Calendar**, open a room that accepts student requests. Select a time on its week calendar or use **Request [room]**. ScheduleSync carries the selected room, date and time into the existing request form. Enter an event title, choose **Submit room request**, and follow the result under **My requests**. A Scheduler or Administrator rechecks conflicts, then declines, approves locally, or explicitly approves and publishes to the room calendar. The student screen links directly to the existing UNC systems for CSXL study rooms and campus event requests.

## Run the isolated review

Apply the Prisma migrations and generate the client. Use the existing loopback-only demo launcher with a disposable `_demo` database. Select **Continue as demo student**, open **Room requests**, and submit a fictional booking. In a separate demo administrator session, review the request and choose **Approve and sync calendar**. The status explicitly identifies the simulated calendar. The demo accounts are unavailable on a production host.

## Configure an authorized deployment

- Run the Next.js server on the approved HTTPS origin using a managed PostgreSQL database. Store authentication and integration secrets in the host secret manager. Use [UNC ONYEN](ONYEN_SSO_ONBOARDING.md) for identity and a separately approved Viewer grant for a real student pilot. A verified `@unc.edu` address alone does not indicate CS enrollment or room eligibility. Current submission authorization uses the Viewer grant and room allowlist. Provision only eligible pilot users as Viewers in that pilot workspace.
- Set `BOOKING_REQUEST_ROOM_NAMES` to the room names the department actually permits students to request. Keep it empty to leave request submissions disabled on a hosted instance.
- Confirm the room owner's workflow and map each published room to its specific secondary Google Calendar ID. Set `BOOKING_REQUEST_GOOGLE_CALENDAR_IDS` to the approved target IDs. The application's `primary` shortcut is rejected for this flow.
- For approved live writes, configure `GOOGLE_CALENDAR_MODE=live`, `GOOGLE_CALENDAR_WRITE=true`, and the institutionally approved Calendar OAuth client and `GOOGLE_OAUTH_REFRESH_TOKEN` in the host secret manager. Keep them out of the source tree and deployment logs. Start with an isolated room calendar and verify read access, free/busy, one approved insert and exact event readback.
- A busy or unverified external result leaves a visible reconciliation status. Staff can retry a publication using its fixed event ID so a lost response does not create a duplicate.

The ordinary demonstration verifies local authorization, approval and simulated publishing. The [live Google pilot](GOOGLE_CALENDAR_HANDOFF.md#december-6-live-student-booking-result) additionally verified a write to a private test calendar. Department availability and writes require the room owner's calendar authorization.
