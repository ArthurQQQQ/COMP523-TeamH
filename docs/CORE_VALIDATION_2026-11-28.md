# Core functionality verification — 2026-11-28

This register separates implemented behavior, executed browser scenarios, actual free-provider inference and institutional acceptance. It does not certify production deployment or approval of school scheduling policy.

## Executed evidence

| Execution | Observed result |
| --- | --- |
| Complete local Chromium/Firefox/WebKit suite, 2026-11-28 21:06:48 UTC | **213 passed,3 opt-in skips,0 failures,0 flaky**;71 ordinary scenarios per engine;357.0s |
| WebKit targeted failure regressions |3 passed,0 failures;historical lookup,room metadata,search dismissal |
| Actual free OpenRouter inference, separate configuration |1 scenario passed with4 Chinese turns: course,conflict,pending history,new-term room draft;no CSV or response interception |
| Ordinary unit suite |962 passed,6 separately database-gated skipped;61 files passed,4 skipped |
| ESLint and TypeScript |Exit0 |
| Production webpack build |Exit 0 on the final source |

The normal suite intentionally skips the provider scenario once per browser. That is distinct from the separately executed actual-provider scenario. GitHub Actions runs unit/lint/types/build and does not run these local browser cases. Earlier failed diagnostic attempts are retained privately; the complete final run above had no retries or flaky cases.

The ordinary suite uses a guarded loopback mock server and a dedicated PostgreSQL database with nine migrations, fictional scheduling seed records and the 336-source published-history bundle (all initially PENDING, including 52 reference-only planning drafts). New scenarios do not replace API responses: they exercise existing forms/routes, read persisted data and inspect downloaded files. Existing controlled-transport tests remain useful for races/privacy/rendering, but are not reported as actual provider/source execution. Real-school captures remain outside Git.

## Functional matrix

| Planned capability | Implemented behavior and tested acceptance | Qualification |
| --- | --- | --- |
| Course/room schedule | Day timeline, week calendar, room/course details, natural-language capacity search | Imported/demo occupancy does not establish current school availability |
| Booking lifecycle | Create, duplicate prevention, edit room/time/title/description, one-time and weekly series, UI cancellation and released occurrences | Mock Google Calendar/Sheets status checked; no official calendar write |
| Conflict handling | Exact overlapping dates/source facts; actual keep-one, replace-both and move-course UI resolution, persisted results/audit | Fake conflicts belong only to the disposable database |
| Course identity | Numeric Class Number filtered by term; same COMP790 code with distinct topics/records; source aliases and exact-topic prior teaching | Old Class Numbers are not reused as new-term identifiers |
| Annual CSV | Preview/year changes/digest invalidation; import/reimport, duplicate handling, prior-year preservation and audit | Department-approved current ITS export still required for actual departmental decisions |
| Semester planning | Fixed-time batch draft, capacity/equipment constraints, all requests retained including unassigned reasons | Does not assign teaching workloads or automatically move class times |
| Four allocation policies | Balanced, ordinary room continuity, verified teaching continuity, explicit pending-history advisory; correct selector/API policy, teacher outcomes and CSV | No blanket seniority priority; departmental policy approval remains open |
| Teacher preferences/fairness | Saved profiles/course links; recorded historical preference misses affect the tested shared-room competition; visible requested/assigned/met/missed outcomes | Past rooms are evidence, not stated preferences; proof standards and expiry of recorded burden need department agreement |
| 336-source history | Provenance, PENDING status, 52reference-only drafts, exact subject/topic matching and explicit advisory opt-in for new-term preview | Confirm/reject actions for the imported archive have not been delivered as an administrative UI |
| Room availability | Actual source-file→HTTP→UI path, blocking intervals, Chinese time follow-ups, no-recorded-conflict qualification, required-live unknown and outside-scope unknown | Actual official observation is currently only SN011 within its captured week; ongoing real-time API not granted |
| Private-source handling | Actual server strips private/unknown titles/IDs/status/references; UI neutral labels; follow-up history omits source details | Fictional sentinels test redaction; raw portal captures/credentials stay private |
| Room information | Capacity/building/location/features saved and reloaded; capacity/equipment change affects a real draft | Location is a record, not a travel-distance optimizer |
| Room evaluations | Observation/correction forms, current confirmed-version statistics, retained older/unconfirmed versions, CSV/JSON | Evaluations do not automatically change allocation scores or source capacities |
| Accounts/departments | Email grant creation/edit/revocation, department persistence, server actor/audit, rejected domain/forged actor | Real faculty/viewer/Entra sign-in requires school registration/test identities; demo admin is not UNC SSO proof |
| Draft recovery/export | Explicit restore/clear/undo; stale-response invalidation; complete CSV/JSON with unassigned courses, reasons, sources and policy | Exporting/generating a draft does not reserve rooms |
| Presentation/accessibility | Desktop/mobile/tablet, light/dark contrast, source disclosures, navigation/history, skip link, keyboard focus and reopening | Browser engines/viewport checks do not certify physical iPhone/Android behavior |

## Fixes found by broader execution

Booking lifecycle uncovered that clicking an already-focused room search input did not reopen filters after Done. The input now opens on explicit click. WebKit also blurred to the surrounding workspace before Done could receive its click; preventing that button's mouse-down default lets its existing click handler close the panel and restore input focus. The regression checks mouse dismissal/reopening, keyboard Enter and genuine outside focus.

Two additional WebKit form failures came from `content-visibility: auto` and a guessed `28px` intrinsic height on scheduling-record list items. Controlled A/B diagnosis reproduced two failures with that optimization and two successes without it: the instructor list shrank by36px during a click, causing release to hit a surrounding div instead of Submit. The fix removes only those two list-layout declarations and preserves overflow wrapping. The real historical lookup and room-metadata save, plus search dismissal, then passed3/3 targeted WebKit checks. The final full-run result is recorded above. No scheduling algorithm, authentication permission or school-source claim was expanded.

Old fixture assumptions about exactly 13 rooms/26 coverage rows were updated to compare real inventory and complete request×room coverage, retaining export equality and read-only state checks. New test-owned rooms legitimately change inventory size. Early test-authoring locator/textarea-normalization failures and interrupted attempts are retained in the private validation trace; they are not called product failures or final green runs.

## Open items

- Imported raw-history confirm/reject UI is absent. Existing manual verified teaching records are a separate feature.
- Persistent live25Live/API access, genuine school SSO, official calendar write/readback and department production acceptance are unverified or externally blocked.
- Policy choice/exception authority and current authoritative data require department confirmation. App login date does not identify a new professor.
- Drag-and-drop, automatic teaching-time/workload allocation, blanket seniority priority, evaluation-weighted room ranking and travel-distance optimization are not implemented capabilities.
- The six separately guarded database-unit cases are skipped by the ordinary unit command; this register does not invent a run against their separately named legacy database.

See the accompanying test-run instructions for fixture requirements and the separate actual-provider configuration. Detailed raw test records, screenshots and the real-provider WebM remain in the private delivery trace.
