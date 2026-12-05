# Annual CSV Input Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Upload, review and persist each year's approved ITS CSV through the website.
**Architecture:** Strict CSV validation feeds the existing importer via an in-memory client; existing AccessAudit stores provenance atomically. A compact staff-only React panel submits preview then confirmed import.
**Tech Stack:** Existing Next 16, React, Prisma, PostgreSQL, Vitest, Playwright; no new dependency.
**Spec:** ../specs/2026-11-26-annual-csv-design.md

## Global Constraints

CSV-only; no source API or external writes; 10 MB CSV/50,000 rows; no prune or overwrite; calendar-year check; explicit digest-bound confirmation; approved staff only; preserve prior years and topic/term identity; 44px mobile controls.

## Review Focus

- Invalid quotes/headers and unsupported bytes must fail before database writes.
- Year or file changes invalidate an old preview/digest.
- Re-import retains stable identities and previous years/local edits.
- Invalid source times/setup/headcount cannot create hidden occupancy gaps.
- Concurrent permission revocation and audit failure must not grant write authority or report partial success.

### Task 1: Parser and API

Files: new lib/annual-csv.ts, services/annual-csv-import.ts, app/api/imports/annual-csv/route.ts; modify services/twentyfive-live-import.ts for a supplied client and transaction audit hook; add focused tests and fictional template.

- [x] Write and run failing validation/route/import preservation tests.
- [x] Implement preview `{year,filename,csv}` and import `{year,filename,csv,previewDigest}` with strict discriminant `action`.
- [x] GET recent imports (latest20), POST preview returns digest and bounded summary; POST import repeats validation and returns importer result plus metadata.
- [x] Run focused tests and existing import database regression; verify authorization, no API/Sheets calls and atomic audit.

### Task 2: Annual upload panel

Files: new components/AnnualCsvImportPanel.tsx, e2e/annual-csv.spec.ts; page.tsx mounts for ADMIN/SCHEDULER only.

- [x] Write failing browser flows for upload/preview/import/re-import, invalid year, changed file and mobile layout.
- [x] Implement year/file fields, preview counts/range/notes, confirmation button, result and latest20 provenance, download fictional template.
- [x] Verify English responsive UI and errors that preserve user input.

### Task 3: Integration and delivery

- [x] Review full diff against scope, source identities, preservation and limits.
- [x] Run full unit, lint, typecheck, build and guarded browser tests from the synchronized disposable mirror.
- [x] Document CSV format/annual workflow and true snapshot coverage; open updated local UI.
