# Read-only planning Agent

The Agent exposes server-controlled read-only tools for administrator scheduling work. The new `action: "chat"` uses a model-led Chinese conversation and stored-course planning without CSV; see [the Chinese Agent guide](CONVERSATIONAL_AGENT.md). Explicit actions execute deterministically. An optional model can choose tools only when `action` is omitted. Structured results and visible explanations come from actual tool evidence; raw model prose never supplies a room allocation or a booking claim.

The [semester planning guide](semester-planning-assistant.md) documents CSV, exact dates, identity resolution, instructor history and the bounded allocation algorithm.

## Assistant API

`GET /api/planning/assistant` and `POST /api/planning/assistant` require the application's authorized administrator session. GET returns `{ "mode": "tools" | "model", "model": string | null }` with `Cache-Control: no-store`, never a provider key. Model configuration status does not imply that every POST invokes the provider.

POST accepts only these fields:

| Field | Contract |
| --- | --- |
| `message` | Required trimmed text, 1–4,000 characters. For explicit `search`, this is the search query and must be at most 200 characters. |
| `csv` | Optional validated semester-request CSV, at most 100,000 characters and 100,000 UTF-8 bytes, with at most 100 rows. |
| `action` | Optional `chat`, `plan`, `search`, `conflicts` or `rooms`. `chat` selects Chinese dialogue and requires a configured model. Omit it for the legacy automatic loop. The literal value `auto` is not accepted. |
| `history` | Optional untrusted user/assistant text context, up to 12 messages of 4,000 characters each; used only by `chat`. No system/tool roles or permissions. |
| `term` | Optional `YYYYSP`, `YYYYSU` or `YYYYFA` filter for explicit course search. It does not replace individual CSV terms. |
| `policy` | Optional `balanced` or `continuity`, passed to the preview service. Default is `balanced`. |

Both planning POST endpoints stream JSON through `readPlanningJson` with a 120,000-byte cap, including requests without `Content-Length`. Oversized streams are cancelled. Invalid JSON/UTF-8, failed streams and schema failures receive sanitized errors. Fields such as `actor`, `apply`, `url` and `tools` are rejected. Identity comes from the server session, with another authorization check at runner entry and before each tool execution. An attached CSV is parsed before a model call or schedule read, even when another action is selected.

Explicit manual actions (`plan`, `search`, `conflicts`, `rooms`) bind the operation and inputs on the server:

| `action` | Executed tool | Inputs |
| --- | --- | --- |
| `plan` | `preview_semester_plan` | Original validated CSV attachment and optional policy. CSV is required. |
| `search` | `search_courses` | `message` as the query and optional `term`. |
| `conflicts` | `review_conflicts` | No tool arguments. |
| `rooms` | `room_statistics` | No tool arguments. |

These operations return `mode: "tools"` and make no model request even when OpenRouter is enabled. For example, this same-origin request uses the administrator's existing application session:

```javascript
const response = await fetch("/api/planning/assistant", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    action: "search",
    message: "COMP 79",
    term: "2027SP",
  }),
});
const result = await response.json();
```

With no `action` and no enabled provider, a CSV runs the deterministic preview; without CSV, the response states that the model is not connected and requests an attachment. With no `action` and an enabled provider, the bounded model loop may select any of the five tools. Provider failures do not silently fall back to deterministic execution.

## Tool contracts and evidence

| Tool | Arguments | Authoritative result |
| --- | --- | --- |
| `list_rooms` | Exactly `{}` | Stored ID, name, capacity and category inventory. It does not establish availability. |
| `preview_semester_plan` | Exactly `{}` | Preview using the original server-held CSV and selected policy. It cannot rewrite course IDs, enrollment, dates or times. |
| `search_courses` | `query` (trimmed 1–200 characters) and optional/null `term` | Stored courses, explicit instructor links, canonical identities, imported aliases and meeting summaries. |
| `review_conflicts` | Exactly `{}` | Dated overlap and source evidence from all loaded courses and active reservations. |
| `room_statistics` | Exactly `{}` | Recorded capacities, building groups, classroom counts, features, locations and missing-data counts. |

The provider's strict search schema requires both `query` and `term`; it uses `null` when no term is known. Server validation also accepts an omitted term. Other tools accept strictly empty argument objects. Unknown names, additional properties, malformed arguments and repeated call identifiers are rejected. The entire tool batch is validated before any call in that batch executes. Preview without a validated attachment is rejected.

Course search preserves leading-zero Class Numbers and term-scoped aliases. Numeric searches use exact Class Numbers; code/section searches distinguish sections rather than merging a shared `COMP 79` title. Topic searches use stored text. Results contain at most 100 courses with a truncation indicator, so `total` is not an unbounded database count.

Conflict review reads records before calendar mirror filtering. Each item includes both source records, IDs, room/time details, actual overlapping dates and an explanation. Classifications are `overlap`, `possible_duplicate` and `source_disagreement`. Explicit event mappings can establish disagreement in room, time or dates; similar titles alone do not prove equivalence. Results retain up to 500 items and up to 60 dates per item/side, with full counts and omission indicators. Classification never deletes an occupancy or chooses an authoritative source automatically.

Room statistics group recorded capacity and missing metadata by building. Empty features/locations mean unrecorded values. These statistics are not measured utilization or room performance.

## Response shape

Successful `PlanningAssistantResult` responses contain:

- `status: "DRAFT"`, `mode: "tools" | "model"`, an evidence-derived `explanation`, `warnings`, nullable `preview`, and factual `activity` entries with tool name and `complete`/`failed` status.
- Optional `courses`, `conflicts` and `roomStats` when their tools actually ran.
- A preview from `previewSemesterPlan` only, including policy, allocation metrics, instructor outcomes, search budget/optimality disclosure, reasons, source modes, sync timestamps and unknown coverage records.

The visible answer is assembled from returned counts and bounded actual room names/capacities. Raw model text is not displayed, including invented availability or booking claims. A model response without tool evidence yields a no-result explanation. Every draft requires review and a live availability recheck. No Agent tool refreshes a source, creates a reservation, writes a calendar/Sheets document or applies an assignment.

The direct `POST /api/planning/semester` API remains available with strict `{ csv, policy? }` input. Its public GET describes the original provider-neutral preview tool; the model tool instead binds the attachment on the server and takes `{}`. Both execute the same planner, including exact-date occupancy, category/features requirements, teacher clashes, term/Class Number identity resolution and deterministic bounded search. A uniquely identified stored course retains its linked teacher if CSV omits one, and its profile/history are loaded before allocation. An explicit different teacher is rejected. A stored course with multiple Meeting patterns is also rejected for administrator review; a single CSV row must not release its other meetings.

## Administrator records API

`GET /api/planning/records` and `PUT /api/planning/records` require the administrator session and use `Cache-Control: no-store`. This is a separate metadata-editing API, not a model tool. GET returns instructor profiles, recorded rooms, and up to 200 most recently recorded history rows with their linked instructor and room.

PUT accepts one strict discriminated object:

| `kind` | Fields and behavior |
| --- | --- |
| `instructor` | Optional `id`, `name`, optional/null `email`, `preferredRoomIds`, optional/null `preferredBuilding`, `requiredFeatures`, optional/null `notes`. Creates a profile when `id` is absent; otherwise updates it. Preferred room IDs must exist. |
| `room` | Existing `id`, optional/null `building` and `location`, integer `capacity` from 0–10,000, and `features`. Saves explicit metadata overrides for these fields. |
| `link-instructor` | `courseId` and an existing `instructorId`, or `null` to unlink. Linking is explicit; names do not infer identity. |
| `history` | Optional `id`, existing `instructorId` and `roomId`, `term`, optional/null digit-string `classNumber`, `courseLabel`, and nullable boolean `preferenceSatisfied`. Corrects an identified row, or upserts a course fact by instructor/term/normalized identity. |

For example, a fictional profile can be created with:

```json
{
  "kind": "instructor",
  "name": "Demo Instructor A",
  "preferredRoomIds": [],
  "preferredBuilding": "FB",
  "requiredFeatures": ["projector"],
  "notes": "Fictional demonstration profile"
}
```

Use the returned ID in a CSV `instructorId` or explicit course link. `preferenceSatisfied: null` means unrecorded, not missed. History does not infer seniority or turn past room assignments into preferences. The planner additionally deduplicates legacy facts, uses only verifiably earlier terms, prefers the latest dated correction, and warns when contradictory facts cannot be ordered. See the [planning guide](semester-planning-assistant.md#instructor-profiles-and-history) for scoring details.

## Optional OpenRouter configuration

Server environment only:

```dotenv
OPENROUTER_ENABLED="false"
OPENROUTER_API_KEY=""
OPENROUTER_MODEL=""
```

Model calls require the exact enable value `true`, a nonempty key and a configured model. A key alone does not enable usage. Explicit actions still bypass the provider. Keep provider credentials in server configuration, and separately authorize model spending and any data sent to the provider.

The adapter calls only `https://openrouter.ai/api/v1/chat/completions`. The legacy automatic loop permits at most four model rounds and six total tool calls. Chinese `chat` permits six rounds and ten tools, with context bounded independently. Each model request sets `max_completion_tokens: 1200`, `stream: false` and `provider: { allow_fallbacks: false, require_parameters: true }`, with a 15-second abort deadline including response-body parsing. Redirects, automatic retries and model/provider fallbacks are disabled. Timeouts, invalid responses, provider failures and exhausted budgets produce sanitized errors. Upstream status may appear in a diagnostic, but raw provider messages, credentials, headers and internal database exceptions are not returned.

Initial provider context includes the user message, term/policy and attachment presence/count, rather than CSV rows. The message itself is transmitted. Tool results sent to the provider are bounded summaries: up to 20 inventory rooms; preview counts, up to 12 shortened warnings, source modes and coverage counts; up to 12 course search results with titles and identities; conflict counts; and up to 20 building summaries. Original attachment request IDs and full coverage rows are not reconstructed in model arguments. The browser receives the complete authoritative structured result, including warnings and truncation indicators. Provider reasoning metadata remains server-side for subsequent tool rounds when supplied.

## Validation workflow

From `web`, relevant suites include:

```bash
npx vitest run src/integrations/openrouter/index.test.ts src/services/planning-agent.test.ts src/lib/planning-request.test.ts src/app/api/planning/assistant/route.test.ts src/app/api/planning/semester/route.test.ts src/services/scheduling-records.test.ts src/services/semester-planning.test.ts
```

These suites use fictional records and injected/fake transports. They do not call a real model provider or production calendars. Full checks and actual results belong in [VERIFICATION-2026-11-24.md](VERIFICATION-2026-11-24.md).
