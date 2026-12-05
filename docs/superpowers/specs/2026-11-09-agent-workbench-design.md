# Schedule Sync: Agent workbench

Date: 2026-11-09. Status: approved by Arthur on 2026-11-09, including local dependency installation, tests and preview. This does not authorize paid model calls or production calendar writes.

## Intent and agreed direction

Arthur asked for an independent copy of the existing team repository, then improvements to the Agent, missing functionality and visual design. He selected “calendar workbench + right-side Agent assistant”, with functionality and interface improved together.

The users are UNC CS scheduling administrators. Their main task is to find rooms for fixed-time course requests across a semester, understand conflicts and review the resulting proposals.

## Repository and preservation

- New independent clone: `Project/08 Agent Workspace/COMP523-TeamH`.
- Base: team main `f7b04efa24f6eb7e81fa0f3e6e25fb079815d63e`, 2026-11-04.
- Working branch: `feature/agent-workbench`.
- Preserve the original dirty `07 Implementation` repository and fixed `upstream` export. Integrate the existing 15-file planning increment selectively into this clone.
- Retain current search, timeline/week calendar, booking/edit/cancel/conflict dialogs, ITS file import, Google/Sheets services, dependencies, migrations and test setup.
- A local clone is not a published GitHub fork. Publishing, shared-branch changes and production deployment are later actions.

## Approaches

1. Extend the existing application with a workbench and Agent panel. Reuse existing business services and the local planning increment. This is the selected direction: it preserves the team's work and keeps results consistent across the UI and tools.
2. Add only an Agent page with the current visual design. Smaller scope, but leaves the requested interface work unfinished.
3. Build a separate replacement app. Repeats existing booking/auth/calendar logic and makes integration harder; rejected for this iteration.

## First version: behavior

1. Calendar workspace retains current navigation and booking functions. Summary cards show rooms, course meetings, conflicts and unassigned meetings using actual loaded data, without invented trends or availability percentages.
2. Semester planning accepts pasted/uploaded CSV, shows validation errors, previews a complete batch, explains assigned and unassigned requests, and keeps draft input in the browser with restore/clear controls.
3. An administrator can ask the Agent a question and attach the current CSV. Server tools supply the room inventory and produce semester previews. Results are structured cards, with explanations grounded in tool output.
4. The model connection uses server-side OpenRouter configuration only. It needs explicit enablement, a configured model and key. No real model calls are made during development without authorized usage. When unconfigured, the panel clearly offers the deterministic CSV planning tool and does not impersonate a model.
5. Downloadable JSON and CSV preserve original request IDs, proposed rooms, unresolved requests, reasons, generated time and data-source warnings. They are review artifacts, not bookings. CSV exports guard formula interpretation.
6. Editing input invalidates the displayed preview; abandoned/stale network responses cannot replace newer results. Loading, empty, unavailable, error and success states remain distinct.

## Agent contract and limits

- `POST /api/planning/assistant`: strict `{message: string, csv?: string}` input. Server session supplies identity. Non-admin access is rejected.
- Response includes `status: DRAFT`, `mode: tools | model`, explanation, warnings, optional structured preview and a short factual tool activity list.
- Whitelisted read-only tools: room inventory and `preview_semester_plan`. Model arguments cannot select an actor, database command, URL, booking, sync or write operation.
- Tool results are authoritative. Model text cannot invent assigned rooms or turn unverified suggestions into confirmed availability. The visible plan is always the server's actual preview.
- Bound input size, output tokens, tool rounds, tool count and network timeouts. Reject malformed or unknown tool calls. Do not silently retry with another provider or direct OpenAI API.
- No background monitoring, automatic notifications or automatic reservations in this version.

## Data truth and planning

- Keep fixed course dates/times/enrollments. Reuse the deterministic planner; it does not move existing courses or guarantee an optimal schedule.
- Correctly distinguish 25Live `mock/file/off/live` from Google `mock/off/live`. File mode is labeled “ITS export snapshot”.
- A successful historical sync and absence of booking rows do not prove coverage. First-version results explicitly report unknown coverage per requested room/date range when no trustworthy coverage record exists; every assignment remains provisional and requires review/recheck.
- Do not derive complete coverage from min/max booking dates, sample fixtures or a live configuration value. The existing real-time 25Live adapter remains unavailable until approved endpoints/authentication/room scope are supplied.
- Existing holiday/import limitations remain visible. Do not invent teaching-calendar exceptions or freeze rules.

## Visual direction (builder proposal)

- English product interface, matching the existing team's application; Chinese progress updates for Arthur.
- Quiet light-gray background, white surfaces, dark navy text and UNC blue actions. Preserve source colors and reserve red/amber for problems and uncertainty.
- Compact identity/navigation header, summary row, large calendar workspace and a right-hand assistant with clear mode/status labels. Semester input/results remain easy to expand without squeezing the calendar.
- On smaller screens, the assistant stacks below the calendar; filters and long course lists collapse. Keyboard focus, semantic labels, readable contrast and explicit button states are required.
- No decorative stock imagery is needed for this administrative product. Reuse existing fonts and code-native icons; avoid new UI dependencies.

## Verification and acceptance

- Verify the clone/base/branch and protect the original 15-file worktree.
- Run the existing baseline checks before changes when a permitted execution environment is available.
- Add meaningful tests for file-mode compatibility, unknown coverage, strict API authorization, malformed/unknown tool calls, bounded loops, provider failure/timeout, no-provider behavior, export preservation and CSV formula safety.
- Run type generation, TypeScript, lint, the full Vitest suite and production build. Run existing and added browser flows against a newly isolated demo database if that environment is authorized and available.
- Inspect the desktop and narrow-screen layout, CSV preview, draft restore, export and Agent error states. Report any checks that cannot run.
- Existing project instructions require approved cloud CPU for execution unless Arthur explicitly permits local installation, testing and preview for this task. No new paid runner or real model usage is currently authorized.

## Remaining external dependencies

Real model smoke testing needs an approved OpenRouter model/key/usage limit. Live 25Live needs formal service access. Real university data, calendar writes, customer acceptance and deployment require their own concrete targets and authorization. The first version can still be built and tested with clearly labeled fictional/mock data.

## Decisions left to implementation

Component decomposition, exact spacing, icon shapes, internal helper names and test-fixture details are implementation choices. Preserve existing dependencies and service contracts unless a demonstrated incompatibility requires a documented adjustment.
