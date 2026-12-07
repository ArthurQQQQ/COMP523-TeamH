# D3 test results addendum

ScheduleSync · Team H · December 6, 2026

This addendum records the verified merged baseline <b>8dd6042</b>, combining the team handoff <b>e209b0b</b> with Agent <b>f68dfd9</b>. It supplements the existing test plan and identifies the source used for each acceptance check.

## Current verification

| Check | Result | Scope |

| --- | --- | --- |

| Unit and service tests | 1,389 passed; 13 skipped | Full default suite passed on merged baseline 8dd6042. The earlier f68dfd9 run at 10:33 p.m. Eastern had the same totals. Conditional skips remain outside the run. |

| Production build | Passed | Clean production build and generated TypeScript checks passed on merged baseline 8dd6042. |

| Booking and room search | 6 checks passed | Chromium and Firefox booking/search checks passed on merged baseline 8dd6042. |

| Assistant rehearsal | Three scenarios passed | Last exercised on f68dfd9. The merged baseline retains the same Assistant application source and training-snapshot workflows. |

| Availability browser coverage | Chromium and Firefox passed | Nearest opening and monthly capacity search. Staff course draft also exercised through the browser. |

| Schedule consistency | Unchanged after queries | The three query/draft scenarios preserved meeting and reservation counts. |

## Three reproducible scenarios

<b>1. Next room opening.</b> “When is SN011 next free for 30 minutes?” returned SN011 on December 7, 2026, 10:00–10:30 a.m. Eastern. Rehearsal dates advance when the training snapshot is recreated.

<b>2. Month and capacity.</b> “Find a room for 35 people in November 2027.” returned distinct fitting rooms on November 1. SN284 was available in the snapshot at 9:00–9:30 a.m. with 40 seats, FB007 at 10:00–10:30 with 50 seats, and SN011 at 11:00–11:30 with 60 seats.

<b>3. Proposed course.</b> The COMP 541 example supplied 20 students and three Monday/Wednesday/Friday meetings from January 11–15, 2027. The draft selected FB008, with 21 seats, and explained the capacity fit and the three checked dates.



## AI model and deterministic tool evidence

The three Assistant scenarios were last exercised on <b>f68dfd9</b> and return <b>Tools mode</b>. The merged baseline retains their application source. Explicit room-search and complete course-draft requests run validated scheduling logic directly. Their result is a structured candidate or draft for review.

A separate real-model recording verified <b>openai/gpt-5.4-mini</b> on the earlier <b>e401c15</b> snapshot on December 6. It completed course search, conflict review, and same-time alternatives for COMP 301-001 across 32 dates. SN014 and FB009 were suggested, and the change note was copied successfully. That receipt certifies this earlier model workflow.

## History, permissions, and policy checks

The 336-record archive retains its source and review state. It includes 284 published-schedule observations and 52 planning drafts. Published pending evidence can influence a draft after explicit opt-in. Planning drafts are reference material. The fresh packaged demo has no matched instructor-history import by default. The imported-archive confirm/reject interface remains pending.

Tests cover term-scoped course identity and special topics, private-event redaction, and Faculty/Administrator access. Faculty can query public scheduling evidence. Semester planning requires staff permission. History can help explain a suggestion when it is available and applicable.

The implemented allocation policies consider feasible assignment count, explicit preferences, recorded fairness burden, room continuity, and applicable teaching evidence. Capacity, equipment, dates, room overlaps, and instructor overlaps constrain proposals. Departmental approval of precedence rules remains an operational handoff item. Title, tenure, and employment-years priority remain outside the implemented rules.

## Production acceptance still required

Before operational use, the department needs to verify source coverage and freshness, authorize the target room calendars, complete ONYEN service registration and real-user testing, and approve allocation policy. The real Google API sandbox test demonstrated one private test-calendar event and readback. The latest local rehearsal uses training calendars and snapshots. Current direct 25Live access and official assignment changes follow the department and Registrar authorization process.

## Source and reproducibility

<a href="https://github.com/ArthurQQQQ/COMP523-TeamH/commit/8dd60428df824b2947dbef5edebd4b6a458d59c3" color="#245F8B">Merged source commit 8dd6042</a> · <a href="https://github.com/ArthurQQQQ/COMP523-TeamH/tree/8dd60428df824b2947dbef5edebd4b6a458d59c3/docs/handoff/assistant-recording-guide.md" color="#245F8B">Assistant recording guide</a> · <a href="https://github.com/ArthurQQQQ/COMP523-TeamH/tree/8dd60428df824b2947dbef5edebd4b6a458d59c3/HANDOFF.md" color="#245F8B">Setup and handoff guide</a> · <a href="https://github.com/Taeyoon-J/COMP523-TeamH/pull/4" color="#245F8B">Team integration PR #4</a>

Evidence includes the default test run, browser assertions for the three rehearsal scenarios, the preserved earlier GPT-5.4 mini verification receipt, and the source-scoped Google Calendar handoff record. Client acceptance and an institution-approved deployment are separate milestones.
