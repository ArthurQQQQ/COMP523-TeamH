# Agent Workbench Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans task by task. Track actual verification; do not claim unrun checks pass.

**Goal:** Deliver the approved calendar workspace, semester planning and bounded read-only Agent in an independent clone.

**Architecture:** Preserve existing Next/Prisma services and selectively integrate the 15-file planning increment. Add a server-side OpenRouter adapter and read-only tool runner, plus a responsive workbench and export helpers. Unknown data coverage is explicit and never becomes confirmed room availability.

**Tech Stack:** Existing Next/React/TypeScript/Prisma/Postgres/Vitest/Playwright; no dependency upgrades.

**Spec:** `../specs/2026-11-09-agent-workbench-design.md`

## Global Constraints

- Independent branch `feature/agent-workbench`, base `f7b04ef`; original worktrees preserved.
- Local installation, tests and preview approved by Arthur. No new paid runner, model usage, production writes or publication.
- Server-side session authorization, OpenRouter only, bounded rounds/timeouts, no model-controlled URLs or write tools.
- Strict CSV/API validation; fixed course inputs; all results DRAFT and provisional; correct file/mock/off/live labels.
- Preserve existing features, lockfile and migrations. No production database or real university data for validation.

## Review Focus

- A file-mode result must survive UI validation and retain its snapshot label (Task 1).
- A future semester with no evidence must remain unknown even with zero conflicts (Task 1).
- A model inventing a tool or attempting actor/apply must not execute it (Task 2).
- Editing or replacing CSV during a pending request must not show stale results as current (Task 3).
- Spreadsheet-like course titles must not execute formulas after CSV export (Task 3).

### Task 1: Integrate and verify semester planning

**Files:** selectively port the existing 15-file increment from `07 Implementation`; adapt `web/src/services/semester-planning.ts`, tests and `web/src/components/SemesterPlanner.tsx`; add `web/src/lib/planning-provenance.ts/.test.ts`.

**Interfaces:** retain `planSemester(input): SemesterPlan`, `parseSemesterCsv(csv): SemesterRequest[]`, `previewSemesterPlan(requests): Promise<SemesterPreview>`. Add `coverage` to SemesterPreview: per requested room/date range, status unknown plus factual explanation when no coverage proof exists. 25Live mode has four values, Google three.

- [ ] Install with lockfile, run baseline typegen/tsc/lint/Vitest and record actual results.
- [ ] Port the existing increment selectively, keeping upstream changes.
- [ ] Write and run failing regression tests for file-mode provenance and unknown future-semester coverage.
- [ ] Implement conservative coverage metadata and corrected 25Live mode handling.
- [ ] Run planning tests, then full suite; inspect the merged diff.

### Task 2: Read-only Agent runner and API

**Files:** create `web/src/lib/planning-agent-types.ts`, `web/src/integrations/openrouter/index.ts/.test.ts`, `web/src/services/planning-agent.ts/.test.ts`, `web/src/app/api/planning/assistant/route.ts/.test.ts`; update `.env.example` and documentation.

**Interfaces:** `runPlanningAssistant(input, deps): Promise<PlanningAssistantResult>`; input `{message:string,csv?:string}`; output `{status:'DRAFT', mode:'tools'|'model', explanation:string, warnings:string[], preview:SemesterPreview|null, activity:{tool:string,status:'complete'|'failed'}[]}`. Shared types use type-only imports. Dependencies bind authorization, preview and room inventory on server. UI never receives secrets.

- [ ] Write tests for no-provider tools mode, inventory→preview tool loop, unknown tool, extra actor/apply fields, malformed JSON, provider failure, timeout/round cap and session rejection. Run to confirm meaningful failures.
- [ ] Implement OpenRouter fetch adapter against official docs, requiring explicit enabled/key/model settings. Use at most 4 model rounds and 6 total tool calls, maximum 1200 completion tokens per request and 15-second provider timeout; no automatic provider fallback or retries.
- [ ] Implement whitelisted `list_rooms` and `preview_semester_plan` tools with strict arguments. Recheck server authorization for each tool. Return only server-derived plan cards; model text remains commentary.
- [ ] Add strict admin API validation and sanitized errors; GET status reports configuration without secrets.
- [ ] Run targeted and full tests. No real provider requests in tests.

### Task 3: Workbench, Agent panel and review exports

**Files:** modify `web/src/app/page.tsx`, `globals.css`, `SemesterPlanner.tsx`; add `AgentAssistant.tsx`, shared code-native icons if useful; add `web/src/lib/planning-export.ts/.test.ts` and browser tests.

**Interfaces:** AgentAssistant `{canEdit:boolean}` calls Task 2 API. SemesterPlanner remains standalone, using Task 1 preview. `exportSemesterCsv(preview):string` and `exportSemesterJson(preview):string` retain all requests and provenance.

- [ ] Write/run export tests for assigned/unassigned preservation, quoting, source warnings and formula safety; implement helpers.
- [ ] Implement UNC-blue responsive workbench, truthful summary cards, source status, existing schedule controls, right Agent panel and expandable semester planning/course list.
- [ ] Add preview/Agent loading, unknown, no-model and error states. Validate responses at runtime. Invalidate changed input and suppress stale responses. Keep explicit draft restore/clear.
- [ ] Add browser flows for planning preview, exports, draft recovery, Agent tools mode, permission rejection and mobile layout; preserve existing search/booking accessible controls.

### Task 4: Verification, review and delivery

**Files:** update README and add `docs/agent-workbench.md` with run/configuration/limitations; actual logs go under Arthur's internal Desktop Codex-Traces directory.

- [ ] Run typegen, TypeScript, lint, all Vitest and production build against final tree.
- [ ] Prepare a new disposable Postgres database if available/possible under local approval. Do not connect existing databases. Run existing and added Chromium flows, inspect desktop/mobile screenshots.
- [ ] Obtain an independent branch review, resolve material findings and rerun relevant checks.
- [ ] Record actual results and outstanding external dependencies. Commit locally only after validation; leave team repository unpublished.

## Execution record

- 2026-11-09: Arthur approved design and local tests/preview. Implementation proceeds in this chat with isolated modules delegated where useful; no additional process approval is needed.
