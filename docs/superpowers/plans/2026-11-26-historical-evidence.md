# Historical Evidence Implementation Plan

> Use scoped subagents plus root integration and a fresh final review. User explicitly authorized implementation and local tests/demo.

**Goal:** Import 336 pending source records and make history lookup/room drafts work without fabricating facts.
**Architecture:** Separate historical evidence storage; shared identity helpers; explicit advisory-history policy; server-backed Agent tools and English UI.
**Tech Stack:** Existing Next16/React19/Prisma6/Postgres/Vitest/Playwright; no dependency upgrades.
**Spec:** ../specs/2026-11-26-historical-evidence-design.md

## Global constraints

336 initial pending records; immutable provenance; 52 planning drafts never ranked; no inferred preference misses/hire dates/scores; literal Class Numbers term-scoped; public history never current occupancy; unknown availability remains unknown; no production/external writes. Preserve existing dirty branch; no broad commits or resets. Existing independent Agent copy is isolation, not main.

## Review focus

- Reimport preserves confirmed/rejected decisions and immutable source facts.
- Combined codes, exact special topics, reused class IDs and contradictory aliases do not merge unrelated teaching.
- Unreviewed draft rows do not acquire room priority or preference debts.
- A model-selected historical record cannot release occupancy or silently supply current enrollment/time.
- Query output and pending-history reasons match actual server records and stay visible on mobile.

### Task 1: Evidence persistence/import/query
- [x] RED meaningful importer/identity/query/auth tests.
- [x] Implement additive schema/migration, packaged bundle, pure helpers and idempotent service, GET historical endpoint, import CLI.
- [x] GREEN focused tests and real isolated persistence check.

### Task 2: Identity dedup and advisory planning
- [x] RED special-topic dedup and explicit advisory-policy tests.
- [x] Fix planner history identity using course/topic, add new policy, derive historical rooms server-side, preserve existing policies.
- [x] GREEN focused planning/identity tests.

### Task 3: Agent and history UI
- [x] RED history tool/structured answer/UI behaviors.
- [x] Add searchable evidence cards and explicit historical-record draft form; wire read-only Agent query/preview tools with bounded schemas.
- [x] GREEN focused Agent/UI tests.

### Task 4: Root integration
- [x] Implement/verify historical preview service and endpoint, schema contracts, policy choices, migration/client generation and import actual 336 locally.
- [x] Verify no current meetings/occupancy changes, repeat import behavior, source/status counts and concrete Montek COMP541 example.

### Task 5: Verification/review/demo
- [x] Sync exact source mirrors and run full unit/DB/browser/lint/types/build.
- [x] Fresh final review of actual changes; fix material findings with regression tests.
- [ ] Chrome demo: 336 pending; source; Montek COMP541 history; read-only room preview and reasons; special-topic query; truthful model status.

## Execution ruling

The user approved the previous proposal and asked to implement it. Retain the existing isolated dirty feature branch and capture a before-source archive. Scope ownership permits independent agents in parallel as required by the session; root integrates contracts. Do not commit unrelated pre-existing work or ask repeat approval. Keep a progress ledger under the local trace directory.
