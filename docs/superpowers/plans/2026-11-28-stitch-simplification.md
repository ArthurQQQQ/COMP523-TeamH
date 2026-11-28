# Stitch Simplification Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline for this cohesive presentation change; obtain one fresh final review.

**Goal:** Surface ScheduleSync’s core work through a minimal Stitch-designed interface.

**Architecture:** Adapt the actual Stitch layout to the existing React components and server-backed interactions. Preserve all data and authorization boundaries.

**Tech Stack:** Existing Next.js 16, React 19, CSS tokens, Vitest and Playwright; no new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-28-stitch-simplification-design.md`

## Global Constraints

- Work on isolated `codex/stitch-simplify-20261128`, based on14930ad. Preserve previous branches, original workspaces and source data.
- Existing local-test authorization persists. Browser fixtures use a disposable demo database with the model disabled. No paid provider calls or school writes.
- English UI, Chinese input, existing SF/system tokens and light/dark accessibility remain.
- No new backend, credentials, migrations, dependencies, real-source upload to Stitch or generated booking actions.
- Keep snapshot/unknown/pending labels and draft/not-booked qualifications truthful.

## Review Focus

1. More must expose all existing data tools and remain keyboard/touch accessible.
2. New default must preserve explicit calendar and legacy deep links, draft state and browser navigation.
3. One Details disclosure must preserve full explanations, exports, provenance and review warnings.
4. Three starters must retain manual availability without a model and course queries with a model.
5. Mobile result/composer and light/dark text must remain usable without horizontal overflow.

## Task 1 — Minimal navigation and assistant surface

Files: `WorkspaceShell.tsx`, `workbench-view.ts` and test, `AgentAssistant.tsx`, `globals.css`, focused browser tests.

- [ ] Add meaningful failing tests for Assistant default, three starters, More/data navigation, preserved deep links and mobile layout.
- [ ] Adapt Stitch’s slim header and one-title/composer layout; move secondary data entry to More.
- [ ] Verify RED→GREEN; update existing browser navigation references to the deliberate new labels/default only.

## Task 2 — Compact evidence and delivery

Files: `RoomAvailabilityEvidence.tsx`, presentation in `AgentAssistant.tsx`, relevant existing browser scenarios and verification docs.

- [ ] Add failing coverage for visible qualification and facts with one top-level Details; verify full provenance/warnings/activity and draft export remain reachable.
- [ ] Consolidate supporting information without changing the model/source/planning logic.
- [ ] Run scoped browser regressions, ordinary tests, lint/types/build and one fresh review. Fix material findings, preserve Stitch output, show final desktop/mobile and deliver a draft review branch.
