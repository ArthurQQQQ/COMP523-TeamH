# Reproducing core browser acceptance

Use a fresh dedicated local PostgreSQL database, with a name matching `comp523_fullcore_*_demo`. Room/conflict fixture writers require an explicitly supplied loopback URL on port 55429, reject any implicit DATABASE_URL fallback, check the mock-server guard, and verify the HTTP server sees their own inserted record. They only create or clean UUID-owned fictional fixtures; no school record is used for destructive acceptance.

Apply the checked-in migrations, seed with mock Google/25Live and Sheets off, then import `fixtures/history/unc-cs-2026-11-26.json` using `scripts/import-historical-evidence.ts --apply --actor demo@localhost.invalid`. Seeding is destructive only to the chosen disposable database/mock fixture state; never point it at the departmental database. Preserve the actual history review statuses.

The same generated fictional availability-file path must be passed to the server as TWENTYFIVE_LIVE_AVAILABILITY_FILE and the runner as COMP523_E2E_AVAILABILITY_FILE. Use a fresh absolute filename `comp523-e2e-availability-xxxxxxxx.json`, with 8 hex characters. The test creates it with exclusive-write semantics and rejects any existing file without its reserved fictional marker; real school snapshots are never overwritten. Preserve it with the run artifacts; choose a new filename for a later run after the 24-hour freshness window.

Start the mock launcher with explicit COMP523_DEMO_DATABASE_URL, COMP523_DEMO_MODEL=false, OPENROUTER_ENABLED=false, OPENROUTER_API_KEY empty and that fictional source path. It forces loopback, demo admin, mock integrations, Sheets off and calendar-write flagfalse. Mock calendar create/edit/cancel is still intentionally functional and labeled `(mock)`; this is not an official calendar write.

Install browser binaries from the existing locked Playwright package (`npx playwright install chromium firefox webkit`). The current Mac 26.6.2 can run WebKit 27.2; an old Mac 14 comment was replaced with an explicit local opt-in. The Playwright configuration also enables WebKit when CI is set. The current GitHub Actions workflow runs unit, lint, type and build checks, not browser acceptance; the three-engine results in the register are local executions.

```sh
COMP523_E2E_BASE_URL=http://127.0.0.1:3024 \
COMP523_E2E_DATABASE_URL=postgresql://arthur@127.0.0.1:55429/comp523_fullcore_release_20261128_demo \
COMP523_E2E_AVAILABILITY_FILE=/absolute/private/comp523-e2e-availability-1234abcd.json \
COMP523_E2E_WEBKIT=true \
npx playwright test --project=chromium --project=firefox --project=webkit --workers=1 --reporter=json
```

Adapt the local database user/paths to the machine. Keep the explicitly isolated database pattern/loopback guard. Availability backend and direct-room/conflict fixtures are opt-in when their explicit variables are absent; without those variables an ordinary run does not establish their acceptance. Do not run competing browser processes or edit sources during a final run; each scenario owns fixtures, but cold rebuilds/hot reload can reset in-progress UI state.

For actual inference, stop the mock server and use the existing guarded `dev:agent` launcher with free-only=true, budget 0 and approved `:free` model. Keep the credential in macOS Keychain or server environment. Use the clean demo/history database and the actual privately retained observed source, never the fictional test file as school evidence. The read-only provider suite is separate:

```sh
COMP523_E2E_BASE_URL=http://127.0.0.1:3024 RUN_FREE_AGENT_E2E=1 \
npx playwright test --config=playwright.free-agent.config.ts
```

Do not disable the normal suite's model-off global guard or point the provider suite at a production-backed server. The real-provider scenario checks 4 Chinese workflows without CSV/interception; it does not approve institutional policy, authenticate a university end user, or establish persistent 25Live access.

## Faculty and administrator sessions

The ordinary suite expects the legacy fixed-admin mock launcher (`COMP523_DEMO_ACCOUNTS=false`). For the separate account acceptance, start the same guarded mock launcher with `COMP523_DEMO_ACCOUNTS=true` and a disposable database. It exposes only the explicitly fictional local chooser at `/demo`; no ONYEN password or real university identity is used.

```sh
COMP523_E2E_BASE_URL=http://127.0.0.1:3024 \
COMP523_E2E_ROLE_ACCOUNTS=1 COMP523_E2E_WEBKIT=true \
npx playwright test --config=playwright.roles.config.ts --reporter=json
```

This suite opens independent Faculty/Admin browser contexts. It checks Calendar-first navigation, own preferences, public Agent queries, staff API denial, own booking create/edit/cancel, foreign/mixed-batch rejection, signed-cookie tampering, same-origin session changes and logout isolation. Fixtures use unique fictional markers; cleanup touches only reservations created by that test.

For the actual free-model suite while the two-account chooser is enabled, add `COMP523_E2E_DEMO_ACCOUNTS=1` to its existing explicit opt-in command. It signs into the demo administrator for four Chinese staff workflows, and separately signs into Faculty for a real public course query plus planning denial. Keep the free-only guard and zero budget; neither suite establishes UNC SSO approval.

## Concurrent local writes

Use the fictional-account mock server and its matching explicit disposable database. This separate HTTP acceptance suite creates uniquely named rooms/courses/bookings, verifies the server sees them, races two authenticated requests and reads the persisted schedule. It checks create/create, update/create, assignment/create, an unassigned course time edit versus assignment, adjacent slots and different rooms. Conflicting decisions must produce one 200 and one 409 with no owned conflict; distinct slots must both succeed. Cleanup is restricted to its UUID fixtures and asserts no owned rows remain.

```sh
COMP523_E2E_BASE_URL=http://127.0.0.1:3024 RUN_BOOKING_CONCURRENCY=1 \
COMP523_CONCURRENCY_DATABASE_URL=postgresql://arthur@127.0.0.1:55429/comp523_fullcore_roles_20261129_demo \
npx playwright test --config=playwright.concurrency.config.ts --reporter=json
```

This verifies local database decisions. Imports, multi-step conflict replacement, and synchronization with an external calendar have separate consistency boundaries.

## Department table import

The normalized table acceptance is opt-in and uses the same model-off, loopback-only server guard as the ordinary mutating suite. It additionally requires the explicit local `comp523_fullcore_*_demo` database and verifies server binding using a UUID room before importing anything. It previews/imports a fictional file through the UI, checks Calendar details and the Agent's deterministic search evidence, then checks re-upload idempotency and preservation of a local edit. Cleanup deletes only its unique course/file audit/binding-room fixtures; ordinary source sync-status history is retained.

```sh
COMP523_E2E_BASE_URL=http://127.0.0.1:3024 \
COMP523_E2E_DATABASE_URL=postgresql://arthur@127.0.0.1:55429/comp523_fullcore_roles_20261129_demo \
RUN_DEPARTMENT_CSV_E2E=1 npx playwright test e2e/department-csv.spec.ts --project=chromium --reporter=json
```

This fictional acceptance proves the input/data path; it does not claim that the actual approved department source file has been provided or that a live school connection exists.

## Historical source review

`historical-review.spec.ts` uses controlled browser fixtures for filter preservation, stale-review handling and narrow-screen draft labels. Actual database rollback/concurrency and a separate real UI persistence path are tested explicitly:

```sh
RUN_HISTORICAL_REVIEW_DB_TESTS=1 \
DATABASE_URL=postgresql://arthur@127.0.0.1:55429/comp523_fullcore_roles_20261129_demo \
npm test -- src/services/historical-review.database.test.ts

COMP523_E2E_BASE_URL=http://127.0.0.1:3024 RUN_HISTORICAL_REVIEW_E2E=1 \
COMP523_HISTORICAL_REVIEW_DATABASE_URL=postgresql://arthur@127.0.0.1:55429/comp523_fullcore_roles_20261129_demo \
npx playwright test e2e/historical-review-persistence.spec.ts --project=chromium --reporter=json
```

The persistence case creates a UUID-owned fictional record, binds the database to the mock HTTP server, confirms/rejects/returns it to pending through the real UI, reads audits and immutable source fields back, and checks that rejected sources leave Agent history. Cleanup asserts no owned record/audit remains. It never confirms the 336 imported source records.

## SAML preparation

The actual signature/ACS/session tests generate ephemeral fictional certificates and use the real pinned SAML library; they do not contact UNC. The shared cache also has a separate guarded local PostgreSQL check:

```sh
RUN_UNC_SAML_DATABASE_CHECK=1 \
COMP523_SAML_TEST_DATABASE_URL=postgresql://arthur@127.0.0.1:55429/comp523_fullcore_roles_20261129_demo \
DATABASE_URL=postgresql://arthur@127.0.0.1:55429/comp523_fullcore_roles_20261129_demo \
npx tsx scripts/verify-unc-saml-store.ts
```

Run it with explicit connection time-zone settings when checking UTC conversion behavior. It verifies atomic request consumption, assertion replay insertion, expiry and exact owned-state cleanup. Real ONYEN acceptance additionally requires the institutional setup documented in `docs/ONYEN_SSO_ONBOARDING.md`.
