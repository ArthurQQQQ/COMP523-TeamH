import { describe, expect, it, vi } from "vitest";
import type { OpenRouterMessage, OpenRouterTool } from "@/integrations/openrouter";
import type { TeachingHistoryResult } from "./teaching-history";
import type { PlanningAssistantDependencies } from "./planning-agent";
import { runPlanningAssistant } from "./planning-agent";
import { planSemester } from "@/lib/semester-planner";
import type { SemesterPreview } from "./semester-planning";

const evidence = (): TeachingHistoryResult => ({
  courseCode: "COMP 79", term: "2027SP", topic: "Robotics", asOf: "2026-11-26", truncated: false,
  instructors: [{ id: "teacher-a", name: "Recorded Teacher", email: "recorded@example.invalid", priorRoomNames: ["FB009"], experience: {
    affiliation: { status: "recorded", startedOn: "2022-08-01", source: "Approved department record" },
    courseExperience: { status: "returning", priorTerms: ["2026SP"], priorRoomIds: ["room-a"], evidenceCount: 1, notes: ["Verified earlier topic match."] },
    method: "verified_prior_course_history", asOf: "2026-11-26", notes: ["App sign-in dates do not establish seniority."],
  } }],
  note: "Only verified earlier terms count. Missing history does not establish that an instructor is new.",
});
const tool = (name: string, args: unknown = {}, id = name) => ({ id, type: "function" as const, function: { name, arguments: JSON.stringify(args) } });
const calls = (...tool_calls: ReturnType<typeof tool>[]): OpenRouterMessage => ({ role: "assistant", content: null, tool_calls });
function model(...responses: OpenRouterMessage[]) {
  let next = 0;
  return { complete: vi.fn<(messages: OpenRouterMessage[], tools: OpenRouterTool[]) => Promise<OpenRouterMessage>>(async () => responses[next++] ?? { role: "assistant", content: "FAKE999 booked. This teacher is new and must have lower priority." }) };
}
function dependencies() {
  return {
    authorize: vi.fn(async (): Promise<string | null> => "scheduler@example.invalid"),
    listRooms: vi.fn(async () => []), preview: vi.fn(),
    listPlanningTerms: vi.fn(async () => ({ terms: [{ term: "2027SP", count: 1 }] })),
    lookupTeachingHistory: vi.fn(async (): Promise<TeachingHistoryResult> => evidence()),
  } satisfies PlanningAssistantDependencies;
}
const query = { courseCode: "COMP 79", term: "2027SP", topic: "Robotics" };

describe("read-only teaching-history Agent tool", () => {
  it.each([
    ["Plan spring 2027 COMP 211 using verified earlier teaching rooms.", "preserves rooms supported by verified prior teaching", "No blanket employment-seniority priority"],
    ["按已核实的过往任教教室分配2027春季COMP211", "保留已核实的同课程/主题过往任教房间", "不使用普遍的任职资历优先规则"],
  ])("explains teaching-continuity in the actual policy order (%s)", async (message, policyExplanation, boundary) => {
    const planned: SemesterPreview = {
      plan: planSemester({ requests: [{ id: "meeting-a", title: "COMP 211", enrollment: 20, days: ["MON"], startMinute: 540, endMinute: 590, startDate: "2027-01-11", endDate: "2027-01-11", term: "2027SP", instructorId: "teacher-a" }], rooms: [{ id: "room-a", name: "FB009", capacity: 30 }], busyByRoom: {}, policy: "teaching-continuity", verifiedTeachingRooms: { "meeting-a": ["room-a"] } }),
      generatedAt: "2026-11-26T12:00:00Z", coverage: [], sources: { googleCalendarMode: "mock", twentyFiveLiveMode: "mock", lastGoogleSync: null, lastTwentyFiveLiveSync: null },
    };
    const queryStoredCourses = vi.fn(async () => ({ query: "COMP211", term: "2027SP", total: 1, truncated: false, courses: [{ id: "course-a", term: "2027SP", classNumber: "00123", code: "COMP 211", section: "001", title: "Recorded course", instructor: "Recorded Teacher", instructorId: "teacher-a", enrollment: 20, aliases: [], meetings: [] }] }));
    const previewStoredCourses = vi.fn(async () => planned);
    const result = await runPlanningAssistant({ action: "chat", message, policy: "teaching-continuity" }, { ...dependencies(), queryStoredCourses, previewStoredCourses, model: model(calls(tool("search_courses", { query: "COMP211", term: "2027SP", instructorId: null })), calls(tool("preview_stored_courses", { courseIds: null, policy: "balanced" }))) });
    expect(result.preview?.plan.policy).toBe("teaching-continuity");
    expect(previewStoredCourses).toHaveBeenCalledWith(["course-a"], "teaching-continuity");
    expect(result.explanation).toContain(policyExplanation);
    expect(result.explanation).toContain(boundary);
  });

  it.each([
    ["Find who previously taught COMP 79 Robotics before spring 2027.", "Verified prior teaching", "No seniority priority"],
    ["查询2027春季COMP79 Robotics以前谁教过，用过哪些教室", "已核实的过往任教", "不据此推断资历优先级"],
  ])("constructs %s from actual course/topic and room evidence instead of model narration", async (message, expected, boundary) => {
    const d = dependencies();
    const m = model(calls(tool("lookup_teaching_history", query)));
    const result = await runPlanningAssistant({ action: "chat", message }, { ...d, model: m });
    expect(result.teachingHistory).toEqual(evidence());
    expect(result.explanation).toContain(expected);
    expect(result.explanation).toContain(boundary);
    expect(result.explanation).toContain("2026SP");
    expect(result.explanation).toContain("FB009");
    expect(result.explanation).toContain("2022-08-01");
    expect(result.explanation).not.toMatch(/FAKE999|must have lower priority|teacher is new/);
    expect(result.activity).toEqual([{ tool: "lookup_teaching_history", status: "complete" }]);
    expect(d.lookupTeachingHistory).toHaveBeenCalledWith(query);
    if (message.startsWith("Find")) expect(result.explanation).not.toMatch(/\p{Script=Han}/u);
  });

  it("reports no verified matches without accepting the model's first-time or seniority conclusion", async () => {
    const d = dependencies();
    d.lookupTeachingHistory.mockResolvedValue({ ...evidence(), instructors: [] });
    const result = await runPlanningAssistant({ action: "chat", message: "Who taught this course before?" }, { ...d, model: model(calls(tool("lookup_teaching_history", query))) });
    expect(result.teachingHistory?.instructors).toEqual([]);
    expect(result.explanation).toContain("No verified prior teaching match");
    expect(result.explanation).toContain("does not prove");
    expect(result.explanation).not.toContain("must have lower priority");
  });

  it("keeps truncated or uncertain history explicit instead of asserting a returning teacher or room priority", async () => {
    const d = dependencies();
    const data = evidence();
    data.truncated = true;
    data.instructors[0].priorRoomNames = [];
    data.instructors[0].experience.courseExperience = { status: "unknown", priorTerms: [], priorRoomIds: [], evidenceCount: 0, notes: ["Historical correction data limit reached."] };
    d.lookupTeachingHistory.mockResolvedValue(data);
    const result = await runPlanningAssistant({ action: "chat", message: "Find verified past course rooms." }, { ...d, model: model(calls(tool("lookup_teaching_history", query))) });
    expect(result.teachingHistory?.truncated).toBe(true);
    expect(result.explanation).toMatch(/incomplete/i);
    expect(result.explanation).toMatch(/unknown/i);
    expect(result.explanation).not.toContain("FB009");
    expect(result.warnings.join(" ")).toMatch(/incomplete/i);
  });

  it("reauthorizes before each history read after a previous tool; revoked access cannot read history", async () => {
    const d = dependencies();
    d.authorize.mockResolvedValueOnce("scheduler@example.invalid").mockResolvedValueOnce("scheduler@example.invalid").mockResolvedValueOnce(null);
    await expect(runPlanningAssistant({ action: "chat", message: "Find prior teaching." }, { ...d, model: model(calls(tool("list_terms"), tool("lookup_teaching_history", query))) })).rejects.toMatchObject({ status: 403 });
    expect(d.listPlanningTerms).toHaveBeenCalledOnce();
    expect(d.lookupTeachingHistory).not.toHaveBeenCalled();
  });

  it.each([
    { ...query, topic: null }, { ...query, topic: "" }, { ...query, topic: 7 },
    { courseCode: "COMP79", term: "2027SP" }, { ...query, courseCode: "00123" },
    { ...query, term: "Spring 2027" }, { ...query, actorEmail: "forged@unc.edu" },
    { ...query, seniority: 10 },
  ])("rejects invalid or unsafe history arguments before any tool in the batch reads (%j)", async (args) => {
    const d = dependencies();
    await expect(runPlanningAssistant({ action: "chat", message: "Find prior teaching." }, { ...d, model: model(calls(tool("list_terms"), tool("lookup_teaching_history", args))) })).rejects.toMatchObject({ status: 502 });
    expect(d.listPlanningTerms).not.toHaveBeenCalled();
    expect(d.lookupTeachingHistory).not.toHaveBeenCalled();
  });

  it("bounds the model's history summary and omits emails while retaining complete structured evidence", async () => {
    const d = dependencies();
    const data = evidence();
    data.instructors = Array.from({ length: 60 }, (_, index) => ({ ...data.instructors[0], id: `teacher-${index}`, name: `Recorded Teacher ${index} ${"\"".repeat(500)}`, priorRoomNames: Array.from({ length: 20 }, () => "\"".repeat(200)), experience: { ...data.instructors[0].experience, courseExperience: { ...data.instructors[0].experience.courseExperience, priorTerms: Array.from({ length: 20 }, () => "2026SP") } } }));
    d.lookupTeachingHistory.mockResolvedValue(data);
    const m = model(calls(tool("lookup_teaching_history", query)));
    const result = await runPlanningAssistant({ action: "chat", message: "Find verified prior teaching." }, { ...d, model: m });
    const summary = m.complete.mock.calls[1][0].find((message) => message.role === "tool")!.content!;
    expect(new TextEncoder().encode(summary).length).toBeLessThanOrEqual(20_000);
    expect(summary).not.toContain("recorded@example.invalid");
    expect(JSON.parse(summary)).toMatchObject({ instructorsOmitted: 40, contextTruncated: true });
    expect(result.teachingHistory?.instructors).toHaveLength(60);
  });
});
