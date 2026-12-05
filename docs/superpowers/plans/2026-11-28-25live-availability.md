# 25Live Availability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the existing Agent answer Chinese room/date/time questions from traceable real 25Live observations and prepare the separate school API authorization request.

**Architecture:** A bounded private snapshot reader and pure overlap evaluator supply read-only evidence. The existing authenticated Agent route invokes it; server formatting and an English UI card retain uncertainty and provenance. Live API access remains explicitly unavailable until an approved contract and credentials exist.

**Tech Stack:** Existing Next.js 16.4.5, React 19.2.8, Zod 4, Node 22, Vitest 4 and Playwright; no dependency upgrades or schema migration.

**Spec:** `docs/superpowers/specs/2026-11-28-25live-availability-design.md`

## Global Constraints

- Preserve the existing source workspaces and PR1; implement on isolated `codex/live25live-20261128`.
- User's existing local installation/test/preview authorization persists for this project. Model calls remain free-only, approved budget $0.
- No browser-session/ONYEN/Duo copying, service-account creation, school booking, production sync, form submission or sent mail.
- Actual school data stays outside public Git. Source method/time/scope and unknown coverage are required; no guessed live decoder.
- Exact exported contracts/fields are defined in the spec. Privacy projection precedes HTTP and model summaries.

## Review Focus

1. Event-only or private-filtered source omission must never produce a current-free claim.
2. Setup/takedown, exact dates and half-open adjacency must not become inferred recurrence or wrong occupancy.
3. Personal SSO and CSV-generated IDs must never become purported API authorization or official room IDs.
4. User corrections/relative dates must remain grounded; missing fields must not detour into academic-term guesses.
5. A correct backend result must reach the UI and remain readable without leaking private details to the model.

## Task 1 — Evidence service

**Files:** create `web/src/lib/room-availability.ts`, `.test.ts`, `web/src/services/room-availability.ts`, `.test.ts`.

**Interfaces:** consume the specified v1 snapshot; export query/evidence schemas/types, pure evaluator, compact model projection and `queryRoomAvailability(query)`.

- [ ] Write meaningful failing tests for exact dated overlaps, adjacency, holds, missing/outside/stale sources, private/unknown redaction, capacity disagreement, malformed/oversized files and explicit live-unavailable behavior.
- [ ] Observe RED; implement the smallest schema/evaluator/private-file reader. Retain zero DB writes and zero network calls.
- [ ] Observe GREEN and publish the exported contracts for the Agent/UI tasks.

## Task 2 — Conversational Agent and route

**Files:** modify `web/src/services/planning-agent.ts`, `conversational-planning-agent.ts` and tests; `web/src/lib/planning-agent-types.ts`, `planning-response.ts` and tests; `web/src/app/api/planning/assistant/route.ts` and tests. Create a focused helper if grounding/formatting would overgrow the runner.

**Interfaces:** inject `queryRoomAvailability`, register `query_room_availability`, return `availability?: RoomAvailabilityEvidence`, add `room_schedule` clarification. Consume Task 1 exports.

- [ ] Write failing model-tool tests for Chinese direct query without term/CSV, follow-up correction, missing fields, invalid/malicious arguments, privacy-minimal model messages and invented final prose.
- [ ] Implement strict parsing, deterministic grounding/explanations and fresh authorization; update response validation and route injection/no-store tests.
- [ ] Run focused GREEN, then the complete ordinary suite after all worker changes land.

## Task 3 — Real data, UI and authorization draft

**Files:** create `web/src/components/RoomAvailabilityEvidence.tsx`; modify `AgentAssistant.tsx`; create an availability browser scenario and relevant docs/env setup. Keep actual captured source files in the private November 28 trace.

**Interfaces:** consume the shared evidence contract and render it in `AssistantAnswer`, headline and tool activity. Root converts only observed portal rows and private intervals into snapshot v1; file is configured once on the server.

- [ ] Capture actual list and weekly observations with URL, date/hour range, selected filters and timestamps; keep all omitted/private limitations explicit.
- [ ] Add failing behavioral browser coverage for the result card, source timestamp/status, room/date clarification and mobile layout; implement the minimal English card and entry point.
- [ ] Confirm official UNC request process/form read-only and prepare an unsent English Outlook draft in the existing ITS thread.
- [ ] Run ordinary tests, lint/types/build, focused browser checks, and actual free-model Chinese busy/unknown/private/hold prompts using the real snapshot.
- [ ] Obtain independent review; fix material findings, commit the feature, push a reviewable draft PR and observe CI. Preserve PR1 and immutable v2 release.

## Completion evidence

Record exact commands, counts, actual model outcomes, source capture scope and unresolved institutional requirements. An application email draft is complete when visibly saved; school authorization and live API integration remain open until the institution supplies them.
