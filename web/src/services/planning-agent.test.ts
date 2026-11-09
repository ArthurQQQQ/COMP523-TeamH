import { describe, expect, it, vi } from "vitest";
import type { SemesterPreview } from "./semester-planning";
import { createOpenRouter } from "@/integrations/openrouter";
import type { OpenRouterMessage } from "@/integrations/openrouter";
import { parseSemesterCsv } from "@/lib/semester-csv";
import { planSemester } from "@/lib/semester-planner";
import { unknownPlanningCoverage } from "@/lib/planning-provenance";
import { runPlanningAssistant } from "./planning-agent";

const csv = "id,title,enrollment,days,start,end,startDate,endDate\nnew-1,Example course,30,MWF,09:00,09:50,2027-01-11,2027-04-30";
const preview = { plan: { status: "DRAFT", assignments: [], unassigned: [], summary: { requested: 1, proposed: 0, unassigned: 1 }, warnings: ["Coverage unknown"], checkedAgainst: "loaded-schedule", requiresLiveRecheck: true }, sources: { googleCalendarMode: "mock", twentyFiveLiveMode: "mock", lastGoogleSync: null, lastTwentyFiveLiveSync: null }, coverage: [], generatedAt: "2026-11-09T00:00:00Z" } as SemesterPreview;
const call = (name: string, args: unknown, id = "call-1") => ({ id, type: "function" as const, function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } });
const deps = () => ({ authorize: vi.fn(async () => "admin@unc.edu" as string | null), listRooms: vi.fn(async () => [{ id: "r1", name: "SN011", capacity: 40 }]), preview: vi.fn<(requests: unknown) => Promise<SemesterPreview>>(async () => preview) });

describe("planning assistant", () => {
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
    const sent: { messages: OpenRouterMessage[]; max_completion_tokens: number; tools: unknown[] }[] = [];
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
    expect(sent.every((body) => body.max_completion_tokens === 1200)).toBe(true);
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
