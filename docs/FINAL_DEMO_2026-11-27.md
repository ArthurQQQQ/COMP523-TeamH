# Final presentation and client recording guide

This is the team's English recording script and run sheet for the November 27 candidate. The supporting editable deck is **ScheduleSync-final-review.pptx**. It is a review copy. The team still needs to record and review its presentation, host the recording and slides, and verify the public links. No final team presentation, client acceptance or submission is asserted by this guide.

The official course asks for a video of the team presenting with supporting PPT slides and says to aim for 15 minutes. It does not explicitly say every member must speak. Agree presenters with the team rather than inventing assignments. Client videos separately explain access, setup and use. An in-person installation appointment is suggested, not required.

Sources: [final presentation](https://www.cs.unc.edu/~stotts/COMP523-F26/finalPres.html), [client videos](https://www.cs.unc.edu/~stotts/COMP523-F26/cliVid.html), [final hand-in](https://www.cs.unc.edu/~stotts/COMP523-F26/handin.html). Final hand-in is **Sunday, December 6, 2026 at 11:59 p.m. Eastern**. Individual reports remain confidential and off the public website.

## Recording environment

Use the approved local demo database and the current candidate. The November 27 instance used `http://127.0.0.1:3019`. Confirm that the connection label shows the configured free model and that each request produces actual tool activity. Use an ordinary browser tab with the exact address. Avoid relying on manually typed malformed URLs or stale browser tabs.

The free model configuration is described in [the Agent guide](CONVERSATIONAL_AGENT.md). It uses the owner's approved zero-credit key from the OS credential store. Do not show API credentials, verification codes, unrelated mail, account billing screens or private calendar details in the recording.

Label the dataset precisely throughout:

- The 336 archive observations are real official public sources, all pending review. Fifty-two planning drafts remain reference-only.
- The present room inventory, current occupancy, example teachers and conflict case are local demo fixtures.
- The entered 2027 target schedule is a hypothetical request supplied for the demonstration.
- The real model calls and deterministic planning execution are genuine. No room is reserved.

## Fifteen-minute run sheet

The timings below total **900 seconds**. They are rehearsal allocations, not a claim about an already-recorded video's duration. Keep the slide deck available during screen sharing. The software walkthrough is the main evidence, with slides supporting the explanation.

| Time | Slide | On screen |
|---|---|---|
| 00:00–00:30 | 1. ScheduleSync | Title and team introduction |
| 00:30–01:15 | 2. The scheduling decision | Users and department decisions |
| 01:15–02:15 | 3. The daily workflow | Calendar, Courses, Semester and Assistant navigation |
| 02:15–03:15 | 4. Room and course calendar | Capacity search and a stored course detail |
| 03:15–04:15 | 5. Yearly CSV input | Fictional template, year selector and preview |
| 04:15–05:15 | 6. Course identity across terms | Special topics, Class Number and source row |
| 05:15–06:45 | 7. Real Chinese Agent call | Actual free-model query and tool activity |
| 06:45–07:45 | 8. Conflict explanation | Exact overlap, source identities and date |
| 07:45–09:15 | 9. Allocation policy choices | Policy order and one competing-teacher example |
| 09:15–10:15 | 10. Historical room evidence | Pending-history opt-in and FB007 reason |
| 10:15–11:15 | 11. Preferences and room feedback | Versioned observation and export workflow |
| 11:15–12:15 | 12. Final system architecture | Actual implementation layers |
| 12:15–13:15 | 13. Executed verification | Dated tests and real provider evidence |
| 13:15–14:15 | 14. Comparison with earlier work | Same-client Team O and scope differences |
| 14:15–15:00 | 15. Handoff and remaining decisions | Deliverables, policy owner and real data |

## English narration and screen actions

### 1. ScheduleSync, 30 seconds

**Narration:** “Our project is ScheduleSync, a classroom planning workbench for the UNC Computer Science department. We bring course records, room information, conflict evidence and a planning assistant into one review workflow. Today we will show what the software actually does, the evidence behind a recommendation, and the decisions that the department still owns.”

**Action:** Introduce the actual presenters. Use real names and contributions agreed by the team. Do not claim absent members participated in this recording.

### 2. The scheduling decision, 45 seconds

**Narration:** “A scheduler has to make several checks before assigning a room. The room must fit the class and its required equipment. It must work on the actual meeting dates. The teacher may have a stated preference or a documented history of teaching that course in a particular room. Other teachers can compete for the same room. Our system makes those facts and tradeoffs visible, so a scheduler can review a proposal instead of guessing why the software chose it.”

**Action:** Point to the users and the final reservation authority. Explain that the tool supports a human decision.

### 3. The daily workflow, 60 seconds

**Narration:** “The workbench has four main views. Calendar shows loaded room and meeting records. Courses holds imports, instructor preferences and evidence. Semester produces a batch room draft. Assistant lets the scheduler query the same records in natural language. The yearly CSV path is useful when ITS provides a dated export. The imported snapshot keeps its scope and date. A missing busy interval is not sufficient evidence that the room is currently available.”

**Action:** Open each navigation item briefly. Return to Courses. Show the data-source label and coverage status. Use the phrase ‘loaded schedule’ when discussing occupancy.

### 4. Room and course calendar, 60 seconds

**Narration:** “Here we can search the loaded room inventory and filter by capacity. A course detail retains the section, term and source information. The calendar helps the scheduler inspect the actual record that a later recommendation uses. This local recording uses demo occupancy, and the interface labels that fact. For institutional use, the department must supply the approved export, confirm inventory and identify the dates and rooms it covers.”

**Action:** Search a room and a minimum capacity. Open a stored course. Show a room or course detail and its source. The slide's calendar image is a dated midterm screenshot; use the current live page for the demonstration.

### 5. Yearly CSV input, 60 seconds

**Narration:** “The yearly import first asks for a year and a CSV file. It validates the file and produces a review preview. Only the reviewed content can be imported. If I change the year or replace the file, the old review becomes invalid. Re-uploading a year preserves stable identities and local corrections. Prior years remain available. The importer also preserves records missing from a later snapshot for explicit review, rather than silently deleting them.”

**Action:** Use the clearly marked fictional three-row template unless an authorized real ITS file has arrived. Demonstrate preview, then stop before importing if changing the recording database would distract from the demo. Explain the explicit import action rather than claiming this preview already saved data.

### 6. Course identity across terms, 60 seconds

**Narration:** “A course code alone is not always a unique subject. COMP 79 and other special-topic courses can reuse a code for very different topics. Within a source term, a Class Number identifies a particular section. Across terms, the historical match uses the normalized course code and the exact special topic. We preserve literal identifiers, including older four-digit values. We also preserve explicit cross-list declarations and the original source row, so an alias does not erase the evidence that supports it.”

**Action:** Search COMP541 Montek. Open the 2023SP source details and show Class Number 3362. Explain a special-topic example without merging unrelated records or inventing a new Class Number.

### 7. Real Chinese Agent call, 90 seconds

**Narration:** “This is a real model connection through OpenRouter's free model endpoint. The server still controls the tools and supplies the facts. The model interprets the request and chooses a bounded operation. It cannot invent an instructor ID or a current schedule and have the server treat that as a verified record. Here I will ask in Chinese, without attaching CSV. Watch the completed tools and the structured result.”

**Action:** Enter `查询2026FA的COMP211，列出时间、房间、人数和数据来源。` Wait for **AI responded**. Show the returned course card and tool activity. The documented result is one COMP211 record, 70 students, FB009, MWF 10:10–11:00. The model is `baidu/ernie-5.5-flash-preview:free`. Explain that the November 27 key metadata reported zero cumulative cost. Do not show the key or billing screen.

### 8. Conflict explanation, 60 seconds

**Narration:** “Now I can ask a follow-up without repeating the term. The assistant searches the course and requests conflict evidence. It returns both source records, their room and time intervals, and the concrete overlapping date. That distinction matters: two records with similar names are not automatically duplicate reservations, and an overlap is not an instruction to delete either booking.”

**Action:** Ask `同学期COMP110的conflict是怎么回事？请给出双方来源、具体重叠日期和时间。` Show the demo overlap on 2026-10-05 in SN014: COMP110 from 09:05–09:55 and the Google fixture colloquium from 09:00–10:00. Say ‘this deliberately constructed demo conflict,’ not ‘this is today's actual school conflict.’

### 9. Allocation policy choices, 90 seconds

**Narration:** “The planner first enforces room eligibility, capacity, equipment and recorded room or teacher conflicts. It then maximizes the number of assigned requests. The selected policy decides how to compare the remaining feasible plans. Balanced emphasizes recorded burden and explicit preferences. Room continuity favors keeping existing rooms earlier in the comparison. Verified teaching continuity favors a confirmed prior room for the same instructor and course or topic. The historical-evidence policy adds pending published rooms as a later advisory criterion. These are visible tradeoffs rather than an implicit rule that older faculty always win.”

**Action:** Show the policy selector and the included competing-teacher fixture if available. Explain that maximizing assignments can require moving a smaller course from a room needed by a larger course. The department still needs to approve the default, fairness-ledger eligibility and lookback period, ties and exceptions. First login and missing history do not establish new-faculty status. Teaching-workload assignment and a blanket reduced load for new faculty are outside the implemented room-planning scope.

### 10. Historical room evidence, 60 seconds

**Narration:** “The archive contains 336 official-source observations. All remain pending review, and 52 planning drafts are reference-only. Montek Singh's three published COMP541 records show FB007. To make a new-term proposal, I must provide an actual target schedule and enrollment. The system does not copy the old Class Number or meeting pattern into the new request. Pending published history affects the draft only after I explicitly enable it.”

**Action:** Use the exact request below, then expand **Why this room?**:

`请为Montek Singh的COMP541预览2027SP教室：20人，周一、周三、周五，13:25–14:15，2027-01-11至2027-01-15。使用待审核的已发布历史资料。只生成草案并解释理由。`

The actual November 27 free-model result proposed FB007. Reasons include 50 seats for 20 students, three checked meeting dates in the loaded schedule, and pending historical continuity. Keep the pending status and draft-only notice visible.

### 11. Preferences and room feedback, 60 seconds

**Narration:** “Stated preferences and historical room use are separate facts. Faculty can change preferences only through their linked profile. Room feedback records dated observations, sources and confirmation. A correction adds a new version while retaining the earlier one. Current confirmed versions contribute to the displayed summaries. An unknown dimension remains unrecorded. Ratings currently support review and handoff; they do not become an automatic allocation score.”

**Action:** Show a fictional observation and its retained correction where the demo fixture supports it. Otherwise show the fields and export controls without inventing a rating. Explain CSV or JSON export and the difference between the latest records visible on screen and the full historical export.

### 12. Final architecture, 60 seconds

**Narration:** “The current application uses Next.js and React for the web workbench, PostgreSQL through Prisma for records and evidence, and Auth.js for identity and role boundaries. The Agent calls server tools. Those tools validate the user, arguments and source scope before reading records or invoking the deterministic planner. OpenRouter provides the language model. CSV and optional source adapters supply scheduling information. The demonstrated server runs locally; institutional hosting and real UNC identity acceptance are separate deployment decisions.”

**Action:** Use the architecture slide. Name the final packages and their responsibility rather than listing every implementation detail. Explain that API and model access do not automatically grant permission to reserve rooms or write calendars.

### 13. Executed verification, 60 seconds

**Narration:** “We keep dated verification records so the audience can tell what was actually run. The latest ordinary suite recorded 787 passing tests. Four real HTTP model workflows and four recorded Chromium model workflows passed. The ordinary Chrome historical-preview workflow also passed. The dedicated model key reported zero cumulative cost. The earlier database and cross-browser suites have their own dates and counts. A release check should use the exact packaged candidate, and a test result from an older version should not silently certify a later archive.”

**Action:** Use the latest final release attestation if root has produced it after this script. As of this script, six explicit database tests and 86 Chromium/Firefox scenarios last passed November 26 before the free-model increment. The free increment passed lint, TypeScript and production build. Do not add incomparable counts together or claim the tests verified institutional occupancy.

### 14. Earlier work and lessons, 60 seconds

**Narration:** “The Spring 2025 Team O project served the same client, Montek. It used spreadsheets and a Python/PuLP solver and covered instructor and course workload assignment as well as rooms. Our contribution is a browser review workflow with source status, exact conflict explanations and natural-language access to stored evidence. We do not claim to cover their complete workload-allocation scope. The main lessons were to separate evidence from preference, keep course identity explicit, and treat missing coverage as uncertainty. Those distinctions improved both the algorithm and the user interface.”

**Action:** Point to the comparison table. Refer to the linked prior project and repository. Avoid claims that all earlier teams had weak projects or that adding the word Agent alone establishes superiority.

### 15. Handoff, 45 seconds

**Narration:** “The local software and free Agent are ready for review. The course hand-in includes the runnable package, documentation, final slides and team recording, and client access, setup and usage videos. For actual department scheduling, we still need approved current data, an agreed policy owner and the appropriate service access. A real availability attempt reached an authorization boundary, so we retained Unknown and did not book anything. The handoff preserves those open decisions rather than treating them as completed approvals.”

**Action:** Show the actual release link and its checksum once available. State the remaining institutional decisions accurately. End before the 15-minute target, then review audio and public links with the team.

## Existing real-model screencast

`Agent-real-free-model-four-workflows.webm` is an actual automated Chromium recording of the free-model course search, contextual conflict explanation, historical query and historical room-preview scenarios. The recording uses demo current occupancy and genuine pending public history. The model requests were real and the browser test did not intercept them. This is a usable walkthrough asset for the client usage recording; it is silent and does not replace the required recording of the team presenting. Review its screen legibility and add the team’s explanation before publishing a client video.

## Short client videos

These are recording outlines. They are not yet published videos or proof that a client installed the system.

### Access, approximately two minutes

1. State the agreed host or the documented local-demo route.
2. Show the correct URL and source mode. Label a local demo administrator accurately.
3. Explain the viewer, faculty, scheduler and administrator roles using the approved access guide.
4. If institutional sign-in has not passed acceptance, say so and stop before presenting a mock login as UNC SSO.
5. Show where the user finds the manual and the real support contact once the department supplies one.

### Setup, approximately five minutes

1. Unpack the exact release and show its manifest/checksum.
2. Use the README's supported Node/PostgreSQL environment and lockfile.
3. Configure the explicit database through the operator's secret store. Do not record secrets.
4. Apply migrations. Seed only a disposable demo database for the fictional walkthrough.
5. Start the local demo, check source labels, then show the build/start instructions for an approved host.
6. Demonstrate the free-model configuration using placeholders and the existing credential store. Do not expose API keys.
7. Explain the separate ownership of database, backups, identity registration and live-service permissions.

### Daily use, approximately four minutes

1. Search a course, inspect source identity and an exact-date conflict.
2. Preview an annual CSV and show repeat-import behavior in the disposable recording database.
3. Read a published historical source and its pending label.
4. Run a Chinese Agent request, select a policy deliberately, and inspect the actual completed tools.
5. Expand the proposed room reasons, review unresolved requests and export CSV/JSON.
6. End with the draft-only status and the agreed process for a human reservation decision.

## Recording acceptance

- Review the actual recording length, narration, readable screen text and final data labels.
- Verify the slides' cited facts against the final candidate and update dated results after any further implementation.
- Keep API keys, email verification codes, unrelated inboxes, private evaluations and confidential individual reports out of public media.
- Host the actual team recording, supporting PPT and client videos, then open each public link in a separate session.
- Record publication URLs and client handoff status only after those actions happen. The project instructions permit preparing email drafts; sending the client links requires its own explicit authorization.
