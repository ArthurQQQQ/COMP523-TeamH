# Student room request pilot

The pilot supports one department-approved room and time per request. A student with an approved Viewer account submits the request and sees its status. A Scheduler or Administrator rechecks conflicts, then declines, approves locally, or explicitly approves and publishes to the room calendar.

## Run the isolated review

Apply the Prisma migrations and generate the client. Use the existing loopback-only demo launcher with a disposable `_demo` database. Select **Continue as demo student**, open **Room requests**, and submit a fictional booking. In a separate demo administrator session, review the request and choose **Approve and sync calendar**. The status explicitly identifies the simulated calendar. The demo accounts are unavailable on a production host.

## Configure an authorized deployment

- Run the Next.js server on the approved HTTPS origin using a managed PostgreSQL database. Store authentication and integration secrets in the host secret manager. Configure the identity provider and give only verified users the appropriate Viewer, Scheduler, or Administrator grants.
- Set `BOOKING_REQUEST_ROOM_NAMES` to the room names the department actually permits students to request. Keep it empty to leave request submissions disabled on a hosted instance.
- Confirm the room owner's workflow and map each published room to its specific secondary Google Calendar ID. Set `BOOKING_REQUEST_GOOGLE_CALENDAR_IDS` to the approved target IDs. The application's `primary` shortcut is rejected for this flow.
- For approved live writes, configure `GOOGLE_CALENDAR_MODE=live`, `GOOGLE_CALENDAR_WRITE=true`, and the institutionally approved Calendar OAuth client and `GOOGLE_OAUTH_REFRESH_TOKEN` in the host secret manager. Keep them out of the source tree and deployment logs. Start with an isolated room calendar and verify read access, free/busy, one approved insert and exact event readback.
- A busy or unverified external result leaves a visible reconciliation status. Staff can retry a publication using its fixed event ID so a lost response does not create a duplicate.

The demonstration verifies local authorization, approval and simulated publishing. Official availability and writes depend on the department's room ownership and calendar access.

For existing UNC event requests, see [25Live Requester Training and Access](https://reservecarolina.unc.edu/25live/25live-requester-training-access/) and [the Registrar’s scheduling guidance](https://registrar.unc.edu/scheduling/). Confirm the venue's owner for a department-managed room.
