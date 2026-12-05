# ScheduleSync Agent workbench

This development copy includes team main `f09d746`, Arthur's workbench and the November 24 scheduling
Agent increment. The original worktree is preserved. The approved design and implementation plan are
in `docs/superpowers/`. See the [current implementation and handoff](AGENT_COMPLETION_2026-11-24.md).

## Chinese conversation update

The Assistant now starts with Chinese chat. It can query the stored catalogue, ask follow-up questions and plan stored courses without CSV. Chat requires a configured model and never disguises manual tools as an AI connection. See [the guide and activation steps](CONVERSATIONAL_AGENT.md). `dev:demo` keeps paid models off by default; the separate approved `dev:agent` launcher checks the test key budget before enabling one.

## What is available

- Calendar workspace with actual loaded-data counts, source modes, room search, timeline/week view,
  existing booking/edit/cancel/conflict handling, and an expandable course list.
- Semester CSV preview for fixed course times, capacity, building preferences and whole-semester
  stored conflicts. Requests that cannot be placed keep their explanations.
- Add the optional `excludedDates` CSV column to skip individually confirmed dates for a course,
  such as `2027-03-15|2027-03-17` for a Monday/Wednesday course. Dates must fall within the request
  and match its weekdays. Both planning screens and exports retain the exclusions. Confirm dates
  for each course, including any exams or make-up meetings, before importing the request.
- In ITS file mode, administrators can open **Courses → Other buildings** for CS classes outside
  Brooks and Sitterson. The reference calendar uses the meeting dates recorded in the export.
- Explicit browser draft restoration and clearing. Editing input invalidates old results and pending
  responses cannot overwrite newer input.
- Review CSV/JSON downloads with request IDs, assigned/unassigned results, source modes, warnings and
  generation time. CSV fields are escaped and formula-like cells protected; JSON retains original data.
- Administrator tools for Class Number/course/topic search, dated conflict-source evidence, room
  inventory statistics and semester planning. Explicit tasks work without a model; an optional
  automatic Agent has bounded OpenRouter tool execution. [Backend details](agent-backend.md).
- Instructor preferences, course links, correctable assignment history and room metadata under Courses.
  Repeated history facts update instead of accumulating. Manual room data survives source refresh.
- Balanced or continuity allocation policies, required features and teacher conflict checks, with
  bounded global search, disclosed limits and instructor outcome summaries.

## Demo on a disposable database

Use Node 22+ and PostgreSQL 16. Install with the committed lockfile: `cd web && npm ci`.
Create a **new disposable database** whose name ends in `_demo`. Set its complete connection URL
in `COMP523_DEMO_DATABASE_URL` using your own approved local configuration; do not commit credentials.

```sh
cd web
DATABASE_URL="$COMP523_DEMO_DATABASE_URL" npx prisma migrate deploy
DATABASE_URL="$COMP523_DEMO_DATABASE_URL" GOOGLE_CALENDAR_MODE=mock TWENTYFIVE_LIVE_MODE=mock TWENTYFIVE_LIVE_FIXTURE=demo SHEETS_MODE=off npx prisma db seed
npm run dev:demo -- --hostname 127.0.0.1 --port 3016
```

**Seed resets application records. Run it only on that newly created disposable database.**
The demo launcher requires the explicit demo URL, supplies a development-only demo identity, generates
an ephemeral app secret in memory, binds to loopback, forces mock integrations and disables Sheets, real calendar writes
and model requests. It never inherits a different `DATABASE_URL` as a fallback.

Open `http://127.0.0.1:3016`. Start with “Load fictional example” in semester planning, then generate a
read-only draft. Review coverage and unresolved requests before downloading the results. To try the
assistant's tools mode, open Assistant, choose “Add course requests”, attach the same request CSV and
choose “Generate room proposals”. A note is optional. Other Assistant tasks directly search courses,
review conflicts or summarize rooms without a CSV.

Calendar, Semester, Courses and Assistant are separate task views; narrow windows retain all four
destinations. Clearing or replacing the planner CSV offers Undo, and browser history preserves the
selected task. See [the redesign record](INTERFACE_REDESIGN.md).

For normal authenticated operation use `npm run dev` with your legitimate Auth.js configuration and
admin allowlist. The demo identity is not available in production. Never reuse the demo configuration
for real university data or production databases.

## Verification

```sh
npx next typegen
npx tsc --noEmit
npm run lint
npm test
npm run build
COMP523_E2E_BASE_URL=http://127.0.0.1:3016 npm run test:e2e -- --project=chromium --workers=1
```

Browser tests include actual writes from the existing booking test. Reset only the disposable demo
database before repeating that test. The suite runs serially and requires a positive demo-status check
on a loopback URL before any test runs. If no external test URL is given, Playwright launches `dev:demo`
itself; its environment must include `COMP523_DEMO_DATABASE_URL`. It will not reuse an unknown server.

## What remains unverified or unavailable

- No authorized real OpenRouter request was made during implementation. Provider transport/tool
  behavior is tested with controlled fake responses, and deterministic preview is tested through the
  actual local API/database/browser.
- No service-client implementation or fresh approval exists for real-time 25Live. ITS files remain
  snapshots. Existing sync timestamps cannot establish room/date coverage; all current coverage rows
  therefore say `unknown`, and proposed rooms remain provisional.
- Exact dates from new exports and explicitly supplied exclusions are preserved and used for conflicts.
  Legacy sources without exact dates still need verified holiday/exam/cancellation rules. A uniquely
  matched term/Class Number can replace its current assignment in a draft. The bounded search reports
  whether optimality was established for the supplied constraints or remains unproven.
- Real preferences, historical facts, equipment, locations and room-performance observations need
  department verification. A room inventory total is not a performance or availability measurement.
- Production calendar writes, university authentication/access, customer acceptance and deployment
  were not exercised. No shared GitHub branch was changed by this work.

Actual November 24 verification results are in [VERIFICATION-2026-11-24.md](VERIFICATION-2026-11-24.md).
