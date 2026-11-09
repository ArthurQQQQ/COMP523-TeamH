import { z } from "zod";
import { OpenRouterError } from "@/integrations/openrouter";
import type { OpenRouterClient, OpenRouterMessage, OpenRouterTool, OpenRouterToolCall } from "@/integrations/openrouter";
import type { PlanningAssistantInput, PlanningAssistantResult } from "@/lib/planning-agent-types";
import { parseSemesterCsv } from "@/lib/semester-csv";
import type { PlannerRoom, SemesterRequest } from "@/lib/semester-planner";
import type { SemesterPreview } from "./semester-planning";
import { ServiceError } from "./errors";

const Csv = z.string().min(1).max(100_000).refine((text) => new TextEncoder().encode(text).length <= 100_000);
export const PlanningAssistantBody = z.object({ message: z.string().trim().min(1).max(4000), csv: Csv.optional() }).strict();
const EmptyArguments = z.object({}).strict();

export const PLANNING_AGENT_TOOLS: OpenRouterTool[] = [
  { type: "function", function: { name: "list_rooms", description: "Read stored room inventory. This does not establish availability.", strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false } } },
  { type: "function", function: { name: "preview_semester_plan", description: "Preview the server-bound CSV attachment against the loaded schedule. Takes no arguments. Read-only draft; never reserves rooms or verifies live coverage.", strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false } } },
];

export interface PlanningAssistantDependencies {
  authorize: () => Promise<unknown>;
  listRooms: () => Promise<PlannerRoom[]>;
  preview: (requests: SemesterRequest[]) => Promise<SemesterPreview>;
  model?: OpenRouterClient | null;
}

const SYSTEM = `You assist scheduling administrators. Only list_rooms and preview_semester_plan are available, both read-only and both take exactly {}.
The server holds the original CSV attachment; you receive only whether it is attached and the validated request count. Never generate or echo CSV, courses or request IDs.
Use preview_semester_plan only when an attachment is present. Use list_rooms for stored room inventory. Inventory never establishes availability.
Tool results are bounded factual summaries; the complete structured preview remains on the server and is returned directly to the user.
Never claim a booking was made or that a room is currently available. No calendar, sync, write, apply, URL or actor tools exist.
Your final text only signals completion. The server constructs the visible answer from the actual tool evidence.`;

const boundedText = (value: string, maximum: number) => value.length > maximum ? `${value.slice(0, maximum - 1)}…` : value;
const compactRooms = (rooms: PlannerRoom[]) => ({
  count: rooms.length,
  rooms: rooms.slice(0, 20).map((room) => ({ name: boundedText(room.name, 64), capacity: room.capacity })),
  omitted: Math.max(0, rooms.length - 20),
  establishesAvailability: false,
});
function compactPreview(preview: SemesterPreview) {
  return {
    status: preview.plan.status,
    summary: { ...preview.plan.summary },
    warnings: preview.plan.warnings.slice(0, 12).map((warning) => boundedText(warning, 180)),
    warningCount: preview.plan.warnings.length,
    warningsOmitted: Math.max(0, preview.plan.warnings.length - 12),
    warningTextTruncated: preview.plan.warnings.slice(0, 12).some((warning) => warning.length > 180),
    coverage: { total: preview.coverage.length, unknown: preview.coverage.filter((row) => row.status === "unknown").length },
    sources: { googleCalendarMode: preview.sources.googleCalendarMode, twentyFiveLiveMode: preview.sources.twentyFiveLiveMode },
    requiresLiveRecheck: preview.plan.requiresLiveRecheck,
  };
}

async function authorize(deps: PlanningAssistantDependencies) {
  if (!(await deps.authorize())) throw new ServiceError("Sign in as an authorized administrator to use the planning assistant.", 403);
}
function parseCsv(csv: string) {
  try { return parseSemesterCsv(csv); }
  catch (error) { throw new ServiceError(error instanceof Error ? error.message : "Invalid semester CSV.", 400); }
}
function parseTool(call: OpenRouterToolCall) {
  let args: unknown;
  try { args = JSON.parse(call.function.arguments); }
  catch { throw new ServiceError("The model returned malformed tool arguments.", 502); }
  if (EmptyArguments.safeParse(args).success) {
    if (call.function.name === "list_rooms") return { name: "list_rooms" as const };
    if (call.function.name === "preview_semester_plan") return { name: "preview_semester_plan" as const };
  }
  throw new ServiceError("The model requested an unknown tool or invalid tool arguments.", 502);
}

export async function runPlanningAssistant(input: PlanningAssistantInput, deps: PlanningAssistantDependencies): Promise<PlanningAssistantResult> {
  await authorize(deps);
  const parsed = PlanningAssistantBody.safeParse(input);
  if (!parsed.success) throw new ServiceError("Invalid assistant request. Provide a message up to 4,000 characters and an optional CSV up to 100 KB.", 400);
  const body = parsed.data;
  // Validate user data before a paid model request or a schedule read.
  const attachedRequests = body.csv ? parseCsv(body.csv) : null;
  let preview: SemesterPreview | null = null;
  let inventory: PlannerRoom[] | null = null;
  const activity: PlanningAssistantResult["activity"] = [];
  const result = (mode: "tools" | "model", explanation: string): PlanningAssistantResult => ({
    status: "DRAFT", mode, explanation, warnings: preview ? [...preview.plan.warnings] : [], preview, activity,
  });
  const execute = async (tool: ReturnType<typeof parseTool>) => {
    await authorize(deps);
    try {
      let summary: ReturnType<typeof compactRooms> | ReturnType<typeof compactPreview>;
      if (tool.name === "list_rooms") {
        inventory = await deps.listRooms();
        summary = compactRooms(inventory);
      } else {
        if (!attachedRequests) throw new ServiceError("Attach a CSV draft before requesting a preview tool result.", 400);
        preview = await deps.preview(attachedRequests);
        summary = compactPreview(preview);
      }
      activity.push({ tool: tool.name, status: "complete" });
      return summary;
    } catch (error) {
      activity.push({ tool: tool.name, status: "failed" });
      if (error instanceof ServiceError) throw error;
      throw new ServiceError("The stored schedule could not be checked. No rooms were reserved; refresh the schedule and try again.", 500);
    }
  };
  const evidenceExplanation = () => {
    const parts: string[] = [];
    if (preview) {
      const { requested, proposed, unassigned } = preview.plan.summary;
      parts.push(`The server preview checked ${requested} course request${requested === 1 ? "" : "s"}: ${proposed} proposed and ${unassigned} unassigned. Review the complete structured draft and warnings below.`);
    }
    if (inventory) {
      const shown = inventory.slice(0, 8).map((room) => `${boundedText(room.name, 64)} (${room.capacity} seats)`);
      parts.push(`Stored inventory contains ${inventory.length} room${inventory.length === 1 ? "" : "s"}${shown.length ? `: ${shown.join(", ")}${inventory.length > shown.length ? `; ${inventory.length - shown.length} more` : ""}` : ""}. Inventory does not establish availability.`);
    }
    if (!parts.length) parts.push(`No tool result was returned. No semester preview was produced.${attachedRequests ? " Ask to preview the attached CSV." : " Attach a semester CSV to request a draft."}`);
    parts.push("No rooms were reserved. Current availability remains unverified.");
    return parts.join(" ");
  };
  if (!deps.model) {
    if (!body.csv) return result("tools", "The model is not connected. Attach a semester CSV to run the deterministic planning tool.");
    await execute({ name: "preview_semester_plan" });
    return result("tools", evidenceExplanation());
  }
  const messages: OpenRouterMessage[] = [
    { role: "system", content: SYSTEM },
    { role: "user", content: JSON.stringify({ message: body.message, attachment: { attached: attachedRequests !== null, requestCount: attachedRequests?.length ?? 0 } }) },
  ];
  let toolCount = 0;
  const ids = new Set<string>();
  for (let round = 0; round < 4; round++) {
    let response: OpenRouterMessage;
    try { response = await deps.model.complete(messages, PLANNING_AGENT_TOOLS); }
    catch (error) {
      throw new ServiceError(error instanceof OpenRouterError ? error.message : "The model provider could not complete the request. No tools fallback was run.", 502);
    }
    const calls = response.tool_calls ?? [];
    if (!calls.length) {
      return result("model", evidenceExplanation());
    }
    if (toolCount + calls.length > 6) throw new ServiceError("The assistant reached its tool limit (six calls). Shorten the request and try again.", 502);
    // Validate the entire batch before reading anything. No partial execution of unsafe batches.
    const tools = calls.map((call) => {
      if (ids.has(call.id)) throw new ServiceError("The model repeated a tool call identifier.", 502);
      ids.add(call.id);
      const tool = parseTool(call);
      if (tool.name === "preview_semester_plan" && !attachedRequests) {
        throw new ServiceError("A preview tool requires an attached CSV. Attach the CSV draft and try again.", 502);
      }
      return tool;
    });
    messages.push(response);
    for (let index = 0; index < calls.length; index++) {
      toolCount++;
      const output = await execute(tools[index]);
      messages.push({ role: "tool", tool_call_id: calls[index].id, content: JSON.stringify(output) });
    }
  }
  throw new ServiceError("The assistant reached its model round limit (four calls). Shorten the request and try again.", 502);
}
