# COMP 523 Team H delivery plan

November 27 update: the current candidate includes yearly CSV import, 336 pending historical observations and real Chinese Agent tool orchestration on an explicitly zero-cost OpenRouter model. See [fresh free-Agent verification](VERIFICATION-2026-11-27-FREE-AGENT.md), [policy review](POLICY_REVIEW_2026-11-27.md) and [closeout register](CLOSEOUT_2026-11-27.md). Course delivery requires a runnable package, documentation, website materials and videos. Public production deployment and real UNC SSO are separate items for client-scope acceptance, rather than universal course prerequisites.

November 24 implementation update: course identity, exact-date conflict evidence, instructor records,
room metadata and bounded policy planning are implemented locally. See the [current handoff](AGENT_COMPLETION_2026-11-24.md)
and [current verification](VERIFICATION-2026-11-24.md). Public-site publication, client acceptance and
production release remain separate deliverables. The dated milestones and earlier demo below remain
the delivery checklist.

Status as of November 16, 2026: this is a review copy for the team, coach, and instructor. The local development copy runs the calendar, course browser, and semester planning workflow against a demonstration database. The department deployment, access approvals, and course submission status still need confirmation.

## Course milestones

| Deliverable | Fall 2026 deadline | What Team H needs to publish or hand over |
| --- | --- | --- |
| Test plan | End of the week containing Nov 4 | Test scope, actual results, and steps for reproducing them |
| Documentation plan | End of the week containing Nov 11 | Intended readers, formats, and topics for the manuals |
| Handoff plan | End of the week containing Nov 18 | Client-controlled host, setup, ownership, costs, and acceptance process |
| Final project | Sun, Dec 6 at 11:59 p.m. Chapel Hill time | Team website with deliverables and meeting records, downloadable code with unpacking and setup instructions, presentation slides and videos, and client video links |

The published weekly milestones say “EOW” without specifying a day or time. The final demo is approximately 15 minutes and covers the users and problem, a working software demonstration, platform, final architecture, and lessons learned. Publish the recording and slides together. Send the client links to shorter access, setup, and usage videos when completing the handoff. [Course calendar](https://www.cs.unc.edu/~stotts/COMP523-F26/calendar.html) · [Final submission](https://www.cs.unc.edu/~stotts/COMP523-F26/handin.html) · [Final presentation](https://www.cs.unc.edu/~stotts/COMP523-F26/finalPres.html) · [Client videos](https://www.cs.unc.edu/~stotts/COMP523-F26/cliVid.html)

Each Section 2 student prepares their own confidential report, including a project reflection and an allocation of $100 across the team with justification. Follow the individual submission instructions in the final submission page and keep these reports off the team website. [Individual report instructions](https://www.cs.unc.edu/~stotts/COMP523-F26/handin.html)

## Demonstrate the product

For the current real-AI presentation, use [the final English script](FINAL_DEMO_2026-11-27.md) and [zero-cost Agent setup](CONVERSATIONAL_AGENT.md). The older walkthrough below is the optional tools-mode fallback and does not require a model credential.

1. Open the local site at `http://127.0.0.1:3016`. Show the Calendar day and week views, find a room by name or minimum capacity, and open a course or booking detail. Show the loaded data source and any schedule or capacity issues.
2. Open **Semester**, select **Load fictional example**, and select **Generate read-only draft**. Review the proposed rooms and dates checked. Point out that the draft uses the loaded schedule and that each recommendation requires current availability and source coverage to be checked before booking.
3. Open **Assistant**, choose **Add course requests**, and paste the two courses below into **Course requests CSV**. Choose **Generate room proposals**. The draft should show two requests, one proposed, and one unassigned. Expand **Tool activity** and show why the 999-student lecture has no candidate. Export the same review draft with **Download CSV** or **Download JSON**.

```csv
id,title,enrollment,days,start,end,startDate,endDate,preferredBuilding
REVIEW-1,Fictional spring seminar,20,MWF,09:00,09:50,2027-01-11,2027-04-30,FB
REVIEW-2,Fictional large lecture,999,TR,14:00,15:15,2027-01-11,2027-04-30,SN
```

The scheduling assistant demo uses tools mode and fictional or loaded data. It generates a proposal through the same planner the Semester view uses. The optional OpenRouter model remains disabled for the demonstration. Check the source mode before presenting real data. [Workbench guide](agent-workbench.md) · [Assistant configuration](agent-backend.md)

## Test plan

**Actual verification.** On Nov 9, the Codex development session ran the checks for independent branch revision `b07ddf1` with Arthur's approval. The environment was macOS arm64 with Node 24.16.0, npm 11.13.0, and PostgreSQL 16.15 in an isolated demo database. Vitest passed 222 tests, Playwright passed 17 serial Chromium scenarios, and type generation, TypeScript, ESLint, and the production build passed. Re-run checks on the final tagged version and record its commit, test environment, browser version, operator, date, and result. [Nov 9 verification](VERIFICATION.md)

**Release checks.** A Team H member should run the commands below from `web/` before packaging. A second team member should unpack the exact release artifact and repeat the setup and demo on a clean environment before Dec 6. Ask a department scheduler to run the same workflow and review the proposed and unassigned results at the handoff appointment. Confirm these owners and dates with the team and department before publication.

```sh
npm ci
npx next typegen
npx tsc --noEmit
npm run lint
npm test
npm run build -- --webpack
npx playwright install chromium
COMP523_E2E_BASE_URL=http://127.0.0.1:3016 npm run test:e2e -- --project=chromium --workers=1
```

Run the Playwright command with the dedicated demo server described below. Bookings created by the browser test belong in the disposable demo database. Prepare a fresh demonstration database if a prior run has changed its bookings.

| Manual check | Expected result |
| --- | --- |
| Run the two-row assistant input above | One recommended room and one unassigned request with a capacity reason. The result is a review draft and reports unverified coverage. |
| Compare the calendar before and after generating a draft | Existing bookings and assignments are identical. |
| Edit the draft input after generating a result | The prior result disappears. Generate again to review the edited inputs. |
| Reload with saved Semester input, restore it, and clear it | Restoration is explicit. The draft can be cleared, and Undo can restore the just-cleared text. |
| Export CSV and JSON | The files preserve request IDs, outcomes, unassigned reasons, data source, and generated time. |
| Add `excludedDates` to the input above and enter `2027-03-15|2027-03-17` for the Monday/Wednesday/Friday seminar | The explanation reports two skipped meetings, and the export records both dates. A non-meeting date or a request with no remaining dates is rejected. |
| Sign in as an administrator in ITS file mode and open Courses → Other buildings | The table lists imported offsite CS classes, and the week calendar shows their recorded dates. |
| Open at narrow mobile width and wide desktop width | Calendar, Semester, Courses, and Assistant remain reachable. |

**Broader test scope.** Test the project on the course CI Node 22 environment and on Firefox and WebKit. Add deployment recovery and concurrent-use checks against the client environment. When approvals arrive, exercise real Google access and compare approved 25Live busy/free examples with the source. Verify stale and incomplete source data, service timeouts, and unsuccessful write reconciliation against approved test calendars. Review sample semester inputs, room rules, and holidays with a scheduler. Record customer acceptance separately from automated results. [Course test plan requirements](https://www.cs.unc.edu/~stotts/COMP523-F26/testPlan.html)

## Documentation plan

| Reader | What they need | Format and reason |
| --- | --- | --- |
| Department scheduler | Open the site, search rooms, load or correct a course CSV, review the proposal, and export it for approval. Understand the source and draft status. | Short illustrated walkthrough and usage video for the screens used every day. |
| Department application administrator | Set up the host and database, configure sign-in and administrator access, import approved data, back up, restore, and roll back. Know which integrations are enabled. | Written runbook for copyable commands, exact settings, and recovery procedures. Short setup video for the first handoff. |
| Maintainer or instructor | Unpack the release, reproduce the demo and tests, inspect the architecture, dependencies, limitations, and change history. | Downloadable source archive with lockfile, schema and migrations, test inputs, README, and reference documentation. |

Publish the finished documentation alongside the final code. Review screenshots and fixtures for private data before adding them to the website or videos. [Course documentation plan requirements](https://www.cs.unc.edu/~stotts/COMP523-F26/docPlan.html) · [System requirements](D1-specifications.md) · [Platform rationale](platform-selection.md)

## Client setup and ownership

1. **Agree on the client environment.** Montek Singh is the project sponsor. Confirm the department contact who will administer the app, the approved host and database, the OAuth project owner, the backup location and retention, and who can request 25Live access. The Next.js app uses PostgreSQL via Prisma and Google sign-in via Auth.js. The demonstrated instance runs locally. A department-controlled production URL and actual resource ownership remain unconfirmed.
2. **Deliver a runnable archive.** Package a reviewed source revision with its README, `web/package-lock.json`, database migrations, fictional fixture data, and tests. Leave out runtime credentials, private source exports, generated dependencies, and development database dumps. Ask the receiving administrator to unpack it and follow the demo setup below on a department-controlled machine or approved test host before configuring real data.
3. **Configure the approved environment.** Set a department-managed database URL and apply migrations with `npx prisma migrate deploy`. Configure Auth.js with department-owned Google credentials and the callback for the final host. Store secrets in the approved host secret store. Set the authorized administrator email list with the department and verify a viewer account cannot make changes. Use `npm run build` and `npm run start` behind the host's approved HTTPS ingress. Choose which calendar data sources to enable only after confirming their permissions. A production host must use regular sign-in.
4. **Load and check approved data.** Use the documented ITS CSV file mode where a current approved export is available. Record which rooms and dates the file covers. Mark missing coverage for review, and verify the schedule against known example sessions. Keep Google Calendar writes and Sheets live mode disabled until the relevant owners approve their destinations and validate behavior. The live 25Live API requires school approval, supported authentication, and a verified room scope. [Installation and integration reference](../README.md)
5. **Run the client acceptance appointment.** Have the named scheduler sign in, demonstrate finding rooms, reproduce the fictional planning example, review recommendations and exceptions, and export a draft. Have the administrator confirm ownership of hosting, database, OAuth, source permissions, and support information. Demonstrate recovery from a test backup, record open items and agreed next steps, then deliver the agreed package, manuals, and videos.

Hosting, database storage and backups, optional model requests, and increased user load may introduce ongoing costs. The actual host, payer, usage allowance, and maintenance owner should be recorded before the department accepts responsibility. The local tools-mode demonstration does not make model requests. [Course handoff requirements](https://www.cs.unc.edu/~stotts/COMP523-F26/handoff.html)

### Reproduce the local demo

The machine needs Node 22 or newer and PostgreSQL 16. Make a new disposable database called `scheduling_demo` using the machine's local PostgreSQL setup. Set `COMP523_DEMO_DATABASE_URL` to the local connection URL for that database through the approved development configuration. This demo serves on loopback and uses fictional data. Apply migrations and seed only that new demo database.

```sh
cd web
npm ci
DATABASE_URL="$COMP523_DEMO_DATABASE_URL" npx prisma migrate deploy
DATABASE_URL="$COMP523_DEMO_DATABASE_URL" GOOGLE_CALENDAR_MODE=mock TWENTYFIVE_LIVE_MODE=mock TWENTYFIVE_LIVE_FIXTURE=demo SHEETS_MODE=off npm run db:seed
npm run dev:demo -- --port 3016
```

Open `http://127.0.0.1:3016`. The workbench guide describes the demo guardrails and supported modes. [Local demo reference](agent-workbench.md)
