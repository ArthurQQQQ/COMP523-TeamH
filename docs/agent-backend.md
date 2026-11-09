# Read-only planning assistant

`GET /api/planning/assistant` and `POST /api/planning/assistant` require the application's authorized administrator session. GET returns only `{mode: "tools" | "model", model: string | null}` with `Cache-Control: no-store`; it never returns a key.

POST accepts exactly `{message: string, csv?: string}`. Messages are trimmed, required and limited to 4,000 characters; CSV is limited to 100,000 UTF-8 bytes and 100 course rows through the existing CSV parser. The complete JSON body is streamed with a 120,000-byte cap using `readPlanningJson`, shared with the direct `/api/planning/semester` API. Both endpoints cancel oversized streams before reading the remaining chunks; malformed JSON, invalid UTF-8 and failed body streams return sanitized 400 responses. The direct semester API still accepts `{csv}`. Fields such as `actor`, `apply`, `url` or `tools` are rejected. Identity comes from the server session, with another authorization check at runner entry and before every tool execution.

Successful responses use `PlanningAssistantResult` in `web/src/lib/planning-agent-types.ts`: `status: "DRAFT"`, `mode`, `explanation`, `warnings`, nullable `preview`, and factual `activity` entries. Only the existing `previewSemesterPlan` service can supply the structured preview. The visible explanation is constructed deterministically from returned tool evidence: actual preview counts and a bounded list of actual room names/capacities. Raw model text is never displayed, even if it claims availability, invents a room or claims to have booked one. A model response without tool evidence yields an honest no-result message and a CSV attachment prompt when applicable. The preview retains its source modes, timestamps and unknown-coverage records; every proposal needs review and a live recheck. No rooms are reserved.

## Deterministic mode

With no enabled provider, attached CSV runs the existing parser and semester preview service. Without CSV, the assistant asks for it and says that the model is not connected. It does not present this behavior as a model conversation. No provider requests occur in this mode.

## Optional OpenRouter configuration

Server environment only:

```dotenv
OPENROUTER_ENABLED="false"
OPENROUTER_API_KEY=""
OPENROUTER_MODEL=""
```

Model calls require the exact enable value `true`, a nonempty key, and a nonempty configured model. A key alone is not authorization for usage. Configure a tool-capable model and approve its spending limit separately before enabling. Never put these secrets in client components, public environment variables, request bodies, documentation, committed files or logs. Do not send sensitive schedule data to a model provider without the appropriate data-use authorization.

The adapter uses only `https://openrouter.ai/api/v1/chat/completions`, no direct OpenAI endpoint. Each assistant request permits at most four model rounds and six total tool calls. Every model request has `max_completion_tokens: 1200`, a 15-second abort deadline covering response-body parsing, `stream: false`, and `provider: {allow_fallbacks: false, require_parameters: true}`. It makes no automatic retry or model/provider fallback. Redirects are rejected. Provider failures, timeouts, invalid/truncated responses and exhausted budgets produce sanitized error responses, rather than silently switching to deterministic mode.

Only `list_rooms({})` and `preview_semester_plan({})` are exposed. Both accept strictly empty argument objects. Tool schemas and server validation reject additional properties, unknown names and malformed JSON. The server validates the entire requested tool batch before executing any call; tool identifiers must be unique. The server validates and retains the original attached CSV, preserving every request ID, enrollment, date and time. The preview tool binds those original parsed requests on the server; the model never copies the CSV into a tool call. Initial provider messages include the user message and attachment metadata (presence and validated request count), rather than the attached CSV, course titles or request IDs. Arguments such as `csv`, `actor` or `apply` are rejected. This permits the full 100-course batch while keeping the model tool-call arguments constant size under the 1,200-token output limit. To change a course, edit the attached input explicitly. Without an attached CSV, the preview tool is rejected.

`list_rooms` selects only room ID, name, capacity and category from the stored inventory. It does not prove availability. The preview service reads the loaded database schedule without sync, booking, calendar, Sheets or other write tools. Provider error text and internal database exceptions are not returned verbatim. Upstream HTTP status is preserved in a sanitized diagnostic; raw upstream messages, prompts, headers and credentials are omitted.

Provider tool responses are compact factual summaries. Inventory summaries contain the total, at most 20 names (64 characters each) with capacities, and an omitted-row count. Preview summaries contain actual requested/proposed/unassigned counts, up to 12 warnings (180 characters each), total/omitted/truncated warning indicators, source modes, the recheck flag, and total/unknown coverage counts. They contain no course rows, request IDs, course titles or expanded coverage records. Warning truncation applies only to provider context; the user receives the full authoritative preview and all its warnings. Worst-case escaped-row tests keep each summary under 20 KB, including 100 requests × 13 rooms (1,300 full coverage records). Visible inventory explanations show at most eight names and an honest remaining count.

The current adapter follows the official [OpenRouter client-tool guide](https://openrouter.ai/docs/guides/features/tool-calling), [API reference](https://openrouter.ai/docs/api_reference/overview), [completion-token parameter documentation](https://openrouter.ai/docs/api_reference/parameters#max-completion-tokens), and [provider-routing controls](https://openrouter.ai/docs/guides/routing/provider-selection#disabling-fallbacks), checked 2026-11-09. Provider reasoning signatures, when supplied, remain in the server-side conversation for subsequent tool rounds.

## Verification

From `web`, run `npm test -- src/integrations/openrouter/index.test.ts src/services/planning-agent.test.ts src/lib/planning-request.test.ts src/app/api/planning/assistant/route.test.ts src/app/api/planning/semester/route.test.ts`, followed by the full `npm test`. These tests use fictional CSV, injected dependencies and a fake HTTP transport; they never invoke a real provider or spend money. Model access and real calendars are not smoke-tested by this suite.
