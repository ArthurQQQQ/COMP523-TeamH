# Historical teaching evidence integration

User approval: the 2026-11-26 instruction explicitly authorizes integrating the discovered 336 records, preserving sources/pending review, fixing dedup/course identity, Agent history queries and history-based room drafts, tests and Chrome demo. Continue the previously approved CSV/history direction without a new permission gate.

## Scope

Import the exact six-source bundle in `/Users/arthur/Desktop/Codex-Traces/COMP523/2026-11-26-history-discovery/history-candidates.json` into a distinct historical evidence table. All 336 rows initially PENDING; 52 Spring 2024 rows remain planning drafts. Store immutable source URL/hash/row/retrieval time, literal names/room/course/section/Class Number, notes and interpretation. Do not create present-day course meetings, fake preferences, ratings, hires or accounts. Reimport is idempotent and preserves review decisions. Source files are packaged server-side, not exposed through public assets.

Prefer a separate evidence model over forcing incomplete public names into required instructor/room foreign keys. Explicit section identity is term-scoped; cross-term subject identity is course code plus exact normalized special topic. Never reuse a past Class Number for a future course. Preserve original four/five-digit identifiers and combined/honors aliases. Normalize comma/reordered full names only; do not fuzzy-merge nicknames.

## Query and planning

Authenticated scheduling staff can search historical evidence by course, teacher and topic; results show pending/confirmed/rejected state and individual source links. The Agent has a real read-only history tool and a room-preview tool for an explicitly selected historical record. The latter requires future term, date/time, days and enrollment, rather than silently reusing old requests. A historical ID cannot release current occupancy. Output explanations derive from server evidence.

Existing verified continuity remains verified-only. Add opt-in `historical-evidence` allocation policy: maximize assigned count; preserve verified same-course rooms; existing fairness/current preferences; advisory same-teacher/same-course published prior rooms; ordinary continuity/capacity. Pending published schedules may influence only this explicit read-only policy. Planning drafts, rejected entries, current/future terms, unsupported special topics and ambiguous teacher matches never gain priority. No imported preferenceMisses are fabricated.

## UI and operations

Keep English Apple-style concise UI. Add searchable history panel with source/status/counts, per-record proposal form and evidence reasons, plus Assistant tools. Preserve current calendar and existing flows. Import into isolated local database(s), not school/production services; no email or calendar/Sheets write. Real model connection is separately checked; controlled model tests never get described as a live provider demo. Keep dirty user changes and original 07 repo intact.

## Required proof

336 stored PENDING, correct six counts, repeat import no duplicates/review reset; source/body/authority validation; exact topic dedup bug RED/GREEN; honors and cross-list aliases; source names remain unresolved unless safe; pending/draft exclusions; past Class Number cannot release future occupancy; same-course history changes a valid read-only draft with explicit reasons; Chinese controlled Agent query/preview; unauthorized access; mobile/desktop status and export. Run full unit+DB+browser, lint/types/build, fresh final review and Chrome demonstration.
