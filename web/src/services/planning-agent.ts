import { z } from "zod";
import { agentToolAllowed, type AgentCapability } from "@/lib/agent-capabilities";
import { parseCourseRoomDraft } from "@/lib/course-room-draft";
import { normalizeHistoryCourseCode } from "@/lib/course-history-identity";
import type { HistoricalEvidenceQuery, HistoricalEvidenceResult } from "@/lib/historical-evidence";
import type { HistoricalPreviewInput } from "@/lib/historical-preview";
import { HistoricalSearchArguments, HistoricalPreviewArguments, HISTORICAL_AGENT_TOOLS, compactHistoricalEvidence, historicalEvidenceExplanation, historicalTargetIsGrounded, hasPendingHistoryConsent, historicalSourceIsGrounded, historicalSourceChoices, type HistoricalSourceScope } from "./historical-agent-tools";
import { OpenRouterError } from "@/integrations/openrouter";
import type { OpenRouterClient, OpenRouterMessage, OpenRouterTool, OpenRouterToolCall } from "@/integrations/openrouter";
import type { AgentClarification, PlanningAssistantInput, PlanningAssistantResult, PlanningInstructorCatalog, PlanningTermCatalog } from "@/lib/planning-agent-types";
import { parseSemesterCsv } from "@/lib/semester-csv";
import { validateSemesterRequests, type PlannerRoom, type SemesterRequest } from "@/lib/semester-planner";
import type { SemesterPreview } from "./semester-planning";
import { ServiceError } from "./errors";
import type { CourseSearchResult, RoomStatistics } from "@/lib/scheduling-records";
import type { ConflictReview } from "@/lib/conflict-evidence";
import { runConversationalAssistant, responseLanguage } from "./conversational-planning-agent";
import { formatAvailabilitySearchAnswer, groundRoomAvailabilitySearch, groundRoomSchedule } from "./availability-agent-tools";
import type { RoomAvailabilitySearchEvidence, RoomAvailabilitySearchQuery } from "@/lib/room-availability-search";
import type { RoomAvailabilityEvidence, RoomAvailabilityQuery } from "@/lib/room-availability";
import type { TeachingHistoryResult } from "./teaching-history";
import type { CourseConflictOptions } from "./course-conflict-options";
import { facultyConflictReview, facultyCourseSearch } from "./faculty-assistant-evidence";

const Csv = z.string().min(1).max(100_000).refine((text) => new TextEncoder().encode(text).length <= 100_000);
export const PlanningAssistantBody = z.object({ message: z.string().trim().min(1).max(4000), csv: Csv.optional(), action: z.enum(["plan", "search", "conflicts", "course-conflict", "rooms", "history", "chat"]).optional(), term: z.string().regex(/^\d{4}(SP|SU|FA|S1|S2)$/).optional(), policy: z.enum(["balanced", "continuity", "teaching-continuity", "historical-evidence"]).optional(), history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(4000) }).strict()).max(12).optional() }).strict();
const EmptyArguments = z.object({}).strict();
const SearchArguments = z.object({ query: z.string().trim().min(1).max(200), term: z.string().regex(/^\d{4}(SP|SU|FA|S1|S2)$/).nullish().transform((term) => term ?? undefined) }).strict();

export const PLANNING_AGENT_TOOLS: OpenRouterTool[] = [
  ...HISTORICAL_AGENT_TOOLS,
  { type: "function", function: { name: "list_rooms", description: "Read stored room inventory. This does not establish availability.", strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false } } },
  { type: "function", function: { name: "preview_semester_plan", description: "Preview the server-bound CSV attachment against the loaded schedule. Takes no arguments. Read-only draft; never reserves rooms or verifies live coverage.", strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false } } },
  { type: "function", function: { name: "search_courses", description: "Search stored courses by Class Number, course code or topic. Use null for an unspecified term; ask for a term when several sections match.", strict: true, parameters: { type: "object", properties: { query: { type: "string", minLength: 1, maxLength: 200 }, term: { type: ["string", "null"], pattern: "^[0-9]{4}(SP|SU|FA|S1|S2)$" } }, required: ["query", "term"], additionalProperties: false } } },
  { type: "function", function: { name: "review_conflicts", description: "Read actual overlapping dates and source evidence for administrator review.", strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false } } },
  { type: "function", function: { name: "room_statistics", description: "Read recorded room capacity, building, features and missing location data.", strict: true, parameters: { type: "object", properties: {}, required: [], additionalProperties: false } } },
];

export interface PlanningAssistantDependencies {
  capability?: AgentCapability;
  authorize: () => Promise<unknown>;
  listRooms: () => Promise<PlannerRoom[]>;
  preview: (requests: SemesterRequest[], policy?: "balanced" | "continuity" | "teaching-continuity" | "historical-evidence") => Promise<SemesterPreview>;
  searchCourses?: (query: string, term?: string) => Promise<CourseSearchResult>;
  reviewConflicts?: () => Promise<ConflictReview>;
  roomStatistics?: () => Promise<RoomStatistics>;
  model?: OpenRouterClient | null;
  listPlanningTerms?: () => Promise<PlanningTermCatalog>;
  queryStoredCourses?: (input: { query?: string | null; term?: string | null; instructorId?: string | null }) => Promise<CourseSearchResult>;
  findPlanningInstructors?: (query: string) => Promise<PlanningInstructorCatalog>;
  previewStoredCourses?: (courseIds: string[], policy?: "balanced" | "continuity" | "teaching-continuity" | "historical-evidence") => Promise<SemesterPreview>;
  reviewCourseConflicts?: (courseIds?: string[]) => Promise<ConflictReview>;
  getCourseConflictOptions?: (courseId: string, conflicts: ConflictReview) => Promise<CourseConflictOptions | undefined>;
  searchHistoricalEvidence?: (input: HistoricalEvidenceQuery) => Promise<HistoricalEvidenceResult>;
  previewHistoricalCourse?: (input: HistoricalPreviewInput) => Promise<SemesterPreview>;
  searchRoomAvailability?: (query: RoomAvailabilitySearchQuery) => Promise<RoomAvailabilitySearchEvidence>;
  queryRoomAvailability?: (query: RoomAvailabilityQuery) => Promise<RoomAvailabilityEvidence>;
  lookupTeachingHistory?: (input: { courseCode: string; term: string; topic: string | null }) => Promise<TeachingHistoryResult>;
}

const SYSTEM = `You assist scheduling administrators. Available read-only tools are list_rooms, preview_semester_plan, search_courses, review_conflicts and room_statistics. search_courses takes query and optional term. search_teaching_evidence takes query and beforeTerm:null or a term. preview_historical_course requires a source ID discovered by a current-request search plus target schedule fields supplied by the user; ask for missing data. Never copy historical Class Number, schedule or enrollment. All other tools take exactly {}.
search_teaching_evidence returns source schedules including Pending review and planning drafts; it does not establish verified history or preferences. Always preserve source/status. usePendingHistory requires explicit user opt-in; default false.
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
  if (call.function.name === "search_teaching_evidence") {
    const parsed = HistoricalSearchArguments.safeParse(args);
    if (parsed.success) return { name: "search_teaching_evidence" as const, ...parsed.data };
  }
  if (call.function.name === "preview_historical_course") {
    const parsed = HistoricalPreviewArguments.safeParse(args);
    if (parsed.success) return { name: "preview_historical_course" as const, ...parsed.data };
  }
  if (call.function.name === "search_courses") {
    const parsed = SearchArguments.safeParse(args);
    if (parsed.success) return { name: "search_courses" as const, ...parsed.data };
  }
  if (EmptyArguments.safeParse(args).success) {
    if (call.function.name === "list_rooms") return { name: "list_rooms" as const };
    if (call.function.name === "preview_semester_plan") return { name: "preview_semester_plan" as const };
    if (call.function.name === "review_conflicts") return { name: "review_conflicts" as const };
    if (call.function.name === "room_statistics") return { name: "room_statistics" as const };
  }
  throw new ServiceError("The model requested an unknown tool or invalid tool arguments.", 502);
}

export async function runPlanningAssistant(input: PlanningAssistantInput, deps: PlanningAssistantDependencies): Promise<PlanningAssistantResult> {
  await authorize(deps);
  const parsed = PlanningAssistantBody.safeParse(input);
  if (!parsed.success) throw new ServiceError("Invalid assistant request. Provide a message up to 4,000 characters and an optional CSV up to 100 KB.", 400);
  const body = parsed.data;
  if (deps.capability === "faculty-read" && (body.csv || body.action === "plan")) throw new ServiceError("Semester planning requires scheduling staff permission. Faculty accounts can query public records.", 403);
  if (body.action === "history" && !HistoricalSearchArguments.safeParse({ query: body.message, beforeTerm: body.term ?? null }).success) throw new ServiceError("Enter a teaching-history query up to 200 characters.", 400);
  if (body.action === "search" && !SearchArguments.safeParse({ query: body.message, term: body.term }).success) {
    throw new ServiceError("Enter a search query up to 200 characters.", 400);
  }
  if (body.action === "course-conflict") {
    if (body.csv || body.message.length > 200 || !/^(?:[a-z]{2,8}\s*\d{1,4}[a-z]?[.\-\s]+\d{1,4}|\d{1,10})$/iu.test(body.message)) {
      throw new ServiceError("Enter a full course and section such as COMP 301-001, or its Class Number. Add the term if needed.", 400);
    }
    return runConversationalAssistant(body, deps, null, groundRoomSchedule(body));
  }
  // Validate user data before a paid model request or a schedule read.
  const attachedRequests = body.csv ? parseCsv(body.csv) : null;
  if (!attachedRequests && (body.action === "chat" || !body.action)) {
    const draft = parseCourseRoomDraft(body.message);
    if (draft) {
      if (!agentToolAllowed(deps.capability, "preview_semester_plan")) throw new ServiceError("Semester planning requires scheduling staff permission. Faculty accounts can query public records.", 403);
      if ("error" in draft) throw new ServiceError(draft.error, 400);
      try { validateSemesterRequests([draft.request]); }
      catch (error) { throw new ServiceError(error instanceof Error ? error.message : "Check the proposed class schedule.", 400); }
      const preview = await deps.preview([draft.request], draft.policy);
      return {
        status: "DRAFT", mode: "tools", preview, warnings: preview.plan.warnings,
        explanation: "The draft considers capacity, equipment, instructor preferences, and overlaps in the loaded schedule. Review the room rationale and verify current coverage before scheduling.",
        activity: [{ tool: "preview_semester_plan", status: "complete" }],
      };
    }
    const search = groundRoomAvailabilitySearch(body.message);
    if (search.recognized) {
      const language = responseLanguage(body);
      const base = { status: "DRAFT", mode: "tools", preview: null } as const;
      if (!search.query) {
        const question = language === "zh"
          ? "请确认一个房间或所需座位数，以及最多一个月的日期范围；如需指定时段，请提供纽约时间的起止时间。"
          : "Give me a room or a minimum seat count and up to one month of dates. If you specify hours, include both times in New York time.";
        return { ...base, warnings: [], activity: [], explanation: question, clarification: { reason: "room_schedule", question, choices: [] } };
      }
      await authorize(deps);
      if (!deps.searchRoomAvailability) throw new ServiceError("Availability search is unavailable.", 503);
      const availabilitySearch = await deps.searchRoomAvailability(search.query);
      return { ...base, warnings: [], activity: [{ tool: "query_room_availability", status: "complete" }],
        explanation: formatAvailabilitySearchAnswer(availabilitySearch, language), availabilitySearch };
    }
  }
  if (body.action === "chat" || !body.action) {
    const schedule = groundRoomSchedule(body);
    if (body.action === "chat" || schedule.recognized) {
      return runConversationalAssistant(body, deps, attachedRequests, schedule);
    }
  }
  let preview: SemesterPreview | null = null;
  let inventory: PlannerRoom[] | null = null;
  let courses: CourseSearchResult | undefined;
  let conflicts: ConflictReview | undefined;
  let roomStats: RoomStatistics | undefined;
  let historicalEvidence: HistoricalEvidenceResult | undefined;
  const knownHistoricalIds = new Set<string>();
  const historicalScope: HistoricalSourceScope = { records: [], exposedIds: [], complete: true };
  let clarification: AgentClarification | undefined;
  const activity: PlanningAssistantResult["activity"] = [];
  const result = (mode: "tools" | "model", explanation: string): PlanningAssistantResult => ({
    status: "DRAFT", mode, explanation, warnings: preview ? [...preview.plan.warnings] : [], preview, activity,
    ...(courses ? { courses } : {}), ...(conflicts ? { conflicts } : {}), ...(roomStats ? { roomStats } : {}), ...(historicalEvidence ? { historicalEvidence } : {}), ...(clarification ? { clarification } : {}),
  });
  const execute = async (tool: ReturnType<typeof parseTool>) => {
    await authorize(deps);
    if (!agentToolAllowed(deps.capability, tool.name)) throw new ServiceError("This Agent tool requires scheduling staff permission.", 403);
    try {
      let summary: unknown;
      if (tool.name === "search_teaching_evidence") {
        if (!deps.searchHistoricalEvidence) throw new ServiceError("Historical teaching evidence is unavailable.", 503);
        historicalEvidence = await deps.searchHistoricalEvidence({ query: tool.query, ...(tool.beforeTerm ? { beforeTerm: tool.beforeTerm } : {}), limit: 25 });
        for (const row of historicalEvidence.records) knownHistoricalIds.add(row.id);
        summary = compactHistoricalEvidence(historicalEvidence);
        historicalScope.records = [...new Map([...historicalScope.records, ...historicalEvidence.records].map((record) => [record.id, record])).values()];
        historicalScope.exposedIds = [...new Set([...historicalScope.exposedIds, ...((summary as { records: { id: string }[] }).records).map((record) => record.id)])];
        historicalScope.complete &&= historicalEvidence.offset === 0 && !historicalEvidence.hasMore && historicalEvidence.matchedTotal === historicalEvidence.records.length;
      } else if (tool.name === "preview_historical_course") {
        if (!knownHistoricalIds.has(tool.recordId)) throw new ServiceError("Search historical teaching evidence in this request before previewing a source record.", 502);
        if (!deps.previewHistoricalCourse) throw new ServiceError("Historical course preview is unavailable.", 503);
        const { name: toolName, ...target } = tool;
        void toolName;
        const userTurns = [...(body.history ?? []).filter((turn) => turn.role === "user").map((turn) => turn.content), body.message];
        if (target.usePendingHistory && !hasPendingHistoryConsent(userTurns)) throw new ServiceError("Pending published history requires explicit user opt-in.", 502);
        const code = normalizeHistoryCourseCode(target.courseCode) ?? normalizeHistoryCourseCode(historicalScope.records.find((record) => record.id === target.recordId)?.courseCode);
        let sourceScope = { ...historicalScope, complete: false };
        if (code && deps.searchHistoricalEvidence) {
          await authorize(deps);
          const broad = await deps.searchHistoricalEvidence({ courseCode: code, beforeTerm: target.targetTerm, limit: 100 });
          sourceScope = { ...historicalScope, records: [...new Map([...historicalScope.records, ...broad.records].map((record) => [record.id, record])).values()], complete: broad.offset === 0 && !broad.hasMore && broad.matchedTotal === broad.records.length };
        }
        if (!historicalSourceIsGrounded(target, sourceScope, userTurns)) {
          clarification = { reason: "course_selection", question: "Choose the historical course, exact topic, instructor and section before previewing. A combined listing also needs an explicit course code. Narrow an incomplete search or select a source.", choices: historicalSourceChoices(historicalScope) };
          return { needsClarification: true, ...clarification };
        }
        if (!historicalTargetIsGrounded(target, userTurns)) {
          clarification = { reason: "missing_schedule", question: "Provide the exact target term, enrollment, full weekday set, paired start/end times (with AM/PM or 24-hour time) and paired start/end dates. Latest corrections take precedence; historical meeting data is not reused.", choices: [] };
          return { needsClarification: true, ...clarification };
        }
        preview = await deps.previewHistoricalCourse(target);
        summary = compactPreview(preview);
      } else if (tool.name === "list_rooms") {
        inventory = await deps.listRooms();
        summary = compactRooms(inventory);
      } else if (tool.name === "search_courses") {
        if (!deps.searchCourses) throw new ServiceError("Course search is unavailable.", 503);
        const found = await deps.searchCourses(tool.query, tool.term);
        courses = deps.capability === "faculty-read" ? facultyCourseSearch(found) : found;
        summary = { total: courses.total, truncated: courses.truncated, courses: courses.courses.slice(0, 12).map((c) => ({
          term: boundedText(c.term, 16), classNumber: c.classNumber === null ? null : boundedText(c.classNumber, 32),
          code: boundedText(c.code, 80), section: boundedText(c.section, 16), title: boundedText(c.title, 100),
        })) };
      } else if (tool.name === "review_conflicts") {
        if (!deps.reviewConflicts) throw new ServiceError("Conflict review is unavailable.", 503);
        const review = await deps.reviewConflicts();
        conflicts = deps.capability === "faculty-read" ? facultyConflictReview(review) : review;
        summary = { counts: conflicts.counts, requiresReview: true };
      } else if (tool.name === "room_statistics") {
        if (!deps.roomStatistics) throw new ServiceError("Room statistics are unavailable.", 503);
        roomStats = await deps.roomStatistics();
        summary = { totalRooms: roomStats.totalRooms, buildings: roomStats.buildings.slice(0, 20).map((building) => ({ ...building, building: boundedText(building.building, 100) })), buildingsOmitted: Math.max(0, roomStats.buildings.length - 20), note: boundedText(roomStats.note, 500) };
      } else {
        if (!attachedRequests) throw new ServiceError("Attach a CSV draft before requesting a preview tool result.", 400);
        preview = body.policy ? await deps.preview(attachedRequests, body.policy) : await deps.preview(attachedRequests);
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
    if (historicalEvidence) parts.push(historicalEvidenceExplanation(historicalEvidence, responseLanguage(body)));
    if (courses) parts.push(`Found ${courses.total}${courses.truncated ? " or more" : ""} matching course records. Use the term and Class Number to select the section.`);
    if (conflicts) parts.push(`Source review found ${conflicts.counts.overlap} overlaps, ${conflicts.counts.possibleDuplicate} possible duplicates and ${conflicts.counts.sourceDisagreement} source disagreements. Review the dated evidence below.`);
    if (roomStats) parts.push(`Recorded inventory has ${roomStats.totalRooms} rooms across ${roomStats.buildings.length} building groups. Review the capacity and missing-data statistics below.`);
    if (clarification) parts.push(clarification.question);
    if (!parts.length) parts.push(`No tool result was returned. No semester preview was produced.${attachedRequests ? " Ask to preview the attached CSV." : " Attach a semester CSV to request a draft."}`);
    parts.push("No rooms were reserved. Current availability remains unverified.");
    return parts.join(" ");
  };
  // An explicit task binds the operation and its inputs on the server. A model is used only for auto requests.
  if (body.action) {
    if (body.action === "history") {
      await execute({ name: "search_teaching_evidence", query: body.message, beforeTerm: body.term ?? null });
    } else if (body.action === "search") {
      await execute({ name: "search_courses", query: body.message, term: body.term });
    } else if (body.action === "conflicts" || body.action === "rooms") {
      await execute({ name: body.action === "conflicts" ? "review_conflicts" : "room_statistics" });
    } else {
      await execute({ name: "preview_semester_plan" });
    }
    return result("tools", evidenceExplanation());
  }
  if (!deps.model) {
    if (!body.csv) return result("tools", "The model is not connected. Attach a semester CSV to run the deterministic planning tool.");
    await execute({ name: "preview_semester_plan" });
    return result("tools", evidenceExplanation());
  }
  const messages: OpenRouterMessage[] = [
    { role: "system", content: SYSTEM },
    { role: "user", content: JSON.stringify({ message: body.message, action: body.action, term: body.term, policy: body.policy, attachment: { attached: attachedRequests !== null, requestCount: attachedRequests?.length ?? 0 } }) },
  ];
  let toolCount = 0;
  const ids = new Set<string>();
  for (let round = 0; round < 4; round++) {
    let response: OpenRouterMessage;
    try { response = await deps.model.complete(messages, PLANNING_AGENT_TOOLS.filter((tool) => agentToolAllowed(deps.capability, tool.function.name))); }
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
      if (!agentToolAllowed(deps.capability, call.function.name)) throw new ServiceError("This Agent tool requires scheduling staff permission.", 403);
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
      if (clarification) return result("model", evidenceExplanation());
      messages.push({ role: "tool", tool_call_id: calls[index].id, content: JSON.stringify(output) });
    }
  }
  throw new ServiceError("The assistant reached its model round limit (four calls). Shorten the request and try again.", 502);
}
