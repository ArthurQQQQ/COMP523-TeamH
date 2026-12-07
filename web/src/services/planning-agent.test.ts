import type { HistoricalEvidenceRecord, HistoricalEvidenceResult, HistoricalEvidenceQuery } from "@/lib/historical-evidence";
import { describe, expect, it, vi } from "vitest";
import type { SemesterPreview } from "./semester-planning";
import { createOpenRouter } from "@/integrations/openrouter";
import type { OpenRouterMessage } from "@/integrations/openrouter";
import { parseSemesterCsv } from "@/lib/semester-csv";
import { planSemester } from "@/lib/semester-planner";
import { unknownPlanningCoverage } from "@/lib/planning-provenance";
import { runPlanningAssistant } from "./planning-agent";
import type { CourseSearchResult, RoomStatistics } from "@/lib/scheduling-records";
import type { ConflictReview } from "@/lib/conflict-evidence";

const csv = "id,title,enrollment,days,start,end,startDate,endDate\nnew-1,Example course,30,MWF,09:00,09:50,2027-01-11,2027-04-30";
const singleCoursePrompt = "Find the best classroom for COMP 541 with Montek Singh in Spring 2027. It has 20 students and meets Mondays, Wednesdays, and Fridays from 1:25 PM to 2:15 PM, 2027-01-11 to 2027-01-15. Use pending published history.";
const preview = { plan: { status: "DRAFT", assignments: [], unassigned: [], summary: { requested: 1, proposed: 0, unassigned: 1 }, warnings: ["Coverage unknown"], checkedAgainst: "loaded-schedule", requiresLiveRecheck: true }, sources: { googleCalendarMode: "mock", twentyFiveLiveMode: "mock", lastGoogleSync: null, lastTwentyFiveLiveSync: null }, coverage: [], generatedAt: "2026-11-09T00:00:00Z" } as SemesterPreview;
const call = (name: string, args: unknown, id = "call-1") => ({ id, type: "function" as const, function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } });
const courses: CourseSearchResult = {
  query: "01234", term: "2026FA", total: 1, truncated: false,
  courses: [{ id: "course-1", code: "COMP 790", section: "001", term: "2026FA", classNumber: "01234", title: "Recorded special topic", instructorId: null, instructor: null, enrollment: 20, aliases: [], meetings: [] }],
};
const conflicts: ConflictReview = { generatedAt: "2026-11-24T00:00:00Z", counts: { overlap: 2, possibleDuplicate: 1, sourceDisagreement: 1 }, items: [], omittedItems: 0 };
const roomStats: RoomStatistics = { generatedAt: "2026-11-24T00:00:00Z", totalRooms: 1, buildings: [{ building: "SN", rooms: 1, classrooms: 1, recordedSeats: 40, minSeats: 40, maxSeats: 40, missingFeatures: 1, missingLocation: 1 }], rooms: [{ id: "r1", name: "SN011", building: "SN", category: "CLASSROOM", capacity: 40, features: [], location: null }], note: "One room lacks recorded features and location details." };
const deps = () => ({ authorize: vi.fn(async () => "admin@unc.edu" as string | null), listRooms: vi.fn(async () => [{ id: "r1", name: "SN011", capacity: 40 }]), preview: vi.fn<(requests: unknown) => Promise<SemesterPreview>>(async () => preview), searchCourses: vi.fn<(query: string, term?: string) => Promise<CourseSearchResult>>(async () => courses), reviewConflicts: vi.fn(async () => conflicts), roomStatistics: vi.fn(async () => roomStats) });

describe("planning assistant", () => {
  it("previews an explicit course schedule and constraints without a CSV or a model call", async () => {
    const d = deps();
    const complete = vi.fn(async () => { throw new Error("An explicit draft needs no model request"); });
    const result = await runPlanningAssistant({ message: `${singleCoursePrompt} Prefer Brooks Building. It needs a projector.`, action: "chat" }, { ...d, model: { complete } });
    expect(result).toMatchObject({ mode: "tools", status: "DRAFT", preview, activity: [{ tool: "preview_semester_plan", status: "complete" }] });
    expect(complete).not.toHaveBeenCalled();
    expect(d.preview).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ courseCode: "COMP 541", instructorName: "Montek Singh", term: "2027SP", enrollment: 20, days: ["MON", "WED", "FRI"], startMinute: 805, endMinute: 855, startDate: "2027-01-11", endDate: "2027-01-15", preferredBuilding: "Brooks Building", requiredFeatures: ["projector"] })], "historical-evidence");
  });

  it("keeps no-CSV course drafts staff-only and validates the dates before previewing", async () => {
    const d = deps();
    await expect(runPlanningAssistant({ message: singleCoursePrompt, action: "chat" }, { ...d, capability: "faculty-read" })).rejects.toMatchObject({ status: 403 });
    await expect(runPlanningAssistant({ message: singleCoursePrompt.replace("2027-01-15", "2027-01-32"), action: "chat" }, d)).rejects.toMatchObject({ status: 400 });
    expect(d.preview).not.toHaveBeenCalled();
  });

  it.each(["plan", "search", "conflicts", "rooms"] as const)("binds the explicit %s task before considering a configured model", async (action) => {
    const d = deps();
    const complete = vi.fn(async () => { throw new Error("A paid model must not be called for an explicit task"); });
    const result = await runPlanningAssistant({ message: "01234", action, ...(action === "plan" ? { csv, policy: "continuity" as const } : {}), ...(action === "search" ? { term: "2026FA" } : {}) }, { ...d, model: { complete } });
    expect(result.mode).toBe("tools");
    expect(complete).not.toHaveBeenCalled();
    expect(d.listRooms).not.toHaveBeenCalled();
    expect(d.preview).toHaveBeenCalledTimes(action === "plan" ? 1 : 0);
    expect(d.searchCourses).toHaveBeenCalledTimes(action === "search" ? 1 : 0);
    expect(d.reviewConflicts).toHaveBeenCalledTimes(action === "conflicts" ? 1 : 0);
    expect(d.roomStatistics).toHaveBeenCalledTimes(action === "rooms" ? 1 : 0);
    if (action === "plan") expect(d.preview).toHaveBeenCalledWith(expect.any(Array), "continuity");
    if (action === "search") expect(d.searchCourses).toHaveBeenCalledWith("01234", "2026FA");
    expect(result.activity).toHaveLength(1);
  });
  it("requires the explicit plan attachment without calling the configured model", async () => {
    const d = deps(); const complete = vi.fn();
    await expect(runPlanningAssistant({ message: "Plan", action: "plan" }, { ...d, model: { complete } })).rejects.toMatchObject({ status: 400 });
    expect(complete).not.toHaveBeenCalled();
    expect(d.preview).not.toHaveBeenCalled();
  });
  it.each(["search", "conflicts", "rooms"] as const)("runs the %s evidence tool without a model or CSV", async (action) => {
    const d = deps();
    const result = await runPlanningAssistant({ message: "01234", action, term: "2026FA" }, d);
    expect(result.mode).toBe("tools");
    expect(result.preview).toBeNull();
    expect(d.preview).not.toHaveBeenCalled();
    expect(d.listRooms).not.toHaveBeenCalled();
    expect(d.authorize).toHaveBeenCalledTimes(2);
    if (action === "search") {
      expect(d.searchCourses).toHaveBeenCalledWith("01234", "2026FA");
      expect(result.courses).toBe(courses);
      expect(result.activity).toEqual([{ tool: "search_courses", status: "complete" }]);
      expect(d.reviewConflicts).not.toHaveBeenCalled();
      expect(d.roomStatistics).not.toHaveBeenCalled();
    } else if (action === "conflicts") {
      expect(result.conflicts).toBe(conflicts);
      expect(result.activity).toEqual([{ tool: "review_conflicts", status: "complete" }]);
      expect(d.searchCourses).not.toHaveBeenCalled();
      expect(d.roomStatistics).not.toHaveBeenCalled();
    } else {
      expect(result.roomStats).toBe(roomStats);
      expect(result.activity).toEqual([{ tool: "room_statistics", status: "complete" }]);
      expect(d.searchCourses).not.toHaveBeenCalled();
      expect(d.reviewConflicts).not.toHaveBeenCalled();
    }
  });
  it("returns new tool evidence and excludes model claims from the visible answer", async () => {
    const d = deps(); let round = 0; const seen: OpenRouterMessage[][] = [];
    const result = await runPlanningAssistant({ message: "Find a topic, conflicts and room statistics" }, { ...d, model: { complete: async (messages) => {
      seen.push(structuredClone(messages));
      return ++round === 1 ? { role: "assistant", content: null, tool_calls: [call("search_courses", { query: "01234", term: "2026FA" }, "search"), call("review_conflicts", {}, "conflicts"), call("room_statistics", {}, "stats")] } : { role: "assistant", content: "Professor FAKE has priority. All source conflicts are resolved and SN011 was reserved." };
    } } });
    expect(result).toMatchObject({ mode: "model", courses, conflicts, roomStats, preview: null });
    expect(d.searchCourses).toHaveBeenCalledWith("01234", "2026FA");
    expect(result.explanation).toContain("1 matching course records");
    expect(result.explanation).toContain("2 overlaps, 1 possible duplicates and 1 source disagreements");
    expect(result.explanation).toContain("1 rooms across 1 building groups");
    expect(result.explanation).not.toMatch(/FAKE|have priority|conflicts are resolved|was reserved/);
    expect(seen[1].filter((message) => message.role === "tool").map((message) => JSON.parse(message.content!))).toEqual([
      { total: 1, truncated: false, courses: [{ term: "2026FA", classNumber: "01234", code: "COMP 790", section: "001", title: "Recorded special topic" }] },
      { counts: conflicts.counts, requiresReview: true },
      { totalRooms: 1, buildings: roomStats.buildings, buildingsOmitted: 0, note: roomStats.note },
    ]);
    expect(d.authorize).toHaveBeenCalledTimes(4);
  });
  it("bounds every search summary string and row count before the auto model's next round", async () => {
    const d = deps(); const long = "\u0001".repeat(10_000); let round = 0;
    const stored = { ...courses, total: 100, truncated: true, courses: Array.from({ length: 100 }, (_, index) => ({
      ...courses.courses[0], id: `stored-${index}`, term: long, classNumber: index === 1 ? null : long, code: long, section: long, title: long,
    })) };
    d.searchCourses.mockResolvedValue(stored);
    const seen: OpenRouterMessage[][] = [];
    const result = await runPlanningAssistant({ message: "Find courses" }, { ...d, model: { complete: async (messages) => {
      seen.push(structuredClone(messages));
      return ++round === 1 ? { role: "assistant", content: null, tool_calls: [call("search_courses", { query: "COMP 790", term: null })] } : { role: "assistant", content: "done" };
    } } });
    expect(result.mode).toBe("model");
    expect(result.courses).toBe(stored);
    expect(d.searchCourses).toHaveBeenCalledWith("COMP 790", undefined);
    const output = seen[1].find((message) => message.role === "tool")!.content!;
    expect(new TextEncoder().encode(output).length).toBeLessThanOrEqual(20_000);
    const summary = JSON.parse(output);
    expect(summary).toMatchObject({ total: 100, truncated: true });
    expect(summary.courses).toHaveLength(12);
    expect(summary.courses[0].term).toHaveLength(16);
    expect(summary.courses[0].classNumber).toHaveLength(32);
    expect(summary.courses[0].code).toHaveLength(80);
    expect(summary.courses[0].section).toHaveLength(16);
    expect(summary.courses[0].title).toHaveLength(100);
    expect(summary.courses[1].classNumber).toBeNull();
  });
  it.each([{ query: "01234", actor: "forged" }, { query: "01234", term: "Fall" }, { query: "" }, { query: "01234", apply: true }])("rejects invalid search arguments before executing any tool in the batch (%#)", async (args) => {
    const d = deps();
    await expect(runPlanningAssistant({ message: "Inspect schedule" }, { ...d, model: { complete: async () => ({ role: "assistant", content: null, tool_calls: [call("review_conflicts", {}, "safe-first"), call("search_courses", args, "unsafe-search")] }) } })).rejects.toThrow(/tool/i);
    expect(d.reviewConflicts).not.toHaveBeenCalled();
    expect(d.searchCourses).not.toHaveBeenCalled();
    expect(d.roomStatistics).not.toHaveBeenCalled();
    expect(d.listRooms).not.toHaveBeenCalled();
    expect(d.preview).not.toHaveBeenCalled();
  });
  it.each(["balanced", "continuity"] as const)("passes the administrator's %s policy into deterministic previews", async (policy) => {
    const d = deps();
    await runPlanningAssistant({ message: "Plan", csv, policy }, d);
    expect(d.preview).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: "new-1" })]), policy);
  });
  it("passes the administrator's policy to model-triggered previews without accepting a model override", async () => {
    const d = deps(); let round = 0;
    await runPlanningAssistant({ message: "Plan", csv, policy: "continuity" }, { ...d, model: { complete: async () => ++round === 1 ? { role: "assistant", content: null, tool_calls: [call("preview_semester_plan", {})] } : { role: "assistant", content: "done" } } });
    expect(d.preview).toHaveBeenCalledWith(expect.any(Array), "continuity");
    d.preview.mockClear();
    await expect(runPlanningAssistant({ message: "Plan", csv, policy: "continuity" }, { ...d, model: { complete: async () => ({ role: "assistant", content: null, tool_calls: [call("preview_semester_plan", { policy: "balanced" })] }) } })).rejects.toThrow(/tool/i);
    expect(d.preview).not.toHaveBeenCalled();
  });
  it("runs the deterministic preview dependency without a provider", async () => {
    const d = deps();
    const result = await runPlanningAssistant({ message: "Plan", csv }, d);
    expect(result).toMatchObject({ status: "DRAFT", mode: "tools", preview, warnings: ["Coverage unknown"], activity: [{ tool: "preview_semester_plan", status: "complete" }] });
    expect(d.preview.mock.calls[0][0]).toEqual([expect.objectContaining({ id: "new-1", enrollment: 30 })]);
    expect(d.authorize).toHaveBeenCalledTimes(2);
  });
  it("honestly asks for CSV when no provider or CSV is available", async () => {
    const d = deps();
    expect(await runPlanningAssistant({ message: "Find rooms" }, d)).toMatchObject({ mode: "tools", preview: null, activity: [], explanation: expect.stringMatching(/CSV/) });
    expect(d.preview).not.toHaveBeenCalled();
  });
  it("executes inventory then preview and uses only the server plan in cards", async () => {
    const d = deps(); const seen: OpenRouterMessage[][] = []; let round = 0;
    const model = { complete: async (messages: OpenRouterMessage[]) => {
      seen.push(structuredClone(messages)); round++;
      return round === 1 ? { role: "assistant" as const, content: null, tool_calls: [call("list_rooms", {})] }
        : round === 2 ? { role: "assistant" as const, content: null, tool_calls: [call("preview_semester_plan", {}, "call-2")] }
        : { role: "assistant" as const, content: "I booked imaginary room X." };
    } };
    const result = await runPlanningAssistant({ message: "Plan", csv }, { ...d, model });
    expect(result.preview).toBe(preview); expect(result.mode).toBe("model");
    expect(result.activity).toEqual([{ tool: "list_rooms", status: "complete" }, { tool: "preview_semester_plan", status: "complete" }]);
    expect(result.explanation).toContain("1 course request");
    expect(result.explanation).toContain("SN011 (40 seats)");
    expect(result.explanation).not.toContain("imaginary");
    expect(result.explanation).not.toContain("I booked");
    expect(seen[2].some((m) => m.role === "tool" && m.content?.includes("Coverage unknown"))).toBe(true);
    expect(d.authorize).toHaveBeenCalledTimes(3);
  });
  it.each([call("apply_booking", {}), call("list_rooms", { actor: "other" }), call("preview_semester_plan", { apply: true }), call("preview_semester_plan", { actor: "other" }), call("preview_semester_plan", { csv }), call("preview_semester_plan", "{invalid"), call("list_rooms", "null")])("rejects unsafe or malformed tool call %#", async (tool) => {
    const d = deps();
    await expect(runPlanningAssistant({ message: "Plan", csv }, { ...d, model: { complete: async () => ({ role: "assistant", content: null, tool_calls: [tool] }) } })).rejects.toThrow(/tool/i);
    expect(d.listRooms).not.toHaveBeenCalled(); expect(d.preview).not.toHaveBeenCalled();
  });
  it("rejects forged actor/apply input and malformed CSV before data access", async () => {
    const d = deps();
    await expect(runPlanningAssistant({ message: "Plan", csv, actor: "forged" } as never, d)).rejects.toThrow(/request/i);
    await expect(runPlanningAssistant({ message: "Plan", csv: "bad" }, d)).rejects.toThrow(/CSV/);
    expect(d.preview).not.toHaveBeenCalled();
  });
  it("checks entry authorization and checks again before every tool", async () => {
    const d = deps(); d.authorize.mockResolvedValue(null);
    await expect(runPlanningAssistant({ message: "Plan", csv }, d)).rejects.toMatchObject({ status: 403 });
    d.authorize.mockResolvedValueOnce("admin@unc.edu").mockResolvedValue(null);
    await expect(runPlanningAssistant({ message: "Plan", csv }, d)).rejects.toMatchObject({ status: 403 });
    expect(d.preview).not.toHaveBeenCalled();
  });
  it("reports provider failure and never silently falls back to preview", async () => {
    const d = deps();
    await expect(runPlanningAssistant({ message: "Plan", csv }, { ...d, model: { complete: async () => { throw new Error("private provider secret"); } } })).rejects.toThrow("The model provider could not complete the request");
    expect(d.preview).not.toHaveBeenCalled();
  });
  it("caps model rounds at four", async () => {
    const d = deps(); let rounds = 0;
    await expect(runPlanningAssistant({ message: "Plan" }, { ...d, model: { complete: async () => ({ role: "assistant", content: null, tool_calls: [call("list_rooms", {}, `round-${++rounds}`)] }) } })).rejects.toThrow(/round limit/i);
    expect(rounds).toBe(4);
  });
  it("rejects a batch beyond six total tools before executing it", async () => {
    const d = deps();
    await expect(runPlanningAssistant({ message: "Plan" }, { ...d, model: { complete: async () => ({ role: "assistant", content: null, tool_calls: Array.from({ length: 7 }, (_, i) => call("list_rooms", {}, `call-${i}`)) }) } })).rejects.toThrow(/tool limit/i);
    expect(d.listRooms).not.toHaveBeenCalled();
  });
  it("requires attached input before a model can produce a structured preview", async () => {
    const d = deps();
    await expect(runPlanningAssistant({ message: "Plan" }, { ...d, model: { complete: async () => ({ role: "assistant", content: null, tool_calls: [call("preview_semester_plan", {})] }) } })).rejects.toThrow(/attached CSV/);
    expect(d.preview).not.toHaveBeenCalled();
  });
  it.each([undefined, csv])("does not surface hallucinations when no tool evidence exists (%#)", async (attachment) => {
    const d = deps();
    const result = await runPlanningAssistant({ message: "Find rooms", csv: attachment }, { ...d, model: { complete: async () => ({ role: "assistant", content: "Room FAKE999 has 800 seats, is free all semester, and I booked it." }) } });
    expect(result.explanation).not.toMatch(/FAKE999|800|free all semester|I booked/);
    expect(result.explanation).toMatch(/no tool result/i);
    if (!attachment) expect(result.explanation).toMatch(/attach.*CSV/i);
    expect(result.preview).toBeNull();
  });
  it("derives inventory answers from returned room names and capacities only", async () => {
    const d = deps(); let round = 0;
    const result = await runPlanningAssistant({ message: "List rooms" }, { ...d, model: { complete: async () => ++round === 1 ? { role: "assistant", content: null, tool_calls: [call("list_rooms", {})] } : { role: "assistant", content: "FAKE999 seats 800. It is free; booking confirmed." } } });
    expect(result.explanation).toContain("SN011 (40 seats)");
    expect(result.explanation).not.toMatch(/FAKE999|800|booking confirmed|It is free/);
    expect(result.explanation).toMatch(/does not establish availability/i);
  });
  it("binds a 100-course attachment without requiring model CSV echo and sends compact summaries", async () => {
    const largeCsv = csv.split("\n")[0] + "\n" + Array.from({ length: 100 }, (_, i) => `secret-id-${i},PRIVATE COURSE TITLE ${i},30,MWF,09:00,09:50,2027-01-11,2027-04-30`).join("\n");
    const requests = parseSemesterCsv(largeCsv);
    const rooms = Array.from({ length: 13 }, (_, i) => ({ id: `room-${i}`, name: `SN${String(i).padStart(3, "0")}`, capacity: 40 }));
    const largePreview: SemesterPreview = { ...preview, plan: planSemester({ requests, rooms, busyByRoom: {} }), coverage: unknownPlanningCoverage(requests, rooms) };
    largePreview.plan.warnings.push("Coverage unknown");
    const d = deps(); d.preview.mockResolvedValue(largePreview); d.listRooms.mockResolvedValue(rooms);
    const sent: { messages: OpenRouterMessage[]; max_tokens: number; tools: unknown[] }[] = [];
    const client = createOpenRouter({ OPENROUTER_ENABLED: "true", OPENROUTER_API_KEY: "fake-key", OPENROUTER_MODEL: "fake/model" }, async (_url, init) => {
      sent.push(JSON.parse(init!.body as string));
      return Response.json({ choices: [{ finish_reason: sent.length === 1 ? "tool_calls" : "stop", message: sent.length === 1 ? { role: "assistant", content: null, tool_calls: [call("list_rooms", {}, "rooms"), call("preview_semester_plan", {}, "preview")] } : { role: "assistant", content: "I booked FAKE999 for every course." } }] });
    })!;
    const result = await runPlanningAssistant({ message: "Plan attached courses", csv: largeCsv }, { ...d, model: client });
    expect(d.preview.mock.calls[0][0]).toEqual(requests);
    expect(result.preview).toBe(largePreview);
    expect(result.explanation).not.toContain("FAKE999");
    expect(result.explanation).toContain("100 course requests");
    expect(sent).toHaveLength(2);
    expect(sent.every((body) => body.max_tokens === 1200)).toBe(true);
    expect(JSON.parse(sent[0].messages[1].content!)).toMatchObject({ attachment: { attached: true, requestCount: 100 } });
    const sentText = JSON.stringify(sent);
    expect(sentText).not.toContain("PRIVATE COURSE TITLE");
    expect(sentText).not.toContain("secret-id-");
    expect(sentText).not.toContain(largeCsv);
    const outputs = sent[1].messages.filter((message) => message.role === "tool");
    expect(outputs).toHaveLength(2);
    for (const output of outputs) expect(new TextEncoder().encode(output.content!).length).toBeLessThanOrEqual(20_000);
    const summary = JSON.parse(outputs[1].content!);
    expect(summary.summary).toEqual(largePreview.plan.summary);
    expect(summary.warnings).toEqual(largePreview.plan.warnings);
    expect(summary.coverage).toEqual({ total: 1300, unknown: 1300 });
  });
  it("bounds provider rows, warning strings and visible inventory while retaining totals", async () => {
    const rooms = Array.from({ length: 100 }, (_, i) => ({ id: `r${i}`, name: `${i}-` + "\u0001".repeat(1000), capacity: 30 + i }));
    const d = deps(); d.listRooms.mockResolvedValue(rooms);
    d.preview.mockResolvedValue({ ...preview, plan: { ...preview.plan, warnings: Array.from({ length: 30 }, () => "\u0001".repeat(1000)) } });
    let round = 0;
    const messagesSeen: OpenRouterMessage[][] = [];
    const result = await runPlanningAssistant({ message: "Plan", csv }, { ...d, model: { complete: async (messages) => {
      messagesSeen.push(structuredClone(messages));
      return ++round === 1 ? { role: "assistant", content: null, tool_calls: [call("list_rooms", {}, "rooms"), call("preview_semester_plan", {}, "preview")] } : { role: "assistant", content: "FAKE999 is booked." };
    } } });
    const outputs = messagesSeen[1].filter((message) => message.role === "tool").map((message) => message.content!);
    for (const output of outputs) expect(new TextEncoder().encode(output).length).toBeLessThanOrEqual(20_000);
    expect(JSON.parse(outputs[0])).toMatchObject({ count: 100, omitted: 80 });
    expect(JSON.parse(outputs[0]).rooms).toHaveLength(20);
    expect(JSON.parse(outputs[1])).toMatchObject({ warningCount: 30, warningsOmitted: 18, warningTextTruncated: true });
    expect(result.warnings).toHaveLength(30);
    expect(result.explanation).toContain("92 more");
    expect(result.explanation.length).toBeLessThan(1500);
  });
  it("enforces the cumulative six-tool budget across rounds", async () => {
    const d = deps(); let round = 0;
    await expect(runPlanningAssistant({ message: "Plan" }, { ...d, model: { complete: async () => {
      round++;
      return { role: "assistant", content: null, tool_calls: Array.from({ length: 3 }, (_, i) => call("list_rooms", {}, `round-${round}-${i}`)) };
    } } })).rejects.toThrow(/tool limit/i);
    expect(d.listRooms).toHaveBeenCalledTimes(6);
  });
  it("rechecks session for model tools and stops immediately when authorization expires", async () => {
    const d = deps();
    d.authorize.mockResolvedValueOnce("admin@unc.edu").mockResolvedValue(null);
    await expect(runPlanningAssistant({ message: "Plan" }, { ...d, model: { complete: async () => ({ role: "assistant", content: null, tool_calls: [call("list_rooms", {})] }) } })).rejects.toMatchObject({ status: 403 });
    expect(d.listRooms).not.toHaveBeenCalled();
  });
  it("does not expose stored-schedule errors", async () => {
    const d = deps(); d.preview.mockRejectedValue(new Error("private database details"));
    await expect(runPlanningAssistant({ message: "Plan", csv }, d)).rejects.toThrow("The stored schedule could not be checked");
  });
});


describe("published teaching evidence tools", () => {
  const record: HistoricalEvidenceRecord = { id: "history-1", term: "2026SP", courseCode: "COMP 541", courseAliases: [], section: "001", classNumber: "old-123", title: "Digital Logic", instructorName: "Recorded Teacher", roomRaw: "SN 011", roomName: "SN011", scheduleRaw: "MWF 9:00", notes: null, evidenceKind: "published_course_schedule", reviewStatus: "PENDING", sourceName: "UNC CS published schedule", sourceUrl: "https://cs.unc.edu/academics/courses/", sourceHash: "abc", sourceRow: 4, retrievedAt: "2026-11-26T00:00:00Z" };
  const evidence: HistoricalEvidenceResult = { total: 336, matchedTotal: 1, counts: { pending: 330, confirmed: 0, rejected: 0, planningDrafts: 6 }, records: [record], offset: 0, limit: 25, hasMore: false, note: "Published schedules await review." };
  it("runs explicit history search without CSV or paid model, preserving pending status and source", async () => {
    const searchHistoricalEvidence = vi.fn(async () => evidence); const complete = vi.fn();
    const result = await runPlanningAssistant({ action: "history", message: "COMP 541", term: "2027SP" }, { ...deps(), searchHistoricalEvidence, model: { complete } });
    expect(searchHistoricalEvidence).toHaveBeenCalledWith({ query: "COMP 541", beforeTerm: "2027SP", limit: 25 });
    expect(complete).not.toHaveBeenCalled();
    expect(result).toMatchObject({ mode: "tools", historicalEvidence: evidence, preview: null, activity: [{ tool: "search_teaching_evidence", status: "complete" }] });
    expect(result.explanation).toContain("Pending review");
    expect(result.explanation).toContain(record.sourceName);
    expect(result.explanation).toContain(record.sourceUrl);
  });
  it("bounds source evidence sent to the model and ignores fabricated final narrative", async () => {
    const searchHistoricalEvidence = vi.fn(async () => evidence); const messages: OpenRouterMessage[][] = []; let round = 0;
    const result = await runPlanningAssistant({ message: "Find past COMP 541 teaching" }, { ...deps(), searchHistoricalEvidence, model: { complete: async (input) => { messages.push(structuredClone(input)); return ++round === 1 ? { role: "assistant", content: null, tool_calls: [call("search_teaching_evidence", { query: "COMP 541", beforeTerm: null })] } : { role: "assistant", content: "Teacher FAKE has verified preference priority." }; } } });
    expect(result.historicalEvidence).toEqual(evidence);
    expect(result.explanation).toContain("Pending review");
    expect(result.explanation).not.toContain("FAKE");
    const output = JSON.parse(messages[1].find((m) => m.role === "tool")!.content!);
    expect(output.records[0]).toMatchObject({ id: record.id, reviewStatus: "PENDING", sourceName: record.sourceName, sourceUrl: record.sourceUrl });
    expect(new TextEncoder().encode(JSON.stringify(output)).length).toBeLessThanOrEqual(20_000);
  });
  it("rejects oversized history queries before model or evidence reads", async () => {
    const searchHistoricalEvidence = vi.fn(); const complete = vi.fn();
    await expect(runPlanningAssistant({ action: "history", message: "x".repeat(201) }, { ...deps(), searchHistoricalEvidence, model: { complete } })).rejects.toMatchObject({ status: 400 });
    expect(searchHistoricalEvidence).not.toHaveBeenCalled(); expect(complete).not.toHaveBeenCalled();
  });
});


describe("historical source preview hardening in both model paths", () => {
  const record: HistoricalEvidenceRecord = { id: "history-guard", term: "2026SP", courseCode: "COMP 590", courseAliases: ["COMP 590"], section: "001", classNumber: "123", title: "Robotics", instructorName: "Alice Teacher", roomRaw: "FB007", roomName: "FB007", scheduleRaw: "MWF 9:00", notes: null, evidenceKind: "published_course_schedule", reviewStatus: "PENDING", sourceName: "UNC published schedule", sourceUrl: "https://cs.unc.edu/", sourceHash: "abc", sourceRow: 1, retrievedAt: "2026-11-26T00:00:00Z" };
  const target = { recordId: record.id, targetTerm: "2027SP", courseCode: "COMP 590", enrollment: 24, days: ["MON", "WED"], startMinute: 540, endMinute: 590, startDate: "2027-01-11", endDate: "2027-04-30", usePendingHistory: false };
  const schedule = "2027SP, 24 students, MON/WED 09:00–09:50, 2027-01-11 to 2027-04-30.";
  it.each([undefined, "chat"] as const)("clarifies arbitrary source choices with action=%s", async (action) => {
    const records = [record, { ...record, id: "history-other", title: "Graphics", instructorName: "Bob Teacher" }];
    const evidence: HistoricalEvidenceResult = { total: 2, matchedTotal: 2, counts: { pending: 2, confirmed: 0, rejected: 0, planningDrafts: 0 }, records, offset: 0, limit: 25, hasMore: false, note: "Pending sources." };
    const previewHistoricalCourse = vi.fn(async () => preview); let round = 0;
    const complete = vi.fn(async (): Promise<OpenRouterMessage> => ++round === 1 ? { role: "assistant", content: null, tool_calls: [call("search_teaching_evidence", { query: "COMP 590", beforeTerm: null }, "source-search")] } : round === 2 ? { role: "assistant", content: null, tool_calls: [call("preview_historical_course", target, "source-preview")] } : { role: "assistant", content: "Done" });
    const result = await runPlanningAssistant({ action, message: `Preview COMP 590, ${schedule}` }, { ...deps(), model: { complete }, searchHistoricalEvidence: vi.fn(async () => evidence), previewHistoricalCourse });
    expect(result.clarification?.reason).toBe("course_selection"); expect(result.preview).toBeNull(); expect(previewHistoricalCourse).not.toHaveBeenCalled();
  });
  it.each([undefined, "chat"] as const)("does not let a model-invented narrow query manufacture source uniqueness with action=%s", async (action) => {
    const other = { ...record, id: "history-other", title: "Graphics", instructorName: "Bob Teacher" };
    const evidence = (records: HistoricalEvidenceRecord[]): HistoricalEvidenceResult => ({ total: 2, matchedTotal: records.length, counts: { pending: 2, confirmed: 0, rejected: 0, planningDrafts: 0 }, records, offset: 0, limit: 100, hasMore: false, note: "Pending sources." });
    const searchHistoricalEvidence = vi.fn(async (query: HistoricalEvidenceQuery) => evidence(query.courseCode === "COMP 590" ? [record, other] : [record]));
    const previewHistoricalCourse = vi.fn(async () => preview); let round = 0;
    const complete = vi.fn(async (): Promise<OpenRouterMessage> => ++round === 1 ? { role: "assistant", content: null, tool_calls: [call("search_teaching_evidence", { query: "COMP 590 Robotics Alice Teacher", beforeTerm: null }, "source-search")] } : round === 2 ? { role: "assistant", content: null, tool_calls: [call("preview_historical_course", target, "source-preview")] } : { role: "assistant", content: "Done" });
    const result = await runPlanningAssistant({ action, message: `Preview COMP 590, ${schedule}` }, { ...deps(), model: { complete }, searchHistoricalEvidence, previewHistoricalCourse });
    expect(result.clarification?.reason).toBe("course_selection"); expect(previewHistoricalCourse).not.toHaveBeenCalled();
    expect(searchHistoricalEvidence).toHaveBeenCalledWith({ courseCode: "COMP 590", beforeTerm: "2027SP", limit: 100 });
  });
  it.each([undefined, "chat"] as const)("clarifies subset-day and collapsed-date proposals with action=%s", async (action) => {
    const evidence: HistoricalEvidenceResult = { total: 1, matchedTotal: 1, counts: { pending: 1, confirmed: 0, rejected: 0, planningDrafts: 0 }, records: [record], offset: 0, limit: 25, hasMore: false, note: "Pending source." };
    const previewHistoricalCourse = vi.fn(async () => preview); let round = 0;
    const complete = vi.fn(async (): Promise<OpenRouterMessage> => ++round === 1 ? { role: "assistant", content: null, tool_calls: [call("search_teaching_evidence", { query: "COMP 590 Robotics", beforeTerm: null }, "source-search")] } : round === 2 ? { role: "assistant", content: null, tool_calls: [call("preview_historical_course", { ...target, days: ["MON"], endDate: target.startDate }, "source-preview")] } : { role: "assistant", content: "Done" });
    const result = await runPlanningAssistant({ action, message: `Preview COMP 590 Robotics, ${schedule.replace("MON/WED", "MWF")}` }, { ...deps(), model: { complete }, searchHistoricalEvidence: vi.fn(async () => evidence), previewHistoricalCourse });
    expect(result.clarification?.reason).toBe("missing_schedule"); expect(result.preview).toBeNull(); expect(previewHistoricalCourse).not.toHaveBeenCalled();
  });
});
