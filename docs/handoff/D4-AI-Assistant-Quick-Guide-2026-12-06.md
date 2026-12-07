# D4 AI Assistant quick guide

ScheduleSync · Team H · December 6, 2026 · Merged baseline 8dd6042

This guide covers merged baseline <b>8dd6042</b>, combining the team handoff with the Agent. ScheduleSync helps faculty check room openings and explain conflicts. Scheduling staff can also draft room assignments, review faculty reports, and maintain the term plan. Calendar is the default workspace. Open <b>Assistant</b> for a question.

## Start the packaged rehearsal

Install Node.js 22 or newer and start Docker Desktop. From the extracted source folder, run <b>npm run setup</b> once. Then run <b>COMP523_DEMO_ASSISTANT=true npm run demo</b> in a macOS, Linux, or WSL terminal.

Open <a href="http://localhost:3000/demo" color="#245F8B">http://localhost:3000/demo</a>. Choose <b>Continue as demo faculty</b> for the first two examples. The opt-in snapshot supplies training openings. Restart the demo to refresh an expired snapshot.

The three examples below work through validated tools without a model key. A deployment configured with OpenRouter also supports model-led conversations. Keep any production credentials in the approved secret store.

## Find the next opening in a known room

> When is SN011 next free for 30 minutes?

Paste the prompt into <b>Your request</b> and click <b>Send</b>. Read the earliest <b>Candidate openings</b> row. The recorded rehearsal returned 10:00–10:30 a.m. Eastern on December 7. The <b>Open booking form</b> link fills the room, date, and time for review. Verify live availability and local booking rules before confirming.

## Find rooms from a month and headcount

> Find a room for 35 people in November 2027.

Click <b>New conversation</b>, paste the prompt, and click <b>Send</b>. The result compares distinct rooms and their dates, times, and seats. The training example lists SN284, FB007, and SN011. Without supplied hours or duration, this query checks 30-minute periods from 9 a.m.–5 p.m. Eastern. Include an explicit year for month searches.



## Draft a room from a proposed course schedule

Return to the demo role picker and choose <b>Continue as demo administrator</b>. Open <b>Assistant</b>. Paste the complete prompt below into <b>Your request</b> and click <b>Send</b>.

> Find the best classroom for COMP 541 with Montek Singh in Spring 2027. It has 20 students and meets Mondays, Wednesdays, and Fridays from 1:25 PM to 2:15 PM, 2027-01-11 to 2027-01-15. Use pending published history.

Open <b>Why this room?</b> under <b>Proposed rooms</b>. The fresh rehearsal selects FB008, with 21 seats for 20 students, and checks the three requested meeting dates. These dates and enrollment are proposal inputs. Matching approved history and explicit preferences can change the ranking. Pending published history contributes only after opt-in. Review the draft and coverage before scheduling.

Staff can also click <b>Plan rooms → Use example</b> to edit an example request. For several course sections, use the CSV option under <b>More tools</b>. A Faculty account has query access and its own eligible booking actions. Staff permission is required for semester allocation.

## Explain a conflict and send a short report

Choose <b>Explain a conflict</b>. Enter a course section such as <b>COMP 301-001</b> and its term, <b>2026FA</b>, then click <b>Find conflicting course</b>. Review affected dates and <b>Same-time room alternatives</b>. Choose an alternative and click <b>Preview report</b>. Add a brief note and review the summary before selecting <b>Send to scheduling staff</b>.

Scheduling staff open <b>Requests</b>, inspect the short report, and open conflict resolution. Source identifiers and private-event details are projected according to the account role. Official Registrar course changes use the linked ConnectCarolina or Formstack process for the applicable deadline.

## Keep the data current

Administrators can preview and confirm the annual department CSV import. Term-planner staff can paste sheet rows or review the configured <b>Plan Input</b> tab. Saved application changes publish the generated <b>Plan</b> tab when authorized publishing is enabled. Faculty preferences and linked instructor profiles are maintained under <b>Courses</b>. Historical observations retain their provenance and review state.

For deployment, calendar mapping, ONYEN onboarding, and data-source configuration, use the <a href="https://github.com/ArthurQQQQ/COMP523-TeamH/tree/8dd60428df824b2947dbef5edebd4b6a458d59c3/HANDOFF.md" color="#245F8B">full handoff guide</a>. For the three prompts and suggested narration, use the <a href="https://github.com/ArthurQQQQ/COMP523-TeamH/tree/8dd60428df824b2947dbef5edebd4b6a458d59c3/docs/handoff/assistant-recording-guide.md" color="#245F8B">recording guide</a>.

Room openings are scoped to recorded source coverage. Staff approval and current availability determine an operational booking. Institutional identity, live 25Live access, and department calendar permissions require their respective approvals.
