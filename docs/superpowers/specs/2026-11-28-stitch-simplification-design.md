# ScheduleSync — Stitch simplification

The user wants the core functionality brought forward and the existing comfortable Apple-style interface simplified as far as practical, using Google Stitch. This is an interface change to the working application, not a new backend or a landing page. English interface text remains; Chinese input remains supported.

## Chosen design

The actual Stitch project is https://stitch.google.com/projects/15716017597096249808 . It generated desktop home, conflict answer and mobile screens; a second request removes its invented history, filters, version labels, images and unsupported actions. Only fictional examples were sent to Stitch. Its top navigation, one-composer hierarchy and single answer-details disclosure guide implementation. Generated sample actions/data do not replace real application behavior.

Keep the existing system/SF font, semantic light/dark tokens and blue accent: paper #ffffff, canvas #f5f5f7, ink #1d1d1f, secondary #55555f, action #0066cc. The accessible existing action color is retained instead of using Carolina blue for white button text. Use thin separators, one composer surface, a centered 900px assistant and no permanent wide sidebar. Calendar/data screens retain useful working space.

Navigation: Assistant, Calendar, Plan; More reveals Courses & data and source context. Existing #schedule, #semester-planning, #courses and #assistant links continue to work. Empty hash opens Assistant; unknown legacy hashes retain their calendar fallback. Mobile uses the same four choices in a compact bottom bar with 44px targets.

Assistant home: one visible title, “How can I help?”, one sentence, “Find courses, check conflicts, or plan rooms.”, one input and exactly three starters: Find a room, Explain a conflict, Plan rooms. Course search remains available through the input and manual tools. Remove repeated Assistant/Agent headings, prompt subtitles, redundant footer copy and the empty conversation frame. A small honest connection status remains available.

Answers lead with useful facts. Availability shows room, requested date/time, truthful status, recorded blocking intervals and a visible source/live-recheck qualification. Unknown reasons, missing coverage/truncation and hold intervals remain intelligible. Capture time, source/app capacities, full explanation, source identifiers, review notes and tool activity share a single top-level Details disclosure. Other result types retain their actual course/conflict rows and unresolved requests, with supporting explanations, policy/history evidence, sources and exports grouped under Details. A plan visibly remains a draft, not booked. No booking/apply action is added to AI answers.

All current management, annual CSV import, account grants, preferences, history review, room evaluations, calendar booking and export behavior remain reachable. No auth, source reader, model, planner, privacy projection, database schema or dependency change. Real school data stays private. Snapshot and pending-policy limitations remain truthful.

## Alternatives and decisions

A cosmetic spacing-only pass would leave duplicated headings and management navigation in the main flow. A wholesale dashboard replacement would add unnecessary interface and risk losing working interactions. Adopt Stitch’s compact navigation/composer design and remove optional detail from the initial view while retaining it on demand. These are implementation decisions within the user's explicit redesign instruction; no additional routine approval gate is introduced.

## Verification

Prove the changed home/navigation/details behavior with a failing browser test first. Preserve conversation retry/cancellation, qualified snapshot states, neutral private labels, exports, deep links, keyboard focus, mobile layout, light/dark contrast and existing calendar/data workflows. Run appropriate browser regressions, the ordinary suite, lint/types and production build. Review the final diff independently and show the actual running page in ordinary Chrome.
