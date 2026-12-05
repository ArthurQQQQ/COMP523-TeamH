# Agent workbench verification — 2026-11-09

Historical record. For the current scheduling Agent changes, see
[November 24 verification](VERIFICATION-2026-11-24.md) and
[implementation/handoff](AGENT_COMPLETION_2026-11-24.md). Counts and schema statements below describe
the November 9 revision only.

This is the independent `feature/agent-workbench` branch based on team main `f7b04ef`. Arthur approved
the concrete design and local dependency installation, testing and preview on 2026-11-09. No shared
branch, production database, real calendar or UNC authentication session was changed.

The later interface correction installed and applied Anthropic Frontend Design and Vercel interface/
React guidance. The current UI and its review workflow are described in [INTERFACE_REDESIGN.md](INTERFACE_REDESIGN.md).

## Actual environment and results

Local macOS arm64, Node 24.16.0, npm 11.13.0, PostgreSQL 16.15. The existing CI remains Node 22;
this session did not execute that remote CI. Final framework/validation versions are Next 16.4.5,
matching eslint-config-next and Zod 4.6.6. No database schema migration was added.

| Check | Actual outcome |
| --- | --- |
| Original team baseline | Type generation, TypeScript, lint and 48 tests passed before integration |
| Final type generation | Exit 0 |
| Final TypeScript | Exit 0 |
| Final ESLint | Exit 0 |
| Final Vitest | 21 test files, **222 tests passed**, exit 0 |
| Final production build | Exit 0 |
| Final Chromium suite | **17 tests passed**, exit 0, serial execution |
| Desktop/mobile inspection | Actual approximately446px in-app browser, plus1600px wide breakpoint; screenshots and bounds inspected; viewport restored |
| Diff whitespace checks | Exit 0 |

The final browser run includes the existing room search and duplicate-booking tests, plus source
status, complete assigned/unassigned previews, actual database preservation for read-only previews,
downloaded review data, explicit draft recovery/clear, invalidation of existing and late results,
ITS file-mode UI compatibility, actual no-model tool execution, exact Agent snapshot downloads,
rejection of forged apply/actor fields, recoverable errors and mobile layout.

The redesign additionally verifies preserved drafts/back navigation, skip navigation without task
changes, modified browser link gestures, reversible clear/example replacement, search-focus recovery,
qualified availability wording, named booking dialogs, no-question CSV tools mode and on-demand week
calendar/course detail rendering. No screenshots or test assertions are used as evidence of live
university availability.

An isolated new demo database was created on loopback, migrated and seeded with the repository's
fictional fixtures. Booking tests wrote only to this disposable database. The demo launcher binds
loopback, enforces a demo database name, disables real integrations/model requests and supplies an
ephemeral development identity. The browser suite verifies demo mode before any test executes.

## Independent review and fixes

A separate reviewer identified six material issues. All were repaired and the final checks above
were rerun: evidence-derived visible Agent answers; server-held CSV/empty tool arguments; bounded
provider summaries; loopback-only demo; downloads from the exact Agent preview; bounded streaming
JSON input on both planning APIs. Regressions exercise hallucinated provider text, a 100-course
attachment, 1,300 coverage rows, unauthorized arguments, oversized chunked input and public binds.

Further corrections retain preferred building in CSV, serialize the shared-database tests, positively
verify demo servers, use “AI configured” rather than asserting connectivity, and update historical
increment documentation. The original 15-file worktree remains intact and uncommitted as before.

## Necessary dependency changes and remaining advisories

The initial install reported 20 affected packages, including critical Next advisories and a Zod
collection-validation issue. Necessary updates moved Next/eslint-config-next to 16.4.5 and Zod to
4.6.6, with compatible qs/source-map-js lockfile updates. This is an evidence-based exception to the
plan's preference against unrelated dependency changes; all application checks were rerun afterward.

The final full npm audit still reports **15 affected packages: 9 moderate, 4 high and 2 critical**.
The remaining critical chain is in the Vitest/Vite development tooling; Prisma/config dependencies
also retain high-severity advisories. The registry recommends major Vitest/Prisma migrations for
those chains. They were not silently forced into this UI/Agent change. This branch is a local
development/demo deliverable, not a production security certification; resolve those migrations and
repeat validation before production handoff.

## Not exercised / external dependencies

- **Real OpenRouter usage:** no actual provider call or charge. Transport/tool behavior uses fake
  responses, including timeout, HTTP failure, malformed output and loop limits. Enable only with an
  approved model/key/usage allowance. Merely configured does not mean connected successfully.
- **Live 25Live:** remains unimplemented; no fresh API access or room-scope authorization was obtained.
- **Actual source coverage:** all current room/date coverage remains `unknown`. A provisional
  assignment does not confirm availability, permissions, equipment suitability or teaching-day rules.
- **Real Google/Sheets/UNC services, customer acceptance and deployment:** not exercised.
- **Firefox/WebKit, production load and Node 22 execution:** not run in this session.

Logs, audit JSON and screenshots are on this machine under
`~/Desktop/Codex-Traces/COMP523/2026-11-09-agent-workbench/`. Development/review records are retained
in the ignored `.superpowers/sdd/2026-11-09-agent-workbench/` directory; unique evidence is preserved.
