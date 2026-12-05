# ScheduleSync: data, Agent, algorithm and permissions

## Product flow

Calendar is the default page. Faculty find rooms, inspect occupancy, ask the Assistant, and manage their own local reservations and preferences. Scheduling staff can also build semester room proposals and maintain data. Administrators additionally manage account grants. Course meeting times are inputs; this system recommends rooms rather than assigning teaching workloads.

```mermaid
flowchart TD
  CSV[Annual ITS CSV] --> V[Validate, identify, deduplicate]
  H[Published historical evidence] --> E[Provenance and review status]
  R[Room metadata and explicit preferences] --> DB[(PostgreSQL / Prisma)]
  V --> DB
  E --> DB
  S[Observed 25Live snapshot] --> A[Coverage and privacy projection]
  U[Calendar or natural-language request] --> AUTH[Verified identity and current app grant]
  AUTH --> AG[Agent selects permitted tools]
  AG --> Q[Course / conflict / history / availability queries]
  Q --> DB
  Q --> A
  AG -->|Scheduling staff only| P[Constrained semester planner]
  DB --> P
  P --> D[Draft, reasons, unassigned courses and teacher outcomes]
  Q --> UI[Structured evidence on screen]
  D --> UI
  UI --> HUMAN[Human review / export / explicit booking action]
```

## 1. Data management

Annual imports preview the selected year, validate rows and identity ambiguity, and commit an audited digest. Reimport reuses source identity; prior years and local edits are retained. A concrete section is identified by term plus literal Class Number, preserving leading zeroes. Source aliases connect cross-listed records. Historical teaching uses normalized course code and exact special-topic identity, never a previous term's Class Number as a new section ID.

Rooms record capacity, building, location and equipment. Preferences are explicitly entered; past occupancy does not become an unstated preference. Evaluation corrections retain earlier versions; current confirmed observations drive descriptive statistics, not automatic allocation scores.

Imported historical observations keep source and review state. The 336-observation bundle remains pending; 52 planning drafts are reference-only. Faculty public-history projections exclude internal drafts/rejected records and reviewer identity/notes. Imported-archive confirm/reject UI remains open work.

Availability evidence records room, capture time, dates, time window, blocking occurrences and source. Private/unknown event details are redacted. Outside coverage, stale snapshots and requests requiring an unavailable live adapter return unknown. A gap in recorded conflicts is not a campus reservation guarantee.

## 2. How the Agent is used

The server validates the request and derives capabilities from the signed identity/current grant. The LLM receives a bounded tool catalog, makes structured tool calls and asks for clarification when required fields are missing. Tools query the stored data or run the planner; the server renders grounded results and sources. Model prose is not accepted as occupancy evidence.

Faculty get public query tools. Planning and private instructor catalogs are staff-only. Both advertised tools and actual execution are checked, including unexpected model calls; request bodies cannot promote the capability. Authorization is checked again during execution. Agent output is read-only and never automatically reserves a room.

## 3. Room allocation algorithm

1. Expand each request into actual meeting dates, honoring explicit exclusions. Two events conflict only when they share an actual date and their half-open time intervals intersect.
2. Build candidate rooms with sufficient capacity and required equipment, respecting existing occupancy. During search, enforce same-batch room conflicts and instructor-time conflicts.
3. Visit requests with fewer candidates first. Construct a deterministic feasible starting assignment.
4. Compare complete assignments lexicographically using the chosen policy. Assignment count is the first objective; subsequent objectives encode fairness, preference misses, continuity and historical evidence. This is a prioritized objective vector, not an unexplained weighted sum.
5. Use bounded backtracking with an assignment-count upper-bound prune. The default limit is 20,000 search states; retain the best feasible draft if the limit is reached and disclose that optimality is unproved.
6. Return every request, including unassigned ones, with reasons, teacher outcomes, policy and source coverage. No class time or enrollment is silently changed.

For Balanced, the minimized score is `[-assigned, worstInstructorMisses, totalPreferenceMisses, continuityChanges, wastedSeats]`. Continuity moves continuity changes before the preference criteria. Verified teaching continuity places confirmed same-teacher/same-course room misses immediately after assignment count. Historical evidence considers pending published-room misses after confirmed continuity, fairness and current preferences. Pending evidence cannot create verified seniority or preference debt.

`worstInstructorMisses` includes recorded historical preference misses. The department still needs to approve evidence standards, retention/reset policy, exception authority and the policy to use. A bounded search and a configurable fairness objective are not proof that everyone can be satisfied.

## 4. Booking and permissions

Faculty creation records the server identity as createdBy. Edit/cancel requires a LOCAL reservation owned by that identity; all IDs in a cancellation batch are validated before any write. Faculty cannot edit courses, imported reservations, another person's bookings or global permissions. Staff retain their existing scheduling authority; only Admin grants access. UI controls are server-derived convenience, backed by API/service authorization.

Local create/update/assignment decisions acquire PostgreSQL transaction-scoped advisory locks, reread occupancy and save within the same READ COMMITTED transaction. Edits lock their stable meeting/reservation identity first, then old/target room keys in sorted order; this also serializes an unassigned course's time edit against its assignment. An intervening move outside the locked room set returns 409 for reload. Calendar/Sheets synchronization follows the local commit. External imports and multi-step conflict replacement remain separate operations; this is not a distributed guarantee across school systems.

Two fixed fictional demo identities use signed expiring HTTP-only sessions in an explicitly enabled, loopback/mock/disposable-database mode. The chooser is unavailable in production. These are role demonstrations, not UNC credentials. Production remains university identity plus active app grants; see [ONYEN onboarding](ONYEN_SSO_ONBOARDING.md).

## Demonstration sequence

1. Open root: Calendar is selected. Inspect a course and its room/date/capacity/source.
2. Use demo Faculty: query a course in Assistant, save a personal preference, create/edit/cancel a fictional own booking; a foreign booking offers no edit control and the API denies a forced mutation.
3. Switch to demo Administrator: show Plan and Administration. Generate a fixed-time two-course draft and open reasons/teacher outcomes; export the complete result.
4. Explain the tool activity and data path above. Clearly distinguish local mock acceptance, actual free-model inference and school services that still require authorization.

## A verified policy tradeoff to present

The existing `semester-planner.test.ts` case `uses explicit historical unmet preferences to balance one contested room` uses two fictional instructors, two 20-student courses meeting at the same time, preferred FB007 (30 seats), and alternative SN011 (60 seats). Instructor B has one explicitly recorded historical preference miss in SN011. These are synthetic labels and shared meeting dates, not an inference about UNC seniority.

| Policy | Teacher A | Teacher B | Reason |
| --- | --- | --- | --- |
| Balanced | SN011 | FB007 | Each teacher's history-plus-current preference burden is 1; giving A the preferred room would leave B at 2 |
| Continuity | FB007 | SN011 | B stays in the recorded prior room, minimizing room changes; B's current preference is still missed |

Both satisfy room capacity and avoid overlap. The unit test directly asserts the two different results. This is a concrete demonstration that policy selects the priority order; it does not make a conflicting pair of preferences simultaneously feasible.
