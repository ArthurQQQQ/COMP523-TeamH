# Prior COMP 523 projects and the final delivery benchmark

Checked November 27, 2026. Sources are the prior teams' own sites and public repositories plus the current instructor's Fall 2026 pages. This is an artifact review, not a rerun of their applications, an assessment of their grades, or a ranking of every past team. Website text and README feature claims do not prove end-to-end acceptance.

## Four representative projects

| Project | What the public artifacts show | Delivery evidence and limits | What our project should learn or demonstrate |
| --- | --- | --- | --- |
| **Spring 2025 Team O — UNC CS Course Scheduler**, also for Montek Singh | Python/PuLP scheduling from faculty qualification/preference, response, course-capacity and room spreadsheets. Its scope includes assigning instructors to courses, time patterns and rooms. Outputs include schedule, unassigned/missing-data reports and Google Calendar import CSVs. | Public code, documented input templates, local setup/run instructions, final slides/video and a separate run-code video. Handoff lists a GUI/web interface, university APIs and better diagnostics as extensions. No functional rerun was performed. | The closest predecessor. Our calendar workbench, responsive forms, source/review labels, exact-date conflict explanations and conversational tools provide a clear workflow improvement over spreadsheet/CLI operation. Their instructor/workload assignment scope is broader than our current room allocation; do not claim to supersede that capability. |
| **Fall 2025 Team H — Agentic AI Project Investigator** | FastAPI/Angular ReAct-style agent with tool discovery; its final handoff also documents a CLI for rubric checks and actual Git-history inspection. | Public repository, final video/slides and three setup/run/use videos. The final handoff explicitly describes local hosting and no authentication layer. It requests client-controlled model credentials. Repository and documentation were inspected; graders and videos were not executed. | Show real tool selection, multi-step evidence and a reproducible credential/setup path. Our existing role checks and source-backed scheduling evidence can be concrete distinctions. Merely adding “Agent” is not novel relative to this prior team. Earlier meeting debugging notes do not negate their later final artifacts. |
| **Fall 2025 Team F — VCIC Online Scoring** | Mobile voting/scoreboard application backed by Google Sheets, with a browser workflow for judges and event administrators. | Public repository, presentation recording/slides, separate demo, client/user guide, explicit hosting/account ownership and sample Vercel links. The sample scoreboard returned HTTP 200 but displayed **Error loading scoreboard** during this check; the public link is deployment evidence, not proof that its current backend works. | Match the completeness of the handoff: one clear landing page, install instructions, ownership, credentials, costs, user guide and actual recorded demo. Our current local tests do not replace a client-usable final package. |
| **Spring 2025 Team K — NeuroChat** | Next.js/FastAPI multilingual health-assistant project; repository describes Gemini integration, Docker/manual startup and Promptfoo evaluation configurations. This report makes no medical accuracy claim. | Public repo, final presentation links, client setup page, detailed Docker/manual/campus deployment instructions and a UNC Cloud Apps link. The campus URL returned HTTP 200 with a SPA shell; model/backend functionality was not verified. | Provide both an easy reproducible startup and explicit model evaluation cases. Existence of test configuration is not a passing test result; use actual outputs and failure cases in our presentation. |

Primary references: [Team O project](https://tarheels.live/teamo/), [Team O code](https://github.com/hashunc/UNC-CS-Course-Scheduling-mk2), [Team O handoff](https://tarheels.live/teamo/documentation-plan/), [Team O presentations](https://tarheels.live/teamo/presentations/); [Team H project](https://tarheels.live/comp523teamh/), [Team H code](https://github.com/brakower/Team-H), [Team H final handoff](https://github.com/brakower/Team-H/blob/main/CLIENT_HANDOFF_PLAN.md), [Team H client videos](https://tarheels.live/comp523teamh/client-videos/); [Team F final deliverables](https://tarheels.live/comp523f25teamf/final-deliverables/), [Team F handoff](https://tarheels.live/comp523f25teamf/d5-code/), [sample scoreboard checked](https://vcic-scoring-system.vercel.app/scoreboard/2026-mba-vcic-at-unc); [NeuroChat code](https://github.com/vmurlidhar/s25teamk), [NeuroChat handoff](https://tarheels.live/s25teamk/d5-hand-off-plan/), [NeuroChat client setup page](https://tarheels.live/s25teamk/client-setup-video/), [campus app checked](https://neurochat.apps.cloudapps.unc.edu/).

## A defensible claim about our project

The strongest comparison is to Team O: we can demonstrate a scheduling workbench that makes the loaded schedule, course identity, historical source, review status, conflict dates and allocation rationale visible to a scheduler through an English desktop/mobile interface. The 336-source archive, explicit use of pending evidence and user-grounded Agent tool execution are specific, reviewable differences. These statements describe our local implementation; they are not proof of institutional adoption or universal superiority.

Our November 26 [verification record](VERIFICATION-2026-11-26-HISTORICAL-EVIDENCE.md) records 770 ordinary tests, six explicit database checks and 86 Chromium/Firefox scenarios. Those counts are evidence of that run, not a fair numeric comparison to other projects' test quality. No tests were run in this research task. Real-model results, model availability and final release checks belong to the current closeout run.

To make the improvement obvious in the final demo, demonstrate one connected workflow:

1. Find a specific course/topic or professor without a CSV request form.
2. Inspect the historical room and the original source, including Pending review and reference-only drafts.
3. Provide the actual target schedule and enrollment. Show the default room draft.
4. Explicitly opt into pending published history and show the different room and its reason. Also show a conflicting/undersized room rejected.
5. Show an ambiguous special-topic/instructor query asking for clarification rather than choosing silently.
6. Export the same explained draft and show that no live reservation was submitted.

This provides a stronger case than adding unapproved seniority rules or claiming the free model/CSV snapshot guarantees present availability. Instructor workload assignment and live campus API access remain separately scoped capabilities.

## Current official final requirements

Fresh HTTPS retrieval of the instructor's Fall 2026 pages succeeded on November 27. Raw HTML and extracted text are stored outside the repository in `/Users/arthur/Desktop/Codex-Traces/COMP523/2026-11-27-closeout/research/`. The web search tool could not open these pages directly, so they were retrieved read-only through Python's standard HTTPS client.

| Requirement | Verified instruction |
| --- | --- |
| Final deadline | **Sunday, December 6, 2026, 11:59 p.m.**, interpreted in the course's Chapel Hill time zone (America/New_York). |
| Team presentation | Aim for **15 minutes**; submit a presentation video and supporting PPT deck on the team website. Include working software, audience/problem, platform/tools, final architecture and lessons learned. |
| Team website | Link completed deliverables, downloadable packaged code with unpack/install instructions, meeting/supporting records, midterm/tech-talk/final materials and client-video links. |
| Client videos | Step-by-step access, setup and usage; several short videos are acceptable. Link them on the team site and send the links to the client at the actual handoff. No email was sent by this research task. |
| Individual report | One confidential email per person to the appropriate section address; reflection plus a justified allocation of $100 across the team, including oneself. Keep this off the public website. |
| Earlier milestones | Test plan: end of week containing November 4; documentation plan: end of week containing November 11; handoff plan: end of week containing November 18. These EOW entries do not name an exact day/time. |

Sources: [official calendar](https://www.cs.unc.edu/~stotts/COMP523-F26/calendar.html), [final hand-in](https://www.cs.unc.edu/~stotts/COMP523-F26/handin.html), [final presentation](https://www.cs.unc.edu/~stotts/COMP523-F26/finalPres.html), [client videos](https://www.cs.unc.edu/~stotts/COMP523-F26/cliVid.html).

**Course completion and production deployment are different acceptance levels.** The official client-video page describes an install appointment as a suggestion, not a requirement, and permits a client-agreed email/Zoom handoff. It does not require every project to have a public production service or institutional SSO. Our team's final scope still needs an explicit, truthful handoff statement: what runs, what the client has received and accepted, what data/model setup is needed, and what remains outside the agreed delivery. No client approval, production deployment or submitted course artifact was inferred from a local implementation or a published link.
