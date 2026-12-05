# Interface redesign and applied skills

Date: 2026-11-09. This pass follows Arthur's rejection of the initial visual design.

## Installed sources

The following instruction packages were installed into the local Codex skills directory and read
during this task. They are also available for subsequent messages:

- [Anthropic Frontend Design](https://github.com/anthropics/skills/tree/2c5958ecac7cee2b583967a2c4981d0f4a75c579/skills/frontend-design): subject-specific layout, typography, restraint and screenshot critique.
- [Vercel Web Design Guidelines](https://github.com/vercel-labs/agent-skills/tree/1a2c79d4e6c4a2283dc2c614b6538cbe1ed5ca62/skills/web-design-guidelines): navigation, keyboard/focus, form and accessibility review, using freshly fetched canonical interface guidelines.
- [Vercel React Best Practices](https://github.com/vercel-labs/agent-skills/tree/1a2c79d4e6c4a2283dc2c614b6538cbe1ed5ca62/skills/react-best-practices): client/server boundaries and deferred heavy UI loading.

These packages are guidance, not runtime dependencies. No additional product dependency was added
in this redesign pass. The earlier necessary security updates are described in VERIFICATION.md.

## Workflow actually performed

1. Examined the real in-app browser at approximately446px width, alongside the desktop rendering.
2. Conducted separate visual and interface/React audits using the installed packages.
3. Wrote a subject-specific token/layout plan in `superpowers/specs/2026-11-09-interface-redesign.md`.
4. Rebuilt the application frame and form presentation while preserving backend and authorization.
5. Inspected the running application at narrow and wide breakpoints, including calendar, planning,
   assistant and the actual lazily loaded week calendar.
6. Ran a second skills-based review, corrected material findings and reran verification.

## Resulting behavior

- Four task destinations: Calendar, Semester, Courses and Assistant. The narrow window has visible
  navigation and one active surface. Wider windows add a navigation rail and an assistant dock.
- Shared legacy hash links, browser back/forward, modified link clicks and skip navigation work
  without changing the user's active task unexpectedly. Draft state survives task changes.
- The timetable is the primary surface. Generic greeting/metric-card rows were removed; issues are
  a compact disclosure with direct, individually named resolution actions.
- DM Sans, a shared institutional palette, consistent controls, readable type and source-aware colors.
  Sticky, narrower mobile room labels expose more timeline space. Event accessible names include
  room, date, time and problem context; details dialogs have accessible names.
- Planner and assistant forms have clearer hierarchies and recovery states. Clear/replacement offers
  Undo. Tools mode requires CSV, allows an optional note, and says “Generate room proposals”.
- Search describes “No loaded conflicts”, qualifies coverage and restores focus on dismissal.
- FullCalendar is imported only when requested; the small client-ready helper no longer pulls it
  into the initial timeline dependency graph. Source data remains uncached and provisional.

The final verification results and remaining external/security limitations are in VERIFICATION.md.
Screenshots and the two review reports are preserved under the existing internal Desktop task traces.

## Final checks

222 unit tests and17 serial Chromium scenarios passed, as did TypeScript, lint and production build.
The follow-up review's material findings were addressed: skip navigation no longer changes tasks;
modified clicks retain browser behavior; timeline names include full context; small status/category
text contrast was raised; and explicit CSV clear/replacement is reversible. The actual week calendar
was opened in the in-app browser and checked after loading, not inferred from a successful build.
