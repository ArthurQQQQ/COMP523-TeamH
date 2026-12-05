# Live acceptance — November 29, 2026

The current app was opened in Arthur's ordinary Chrome window at `http://127.0.0.1:3024`. Faculty and Admin were explicitly fictional local accounts. Model execution used the approved free-only provider and zero budget; school calendar integrations stayed mock and Sheets stayed off. No institutional booking, email, or IAM request was submitted.

## Observed in ordinary Chrome

| Feature | Observed result |
| --- | --- |
| Calendar first | Root selected Calendar; room search, week schedule, course detail, enrollment, capacity and source information were displayed. |
| Own reservations | An overlapping slot was blocked. A uniquely marked fictional booking was created, displayed in the calendar, edited, and cancelled. |
| Real Chinese Agent | Course and conflict requests executed actual provider/tool calls. Conflict details identified both source records and the actual overlapping date. |
| Source-aware availability | SN011 lookup and a Chinese follow-up retained room/date context. The captured school snapshot had exceeded its freshness window, so the result correctly remained unverified. Configured/source capacities disagreed and were displayed as such. |
| Personal preferences | Faculty notes were saved, verified after reload, then restored to their original value. This does not diagnose the earlier isolated save-500 incident. |
| Published history | A teacher/course search returned published records with pending status, room and source provenance. The imported catalogue still contains 336 pending records, including 52 reference planning drafts. |
| Annual CSV | A fictional one-row file was selected through the native file picker and previewed with term/year, course, room and date coverage. This walkthrough did not commit an annual import; import persistence has separate prior automated evidence. |
| Allocation policies | All four policy options generated a draft from three fictional requests. Two requests were assigned; a 10,000-seat request stayed unassigned with a capacity explanation. This simple fixture did not establish a fairness tradeoff between instructors. |
| Export | Chrome downloaded CSV and JSON. Both retained all three requests, including the unassigned request and its reason. Planning did not create reservations. |

The Chrome extension's file chooser lacked file-URL permission, so the native operating-system picker was used without changing security settings. Its download-event wait also timed out despite completed downloads; native Chrome download history and the files themselves confirmed success. These tool limitations were not reported as application defects.

## Newly reproduced and repaired defect

Two authenticated clients simultaneously created the same previously empty room/time. Before the fix, both returned 200 and both reservations were ACTIVE. Only those uniquely marked test reservations were subsequently cancelled and their audit rows retained.

Local booking create/update and meeting assignment now lock, reread occupancy and save within one PostgreSQL READ COMMITTED transaction. Stable edited-record locks precede sorted old/target room locks. This also closes a review-discovered race between changing an unassigned meeting's time and assigning its room. Calendar/Sheets synchronization runs after the local transaction commits.

Actual HTTP acceptance passed **6/6, zero failed, skipped or flaky**: create/create, update/create, assignment/create, unassigned-time/assignment, adjacent slots, and different rooms. Conflicting decisions returned one 200 and one 409; valid distinct slots both succeeded. Each case read back the database-backed schedule, checked for owned conflicts and asserted complete UUID-fixture cleanup.

The final unit run passed **1071 tests**, with **6 explicitly database-gated tests skipped**. TypeScript, ESLint, the production build and diff checks passed. The final targeted write/room-record browser regression passed **24/24** across Chromium, Firefox and WebKit. Separate role/session workflows passed **9/9**, and mobile navigation passed **3/3** across the same engines. These executions had no automatic retries, skipped cases or flaky results.

The first targeted browser execution passed 23/24: after a successful course move, a schedule read returned 500. Its preserved response stack identifies Next's development `build-manifest.json` parser before the API handler. The cause of the incomplete generated file remains unknown. The complete subsequent 24-case run passed without changing application source; this result does not diagnose the older preference-save 500. The failed run and manifest stack remain in the private trace.

## Remaining boundaries

Official ONYEN application registration, continuing authorized 25Live access, official calendar write/readback, departmental policy approval and archive confirm/reject UI remain open. An expired observation cannot establish current availability. External imports, multi-step conflict replacement and remote calendar synchronization have separate consistency boundaries; the new local transaction protocol does not make them globally atomic.

Detailed raw reports, fixture audits, actual school captures, downloaded results and browser traces remain in the private local delivery directory rather than Git. Reproduction commands for the separate guarded suites are in [the E2E README](../web/e2e/README.md).
