# 25Live availability in the Agent

The Agent can check a dated room/time interval and explain recorded conflicts from a private, source-attributed 25Live snapshot. Ask in Chinese or English, then correct the room, date or time in a follow-up. Missing or ambiguous fields prompt a question. An academic term or a new CSV in every conversation is unnecessary.

This is real-source snapshot integration. Approved server-side UNC API access is still pending. Asking for live/realtime availability returns **unknown**, without silently substituting an export, a demo fixture or a personal browser session.

## Configure a private source once

Set `TWENTYFIVE_LIVE_AVAILABILITY_FILE` to an absolute path outside the repository. Restart the server after changing environment configuration. The file is read anew for each query, so an authorized operator can atomically replace it with a newer validated capture. This setting is independent of the legacy `TWENTYFIVE_LIVE_MODE`, import command and calendar integrations; querying does not change the database or calendars.

The service accepts UTF-8 JSON matching `AvailabilitySnapshotSchema` in `web/src/lib/room-availability.ts`. It rejects malformed input, nonregular files and files larger than 2 MiB. Missing, invalid, stale or out-of-scope data returns an explicit unknown reason. Captures more than 24 hours old, or dated in the future, are unusable. **24 hours is a conservative engineering default, not a UNC-approved refresh policy.**

Snapshot v1 fields:

| Field | Required meaning |
| --- | --- |
| `version`, `name`, `method` | `1`, bounded source name, `browser_observation`, `its_csv` or the importer’s `ical_export` |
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

## Import a room iCalendar export

CollegeNET documents the location’s **More Actions → Subscribe** control in 25Live Pro. The vendor distinguishes an iCalendar download, which captures the returned events once, from an iCalendar subscription backed by an updating URL. Published feeds can have date, event-count and visibility settings. The public 25Live Publisher defaults do not establish the scope of a specific UNC location feed. [Location details](https://knowledge25.knowledgeowl.com/help/viewing-location-details), [iCalendar and Atom options](https://25livepub.collegenet.com/help/caluser/caluser_subscribe), [feed options](https://25livepub.collegenet.com/help/api/customfeeds).

Save a download from the authorized room’s Subscribe control outside the repository. Create a private JSON import configuration with the exact room mapping and the date window observed in the portal. Set `capturedAt` to the actual download time, with an explicit UTC offset. The importer never derives range or authorization from event rows, a numeric location ID pattern or the date of conversion. Use null if the source does not show an official space ID or capacity.

```json
{
  "name": "25Live room calendar download",
  "room": { "name": "DX273", "sourceName": "DX-DX273", "sourceSpaceId": null, "capacity": null },
  "from": "2046-08-21",
  "to": "2046-08-23",
  "source": {
    "kind": "file",
    "path": "/private/operator/example-room.ics",
    "capturedAt": "2046-08-20T12:00:00Z"
  }
}
```

The example is fictional. If UNC authorizes a particular subscription URL for server access without interactive credentials, set the private `source` object to `{ "kind": "url", "url": "<exact approved HTTPS URL>" }`. The operator command accepts only exact HTTPS hosts `25live.collegenet.com` and `25livepub.collegenet.com`, leaves URL parameters as supplied and refuses redirects. Only use room-specific URLs retrieved from the normal UI or handed off by the responsible campus owner. The command makes one bounded GET with no application or browser credentials. The retrieval honors explicit UTF-8 or ISO-8859-1 charset headers. Local files default to UTF-8. Add `"encoding": "iso-8859-1"` inside the file source object for a capture verified with that encoding. Keep any URL query token in the private configuration. It never enters the generated snapshot, request result or model context.

From `web`, with private absolute paths:

```sh
./node_modules/.bin/tsx scripts/import-25live-ical.mts "$ROOM_ICAL_CONFIG" "$ROOM_ICAL_SNAPSHOT"
```

Set `TWENTYFIVE_LIVE_ICAL_SNAPSHOT_FILE` to the generated JSON path. The operator command writes the JSON atomically with restrictive permissions. Its output lists source and capture type, a digest of received bytes, and aggregate parser counts. Query-time evidence hashes the normalized snapshot file. Queries read local files and perform no network requests or calendar writes. HTTPS mode records the retrieval time adjusted by an available HTTP cache age. That timestamp establishes when bytes were read, while the publisher’s update cadence remains unknown.

The importer handles one operator-bound room per file, explicit UTC and America/New_York event times, all-day dates and overnight pieces. An explicit incompatible `LOCATION` is excluded. Use optional `"floatingTimezone": "America/New_York"` only after the source owner confirms how timezone-free values are defined. Recurrence masters, recurrence exceptions, duration-only records, unsupported time zones and ambiguous timestamps are counted as unsupported without inventing dated blocks. Cancelled and transparent entries do not block. Private or unspecified visibility uses a neutral label. Positive blocks use only the event interval when the export does not supply holds. [iCalendar standard](https://www.rfc-editor.org/info/rfc5545/).

A positive overlap from the primary reviewed snapshot has priority. Otherwise a fresh iCalendar overlap can surface with its own provenance. An empty or non-overlapping iCalendar export leaves availability unknown. If the reviewed snapshot shows no recorded conflict and the feed adds no overlap, the reviewed result retains its original scope. Both sources expire after 24 hours. Explicit live requests still return unknown without a live contract.

The room Atom option is a feed-discovery lead. Atom’s standard `published` and `updated` fields describe the entry, so they cannot stand in for event start and end. Ingestion requires a real authorized timed payload with a verified room/visibility contract. [Atom standard](https://www.rfc-editor.org/info/rfc4287/).

## Separate school authorization

UNC's [University Data Assistance](https://tdx.unc.edu/TDClient/33/Portal/Requests/Service/34/University-Data-Assistance) service describes the **Platform Plug-ins Request** process. Coordinate with the responsible Computer Science/unit IT owner and faculty sponsor. The published process includes technical review, information-security risk assessment and applicable data approvals; its stated lead time can be at least two months. The linked request form was not successfully observed or submitted during this implementation, so its exact current fields are unverified.

Prepare the application with the owner, host, retention, room/date scope, read-only purpose and any external model/data handling. Request the approved endpoint/schema, authentication and secure provisioning, pagination/completeness semantics, private-event handling, related-room blocks, blackouts, holds, cancellation rules, rate/cache limits and test cases. Do not assume vendor-supported authentication is UNC-approved authentication. The vendor's [API index](https://knowledge25.knowledgeowl.com/help/series25-webservices-api) requires login; an exact supported `spaceAvailability` contract has not been verified. No guessed API decoder is enabled.

An unsent English reply was saved in the existing ITS Outlook thread, preserving its recipients. It acknowledges the current-semester API time constraint, requests a refreshed approved occupancy export and its missing-field/coverage information, and asks how to coordinate a future approved pilot. No service credentials, form submission or reservation changes were made. The institution's grant and a verified live API remain outstanding.

Vendor references: [availability views](https://knowledge25.knowledgeowl.com/help/working-with-availability-views), [authentication](https://knowledge25.knowledgeowl.com/help/authentication), [private conflict visibility](https://knowledge25.knowledgeowl.com/help/public-creating-events-with-the-event-form).
