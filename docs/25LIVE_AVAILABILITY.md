# 25Live availability in the Agent

The Agent can check a dated room/time interval and explain recorded conflicts from a private, source-attributed 25Live snapshot. Ask in Chinese or English, then correct the room, date or time in a follow-up. Missing or ambiguous fields prompt a question. An academic term or a new CSV in every conversation is unnecessary.

This is real-source snapshot integration. Approved server-side UNC API access is still pending. Asking for live/realtime availability returns **unknown**, without silently substituting an export, a demo fixture or a personal browser session.

## Configure a private source once

Set `TWENTYFIVE_LIVE_AVAILABILITY_FILE` to an absolute path outside the repository. Restart the server after changing environment configuration. The file is read anew for each query, so an authorized operator can atomically replace it with a newer validated capture. This setting is independent of the legacy `TWENTYFIVE_LIVE_MODE`, import command and calendar integrations; querying does not change the database or calendars.

The service accepts UTF-8 JSON matching `AvailabilitySnapshotSchema` in `web/src/lib/room-availability.ts`. It rejects malformed input, nonregular files and files larger than 2 MiB. Missing, invalid, stale or out-of-scope data returns an explicit unknown reason. Captures more than 24 hours old, or dated in the future, are unusable. **24 hours is a conservative engineering default, not a UNC-approved refresh policy.**

Snapshot v1 fields:

| Field | Required meaning |
| --- | --- |
| `version`, `name`, `method` | `1`, bounded source name, `browser_observation` or `its_csv` |
| `sourceUrl`, `capturedAt`, `timezone` | Safe source URL or null, actual timestamp with offset, `America/New_York` |
| `scope` | Exact inclusive `from`/`to` dates, observed daily `startMinute`/`endMinute`, `includesRequested` boolean or null, `complete:false` |
| `rooms` | Canonical name, observed `sourceName`, observed official `sourceSpaceId` or null, observed capacity or null |
| `occurrences` | ID, room, exact date, blocking and event start/end minutes, label, explicit visibility, status/reference or null |

Minutes are local wall-clock minutes in 0–1440. Blocking intervals are half-open `[startMinute,endMinute)` and include setup/takedown. Event times are separate and lie inside the blocking interval. Split overnight occurrences into dated pieces; hold-only boundary pieces use a zero-length event intersection at 0 or 1440. Keep uncertain visibility as `unknown`; do not guess public visibility. Synthetic sequential CSV room IDs are not official CollegeNET IDs. An ITS CSV needs an inspected, source-specific conversion into this contract; the service does not guess arbitrary column mappings. Do not relabel a manual portal observation as an ITS export.

Actual source data, raw exports, capture screenshots, cookies and credentials stay outside Git. Tests use fictional fixtures. Browser credentials never become application credentials.

## Interpret the answer

| Result | Meaning |
| --- | --- |
| `busy` | At least one blocking interval overlaps in this dated snapshot. |
| `no_conflict_in_snapshot` | No overlap was recorded within the observed scope. Complete coverage and current availability remain unverified. |
| `unknown` | Live access is unavailable, input is unusable, or the room/date/hour is outside the observed scope. |

Every answer requires a live recheck. A successful import, an empty grid or a personal SSO login does not establish complete coverage. Requested reservations, related-room blocks, blackouts and closed hours may be missing. The evidence card shows the source method, capture time, exact scope, SHA256 and separate source/application capacities. Private and unknown-visibility conflicts keep their blocking intervals but lose identifying labels, IDs, status and references before the HTTP response. The external model receives only query fields, capture time, result status and aggregate counts. Detailed source-derived prose is built on the server and is not resent as assistant history in the UI.

## Separate school authorization

UNC's [University Data Assistance](https://tdx.unc.edu/TDClient/33/Portal/Requests/Service/34/University-Data-Assistance) service describes the **Platform Plug-ins Request** process. Coordinate with the responsible Computer Science/unit IT owner and faculty sponsor. The published process includes technical review, information-security risk assessment and applicable data approvals; its stated lead time can be at least two months. The linked request form was not successfully observed or submitted during this implementation, so its exact current fields are unverified.

Prepare the application with the owner, host, retention, room/date scope, read-only purpose and any external model/data handling. Request the approved endpoint/schema, authentication and secure provisioning, pagination/completeness semantics, private-event handling, related-room blocks, blackouts, holds, cancellation rules, rate/cache limits and test cases. Do not assume vendor-supported authentication is UNC-approved authentication. The vendor's [API index](https://knowledge25.knowledgeowl.com/help/series25-webservices-api) requires login; an exact supported `spaceAvailability` contract has not been verified. No guessed API decoder is enabled.

An unsent English reply was saved in the existing ITS Outlook thread, preserving its recipients. It acknowledges the current-semester API time constraint, requests a refreshed approved occupancy export and its missing-field/coverage information, and asks how to coordinate a future approved pilot. No service credentials, form submission or reservation changes were made. The institution's grant and a verified live API remain outstanding.

Vendor references: [availability views](https://knowledge25.knowledgeowl.com/help/working-with-availability-views), [authentication](https://knowledge25.knowledgeowl.com/help/authentication), [private conflict visibility](https://knowledge25.knowledgeowl.com/help/public-creating-events-with-the-event-form).
