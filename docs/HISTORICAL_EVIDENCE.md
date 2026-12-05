# Historical teaching evidence

The workspace includes 336 source observations from six official UNC CS course schedules. They are stored separately from current courses, meetings, faculty accounts and room inventory. All imported observations begin **Pending review**. The 52 Spring 2024 planning entries remain **reference only**.

## Import and preserve evidence

Apply the additive Prisma migrations to the intended authorized database. The server-only bundle is `web/fixtures/history/unc-cs-2026-11-26.json`.

From `web`, first inspect it without changing the database:

```sh
npx tsx scripts/import-historical-evidence.ts
```

Then use an explicitly configured `DATABASE_URL` and an authorized operator identity:

```sh
npx tsx scripts/import-historical-evidence.ts --apply --actor YOUR_OPERATOR_EMAIL
```

The importer validates the complete envelope, preserves source URLs, file hashes, original row numbers, retrieval times and raw observations, and writes the import audit in the same transaction. Repeating the same bundle adds no duplicates and does not reset review decisions. Conflicting source observations fail explicitly instead of replacing immutable evidence. An operator CLI identity is an audit label, not a substitute for institutional sign-in.

The archive does not create present-day occupancy, infer preferences, count preference misses, change capacities or establish employee seniority. Published timetables record scheduled teaching; they do not prove every meeting occurred. The original CSV files were normalized into the source envelope. This archive workflow is separate from the annual ITS Reservations by Date CSV import.

## Search and make a draft

Open **Courses → Teaching history**. Search by course, topic or instructor, optionally choose a **Before term cutoff** or review state, and inspect individual source links. A published single-instructor record can seed a **Preview in a new term** form. Enter the target course code, term, enrollment, weekdays, start/end dates and times. Old Class Numbers and old schedules are never reused for the new request.

**Use pending published history** is off by default. When enabled, the read-only `historical-evidence` policy considers matching pending published rooms after confirmed continuity, fairness and explicit preferences. Capacity, recorded equipment and room/teacher conflicts remain hard constraints; maximizing assigned count comes first. Reasons explicitly name pending evidence. Planning drafts and rejected, ambiguous or unrelated evidence do not provide room priority. Nothing is booked.

The source-backed preview rejects obvious date/term season contradictions and already-past meeting schedules. Its broad season checks are not an official UNC teaching calendar. Source coverage and current availability still require review.

The **Assistant → More tools → Search teaching history** action works without a model. When an approved model is connected, its read-only tools can search source observations and preview an explicitly identified course. The server requires user-supplied schedule details and explicit consent for pending history; model text cannot turn a pending record into a confirmed fact.

## Identity rules

- A Class Number is preserved as text and scoped to its source term. Four-digit values are not padded or invented.
- Cross-term subject identity uses normalized course code and exact special topic where required, including honors variants. A generic COMP 79/89/590/790 label cannot merge distinct subjects.
- Literal cross-list declarations are retained as aliases; independent source rows and section identifiers remain intact.
- Reordered full-name tokens may match, but nicknames and initials are not expanded. Same-name faculty profiles do not obtain archive priority by name alone. Team-taught and placeholder instructor records remain searchable until individual teacher identities and obligations can be resolved.
- Historical room labels are matched only to recorded current inventory; an old capacity never overwrites the current room record.

## Read-only interfaces

Scheduling access is required. Responses use `Cache-Control: no-store`.

- `GET /api/planning/historical-evidence`: bounded search and pagination, source details and archive status counts.
- `POST /api/planning/historical-preview`: one authoritative historical record plus an explicit new schedule; returns a draft only.
- Agent tools: `search_teaching_evidence` and `preview_historical_course`. The model must use an actual discovered source and clarify ambiguous choices.

The new routes cannot confirm records, reserve rooms, write calendars or provision accounts. The status schema preserves future review decisions; this import does not certify any faculty history.

## Verification

Ordinary tests cover the importer, query identity, authorization, exact-topic deduplication, model boundaries and read-only planning. The explicit transactional check uses the real 336-record bundle against the guarded loopback `comp523_agent_demo` database and removes only its own additions.

```sh
RUN_HISTORICAL_DB_TESTS=1 npm test -- src/services/historical-evidence-import.database.test.ts
```

The history browser scenarios require the bundled archive to have been imported into the isolated mock server's database before running Playwright. They exercise actual backend source records and drafts, without a model call. Configure `COMP523_E2E_BASE_URL` to that loopback demo server and use a distinct browser output directory.

Source provenance and interpretation come from the [official course offerings archive](https://cs.unc.edu/graduate/course-offerings/). Production SSO, departmental confirmation, live availability and deployment are separate acceptance work.
