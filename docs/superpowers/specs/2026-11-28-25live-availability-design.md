# Real 25Live availability in the Agent

The user requested real 25Live data in the existing Chinese/English Agent, direct room/time availability and conflict explanations, confirmation of the school's separate authorization process, and a prepared application email. The existing English workbench, reviewed CSV input and read-only planner remain the product context. Implementation choices below are engineering decisions within that requested scope, not invented institutional approval.

## Approach and current authorization

Use a separate read-only availability evidence service, configured once on the server. A traceable snapshot from the authorized UNC portal or an approved ITS export supplies real observations now. The existing browser session is interactive access; no cookies, ONYEN password or Duo secret are copied into the application. Official API documentation requires authentication, and UNC service authorization plus its actual contract remain unresolved. Do not implement a guessed CollegeNET decoder or authenticate a service with browser credentials.

The alternatives were a fully approved service API (the eventual live source, blocked by the institutional process) and reusing personal browser authentication in the server (excluded by the credential/access boundary). The practical implementation now is source-attributed real snapshot querying, plus an explicit unavailable live state. It must never be advertised as completed real-time API integration.

## Evidence contract

`web/src/lib/room-availability.ts` exports `RoomAvailabilityQuerySchema`, `RoomAvailabilityQuery`, `RoomAvailabilityEvidenceSchema`, `RoomAvailabilityEvidence`, `AvailabilitySnapshotSchema`, `evaluateAvailabilitySnapshot` and `compactRoomAvailability`.

The query is exactly `{room, date, startMinute, endMinute, requireLive}`. Date is a valid YYYY-MM-DD calendar date in America/New_York; minutes are integers in 0–1440, with start strictly before end. No URL, path, credential or actor is a tool argument. Room aliases normalize to the app's canonical names, including the official `SN-SN011` spelling.

Evidence has these required fields:

- `query`, `generatedAt`, `status: busy | no_conflict_in_snapshot | unknown`, `requiresLiveRecheck: true`.
- `source: {kind: snapshot | unavailable, name, method: browser_observation | its_csv | none, capturedAt: string|null, sha256: string|null, url: string|null}`.
- `room: {name, sourceName: string|null, sourceSpaceId: string|null, sourceCapacity: number|null, configuredCapacity: number|null}`.
- `coverage: {status: unknown, from: string|null, to: string|null, startMinute: number|null, endMinute: number|null, requestedIncluded: boolean|null, reason}`.
- `conflicts`: bounded array of `{id, date, startMinute, endMinute, eventStartMinute, eventEndMinute, label, visibility: visible | private | unknown, status: string|null, reference: string|null}`; `omittedConflicts`; `reason` (an enum defined by the service); `warnings: string[]`.

Snapshot v1 is `{version:1, name, method:browser_observation|its_csv, sourceUrl:string|null, capturedAt, timezone:America/New_York, scope:{from,to,startMinute,endMinute,includesRequested,complete:false}, rooms:[{name,sourceName,sourceSpaceId:string|null,capacity:number|null}], occurrences:[{id,room,date,startMinute,endMinute,eventStartMinute,eventEndMinute,label,visibility,status:string|null,reference:string|null}]}`. Actual source IDs are retained only when observed; CSV-internal sequential room IDs are not official IDs. Blocking intervals include setup/pre/post/takedown holds; event times stay separately visible. Overnight input must be split into valid dated pieces before ingestion, not inferred.

Known overlaps justify **busy in the snapshot**. No overlaps within the observed scope justify **no recorded conflict in this snapshot**, with unknown completeness and mandatory live recheck. Uncovered rooms/dates/hours, stale/invalid/missing input and explicit live requests return qualified unknown states. No absence of rows, min/max date, successful import or user browser login establishes live free status. A `requireLive` request never silently downgrades to a snapshot success.

All source-controlled strings are bounded. Private and unknown-visibility events block their intervals but return only a neutral label, with reference/identifying fields removed. The model compact summary contains status, room, date/time, capture time and counts only—no event titles, references, descriptions, organizations, local paths or private IDs. The full authorized UI answer is constructed deterministically on the server; model final prose cannot invent free space or a booking.

## Service, Agent and UI

`web/src/services/room-availability.ts` exports `queryRoomAvailability(query)`. `TWENTYFIVE_LIVE_AVAILABILITY_FILE` is a server-controlled private snapshot path, read with size/schema limits and a SHA256 digest. It is never model supplied. Missing configuration returns evidence with `source_unconfigured`; a live request returns `live_unavailable`. No network authentication, DB mutation, calendar sync or mock fallback occurs. The service retains configured capacity separately from source capacity; an observed discrepancy must not overwrite the application configuration.

The conversational Agent adds `query_room_availability`, adds `room_schedule` clarification, and calls the tool directly for room/date/time questions rather than requiring an academic term. Exact explicit date/time and supported relative-date resolution are grounded in the user's latest supplied fields and a server-generated New York date. Missing/ambiguous fields ask for the room/date/time. Do not accept invented model dates or schedules.

The existing authenticated `POST /api/planning/assistant` injects the service and returns `availability` evidence with no-store. Each tool execution retains fresh authorization. The result validator and English Apple-style evidence card support the new structure, with source/capture time, exact blocked interval, scope limitations and capacity disagreements. A concise availability example is reachable without CSV entry.

## Source capture and acceptance

Capture the authorized portal's List and weekly observations, preserving any difference in private-event visibility as partial browser evidence. Retain actual room identifiers, capacities, filters, date/hour scope and capture time in the private operator trace. Do not call a browser observation an ITS-generated CSV. Actual source files, acceptance questions, observed event labels and screenshots stay outside public Git; repository examples and test fixtures are independently fictional.

Acceptance includes a real dated overlap; adjacency at an event boundary; setup/takedown holds distinct from event times; private-block redaction; no inferred weekly recurrence; uncovered/empty/live-unavailable states; missing-date clarification; malicious model final text; authorized/no-store routes; and readable desktop/mobile evidence. Real free-model verification remains within the existing approved $0 OpenRouter configuration. Detailed real-source results are recorded privately.

## Authorization deliverable

Prepare an English Outlook draft in the existing ITS thread, requesting CS/platform IT sponsorship, the approved read-only contract/authentication, room/date scope, private/related/blackout/hold semantics, rate limits, data handling/external-model rules and ownership. The official Platform Plug-ins process and its stated timeline must be attributed. Do not submit a form, send mail, invent approval or create service credentials.
