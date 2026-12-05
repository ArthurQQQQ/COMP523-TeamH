import { describe, expect, it, vi } from "vitest";
import { runPlanningAssistant, type PlanningAssistantDependencies } from "./planning-agent";
import type { OpenRouterClient, OpenRouterMessage } from "@/integrations/openrouter";
const courseResult = { query: "COMP211", term: "2027SP", total: 0, truncated: false, courses: [] };
const tool = (name: string, args: unknown = {}, id = name) => ({ id, type: "function" as const, function: { name, arguments: JSON.stringify(args) } });
const response = (...calls: ReturnType<typeof tool>[]): OpenRouterMessage => ({ role: "assistant", content: null, tool_calls: calls });
function dependencies() {
  return { authorize: vi.fn(async () => "faculty@example.invalid"), listRooms: vi.fn(async () => []), preview: vi.fn(), searchCourses: vi.fn(async () => courseResult), queryStoredCourses: vi.fn(async () => courseResult), findPlanningInstructors: vi.fn(), lookupTeachingHistory: vi.fn(), previewStoredCourses: vi.fn(), previewHistoricalCourse: vi.fn(), queryRoomAvailability: vi.fn() } satisfies PlanningAssistantDependencies;
}
function model(...responses: OpenRouterMessage[]) {
  let next = 0;
  return { complete: vi.fn<OpenRouterClient["complete"]>(async () => responses[next++] ?? { role: "assistant", content: "Done" }) };
}
describe("server-owned Faculty Agent capability", () => {
  it("allows an explicit public course query without planning authority", async () => {
    const d = dependencies();
    const result = await runPlanningAssistant({ action: "search", message: "COMP211", term: "2027SP" }, { ...d, capability: "faculty-read" });
    expect(result.courses).toEqual(courseResult); expect(d.searchCourses).toHaveBeenCalledWith("COMP211", "2027SP");
  });
  it("never accepts capability escalation through request input", async () => {
    const d = dependencies();
    await expect(runPlanningAssistant({ action: "search", message: "COMP211", capability: "staff" } as never, { ...d, capability: "faculty-read" })).rejects.toMatchObject({ status: 400 });
    expect(d.searchCourses).not.toHaveBeenCalled();
  });
  it("rejects a CSV planning attachment before planning or model access", async () => {
    const d = dependencies(); const m = model();
    await expect(runPlanningAssistant({ action: "plan", message: "Plan rooms", csv: "invalid CSV must not reach planner" }, { ...d, capability: "faculty-read", model: m })).rejects.toMatchObject({ status: 403 });
    expect(d.preview).not.toHaveBeenCalled(); expect(m.complete).not.toHaveBeenCalled();
  });
  it("advertises only public read tools and still answers a model course query", async () => {
    const d = dependencies(); const m = model(response(tool("search_courses", { query: "COMP211", term: "2027SP", instructorId: null })));
    const result = await runPlanningAssistant({ action: "chat", message: "Find COMP211 in spring 2027" }, { ...d, capability: "faculty-read", model: m });
    expect(result.courses).toEqual(courseResult);
    const names = m.complete.mock.calls[0][1].map((entry) => entry.function.name);
    expect(names).toContain("search_courses"); expect(names).toContain("search_teaching_evidence");
    for (const name of ["search_instructors", "lookup_teaching_history", "preview_stored_courses", "preview_historical_course", "preview_semester_plan"]) expect(names).not.toContain(name);
  });
  it.each([
    ["search_instructors", { query: "Private instructor" }],
    ["lookup_teaching_history", { courseCode: "COMP211", term: "2027SP", topic: null }],
    ["preview_stored_courses", { courseIds: null, policy: "balanced" }],
    ["preview_semester_plan", {}],
  ])("rejects unexpected model tool %s before private reads or planning", async (name, args) => {
    const d = dependencies(); const m = model(response(tool(name, args)));
    await expect(runPlanningAssistant({ action: "chat", message: "Find a course" }, { ...d, capability: "faculty-read", model: m })).rejects.toMatchObject({ status: 403 });
    expect(d.findPlanningInstructors).not.toHaveBeenCalled(); expect(d.lookupTeachingHistory).not.toHaveBeenCalled(); expect(d.previewStoredCourses).not.toHaveBeenCalled(); expect(d.preview).not.toHaveBeenCalled();
  });
  it("rejects an unsafe model batch before executing its public first call", async () => {
    const d = dependencies(); const m = model(response(tool("search_courses", { query: "COMP211", term: "2027SP", instructorId: null }), tool("search_instructors", { query: "Private" })));
    await expect(runPlanningAssistant({ action: "chat", message: "Find COMP211" }, { ...d, capability: "faculty-read", model: m })).rejects.toMatchObject({ status: 403 }); expect(d.queryStoredCourses).not.toHaveBeenCalled();
  });
  it("rejects a forbidden tool even during a grounded availability request", async () => {
    const d = dependencies(); const m = model(response(tool("search_instructors", { query: "Private" })));
    await expect(runPlanningAssistant({ action: "chat", message: "SN011 2028-04-20 13:00–14:00 available?" }, { ...d, capability: "faculty-read", model: m })).rejects.toMatchObject({ status: 403 }); expect(d.findPlanningInstructors).not.toHaveBeenCalled(); expect(d.queryRoomAvailability).not.toHaveBeenCalled();
  });
  it("rechecks the authenticated grant before executing an allowed read", async () => {
    const d = dependencies(); d.authorize.mockResolvedValueOnce("faculty@example.invalid").mockResolvedValueOnce(null as never);
    await expect(runPlanningAssistant({ action: "search", message: "COMP211" }, { ...d, capability: "faculty-read" })).rejects.toMatchObject({ status: 403 }); expect(d.searchCourses).not.toHaveBeenCalled();
  });
});
