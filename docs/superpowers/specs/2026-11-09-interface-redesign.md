# ScheduleSync interface redesign

Arthur rejected the first visual pass and requested installing and applying design/developer skills.
This is a corrective pass on the already-approved application, using the existing independent branch
and local testing authorization. No model charges, production writes or publication are included.

## Skills actually installed and used

- Anthropic `frontend-design`, pinned source `2c5958ecac7cee2b583967a2c4981d0f4a75c579`.
- Vercel `web-design-guidelines` and `react-best-practices`, pinned source `1a2c79d4e6c4a2283dc2c614b6538cbe1ed5ca62`.
- Installed under `~/.codex/skills/`; canonical Web Interface Guidelines fetched for review.

## Diagnosis

The actual in-app browser is approximately446px wide. The initial implementation hid navigation at
this width, stacked every task into a long document, buried the assistant three screens down and
put a large red exception block before the calendar. Desktop still devoted roughly450px to generic
greeting/metric/source chrome before the useful timetable. Styling alone cannot fix this structure.

## Direction: an academic room planner

Use the timetable as the defining visual element. A quiet application frame, clear task navigation
and compact action/source rows support that surface. Do not use a marketing hero, identical metric
cards, decorative eyebrow text, excessive shadows or model-themed sparkles.

Tokens: paper `#ffffff`, canvas `#f5f8fa`, ink `#182c35`, secondary `#617583`, rule `#dfe7eb`, pale blue
`#edf6fb`; UNC blue `#4b9cd3` and action blue `#247da5` are contextual accents. Amber communicates
uncertainty; red only marks a concrete conflict. DM Sans supplies a consistent human-readable type
scale: 24px view titles, 14–15px body, 12px supporting text. All content left aligned.

```text
Wide:   [navigation] [active calendar / planning / courses] [assistant]
Narrow: [brand + status]
        [Calendar | Semester | Courses | Assistant]
        [one active task surface]
```

Navigation preserves legacy `#schedule`, `#semester-planning` and `#courses` links, supports back/forward,
and makes Assistant directly reachable. Draft state survives view changes. The assistant is a side
surface only at genuinely wide widths; at446px it is a first-class task view, not a distant footer.

## Changes and checks

1. Introduce hash-driven workspace navigation and a readable frame; remove greeting/stat-card grid.
2. Collapse issues into a compact disclosure with counts and direct resolution actions.
3. Refine calendar controls and room/time grid, with sticky room names and an explicit scroll cue.
4. Redesign planner/assistant form hierarchy and action states; retain all runtime validation,
   authorization, stale-response guards, draft recovery and exact result downloads.
5. Replace unverified “Free” search claims with “No loaded conflicts” and disclose unknown coverage at
   the decision point. Correct search-panel keyboard dismissal/focus restoration where needed.
6. Lazy-load the heavy week calendar only when selected, preserve parallel server reads and avoid
   adding runtime dependencies or caching schedule facts that may go stale.
7. Re-run unit/type/lint/build checks, browser scenarios and actual446px/desktop visual inspection;
   review the result using the newly installed skills before delivery.

Design self-critique: the initial alternative was another branded card dashboard. It was rejected
because it repeats the same failure without addressing task reachability. The selected layout makes
the actual university room timetable the main object and uses navigation to reduce vertical burden.
