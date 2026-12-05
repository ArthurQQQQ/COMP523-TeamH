# Meeting requirements: preferences, source priority, and staff alerts

Source: the client-supplied meeting transcript (kept outside Git). Reviewed against clean base `50b7d85`, then the changes listed below. This document distinguishes a working local workflow from a policy or school integration that still needs confirmation.

| Meeting requirement | Existing behavior at base | Missing behavior | Changed here | Remaining boundary |
| --- | --- | --- | --- | --- |
| Administrator can obtain every instructor's preferences as a report | Staff could edit profiles; only teaching **history** had CSV/JSON download | Complete preference report | `/api/planning/preferences-export?format=csv|json`; download links in `SchedulingRecords.tsx`; all stored profiles, room IDs/names, unresolved IDs, building, features, notes, advisory time windows | Stored workspace profiles are not a complete UNC faculty directory. Export is staff-only, with fresh authorization and no partial result beyond the safety limit. |
| Faculty can record preferred rooms and preferred times | Linked Faculty could save their own rooms, building, required equipment, and notes | Structured time windows | `InstructorProfile.preferredTimeWindows`; shared validated weekday/start/end windows; editors in `FacultyAccountPanel.tsx` and `SchedulingRecords.tsx`; owner-bound save and audit | America/New_York local time. Preferences do not create reservations, alter fixed course times, or establish tenure. |
| Scheduler can see a mismatch between the fixed class time and teacher's preferred time | Recorded course days/times remain authoritative in room planning | Time preference warning | `semester-planning.ts` checks the actual occurrence weekdays and emits an advisory warning when the fixed meeting does not fit any preferred window | No automatic rescheduling or time-preference priority was added. |
| Administrator is notified about conflicts and can inspect both sources | Calendar `ProblemsPanel.tsx` resolves room overlaps; Agent conflict evidence distinguishes overlaps, possible duplicates, and source disagreements | A dedicated staff alert surface with refresh | `StaffConflictAlerts.tsx` under Administration, above instructor records; staff `/api/planning/conflict-alerts`; foreground minute refresh and manual refresh; source evidence and link to Calendar | In-app only. No email, push subscription, or external calendar write was enabled. Evidence is from loaded records, not proof of current live availability. |
| School CSV is the first authority | Department-table CSV importer retains filename/hash/row provenance; fixed occupancy blocks proposed room use; local edits survive repeat imports | An approved rule for school-vs-local disagreement and displaced bookings | No precedence override added here | Existing import can reveal conflicts for review. It does not silently overwrite LOCAL edits or cancel lower-priority events. Client must confirm what “first priority” means operationally. |
| Preserve rooms used by the same teacher/course; fit enrollment; balance competing preferences | Four explicit allocation policies, hard room/teacher conflict checks, confirmed course continuity, fairness, and seat slack scoring | A confirmed seniority/politics policy | No seniority priority added | First login, email, title, missing history, or unconfirmed affiliation do not establish seniority. Large-room waste is a final optimization criterion, not a hard prohibition on every oversized assignment. |
| Agent offers to reserve after checking availability | Agent returns evidence/drafts; explicit booking UI performs authorized local writes | A reviewed conversational write/confirmation workflow | No Agent write tool added here | Do not demo a read-only Agent draft as an automatic reservation. Google Calendar writes remain separately configured and authorized; no 25Live reservation write is claimed. |

## Algorithm facts suitable for the client presentation

`web/src/lib/semester-planner.ts` builds feasible room candidates using capacity, classroom category, required equipment, exact occurrence-date overlap, existing room occupancy, and linked-teacher overlap. Meeting intervals are half-open, so an event ending at 10:00 does not conflict with one starting at 10:00.

Requests with the fewest candidate rooms are searched first. A greedy initial draft seeds bounded backtracking. The default search budget is 20,000 states, configurable up to 100,000. A completed traversal establishes the optimum for the supplied data/policy; a stopped search explicitly reports that optimality is unproven.

The objective is lexicographic, not a hidden aggregate score:

| Policy | Priority order after hard feasibility |
| --- | --- |
| Balanced | Maximize assigned → minimize worst instructor's recorded/current misses → total current preference misses → room continuity changes → unused seats |
| Preserve continuity | Maximize assigned → continuity changes → worst instructor misses → preference misses → unused seats |
| Verified teaching continuity | Maximize assigned → confirmed same-instructor/course room misses → fairness → preference misses → continuity changes → unused seats |
| Pending published evidence | Maximize assigned → confirmed continuity → fairness → preference misses → pending published-room misses → continuity changes → unused seats |

Historical Class Numbers are term-scoped; special topics require course/topic identity. Pending published history is opt-in advisory evidence. Rejected rows and planning drafts never receive historical room priority. Newly recorded meeting-time windows only add warnings and are not part of this room objective.

## Reproducible acceptance

Unit checks cover invalid/forged windows, account ownership, server audit actor, unchanged fixed course times, complete export/unknown room IDs, CSV quoting and formula neutralization, staff authorization, fresh conflict evidence, and rejection of client-selected export/alert controls.

`web/e2e/staff-preferences.spec.ts` is opt-in with `RUN_STAFF_PREFERENCES_E2E=1` and `COMP523_E2E_DATABASE_URL`. It requires a role-enabled, model-disabled loopback mock server and a port 55429 `comp523_fullcore_*_demo` database. It uses a UUID-owned fictional room/export profile, temporarily changes and restores only the fictional linked Faculty profile, verifies UI save/reload and actual CSV download, checks Faculty HTTP 403, and refreshes a fictional conflict before/after cancellation. Cleanup is limited to its UUID fixtures and captured own audit IDs. Do not run this fixture against an official school service.

The schema migration is `20261203090000_preferred_time_windows`. Applying it to each disposable test database and running real browser acceptance remain the integration owner's responsibility. No production settings, school authorization, email sending, or Git publication were changed here.
