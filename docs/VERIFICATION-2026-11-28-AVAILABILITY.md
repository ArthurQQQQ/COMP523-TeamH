# 25Live availability verification — November 28, 2026

Implemented on isolated `codex/live25live-20261128`, based on the existing Agent review candidate. Original workspaces and the earlier release archive are preserved. No migration or dependency change is required.

## Verified behavior

- A real authorized portal capture is configured once as a private snapshot. Chinese requests reach the new availability tool without CSV or term entry.
- Real free-provider/browser acceptance covered a recorded overlap and a Chinese follow-up at its exact end boundary. Three additional real-provider HTTP cases passed for setup/takedown holds, anonymous private occupancy and explicit live-unavailable behavior. All three HTTP results reported `mode:model` and completed `query_room_availability`. An independent private observer also recorded ten successful provider HTTP responses with generation IDs, five actual availability tool calls and total cost $0 across the five scenarios; it logged no prompts, arguments or credentials. Source details and exact assertions remain in the private operator trace.
- Source/application capacities remain separate. The card shows capture time, exact dated blocking intervals, limited scope and the required live recheck.
- No recorded conflict remains qualified. Private and unknown visibility have distinct neutral labels. Model messages contain only the grounded target and compact aggregate tool evidence. Source-derived assistant prose is not resent as history.
- Explicit direct/no-snapshot language, including follow-ups, requires live evidence; explicit snapshot-only controls still use the snapshot.
- Chinese half-hour endpoints are parsed completely. Unsupported zone qualifiers prompt clarification, and ordinary room-use questions remain distinct from available course sections.
- Provider failure before a successful response keeps the result in tools mode; a later completion failure retains model mode only after actual prior model participation.
- Missing/ambiguous room/date/time, contradictory weekdays, compressed date ranges and unsupported zones prompt clarification before a source read. Room corrections retain the earlier dated interval; cancellation clears it. Course searches retain their original tools.
- Hold-only overnight slices retain positive blocking intervals and a boundary-clamped empty event intersection. Adjacency uses half-open intervals.

## Checks

Node 22.23.5, project-local clean dependencies:

| Check | Observed result |
| --- | --- |
| `npm test` | 958 passed; 6 database-gated tests skipped |
| `npm run lint` | Exit 0 |
| `npx next typegen` and `npx tsc --noEmit` | Exit 0 |
| `npm run build -- --webpack` | Exit 0; all 20 static-page generation steps completed |
| Availability, existing chat and workbench browser regression | 66 passed across Chromium and Firefox |
| Final availability browser suite after review fixes | 18 passed across Chromium and Firefox |
| Real free-provider acceptance | Two browser scenarios and three asserted HTTP scenarios passed |
| Independent scoped reviews | Evidence service, Agent and UI approved after fixes |

Browser regression replies are controlled fictional transport fixtures, clearly labeled in the tests. They do not certify school availability or prove a provider connection. Only the separate real-provider acceptance does that. The production build was completed with the development server stopped. Model tests used the approved free-only launcher, catalog checks and zero-dollar key limit; no paid fallback was enabled. No school reservation or production-calendar write occurred.

## External dependencies remain explicit

Approved server-side API access is not complete. No personal SSO cookies or Duo secrets were copied into the server. The full vendor API contract remains unverified. A live request returns unknown rather than substituting the snapshot. The configured snapshot expires after the conservative engineering default of 24 hours and then requires a new authorized capture/export.

The official UNC Platform Plug-ins process was checked, and the existing ITS reply was read. The request form was not successfully observed or submitted. An English reply-all was visibly saved in Outlook as an unsent draft, preserving the existing recipient and CC list. It requests a refreshed approved export and the responsible owner/process for a future read-only pilot. The earlier policy-confirmation draft remains intact. No mail was sent and no service credential was created.

Raw school data, private timings, source screenshots, the draft text and real-provider receipts remain outside public Git. Tests and public examples are fictional. See [setup and authorization details](25LIVE_AVAILABILITY.md).
