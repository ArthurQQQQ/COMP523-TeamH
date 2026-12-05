# Client walkthrough and meeting acceptance — December 4, 2026

The customer walkthrough uses the isolated local review environment. Calendar opens first. Faculty and Administrator are separate fictional accounts in this environment. The native UNC login implementation still needs departmental sponsorship and IAM registration before institutional acceptance.

## Meeting requirements and disposition

The supplied meeting transcript is evidence of discussion. It does not itself approve a school write, subscription, employment-priority rule or public publication. The original transcript stays outside Git.

| Meeting item | Implemented behavior | Acceptance / remaining decision |
| --- | --- | --- |
| Calendar first; inspect course details | Calendar, room/time search, week view, enrollment/capacity and source details | Rehearsal uses fictional current occupancy. |
| Yearly school CSV input | Preview, validated import, term-scoped Class Numbers, source provenance and repeat-import deduplication | Original ITS CSV sent to Taeyoon is still needed. |
| School course priority | Imported school occupancy blocks conflicting new room proposals/local reservations | Existing school-vs-local disagreements remain for review. Automatic displacement/cancellation needs a department policy. |
| Faculty preferred rooms and times | Own-profile rooms, buildings, features, notes and structured weekday/time windows | Time windows use America/New_York and add advisory mismatch warnings. Fixed course times do not move. |
| Report all preferences | Staff-only CSV/JSON, including all stored profiles, room names/IDs and time windows | This is the workspace roster, not an inferred UNC directory. |
| Admin conflict notification | In-app Scheduling alerts, manual and visible-page minute refresh, source details and Calendar resolution link | Email/push delivery is not enabled. |
| Historical room continuity | Source review, confirmed continuity and explicit pending-published-history opt-in | Rejected records and planning drafts get no room priority. |
| Politics / competing teachers | Explicit policies, hard feasibility, maximum assignments, fairness, preferences, continuity and seat fit | No automatic seniority ranking. Confirm the meaning, evidence and exceptions before adopting such a rule. |
| Special-topic identity | Class Number is term-scoped; cross-term identity preserves course code and exact topic | Identical COMP 79 codes do not merge different topics. |
| 25Live iCalendar | Verified SN011 room subscription and on-demand feed import into source-labeled availability evidence | One verified room. Event-only feed cannot prove setup/takedown, pending/private completeness or absence of conflicts. |
| Atom subscription | Adapter rejects unsupported non-iCalendar payloads honestly | No verified timed Atom contract, so no Atom occupancy claim. |
| Natural-language Agent | Chinese/English read tools, explicit identities, bounded validated calls and room drafts | See dated actual-provider receipt. Free services can throttle/time out; use the disclosed More tools fallback. |
| Reservation | Existing role-scoped local booking create/edit/cancel, conflict checks and audited Google adapter | The Agent itself stays read-only. Official calendar writes need an approved account and target, with separate readback acceptance. |
| Refresh from email | Reviewed manual annual/periodic CSV intake works | An automated mailbox pipeline needs a named mailbox, consent, approved permissions and attachment review rules. |
| Final course handoff | Client slides, demo instructions and offline walkthrough prepared | Team must record its narrated final presentation, publish verified links and complete Ethics 2 and confidential individual reports. |

## Ten-minute client rehearsal

1. Open the demo and choose **Continue as demo faculty**. Calendar opens. Show the date/room search, then a course detail and its source. In a second session choose **Continue as demo administrator** and show the additional planning and administration views.
2. Faculty: **More → My teaching profile → Add preferred time**. Choose Monday and Wednesday, type 09:00–11:00, choose a preferred room and save. Reload the page and confirm the values. Staff: **More → Instructor preferences, room records and history → Export all preferences CSV**. Confirm the saved window appears.
3. Assistant: ask `查询2026FA的COMP211，列出时间、房间、人数和数据来源。` Show the response and completed tools. Do not attach a CSV. If the provider fails, say that it failed, then use **More tools → Search courses** and the stored term explicitly.
4. Ask `查询2026FA的COMP110，解释它的教室冲突，并给出双方来源、重叠日期和时间。` The constructed demo conflict is SN014 on October 5, 2026, with COMP110 09:05–09:55 and a Google fixture 09:00–10:00. Review both sources rather than deleting by name.
5. Ask `查询SN011在2026-12-03 12:00–12:30是否有空，显示来源和抓取时间。` The actual verified iCalendar contains an overlapping 12:00–15:00 event. The portal shows 11:50–15:10 occupancy. Ask about 15:00–15:15 to demonstrate that the feed cannot establish a safe free interval. Do not claim the recording proves tomorrow's live status.
6. **More → Yearly CSV import**: select the year and the clearly fictional department example. Preview its rows, term and dates. An explicit **Import reviewed CSV** action writes the reviewed file. Repeating it should not create duplicate records. Preserve the original ITS layout when the approved file arrives.
7. Search historical evidence for `COMP541 Montek`. Show source, pending label and original term. Confirming an observation does not establish a teacher preference or employment seniority.
8. Preview a hypothetical target: `2027SP`, 20 students, Monday/Wednesday/Friday, 13:25–14:15, January 11–15, 2027. Explicitly opt into pending published history. Read the proposed room reasons and unresolved items. Open **Details → Download CSV** to export the review. No official room reservation occurs.
9. Staff: open **Scheduling alerts**, inspect both sides, then show the Calendar resolution path. Use the role-scoped **Reserve a room** dialog only for fictional disposable local bookings. State the actual local/sync status shown by the result.
10. Ask the customer to confirm data refresh ownership, source priority and exceptions, the default allocation policy, ONYEN sponsor/host, and the approved Google Calendar pilot target. Record the actual answers after the meeting.

## Technical explanation

The language model chooses bounded server tools. The server validates identity, role, arguments, current-request IDs and source scope. Tools read PostgreSQL or invoke the deterministic room planner. The model's final prose does not create authoritative facts or authorize writes.

The room planner preserves course times and enumerates actual meeting dates. Capacity, required equipment, classroom category, existing room occupancy and teacher conflicts define feasible candidates. It searches constrained requests first, seeds a valid draft, then compares complete plans lexicographically under the selected policy. A search-budget stop preserves the best valid draft and explicitly leaves optimality unproven. See the [algorithm and preference audit](2026-12-03-meeting-admin-preferences-audit.md).

## iCalendar operating instructions

Use **25Live → Locations → verified room → More Actions → Subscribe → View iCal feed**. Record only the location ID observed on that room's page. Do not enumerate nearby IDs. An operator can use the [documented iCalendar importer](25LIVE_AVAILABILITY.md) on an authorized download or explicitly allowlisted HTTPS URL. It produces a private source-scoped snapshot, not an automatic booking feed. Keep subscription URLs/raw calendar files outside Git and slides. A school session and a public successful GET do not by themselves approve broad reuse or production availability decisions.

## Course delivery checklist

Verified against the Fall 2026 official pages on December 3. Final hand-in is **Sunday, December 6, 2026, 11:59 p.m. Eastern**. The [final presentation](https://www.cs.unc.edu/~stotts/COMP523-F26/finalPres.html) asks for a team presentation video and supporting PPT, aiming for 15 minutes, showing working software, platform, final architecture and lessons learned. [Client videos](https://www.cs.unc.edu/~stotts/COMP523-F26/cliVid.html) cover step-by-step access, setup and use. [Hand-in](https://www.cs.unc.edu/~stotts/COMP523-F26/handin.html) requires the complete team website, downloadable code/install instructions, slides and videos. Ethics 2 belongs on the team website. Individual reports are confidential and stay off the public site. Do not invent contributions or the $100 allocation.

The offline walkthrough uses two edited silent chapters of actual local interactions, not a recorded team presentation or proof of client acceptance. Add the team's own narration and verify hosting links before publication. Nothing in this preparation sends email, submits the SSO form, publishes the website, provisions a school account or writes an official calendar.
