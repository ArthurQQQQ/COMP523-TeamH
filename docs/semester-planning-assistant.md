# Semester planning assistant

The assistant prepares a room-allocation draft from a CSV and the stored schedule. It reads room metadata, instructor profiles and assignment history, explains unresolved requests, and exports a review artifact. It creates no reservation and changes no calendar, course or spreadsheet. The separate [Agent backend](agent-backend.md) exposes the same planner alongside course search, conflict evidence and room statistics. Live 25Live queries and an approved apply workflow remain unimplemented.

## Workflow

1. Load the approved room inventory, courses and active bookings. Confirm the imported window includes the target semester; a successful sync timestamp alone does not establish coverage.
2. Sign in as an administrator. Use **Scheduling records** to maintain room capacity, building, location and features; create instructor profiles and explicitly link them to stored courses where known.
3. Paste or upload a course-request CSV in the assistant. Select **balanced** or **continuity** and request a plan.
4. Review assignments, alternatives, unresolved requests, source warnings, instructor outcomes and the search-limit disclosure. Use course search to distinguish special-topic sections and conflict review to inspect actual dates and source records.
5. Export CSV or JSON for departmental review. Recheck current availability and obtain required approvals before using an existing assignment or booking workflow.

Preview is read-only. Saving records in the separate administrator editor changes planning metadata, but does not apply a plan or book a room.

## CSV format

The original eight-column format remains supported. This fictional example can be pasted directly into the assistant:

```csv
id,title,enrollment,days,start,end,startDate,endDate
example-1,Planning example A,24,MWF,09:00,09:50,2027-01-11,2027-04-30
example-2,Planning example B,48,TR,14:00,15:15,2027-01-11,2027-04-30
```

Results depend on the loaded inventory and occupancies. The example is not a university schedule or a claim that a room is available.

| Optional column | Meaning |
| --- | --- |
| `preferredBuilding` | Soft building preference, such as `FB`, `Brooks Building` or `SN`. |
| `excludedDates` | Pipe-separated ISO dates on which this request does not meet. Each must be inside the range and match its weekdays. |
| `term` | Term identity; use `YYYYSP`, `YYYYSU` or `YYYYFA` to support verified chronological history comparisons. |
| `classNumber` | Term-scoped registration Class Number, retained as text so leading zeroes survive. Requires `term`. |
| `instructorId` | Stored profile ID, used for explicit preferences, history and teacher time-conflict checks. A uniquely identified stored course preserves its linked instructor if this field is omitted. It is not a person's display name. |
| `preferredRoomIds` | Pipe-separated stored room IDs, rather than room names. Soft preferences. |
| `requiredFeatures` | Pipe-separated equipment requirements. These are hard constraints. |

This extended fictional example distinguishes two special-topic activities and excludes three meeting dates:

```csv
id,title,enrollment,days,start,end,startDate,endDate,preferredBuilding,excludedDates,term,classNumber,instructorId,preferredRoomIds,requiredFeatures
topic-a,Special topic A,24,MWF,09:00,09:50,2027-01-11,2027-04-30,FB,2027-03-08|2027-03-10|2027-03-12,2027SP,01234,,,Projector
topic-b,Special topic B,48,TR,14:00,15:15,2027-01-11,2027-04-30,SN,,2027SP,01235,,,Whiteboard
```

Use actual IDs from Scheduling records when filling the two ID columns. Equipment must be recorded on an eligible room; an empty feature list does not satisfy an equipment requirement. Feature comparison trims whitespace and ignores case. An empty feature list means unrecorded equipment, so this second example can legitimately remain unassigned until metadata is supplied.

Dates are inclusive and times use the department's `America/New_York` wall clock. Weekdays accept `MWF`, `TR` and the existing named-day syntax; quote a CSV field containing commas. `24:00` is accepted only as an interval end. Each row represents one recurring meeting pattern. At most 100 rows and 366 inclusive calendar days per request are accepted. Invalid dates/times, missing meetings, repeated request IDs, duplicate term/Class Number pairs, unknown headers and malformed CSV reject the batch. Multiple patterns for the same term/Class Number cannot currently be submitted as separate rows in one batch.

Browser draft storage can be unavailable. Export the review artifact when a persistent copy is needed. Exported review CSV has a different schema from request CSV; JSON retains the full preview.

## Course identity and existing assignments

CSV `id` identifies a request within the draft. A matching title, `COMP 79` code or CSV ID never releases an existing occupancy. A term and Class Number identify a stored section, including leading zeroes. Course search returns canonical identities and imported aliases so similarly named special topics can be selected explicitly.

For replanning, a matching term/Class Number releases the corresponding stored course occupancy in memory for this preview. A uniquely linked `CourseSourceIdentity` alias can resolve to the same canonical course; the service uses that verified relationship while retaining the original requested Class Number in the output. Multiple incoming aliases for one combined activity are rejected rather than treated as independent classes. Multiple stored matches or an alias linked across inconsistent terms are also rejected. Without a verified identity, existing courses remain occupied. The database assignment itself is never changed.

This CSV workflow replans one meeting pattern. An identified stored course with more than one Meeting is rejected for administrator review, rather than releasing an unrepresented lecture or lab. A stored instructor link is retained when the CSV omits `instructorId`; its profile and history are then loaded and teacher conflicts remain enforced. An explicitly different CSV instructor is rejected because this workflow plans rooms, not teacher reassignment.

All active reservations remain occupied, including possible calendar mirrors of a course. A similar name or time is insufficient to remove a booking. This conservative rule can leave a replanned course blocked by a mirrored reservation until its source records are reviewed.

## Constraints, exact dates and allocation policies

Hard constraints include capacity, required equipment, occupied room intervals, and time clashes for identified instructors. A recorded category must be `Classroom`; legacy rooms without a category remain eligible with a warning. Request equipment and profile equipment are combined. A teacher cannot be assigned overlapping requests in different rooms or overlap a loaded course linked to the same instructor ID. When neither CSV nor a uniquely identified stored course supplies an instructor link, teacher identity remains unknown.

Nonempty source `meetingDates` represent exact imported occurrences and take precedence over a weekly pattern. Source and request `excludedDates` remove explicit dates. Legacy records without exact dates use inclusive date bounds and weekdays. The planner compares actual retained dates and half-open time intervals, so back-to-back meetings are allowed. Request CSV supports recurring weekdays and exclusions; it does not accept a `meetingDates` column.

The planner builds a valid deterministic greedy incumbent, then runs deterministic bounded backtracking over every feasible room and an unassigned option. The default budget is 20,000 explored states. The internal `planSemester` input permits `maxSearchNodes` from 1 through 100,000; this is not an HTTP request field. Assignment-count pruning uses a safe upper bound. A completed search proves the optimum only for the supplied constraints, recorded data and policy; reaching the limit retains the best valid draft and marks optimality unproven.

The policies compare complete allocations lexicographically:

| Priority | `balanced` (default) | `continuity` |
| --- | --- | --- |
| 1 | Maximize assigned requests | Maximize assigned requests |
| 2 | Minimize the worst instructor's accumulated dissatisfaction | Minimize recorded-room changes |
| 3 | Minimize total unmet room/building preferences | Minimize the worst instructor's accumulated dissatisfaction |
| 4 | Minimize recorded-room changes | Minimize total unmet room/building preferences |
| 5 | Minimize unused seats | Minimize unused seats |

Each course contributes at most one current dissatisfaction: it is unassigned, or its assigned room misses a recorded room/building preference. Explicit historical misses are added per instructor. Request room preferences override profile room preferences when supplied; request building preference overrides the profile building preference. A course with no recorded soft preferences contributes no preference miss when assigned. Faculty age, tenure and seniority are not inferred. The result exposes this policy choice rather than claiming that every preference can be satisfied.

## Instructor profiles and history

Profiles contain a name, optional email, preferred room IDs/building, required features and notes. Course-to-profile links are explicit administrator records; names and old rooms do not create links or inferred preferences. Unknown instructor profiles produce a completeness warning.

History records an instructor, term, optional Class Number, course label, room and nullable `preferenceSatisfied`. Only explicit `false` values in verifiably earlier `YYYYSP`/`YYYYSU`/`YYYYFA` terms contribute historical misses. Unknown, current and future terms contribute no prior compensation. Recorded rooms support continuity but do not become a teacher's preferred-room list.

Legacy history is deduplicated by instructor, term and Class Number, falling back to a trimmed, whitespace-normalized, case-insensitive course label. The latest verifiable `recordedAt` fact wins. Contradictory facts without a unique latest record are excluded from both preference and continuity scoring. Warnings disclose deduplication and exclusions. This prevents repeated copies of one missed preference from increasing priority.

## Response and review exports

`POST /api/planning/semester` accepts `{ "csv": "...", "policy": "balanced" }` under the authenticated administrator session; `policy` is optional. `GET /api/planning/semester` publishes the provider-neutral tool description without schedule data. Both planning POST APIs use a 120,000-byte streamed JSON-body cap, and CSV is capped at 100,000 UTF-8 bytes.

The preview response contains `generatedAt`, `sources`, per-request/per-room `coverage`, and `plan`:

- `status: "DRAFT"`, `summary`, assignments with `datesChecked`, reasons and compatible alternative room IDs, plus unresolved requests and reasons.
- `policy` and `metrics`: assigned count, worst instructor misses, total preference misses, continuity changes and wasted seats.
- `instructorOutcomes`: requested/assigned counts, preferences met/missed, historical misses and whether soft preferences exist.
- `search`: explored states, `limitReached` and `optimal`.
- `checkedAgainst: "loaded-schedule"`, `requiresLiveRecheck: true` and source/completeness warnings.

Review CSV appends term/Class Number, instructor and preference fields, allocation policy, optimization status and instructor outcomes to the previous review columns. JSON exports the complete preview. Exporting does not mutate scheduling data.

Integration modes and last successful sync timestamps are evidence about configuration and recorded activity. They do not establish live API access or full-semester coverage; coverage remains unknown. Room statistics describe recorded capacities, buildings, features and missing locations. They do not measure utilization, travel time or teaching-room performance without dated observations.

## Validation workflow

From `web`, the focused suites are:

```bash
npx vitest run src/lib/semester-planner.test.ts src/lib/semester-csv.test.ts src/lib/planning-export.test.ts src/lib/planning-response.test.ts src/services/semester-planning.test.ts
```

Full repository checks and actual results are tracked separately in [VERIFICATION-2026-11-24.md](VERIFICATION-2026-11-24.md). Unit tests use fictional records and need no production calendar credentials or paid model calls.
