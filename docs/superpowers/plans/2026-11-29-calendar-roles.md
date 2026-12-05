# Calendar and role separation implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development. Steps use checkbox syntax for tracking.

**Goal:** Calendar-first navigation and independent front/admin experiences, with an honest ONYEN integration path.
**Architecture:** Extend existing role checks and reservation ownership; production identity stays Auth.js/grant-backed; demo sessions are a separate guarded local feature.
**Tech Stack:** Existing Next.js, React, Prisma/PostgreSQL, Auth.js, Vitest and Playwright; no new dependencies.
**Spec:** ../specs/2026-11-29-calendar-roles-design.md

## Constraints and review focus
- No production writes, real calendar mutations, password collection or paid model calls.
- Browser-selected identity/role must not become authority outside explicitly guarded fictional demo mode.
- Expired/tampered cookies and production mode must deny demo identity.
- Faculty must not edit others' bookings, courses or preferences, nor receive private staff tools.
- Mixed own/foreign cancellation must make no changes; existing staff integrations must retain behavior.

## Task 1: Calendar default
- [x] Unit RED for empty hash; client/server defaults and brand/nav order updated; GREEN.
- [x] Browser root, SSR, navigation/deep-link/mobile checks.

## Task 2: Local independent accounts
- [x] RED/GREEN tests for guard, signed expiry/tampering and session route origin/schema.
- [x] Implement demo-accounts helper, session API, picker/menu and demo route; extend requireWorkspaceAccess before legacy dev admin.
- [x] Enable only by explicit launcher flag, preserve fixed-admin test mode.

## Task 3: Front/staff authorization
- [x] RED/GREEN Faculty ownership and mixed-batch booking checks in service and booking API helper.
- [x] RED/GREEN server-inferred Agent capabilities, filtered advertised tools and execute rejection.
- [x] Server-render role navigation/components; item-level own-booking controls.

## Task 4: Acceptance and demonstration
- [x] Isolated two-session Playwright for login roles, own create/edit/cancel, foreign denial, staff access and role UI.
- [x] Full relevant browser regression plus unit/lint/types/build; source frozen during browser run.
- [x] Record official SSO request/checklist and data→Agent→solver→calendar architecture.
- [x] Restore free-model demo, visibly demonstrate Calendar first and both identities, preserve screenshots/receipt.
