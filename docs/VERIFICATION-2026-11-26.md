# University access and historical evidence verification — 2026-11-26

This report covers the copied Agent workspace, not deployment to the team's original repository or an institutional host.

## Verified behavior

- The schedule requires approved verified identity. Fresh database roles gate scheduling and administration; revocation is checked on subsequent requests. Microsoft identity uses an approved single tenant and administrator-bound object/tenant identifiers; email text alone is insufficient. Google requires verified email and an exact approved grant.
- Administrators maintain UNC departments, email permissions, linked instructor profiles and access history. Faculty can change only their linked preferences and submit their own unconfirmed room observations.
- Schedulers confirm sourced UNC start dates and prior teaching records. Course history matches earlier terms and exact special topics for COMP 79 / 590 / 790; term-scoped Class Numbers never establish identity across terms. Missing evidence is not a new-instructor classification.
- The optional teaching-continuity policy maximizes assigned count before favoring verified same-instructor/same-course prior rooms, then existing fairness/preferences/continuity/capacity objectives. It does not allocate teaching loads or infer blanket seniority rights.
- The read-only Agent tool `lookup_teaching_history` constructs English/Chinese answers and evidence from server records. Mock-model tests reject fabricated model narratives, malformed arguments, unsupported topics and revoked authority. Model context is bounded and omits account emails.
- Room evaluations retain date, source, confirmation actor and append-only corrections. Current confirmed observations determine displayed means. Unknown dimensions remain unrecorded. Full CSV/JSON exports preserve provenance and old versions, with formula-safe CSV cells and explicit export limits. Ratings are not currently part of the optimization objective.
- Teaching history exports retain all recorded assignments and confirmation provenance. The editable/history page itself shows only the latest 200 assignments.

## Executed checks

| Check | Result |
|---|---|
| Vitest full ordinary suite | 578 passed; 2 database-gated tests skipped here |
| Explicit isolated database tests | 2 passed, using `comp523_agent_demo`; own test rows cleaned |
| ESLint | Passed |
| `next typegen` and `tsc --noEmit` | Passed |
| `next build --webpack` | Passed |
| Chromium + Firefox browser suite | 68 passed, 34 per browser |
| New-account/history browser cases | Grant creation/update/deactivation/audit, spoof rejection, room corrections/export, exact-topic lookup |
| New database installation | All 8 migrations applied successfully to a new disposable database |
| Existing isolated databases | Additive migration applied; migration status up to date |
| Production anonymous smoke | Normal null anonymous session, university sign-in page, 7 private GET endpoints rejected with 403/no-store |
| Visual review | Desktop 1440×1000 and mobile 390×844, light/dark; no horizontal overflow or clipped form fields; mobile targets at least 44px |

The visual check sampled rendered text with minimum measured contrast 4.79:1 in light appearance and 5.58:1 in dark appearance. Screenshots and measurements are local at `/Users/arthur/Desktop/Codex-Traces/COMP523/2026-11-26-accounts/`, outside the public repository.

Two regressions were first reproduced and fixed: New York evening/DST confirmations were incorrectly excluded by a UTC day cutoff; separate special topics without Class Numbers could collide under a generic course label. Tests preserve literal SQL DATE fields, chronological correction ordering, and separate normalized course/topic identities.

The cross-browser fairness test also reused Class Numbers and an exact meeting date belonging to pre-existing demo seminars. Server identity/instructor conflict checks correctly rejected the input. The fixture now uses hypothetical requests without borrowed Class Numbers and a separate date, while all production identity checks remain intact. Firefox's matching Playwright binary was installed before rerunning the full passing suite.

## Reproduction environment

Node 24.16, npm 11, Next 16.4.5, Prisma 6.19.3, PostgreSQL 16. Tests use the exact committed lockfile. The Desktop workspace's existing hydrated `node_modules` stalled filesystem operations, so dependencies were installed into `/Users/arthur/.cache/comp523-runtime-20261126` and source was synchronized to `/Users/arthur/.cache/comp523-verification-20261126/web`. No lockfile changes or production database reset were required. Build and browser preview use Webpack in this disposable mirror.

The preview uses the existing loopback-only `dev:demo` launcher, fictional fixtures and mock source services. A separate production build smoke used the explicit loopback `AUTH_URL` and a non-secret test-only auth value, without developer administrator bypass. The production smoke server was stopped afterwards; the local demo preview is restored at port 3016.

## Operational limits

Real UNC SSO/provider registration and directory bindings have not been verified with institutional accounts. UNC start dates are sourced administrator records, not an automatic employee-directory lookup. No real faculty grants were created. Department-confirmed history, room observations, policy acceptance and production hosting remain operational handoff requirements.

No paid model calls were made for this change; the new Agent tool was tested through controlled model responses. The previous temporary model credential has expired, so the current local demo truthfully shows tools mode. Live 25Live querying remains unimplemented and export snapshots do not establish current availability. No external email, public progress-site update, shared push or production calendar/Sheets write was performed.
