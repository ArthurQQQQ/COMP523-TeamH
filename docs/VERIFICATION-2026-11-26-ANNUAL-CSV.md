# Annual CSV verification — 2026-11-26

Implemented the user-selected yearly CSV input in the independent Agent workspace. Staff choose a calendar year and UTF-8 ITS Reservations by Date file, review a digest-bound preview and explicitly import it. The UI provides a fictional template and the latest 20 successful import records. Data remains a dated snapshot, not proof of current or full-year availability.

## Executed results

- Full ordinary Vitest suite: **611 passed**, with 5 database-gated tests skipped in that command.
- Explicit isolated database run: **5 passed** across annual import, Agent catalogue and existing 25Live importer; runs were sequential against loopback `comp523_agent_demo` and cleaned their own unique rows.
- Full Chromium/Firefox suite: **78 passed**, 39 per browser, using a dedicated temporary output directory. The annual feature contributes 10 browser cases.
- ESLint, `next typegen`, `tsc --noEmit`, and `next build --webpack`: passed.
- Production smoke: anonymous annual-import GET and POST both returned 403/no-store, and the schedule remained behind university sign-in. The temporary production smoke server was stopped afterwards.
- Desktop/mobile/light/dark screenshots reviewed; 390px layout has no horizontal overflow and the import action remains reachable above mobile navigation. Native Chrome Incognito also visibly displayed the expanded year/file upload controls. A normal Chrome profile showed a blank viewport with extension-related console output; no application error was observed there and no browser settings/extensions were changed.

One initial full browser run lost a trace artifact while another test process was clearing the shared output directory. It had 77 passing cases and a teardown ENOENT. After all other browser workers finished, the full suite passed using its own `/tmp/comp523-annual-final-tests-20261126` output directory. Assertions were not weakened.

## Covered behavior

Actual uploads exercised stable IDs on repeat import, separate years for reused Class Numbers, prior-year preservation, unmodified prior-year freshness, linked/local record protection and atomic data/audit rollback. UI cases exercise changed-file/year invalidation, a year change during file reading, late responses, invalid UTF-8, validation retry, mutation locking, uncertain network outcomes and audit-history reload.

The read-only review reproduced and verified fixes for conflicting special-topic metadata, maximum enrollment across dates and separate meeting patterns, event-slug collisions, and known course setup/takedown minutes. Conflicting topics and unsupported course buffers are rejected before import; course head count takes the maximum across source patterns unless an existing local override is being preserved. Non-course events retain their full setup/takedown room holds.

The route checks fresh scheduling authority before reading a bounded 22 MB JSON body and again before mutation. The CSV itself is limited to 10,000,000 bytes/50,000 nonblank rows with bounded fields and notes. Only the reviewed content digest can be applied. The service uses a validated in-memory file client with `overwrite:false` and `prune:false`, and saves actor/year/filename/digest/summary inside the same Serializable transaction. It does not call source APIs, Google Calendar or Sheets. No raw CSV is saved to the audit or browser storage.

## Scope and reproduction

Calendar-year selection covers January–December. Prior records missing from an upload remain for explicit scheduler review. Separate raw summer term identities are retained; the existing normalized-term planner is not yet a full Summer I/II planning workflow. CSV occupancy never creates verified employee dates, teacher preferences or performance ratings.

Tests use the exact locked dependencies from `/Users/arthur/.cache/comp523-runtime-20261126`. UI/unit verification runs in `/Users/arthur/.cache/comp523-verification-20261126/web`; an independent synchronized `/Users/arthur/.cache/comp523-build-annual-20261126/web` supplies the production build, so the preview server remains available. Generated caches and mock-state files are not product source differences. Screenshots are outside the public repository under `/Users/arthur/Desktop/Codex-Traces/COMP523/2026-11-26-annual-csv/`.

Only fictional local fixture files were imported for verification. No real university CSV, paid model call, institutional grant, external message, public-site update, shared push or production calendar/Sheets change occurred. The loopback demo remains available at port 3016. See [annual CSV operation and format](ANNUAL_CSV.md).
