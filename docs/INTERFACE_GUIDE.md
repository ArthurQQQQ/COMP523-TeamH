# ScheduleSync interface

Start in **Assistant**. Type a request, or choose **Find courses**, **Explain conflicts** or **Assign rooms**. Stored courses do not require a CSV.

| Feature | What it does | Example |
| --- | --- | --- |
| Find courses | Reads stored terms, sections, Class Numbers, meeting times, rooms and sources. | “Find COMP 211 in fall 2026.” |
| Explain conflicts | Compares both source records and their actual overlapping dates. Distinguishes overlaps, possible duplicates and source differences. | “Explain the conflicts for COMP 110.” |
| Assign rooms | Checks capacity, equipment, dates and instructor availability, then compares room preferences and recorded historical burden. | “Assign rooms for the two Fictional Agent Seminar courses in spring 2027.” |
| Courses | Maintains instructor preferences, assignment history, course links and room information. | Open **Instructor preferences, room records and history**. |
| Calendar | Shows rooms by time or week, with separate manual booking and conflict-review controls. | Open **Calendar**, then choose a room or event. |
| Export | Downloads the complete review draft, including unassigned courses, policy, reasons and source coverage. | Choose **Download CSV** or **Download JSON** after planning. |

The interface is in English. Questions may be in English or Chinese. For an ambiguous term, section or instructor, select a clarification option before continuing.

Results show key course, room or conflict facts first. **Full explanation**, source details and preference outcomes expand on demand. A compact headline never replaces the complete evidence or downloaded result.

Room plans remain drafts. The current local demonstration uses fictional records and mock source services. The 25Live integration supports mock data and ITS export snapshots; its live API is not implemented. Imported records do not establish current availability or complete term coverage.

## November 25 visual refinement

The first-use screen now places the composer before the three shortcuts. Repeated introductory text and connection paragraphs were removed from the normal AI-configured view; model and context information remain under **More tools → Connection & data**. Main text and metadata have stronger contrast, while blue, amber and purple reinforce the labeled course, conflict and room-planning actions. Course codes, room names and result counts have larger, heavier type.

After a reply, the conversation scrolls in a bounded, keyboard-focusable reading area. The composer stays outside that area, so it cannot cover the room, time or source evidence. New replies bring their turn to the top of the reading area.

This is a presentation change. Model orchestration, source facts, allocation policy, permissions, conversation history and exports retain their existing behavior.

## Verification

- Final Chromium run: **30 passed**. The added compact-result case checks that room facts appear before the collapsed full explanation, expanding it preserves the exact text, and JSON downloads preserve the complete preview. It also checks that the reading area and composer do not overlap.
- Both appearances: the configured Agent's first-use content is at most **70 English words**, the input precedes shortcuts, and the desktop headline is at least 30px. The title has at least **7:1** contrast; supporting text, enabled Send and all three labeled shortcut accents have at least **4.5:1** contrast in the checked states.
- Desktop and 390px mobile screenshots were generated and visually reviewed. The local Chrome connection was unavailable in this chat, so verification used the project's automated Chromium harness, with clearly controlled model responses. No paid model call was needed for this presentation pass.
- ESLint, production build, TypeScript and diff whitespace checks passed. Backend tests were not rerun for this presentation-only pass; the preceding bilingual increment recorded 400 passing unit tests.
- The guarded demo booking test cancels only its own newly created reservation. No existing demo records were reset, and no production data was changed.

Code remains local on `feature/agent-workbench`; no repository push or production publication was performed.
