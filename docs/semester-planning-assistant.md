# Semester planning assistant

This increment adds a batch planning preview to the existing scheduling app. It addresses the client's pre-semester workflow without changing any course, reservation, calendar or spreadsheet. The planner itself is deterministic. The integrated branch adds the separate [Agent backend](agent-backend.md); live 25Live access remains unimplemented.

## Workflow

1. Load the department's approved room and booking data using the existing app workflow. Confirm the target semester is included in the imported window.
2. Sign in as an administrator and open **Semester planning assistant** on the home page.
3. Paste or upload the course-request CSV. The example rows are fictional, not university schedules or verified enrollments.
4. Preview the full batch. The planner checks recurring dates, seats, stored bookings and the other proposals in this draft. It returns reasons and leaves requests without a suitable room unresolved.
5. Review the candidates with the department. Recheck current availability and obtain any required approvals before using the existing booking/assignment workflow.

The preview is not an automatic scheduler with a guarantee of an optimal solution. It places the most constrained requests first and ranks fitting rooms deterministically. Existing stored courses remain occupied; importing the same courses as new requests does not move their existing assignments.

The preview reads all active room reservations. It deliberately does not use the older course-mirror filter, whose name/time matching can hide a real booking in a different semester. Duplicate occupied intervals are safe for feasibility checks; missing an interval is not.

## CSV

```csv
id,title,enrollment,days,start,end,startDate,endDate,preferredBuilding
example-1,Planning example A,40,MWF,09:00,09:50,2027-01-11,2027-04-30,FB
example-2,Planning example B,70,TR,14:00,15:15,2027-01-11,2027-04-30,SN
```

`preferredBuilding` is optional. Dates are inclusive, times use the department's America/New_York wall clock, and weekdays follow the existing MWF/TR or MON,WED syntax (CSV fields containing commas must be quoted). Each row is one recurring meeting pattern and needs a unique ID. A course with separate lecture and lab patterns needs separate request rows.

At most 100 requests and a bounded one-year date span are accepted. Impossible dates, empty weekday coverage, duplicate IDs, malformed CSV and invalid times or enrollments are rejected. Draft storage stays in the current browser and can fail if browser storage is unavailable.

## Agent tool boundary

`GET /api/planning/semester` describes the provider-neutral `preview_semester_plan` tool. `POST /api/planning/semester` accepts `{ "csv": "..." }` and still requires an authenticated administrator; a model cannot grant itself access by adding an actor field.

The response includes a `DRAFT` plan, reasons, unresolved requests, configured integration modes and last recorded sync timestamps. It always requires a live recheck. Configured `live` mode does not prove API access, and a last sync timestamp does not establish full-semester data coverage. This endpoint only reads the database. It never calls source refresh, calendar/Sheets writes or booking mutations.

The integrated Agent backend calls the same planning service under the administrator's session. Its model tool uses the server-held attachment with empty arguments, while this direct CSV endpoint retains its documented input. Real-time 25Live checking and an approved apply workflow remain unimplemented.

## Validation

New tests cover batch collisions, late-semester one-time bookings, cross-semester course mirrors, capacity, preferences, invalid/quoted CSV, midnight display, API authorization and snapshot provenance. These tests must pass with the existing suite before merging.

Use the repository's Node 22 CI sequence in an approved RunPod CPU environment:

```bash
cd web
npm ci
npx next typegen
npx tsc --noEmit
npm run lint
npm test
npm run build
```

No production OAuth credentials or calendar-write flags are needed for unit tests. Local validation was authorized by Arthur for this independent branch; actual results are recorded in [VERIFICATION.md](VERIFICATION.md). Historical parent-folder records describe the preserved original workspace, not this integrated branch.
