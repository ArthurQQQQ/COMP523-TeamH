# Classroom allocation policy review — November 27, 2026

**Engineering baseline documented; institutional policy approval pending.** This document describes the current implementation and a concrete acceptance decision for the department. It does not record a client meeting, faculty agreement or approval that has not occurred. The current scope assigns rooms to supplied courses and meeting times; it does not choose faculty teaching loads or assign courses to professors.

This audit inspected source and existing regression cases. It did not rerun tests, call a model, alter data, send messages or make reservations. The last integrated test execution is recorded in [the November 26 verification](VERIFICATION-2026-11-26-HISTORICAL-EVIDENCE.md).

## Proposed release baseline

Use **Balanced preferences** by default. Keep **Use pending published history** off. A scheduler can deliberately choose another named policy after reviewing its tradeoffs. Every output remains a read-only draft and retains the selected policy, source/status, unmet preferences and unresolved coverage.

This is the recommended engineering baseline for review, not a statement that UNC has adopted it. The department must decide whether verified same-course room continuity should outrank fairness and current preferences; the selected continuity policies currently make that exact choice.

## Rules shared by every policy

| Rule | Implemented behavior | Acceptance implication |
| --- | --- | --- |
| Capacity and equipment | Enrollment must fit. Every recorded required feature must be present in current room inventory. | Old room use never overrides insufficient capacity or equipment. A required accessibility feature can be recorded as required equipment; there is no separate accommodations-adjudication workflow. |
| Teaching space | A recorded category other than `Classroom` is excluded. An unrecorded category is currently allowed with an explicit warning. | Before release, decide whether unknown category should instead block a recommendation; confirm inventory teaching eligibility. |
| Exact room conflicts | Loaded occupancies and other proposed courses cannot overlap on an actual retained meeting date and time. Back-to-back meetings are allowed. | Conflicts refer to loaded records. A successful draft does not certify complete real-time availability. |
| Teacher conflicts | Linked instructor identity, or conservative normalized full-name matches when available, prevent overlapping teaching obligations even in different rooms. | Missing/ambiguous identities require review. Historical co-teacher/placeholder sources cannot seed an individual-teacher preview until resolved. |
| Fixed course schedule | The caller supplies term, dates, days, times and enrollment. Explicit excluded dates are honored in supported semester inputs. | The optimizer moves rooms, not meeting times. Broad season validation is not an official academic calendar. |
| Existing occupancy | Only server-validated current course/meeting identities may release occupancy for replanning. | A historical source ID or old Class Number cannot release a current booking. |
| Unassigned requests | A course with no valid placement remains unassigned with reasons. | The system does not lower enrollment, waive equipment or silently drop constraints to fill every request. |
| Search limit | Deterministic bounded search defaults to 20,000 states. Completed traversal establishes the optimum for the supplied objective; a limit hit discloses that optimality is unproven. | Do not describe a limited result as the fairest possible outcome. Review alternatives and unresolved requests. |
| Human approval | Planning endpoints return drafts and never reserve rooms or write calendars. | A scheduler verifies coverage and approvals before a separate authorized booking process. |

## Exact priority order

The algorithm compares these criteria **in order**, not as a weighted sum. A later criterion cannot compensate for a worse earlier criterion. All policies first maximize the number of feasible assignments.

| UI policy / API value | Order after maximizing assigned count |
| --- | --- |
| Balanced preferences / `balanced` | Minimize worst recorded instructor burden → total current preference misses → ordinary room changes → unused seats. |
| Preserve room continuity / `continuity` | Minimize ordinary room changes → worst recorded instructor burden → total current preference misses → unused seats. |
| Verified teaching continuity / `teaching-continuity` | Minimize missed **confirmed same-instructor/same-course** prior rooms → worst recorded instructor burden → total current preference misses → ordinary room changes → unused seats. |
| Consider pending published history / `historical-evidence` | Minimize missed confirmed same-course prior rooms → worst recorded instructor burden → total current preference misses → missed **pending published** same-course rooms → ordinary room changes → unused seats. |

Ordinary room continuity can include earlier recorded assignments or the current assignment, and is not identical to verified same-course continuity. Multiple qualifying prior rooms form a set; the current criterion does not choose one by recency or frequency. Equal objective vectors use deterministic traversal; there is no rotating entitlement, random lottery or explicit teacher-seniority tie-breaker.

### What “burden” and “preference” mean

For a linked instructor ID, operational burden is the count of deduplicated earlier `AssignmentHistory` rows whose `preferenceSatisfied` is explicitly `false`, plus this draft's unassigned courses or courses missing their recorded preferences. Each current course adds at most one burden miss. `null`/unknown historical satisfaction adds no miss. Same-term, future and unorderable academic terms do not add historical misses; contradictory facts without a unique latest correction are excluded. Name-only unresolved people do not receive fabricated profile preferences or personal burden totals.

The core planner also accepts an optional `historyMisses` starting total in its internal instructor input. This is not a column in the current Prisma `InstructorProfile`; the server passes stored profiles without that field, so the operational starting total is zero. The Agent's instructor-search summary independently reports a historical-miss total; the semester service derives its own target-specific earlier history rather than accepting that displayed total as input.

**Important current boundary:** the fairness calculation does not require an older assignment's `verified`, evidence-source or verification-actor fields. Those fields gate *verified teaching continuity*, which is a different criterion. The department must approve the baseline, evidence threshold, historical lookback/expiry and correction owner before relying on burden comparisons operationally. The 336 imported source observations are stored separately and contribute **no preference debt**.

Current room/building preferences are conjunctive: a room must meet both recorded components to count as satisfied. Explicit request preferences take precedence over linked profile preferences. There is no ranked first/second choice, automatic preference inference from past rooms, or location/walking-distance utility function. Required equipment stays a hard constraint.

## Evidence and identity decisions

| Evidence | Search/display | Room-priority authority | Other consequences |
| --- | --- | --- | --- |
| Confirmed earlier same-course teaching, with verified source/actor/time | Yes | Verified continuity policies can use matched current room IDs. | Does not create a stated preference or universal seniority right. |
| `CONFIRMED` published archive observation | Yes, with original provenance | Matched room can join confirmed continuity for the selected history policies. | Confirmation is a separate review decision; the import does not confirm records. |
| `PENDING` published archive observation | Yes, visibly pending | Only explicit `historical-evidence` opt-in; after fairness and current preferences. | No debt, employee tenure, current occupancy or claim that every scheduled meeting occurred. |
| Historical planning draft | Yes, reference only | None, even if inspectable. | The 52 Spring 2024 entries remain planning artifacts. |
| Rejected, current/future-term or unrelated source | Yes where relevant, with status | None for prior teaching continuity. | No inferred preference or availability. |
| Room evaluation | Dated sourced observations; summaries use current confirmed versions | No automatic allocation score | Ratings never override capacity, equipment or occupancy. Unknown dimensions remain unrecorded. |

The packaged 336 observations start `PENDING`, and the November 26 verification recorded all 336 pending; this source-only audit does not query today's database review state. No department confirmation is asserted here. The import preserves source URL/hash/row/time and raw observations. Reimport does not replace review decisions.

Course identity uses a literal **term + Class Number** for a section within that term. Across terms it uses normalized course code and the exact topic for COMP 79/89/590/790, including honors variants. Explicit cross-list aliases are retained; a shared number or generic special-topic label does not merge distinct subjects. Four-digit Class Numbers are not padded. Reordered full-name tokens can match, but initials/nicknames are not expanded; known same-name people, teams and placeholders do not obtain name-only archive priority. A new app login or missing course history does not establish that someone is new to UNC.

## Concrete acceptance scenarios

These are expected results anchored in existing source/regression cases, not new live executions. Classroom capacities below are the explicit fictional test inventory: FB007 = 30, SN011 = 60. They are not claims about actual department rooms.

| Scenario | Expected behavior | Existing evidence |
| --- | --- | --- |
| Two simultaneous courses have 20 and 50 students; the smaller course previously used SN011. | Place 20 in FB007 and 50 in SN011 when both are otherwise eligible. Two assignments outrank preserving the old room. | `semester-planner.test.ts`: “assigns more courses before preserving a verified prior teaching room.” |
| One teacher requires a projector; their confirmed old room lacks it. | Use another qualifying room or leave the course unassigned. No historical entitlement waives equipment. | “keeps equipment requirements hard when a verified prior room no longer qualifies.” |
| A teacher now prefers FB007 but confirmed same-course history points to SN011. | `balanced` chooses the recorded preference when otherwise equal. `teaching-continuity` can choose SN011 and disclose the preference miss. | “puts verified same-course continuity before preferences only for the selected policy.” This tradeoff needs department approval. |
| Two identified teachers compete for FB007. Teacher B has one explicit earlier missed preference in SN011; A has no recorded debt. | In the test, `balanced` assigns FB007 to B; `continuity` keeps B in SN011. This reflects debt/continuity, not old/new status. | “uses explicit historical unmet preferences to balance one contested room.” |
| A published pending source points to SN011, but the current explicit preference is FB007. | `historical-evidence` keeps FB007 when confirmed continuity and higher criteria are equal. Without opt-in, the pending room has no effect. | “ranks confirmed rooms, current preferences and feasible assignment count before pending rooms”; “uses pending published rooms only … without preference debt.” |
| Two COMP 79 topics share the same course number, or COMP 590H has a different topic. | Keep histories separate; withhold unrelated room priority and ask for the exact topic. | `course-history-identity.test.ts`; `semester-planning.test.ts`: actual COMP 590H different-topic regression. |
| A first-time app user has no recorded preferences/history, or a source says “To Be Announced.” | Missing records remain unknown; no fabricated preference, seniority or reduced workload. Placeholder sources stay reference-only. | “does not infer a new teacher's preferences …”; `historical-evidence.test.ts` actual team/placeholder cases. |
| A loaded export has no busy interval for a room next semester. | A feasible draft can be offered, but coverage remains unknown and requires source verification before booking. | `semester-planning.test.ts`: “keeps future-semester coverage unknown … even after a successful sync.” |

Full test paths: [planner cases](../web/src/lib/semester-planner.test.ts), [service cases](../web/src/services/semester-planning.test.ts), [identity cases](../web/src/lib/course-history-identity.test.ts), [source cases](../web/src/services/historical-evidence.test.ts). The concrete November 26 local API example used actual archive observations for Montek/COMP 541 with mock availability: pending off → FB008; explicit pending opt-in → FB007. It was a draft, not a school reservation.

## Decisions that require department confirmation

| Decision | Proposed baseline to review | Who must confirm / evidence to retain |
| --- | --- | --- |
| Default and continuity precedence | Default `balanced`; other policies deliberately selected. Confirm whether verified prior rooms may outrank current preferences and recorded burden. | Designated department scheduler/policy owner; dated decision and exact order. |
| Fairness ledger | Count only explicit documented misses; review existing baseline totals. Decide whether to require confirmation, how many terms to retain, and whether debt decays or resets. | Scheduler plus policy owner; ledger provenance, lookback and correction procedure. The current code does not enforce a confirmation threshold or expiry. |
| New/returning faculty | Use confirmed affiliation and same-course evidence for description; neutral treatment when unknown. No blanket seniority or reduced teaching load. | Department faculty/workload authority if an actual entitlement or workload policy is desired. It is not derivable from email, login date or archive absence. |
| Pending sources and reviewers | Published pending history is optional advisory evidence; drafts never gain priority. Name who may confirm/reject and resolve identities. | Department data steward; reviewer/actor/time/source and resolution notes. A bulk archive review UI is not delivered by the import routes. |
| Inventory, holidays and coverage | Confirm capacities, teaching eligibility, required equipment, excluded dates and snapshot date/room coverage before booking. | Room inventory owner and scheduler; approved source export and calendar. Decide unknown-category treatment. |
| Equal outcomes and exceptions | Keep deterministic results with explanation; review disputes manually. No unapproved first-weeks freeze, seniority shortcut, rating score or “please everybody” guarantee. | Policy owner; tie/appeal/override process and any future scope change. There is no implemented rotating/lottery entitlement. |
| Execution authority | Draft/export first. Actual reservation requires separate permitted destination and fresh availability checks. | Authorized room/calendar owner; approved target and booking process. Annual CSV is a snapshot, not a live 25Live reservation API. |

Suggested concise review questions for the scheduler:

1. Should confirmed same-course room continuity ever outrank a teacher's current preference and recorded burden, or should Balanced remain the release default?
2. Which records are eligible to count as a past missed preference, who confirms/corrects them, and what is the retention/reset period?
3. Is there any approved new/returning-faculty entitlement or teaching-load policy? If so, supply its exact rule and authority; do not infer it from first login.
4. Who will review the 336 observations, resolve ambiguous people/topics, and certify inventory/date coverage for actual scheduling?
5. Who decides ties/exceptions and gives final booking approval?

Record answers with decision owner, date, chosen policy/order, source and acceptance outcome. Until those answers exist, label this document **Engineering baseline — awaiting departmental approval**.

## Closeout status

Completed in this review: exact implemented policy matrix, evidence/identity boundaries, realistic acceptance scenarios, explicit limitations and ready-to-use policy questions. No new policy behavior was introduced.

Can complete through engineering verification now: demonstrate the four policies against controlled competing-teacher cases; verify exact-date conflicts, exports and source explanations; exercise real-model tool orchestration against authorized data; package the chosen baseline and recorded test results. Parent integration owns those executions.

Cannot claim complete without external decisions/access: institutional approval, real faculty preference/affiliation confirmation, review of pending observations, certified current occupancy/calendar coverage, actual school reservations and teaching-workload allocation. These remain explicit handoff items rather than assumed approvals.
