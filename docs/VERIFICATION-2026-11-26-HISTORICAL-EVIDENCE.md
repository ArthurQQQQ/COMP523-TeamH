# Historical evidence verification — 2026-11-26

Implemented in the independent Agent workspace on the existing dirty feature branch. No commit, push, shared-repository merge, production deployment, institutional-account provisioning, calendar or Sheets write was performed.

## Data and behavior delivered

- 336 immutable official-source observations are present in the local display database; all336 are PENDING,284 are published schedules and52 are planning drafts. Source URL, SHA256, source row, retrieval time and literal original evidence are retained.
- The importer is additive and transactional. Repeating the complete bundle creates0rows and leaves336unchanged; confirmed/rejected review values are not reset. The real persistence check began with an empty historical table, exercised a rejected review decision on its own newly added row, and cleaned up its own additions.
- Historical Class Numbers remain strings scoped to source terms. Cross-term matching uses course code, exact special topic (including honors), full instructor identity and recorded aliases. Ten published cross-list notes and11draft joint-code notes are interpreted without rewriting stored raw evidence.
- Same-name profiles, co-teachers, placeholder/initial-only names, rejected records and tentative drafts cannot gain incorrect archive room priority. Drafts remain searchable and reference-only.
- Courses → Teaching history supports search, source cards, review labels, pagination and an explicit new-term draft form. Neither past enrollment/time nor old Class Numbers are copied into the target schedule.
- Assistant has a no-model history action plus model tools search_teaching_evidence and preview_historical_course. Both model flows verify exact complete schedule fields, latest corrections, current affirmative pending consent, exposed source IDs, aliases and semantic identity. A separate server-derived broad course lookup prevents invented narrowed searches from manufacturing uniqueness. Ambiguity asks for a selection or clarification.
- Read-only planning applies pending published room continuity only after assigned count, confirmed continuity, fairness and explicit preferences. Capacity, recorded equipment and room/teacher overlap checks remain binding. Pending observations do not invent teacher preferences, missed-preference debt, seniority or current occupancy.

## Fresh execution

| Check | Result |
|---|---|
| Full ordinary Vitest suite |770passed;6database cases intentionally skipped here and run explicitly below;59test files passed |
| Guarded real PostgreSQL suite |6passed across4files: historical import, annual CSV, Agent catalogue and25Live import |
| Full Playwright suite |86passed in Chromium and Firefox;390px layouts included;2.2minutes. Then8history cases passed again with explicit visible-room/reason assertions and screenshots |
| ESLint |exit0 |
| Next route type generation + TypeScript |exit0 |
| Production webpack build |exit0; all20static pages generated |
| Production anonymous smoke |both new routes403; Cache-Control:no-store |
| Source mirrors |221runtime/test/source files per mirror matched byte-for-byte across integration/build/E2Emirrors |
| Diff whitespace |git diff --check exit0 |

No live provider inference was included in these checks. Controlled-model tests exercise orchestration and boundaries; browser tests use real local database records and deterministic planning.

## Actual local API demonstration

Display URL: http://127.0.0.1:3019/#courses

Query COMP541 Montek before2027SP returns three published PENDING sources, all showing FB007. The2023SP source retains ClassNumber3362 exactly. For a caller-supplied2027SP schedule (20students, MON/WED/FRI,13:25–14:15,2027-01-11through2027-01-15):

| Setting | Actual result |
|---|---|
| Pending history off |teaching-continuity policy;FB008 |
| Pending history explicitly on |historical-evidence policy;FB007;confirmedRoomNames:[];pendingRoomNames:[FB007] |

The explanation identifies pending source continuity, capacity and overlap checks against loaded data. Nothing is reserved. Actual cross-list source96559c3822af01b3e0407ed7 also accepts its literal COMP790alias. Both actual co-teacher sources, the ToBeAnnounced source, an October spring schedule and a past schedule return400. Full responses are in LIVE_INTEGRATION_FINAL.json.

The display database already contains fictional records introduced by the earlier browser suite. The final API preview demonstration left its counts unchanged:14courses,14meetings,13rooms,8profiles,336historical observations. The initial historical import independently preserved the then-baseline10courses/10meetings/13rooms/0profiles. Final full browser mutations used a separate disposable database.

## Review resolution

The fresh independent review recorded8Important findings and noCritical findings. Each material issue now has a reproduced regression and fix: exact schedule grounding; affirmative/current consent on both source and stored-course paths; source/alias selection; known homonyms including linked IDs; real teams/placeholders; honors special topics and legacy verified lookup; actual note-derived aliases; target season/past-date consistency. Root additionally reproduced and fixed the model-narrowed-search source-selection bypass. The misleading pending-status sentence was corrected.

Deferred minor scaling limitation: archive lookup currently reads the bounded archive for each eligible request. Correctness at336records was tested; large-batch latency/load acceptance was not measured. Broad season validation is deliberately not presented as a verified university teaching calendar.

## Demonstration and external state

Browser-run demonstration recording: history-room-demo.webm (actual Chromium UI/backend, no model; generated by the pending-history scenario). Visible screenshots history-room-demo.png and history-without-pending.png accompany the recording. Additional source-search, Assistant and mobile videos remain in browser-demo and browser-final.

Native Chrome was opened to the display URL but is awaiting the user's handling of Chrome's HTTP/HTTPS security prompt. The agent did not bypass it. The existing approved OpenRouter key returned401in its read-only credential check; the running display server truthfully reports tools/null. A fresh credential and real Chinese model call remain external acceptance work. No key was printed or written to repository/traces; no new credential, provider access or paid request was created this turn.

Packaged fixture SHA256: feeb1d902e6c8e35a14843988ce13477a9a7f03c100e0de523e78bcf3f54e887
