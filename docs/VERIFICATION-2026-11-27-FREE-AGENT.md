# Zero-cost real Agent verification — November 27, 2026

Real OpenRouter inference is now connected. The results below came from actual model calls, rather than controlled responses or tools mode. The owner approved a dedicated key with a $0 total credit limit, no reset and a 30-day expiry. It is stored only in the macOS Keychain service `COMP523 OpenRouter Free`. No credential or verification code is included in this report, the repository or trace outputs.

## Actual provider and application results

The first real `openrouter/free` request returned HTTP 200, selected model `baidu/ernie-5.5-flash-preview:free`, and reported a cost of $0 for 59 tokens. The application then pinned that free model for repeatable Chinese tool orchestration. The zero-credit key worked for free inference; no credit increase was needed.

Four actual HTTP application requests used Chinese, conversation context, real provider inference and no CSV:

1. COMP211 in 2026FA: one stored record, 70 students, FB009, MWF 10:10–11:00; source identity retained.
2. COMP110 follow-up: server tools returned one overlap with the Google Calendar colloquium in SN014 on 2026-10-05; both source intervals retained.
3. Montek Singh / COMP541 history: three published PENDING observations, all showing FB007, with original source links and rows. No linked instructor profile was invented when the profile search returned zero matches.
4. Explicit 2027SP target schedule (20 students, MWF 13:25–14:15, 2027-01-11 through 2027-01-15) and affirmative pending-history consent: the `historical-evidence` policy proposed FB007, with reasons covering capacity, conflict checks and pending sources.

| Case | HTTP | Duration | Actual completed tools |
|---|---|---|---|
| 1 | 200 | 6.17 s | `search_courses` |
| 2 | 200 | 6.16 s | `search_courses`, `review_conflicts` |
| 3 | 200 | 9.84 s | `search_teaching_evidence`, `search_instructors` |
| 4 | 200 | 12.99 s | `search_teaching_evidence`, `preview_historical_course` |

All four responses explicitly returned `mode:model`, without clarification or a CSV attachment. Assertions checked the lookup count, overlap count, pending status, selected policy and FB007 result. The subsequent key metadata read reported total usage of $0, daily usage of $0, a $0 limit, $0 remaining credit, no reset and 989 free requests remaining at that moment. The request counter is provider metadata, not a promise of future capacity. The key expires at `2026-12-28T04:09:00.006Z` (December 27 at 23:09 Eastern Standard Time).

An ordinary Arthur Chrome window also ran the Chinese historical-preview prompt against the actual server. It showed **AI responded**, proposed FB007 and completed `search_teaching_evidence`, `search_instructors`, `list_terms` and `preview_historical_course`. Its broad search displayed four COMP541 observations, including the 2024 planning draft for another instructor, labeled reference-only. That draft received no room priority. The browser tab remains at http://127.0.0.1:3019/#assistant. This is the corrected canonical URL; an earlier malformed manually typed URL caused the repeated browser warning.

## Meaning and limits

- The model calls, tools, database reads and deterministic planner were actually executed. The 336 historical observations come from official public sources and remain pending.
- The current room inventory, current-semester occupancy, faculty fixtures and conflict example are explicitly local demo data. This was not a validated school scheduling run or a live 25Live integration.
- A read-only attempt to query SN011 (space 708) on November 30, 09:00–10:00 Eastern, through the known real Series25 endpoint returned 401 / UNAUTHORIZED without a session. The school webpage reached UNC Duo; the unapproved push timed out. No school availability or booking was asserted.
- There is no actual annual ITS export in the loose project files; the three available CSV examples are explicitly fictional. A real export and certified inventory/date coverage remain necessary for operational acceptance.
- The free-Agent trials made no room reservation, production calendar/Sheets write, policy approval or institutional grant. Release publication is tracked separately in the closeout register and review-branch receipt.

## Controls and regression verification

Free startup requires explicit `COMP523_AGENT_FREE_ONLY=true`, a budget of $0 and a free-model identifier. It authenticates the key and checks the current public catalog for zero pricing and support for `tools` and `tool_choice`. Every inference request additionally caps provider prompt, completion and request prices at zero, sends no paid fallback list or plugins, and uses a fixed OpenRouter endpoint with `redirect:error`. Free calls are bounded to 45 seconds and 4096 output tokens. The paid preflight and its limits of 15 seconds and 1200 output tokens remain unchanged.

Meaningful new regressions first failed against the old code, which lacked the free preflight and per-request zero-price caps and still used the 15-second deadline. They passed after implementation. The initial free increment recorded **787 ordinary tests passed, with 6 explicit database cases skipped**. Fresh full lint, TypeScript and production webpack build passed. Independent read-only review found no Important or Critical issue in the free-model change. The final Node 22 database and browser checks below supersede the older November 26 regression evidence; the real-provider checks remain separate from controlled model responses.

The local evidence directory is `~/Desktop/Codex-Traces/COMP523/2026-11-27-closeout/`. It contains `free-provider-probe.json`, `real-agent-http-trial.json`, `real-agent-assertions.json`, `free-agent-chrome.png` / `.txt` and `live-25live-trial.json`. These are private operator traces, not automatically public deliverables. A clean release archive and its verification attestation are tracked by the closeout register.

Official provider references: [free routing](https://openrouter.ai/docs/guides/routing/routers/free-router), [free variants and paid-fallback warning](https://openrouter.ai/docs/guides/routing/model-variants/free), [current model catalog](https://openrouter.ai/api/v1/models), [provider max_price](https://openrouter.ai/docs/guides/routing/provider-selection).


## Repeatable real-browser acceptance and recording

A separate opt-in read-only Playwright configuration now runs only the free Agent scenario. The normal booking suite retains its existing requirement that the model is disabled; it rejected an initial attempt to use the free-model server, as designed. The separate configuration requires an explicit loopback URL and a model whose ID is the free router or a `:free` variant. It cannot select the booking tests.

```sh
COMP523_E2E_BASE_URL=http://127.0.0.1:3019 RUN_FREE_AGENT_E2E=1 \
npx playwright test --config=playwright.free-agent.config.ts
```

The actual Chromium run passed in **43.5 seconds**, covering the four Chinese workflows against the real free provider without response interception. Screenshots and a complete WebM screencast were recorded. A first assertion incorrectly counted all of Montek's returned subjects; it was corrected to check the requested COMP 541 records specifically, retaining the expected three records and their pending status. Broad teacher searches may also show COMP 572 and a reference-only COMP 89 planning draft; those observations are not merged into COMP 541 identity.

The source CI workflow now includes the production webpack build after ordinary checks. The workflow change has not yet been reported as remotely green; that requires a run on the submitted review branch.

## Final dependency and clean-runtime checks

A clean install of the first source archive exposed 15 vulnerable dependency entries. A narrow lockfile remediation keeps Next 16.4.5, React 19.2.8 and Prisma 6.19.3 unchanged, moves Vitest to the supported 4.1.12 security backport, and pins the affected Prisma-config/Vite/TypeScript-ESLint leaves. No schema or application behavior changed. Both the full npm audit and `npm audit --omit=dev` now report **zero vulnerabilities** for the resolved lockfile. This is the audit result at verification time, rather than a guarantee about future advisories.

The independent clean candidate uses its own installed dependencies and **Node 22.23.5**. Its 787 ordinary tests passed, as did ESLint, route type generation, TypeScript, Prisma generate/validate and a fresh production webpack build without database credentials. The six separately guarded database tests passed against the local disposable test database. One first-run 5-second timeout is retained in the trace; after a diagnostic run with a 30-second timeout, **all six passed again with the original default timeout**, unchanged assertions and unchanged guards (1.22 seconds total). Counts before and after confirmed cleanup of their own rows.

After the actual browser recording, key metadata was rechecked at `2026-11-28T04:45:50.608Z`: HTTP 200, total limit $0, remaining credit $0, no reset, total and daily usage $0. Free daily requests remaining were 967 at that instant. No paid key allowance was added.

A fresh scoped independent code review found no Critical or Important issue. One Minor limitation remains in the repeatable live-browser precheck: it asserts a free model ID but cannot independently attest the server's `FREE_ONLY` flag. The recorded run's explicit launcher environment and separate provider request-cap tests establish that flag and the zero-price caps; a free model ID alone is not that proof. Clean archive hashes, final browser counts and remote CI results belong to the release receipt, so the frozen archive does not require self-referential checksum edits.

The complete ordinary Chromium/Firefox suite was freshly rerun on a distinct disposable database with the remediated dependencies: **86 passed, 2 explicitly opt-in real-model cases skipped**, in 2.1 minutes. Nine migrations, the fictional seed and 336-record source import succeeded; all 336 observations remained pending, including 52 reference-only drafts. The model was disabled for this regression run, and its own server was stopped afterward. The separate real-provider recording above supplies inference evidence.

A final native-Chrome check found that the affirmative Chinese wording `可以参考待审核的已发布历史记录` was rejected by the consent allowlist. The smallest fix adds `参考` to the existing affirmative verbs, preserving the existing question, negation and conditional checks. The exact browser prompt failed first (1 expected failure, 35 passed), then **36/36 focused cases passed**. The full Node 22/Vitest 4 suite subsequently passed **791 tests, with 6 database-gated cases skipped**. This final parser increment changes neither the planner nor database behavior. The clean candidate was then restarted on port 3019 with the explicit free-only environment, and the same natural Chinese prompt succeeded through the real provider: **AI responded**, FB007 proposed, capacity/date checks and pending-source explanation visible in ordinary Chrome. The proof is retained privately as `final-free-agent-chrome.png` / `.txt`; the clean-archive receipt records the final package execution.
