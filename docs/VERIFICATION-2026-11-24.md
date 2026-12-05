# Scheduling Agent verification — 2026-11-24

This local increment extends `dbde985` on `feature/agent-workbench`, which already incorporates team main `f09d746`. Arthur authorized implementation, dependency installation, local tests and preview. The preserved original worktree and shared repository were not changed.

## Environment and completed checks

macOS arm64, Node 24.16.0, npm 11.13.0, PostgreSQL 16.15, Next 16.4.5, Prisma Client 6.19.3. The locked dependencies were freshly installed with `npm ci`; no package manifest or lockfile change was needed. Node 22 remote CI, Firefox and WebKit were not exercised in this increment.

| Check | Result |
| --- | --- |
| Prisma migrations | Both new additive migrations deployed successfully to isolated demo databases; fresh database migration and seed succeeded |
| Unit tests | 337 passed in 30 files; 1 opt-in database test skipped by default and separately passed |
| Real database import regression | 1 opt-in test passed; source room/time moves retain Meeting ID, combined aliases and exact dates; ambiguous batch rolls back all data changes; manual room metadata survives reimport |
| Type generation / TypeScript | Passed, including final production-build TypeScript check |
| ESLint | Passed without warnings |
| Production build | Passed on final source |
| Chromium | 21 serial scenarios passed, including 4 new Agent/records scenarios |
| Mobile and visual inspection | 390px new tools/records and existing 446px layout tests passed; desktop and mobile screenshots inspected |
| Git diff whitespace | Passed |

The opt-in database test is skipped in the ordinary unit command, then executed explicitly against `comp523_agent_demo` with `RUN_25LIVE_DB_TESTS=1`. Its unique test rows are cleaned afterwards. A separate newly created `comp523_verification_20261124_demo` database supplies fictional browser fixtures. It has 13 rooms, 6 seeded reservations and 10 seeded course meetings. Browser scenarios add fictional profiles/history and a local test booking only in that database. Before repeating the existing non-idempotent booking test, only its known prior `Study group` fixture was removed from this disposable database; no production data was reset.

## Evidence covered

- Text Class Numbers preserve leading zeroes and term boundaries. Combined sections retain aliases; repeated imports and moved reservations preserve identity. Ambiguous movements fail atomically.
- Exact imported dates and explicit exclusions drive room/teacher overlap checks, mirrors, day/week rendering and weekday edits. Changing weekdays validates and persists the same recomputed dates; unchanged weekdays preserve source dates.
- Conflict evidence distinguishes overlaps, possible duplicates and explicitly mapped source disagreement, including moved sources with no overlapping dates. Counts disclose truncated items and date lists.
- Allocation tests include a greedy failure that bounded search solves, capacity, equipment normalization, room category, teacher clashes, policy differences, historical compensation, duplicate-history corrections, safe search bounds and disclosure of unproven optimality.
- Administrator records require authorization, validate stored references, persist preferences and room overrides, correct duplicate history facts, and preserve explicit course links after reopening. New selections load their saved form values.
- Assistant explicit actions bind the chosen operation on the server and make no provider call. Automatic mode validates entire tool batches, rejects forged fields, caps rounds/tools, binds the original attachment and returns evidence-derived answers. Escaped summary strings remain bounded.
- Chromium verifies actual database/API results and downloads, persisted records, historical fairness allocation, course search, conflict/room evidence, late-response invalidation, draft restoration, navigation, keyboard focus, mobile overflow and existing duplicate-booking rejection.

Independent review found and repaired history double-counting, stale correction timestamps, source overwriting manual metadata, unintended instructor unlinking, numeric identity searches matching topic text, hidden search filters affecting other tasks, explicit tasks being changed by a model, unbounded course summary fields, and saved forms mounting before their returned records loaded. Earlier new-browser failures were incorrect test labels; those selectors were corrected and the scenarios rerun successfully.

## Reproduce

From `web`:

```sh
npm ci
npx next typegen
npx tsc --noEmit
npm run lint
npm test
npm run build
```

For the real import regression, explicitly set an approved local URL whose database is `comp523_agent_demo`, deploy migrations, then run:

```sh
RUN_25LIVE_DB_TESTS=1 npx vitest run src/services/twentyfive-live-import.database.test.ts
```

For browser tests, follow [isolated demo setup](agent-workbench.md), start the mock loopback server, then:

```sh
COMP523_E2E_BASE_URL=http://127.0.0.1:3016 npx playwright test --project=chromium --workers=1
```

## Limits

No real model call/charge, university authentication, live 25Live request, production calendar/Sheets write, shared push or public-site edit occurred. The new records are an editable data model; verified faculty preferences, history, equipment, locations and performance observations still need the department. Sources without exact occurrences remain weekly patterns, so unprovided holidays are not guessed. Live coverage remains unknown. Bounded optimization proves only what the supplied data and constraints support; client policy acceptance is separate.

The local implementation is ready for team review, not a claim of production acceptance. See [completion/handoff](AGENT_COMPLETION_2026-11-24.md) for external dependencies and [the historical verification record](VERIFICATION.md) for earlier dependency/security notes.
