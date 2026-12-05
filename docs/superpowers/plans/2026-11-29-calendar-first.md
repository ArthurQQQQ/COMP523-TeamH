# Calendar-first workspace implementation

> **For agentic workers:** Use executing-plans for this small task. The user explicitly requested Calendar first/default and Assistant second; retain the approved existing workspace and backend.

**Goal:** Make room availability and schedule the landing experience while keeping Assistant one click away.

**Design:** Keep the existing four surfaces and hash navigation. Empty hash and server snapshot resolve to Calendar. Navigation order becomes Calendar, Assistant, Plan, More. The ScheduleSync brand goes to `#schedule`. Explicit Assistant, Plan and Courses deep links remain unchanged; browser history and stored draft state remain intact. No data, permissions, source coverage or integrations change.

**Implementation:**
- [x] Change empty-hash unit expectation to Calendar and observe a real failing test.
- [x] Update default view, server snapshot, navigation ordering and brand destination.
- [x] Preserve old deep-link and modified-click assertions;14/14 targeted tests pass using the existing locked Vitest4.1.12 package.
- [x] Adapt former Assistant-home browser scenarios to navigate explicitly, assert Calendar first/current and brand return.
- [x] Add a JavaScript-disabled browser check proving the server-rendered landing view is Calendar.
- [ ] Root runs Playwright against the isolated model-off launcher, then restores actual free Agent demo.

**Review focus:** Empty-hash SSR/client agreement; mobile/tablet navigation; explicit `#assistant` links; browser back/forward; Agent draft/source controls after navigation.

**Receipts:** Private `calendar-first-red.log` shows one failed/13 passed (`assistant` instead of `calendar`); `calendar-first-green.log` shows14 passed/0 failed. No browser success is claimed before root execution. An initial wrong-working-directory command did not count as verification; its temporary root-level test cache was removed and the locked package was used for the recorded green run. No dependencies or lockfiles changed.
