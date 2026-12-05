import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const d = vi.hoisted(() => ({ access: vi.fn(), preview: vi.fn(), rooms: vi.fn(), terms: vi.fn(), storedCourses: vi.fn(), instructors: vi.fn(), storedPreview: vi.fn(), conflicts: vi.fn(), staffHistory: vi.fn(), publicHistory: vi.fn() }));
vi.mock("@/auth", () => ({ requireWorkspaceAccess: d.access }));
vi.mock("@/services/semester-planning", () => ({ previewSemesterPlan: d.preview }));
vi.mock("@/lib/prisma", () => ({ prisma: { room: { findMany: d.rooms } } }));
vi.mock("@/services/agent-catalog", () => ({ listPlanningTerms: d.terms, queryStoredCourses: d.storedCourses, findPlanningInstructors: d.instructors, previewStoredCourses: d.storedPreview, reviewCourseConflicts: d.conflicts }));
vi.mock("@/services/historical-evidence", () => ({ searchAgentHistoricalEvidence: d.staffHistory, searchPublishedHistoricalEvidence: d.publicHistory }));
import { GET, POST } from "./route";
const csv = "id,title,enrollment,days,start,end,startDate,endDate\nnew-1,Example course,30,MWF,09:00,09:50,2027-01-11,2027-04-30";
const req = (body: unknown) => new Request("http://localhost/api/planning/assistant", { method: "POST", body: JSON.stringify(body) });
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("OPENROUTER_ENABLED", "false"); d.access.mockResolvedValue({ email: "admin@unc.edu", role: "ADMIN" }); });

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function oversizedStreamRequest() {
  let pulls = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls++;
      if (pulls <= 4) controller.enqueue(new TextEncoder().encode(" ".repeat(50_000)));
      else controller.close();
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const request = new Request("http://localhost", { method: "POST", body, duplex: "half" } as RequestInit & { duplex: "half" });
  return { request, pulls: () => pulls, cancelled: () => cancelled };
}

describe("assistant API", () => {
  it("uses the non-rejected staff projection for Agent history and the published projection for Faculty", async () => {
    const evidence = { total: 0, matchedTotal: 0, counts: { pending: 0, confirmed: 0, rejected: 0, planningDrafts: 0 }, records: [], offset: 0, limit: 25, hasMore: false, note: "No non-rejected sources." };
    d.staffHistory.mockResolvedValue(evidence); d.publicHistory.mockResolvedValue(evidence);
    expect((await POST(req({ action: "history", message: "COMP 790" }))).status).toBe(200);
    expect(d.staffHistory).toHaveBeenCalledWith({ query: "COMP 790", limit: 25 }); expect(d.publicHistory).not.toHaveBeenCalled();
    d.access.mockResolvedValue({ email: "faculty@unc.edu", role: "FACULTY" });
    expect((await POST(req({ action: "history", message: "COMP 790" }))).status).toBe(200);
    expect(d.publicHistory).toHaveBeenCalledWith({ query: "COMP 790", limit: 25 });
  });
  it("does not pretend chat is AI when no model is configured", async () => {
    const response = await POST(req({ action: "chat", message: "查一下 COMP 211" }));
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("AI 尚未连接");
    expect(d.storedCourses).not.toHaveBeenCalled();
  });
  it("runs Chinese no-CSV chat through the model adapter and authoritative stored-course dependencies", async () => {
    vi.stubEnv("OPENROUTER_ENABLED", "true"); vi.stubEnv("OPENROUTER_API_KEY", "fictional-test-key"); vi.stubEnv("OPENROUTER_MODEL", "test/model");
    const courses = { query: "COMP211", term: "2027SP", total: 1, truncated: false, courses: [{ id: "stored-course", term: "2027SP", classNumber: "01234", code: "COMP 211", section: "001", title: "Fictional stored course", instructor: null, instructorId: null, enrollment: 20, aliases: [], meetings: [] }] };
    d.storedCourses.mockResolvedValue(courses);
    d.storedPreview.mockResolvedValue({ plan: { summary: { requested: 1, proposed: 1, unassigned: 0 }, assignments: [{ request: { title: "Fictional stored course", enrollment: 20 }, room: { name: "SN011", capacity: 40 } }], unassigned: [], warnings: [], policy: "balanced", instructorOutcomes: [] }, coverage: [], sources: {} });
    const sent: Record<string, unknown>[] = [];
    const calls = [
      { id: "lookup", type: "function", function: { name: "search_courses", arguments: JSON.stringify({ query: "COMP211", term: "2027SP", instructorId: null }) } },
      { id: "allocate", type: "function", function: { name: "preview_stored_courses", arguments: JSON.stringify({ courseIds: null, policy: "balanced" }) } },
    ];
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url, init) => {
      expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
      sent.push(JSON.parse(init!.body as string));
      const tool = calls[sent.length - 1];
      return Response.json({ choices: [{ finish_reason: tool ? "tool_calls" : "stop", message: { role: "assistant", content: tool ? null : "已经预订 FAKE999", ...(tool ? { tool_calls: [tool] } : {}) } }] });
    }));
    const response = await POST(req({ action: "chat", message: "给 2027 年春季 COMP211 按老师偏好和历史安排教室" }));
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({ mode: "model", preview: { plan: { summary: { proposed: 1 } } } });
    expect(result.explanation).toContain("SN011"); expect(result.explanation).not.toContain("FAKE999");
    expect(d.storedPreview).toHaveBeenCalledWith(["stored-course"], "balanced");
    expect(sent).toHaveLength(3);
    expect(JSON.stringify(sent)).not.toContain("csv");
  });
  it("protects configuration and preview endpoints with admin authorization", async () => {
    d.access.mockResolvedValue(null);
    expect((await GET()).status).toBe(403);
    expect((await POST(req({ message: "Plan", csv }))).status).toBe(403);
    expect(d.preview).not.toHaveBeenCalled(); expect(d.rooms).not.toHaveBeenCalled();
  });
  it("reports mode and configured model only without secrets", async () => {
    expect(await (await GET()).json()).toEqual({ mode: "tools", model: null });
    vi.stubEnv("OPENROUTER_ENABLED", "true"); vi.stubEnv("OPENROUTER_API_KEY", "secret-test-key"); vi.stubEnv("OPENROUTER_MODEL", "vendor/test");
    const response = await GET();
    expect(await response.json()).toEqual({ mode: "model", model: "vendor/test" });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
  it.each([{ message: "Plan", csv, actor: "forged" }, { message: "Plan", apply: true }, { message: "" }, { message: "x".repeat(4001) }, { message: "Plan", csv: "x".repeat(100001) }])("rejects invalid input %#", async (body) => {
    expect((await POST(req(body))).status).toBe(400); expect(d.preview).not.toHaveBeenCalled();
  });
  it("rejects malformed JSON and oversized request bodies", async () => {
    expect((await POST(new Request("http://localhost", { method: "POST", body: "{" }))).status).toBe(400);
    expect((await POST(new Request("http://localhost", { method: "POST", body: " ".repeat(120001) }))).status).toBe(400);
  });
  it("returns a no-store deterministic draft and rechecks auth at tool execution", async () => {
    d.preview.mockResolvedValue({
      plan: { status: "DRAFT", summary: { requested: 1, proposed: 0, unassigned: 1 }, warnings: ["Unknown coverage"], requiresLiveRecheck: true },
      coverage: [], sources: { googleCalendarMode: "mock", twentyFiveLiveMode: "mock" },
    });
    const response = await POST(req({ message: "Plan", csv }));
    expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ status: "DRAFT", mode: "tools", preview: { plan: { warnings: ["Unknown coverage"] } } });
    expect(d.access).toHaveBeenCalledTimes(3);
  });
  it("rejects an expired session before tool reads", async () => {
    d.access.mockResolvedValueOnce({ email: "admin@unc.edu", role: "ADMIN" }).mockResolvedValueOnce({ email: "admin@unc.edu", role: "ADMIN" }).mockResolvedValueOnce(null);
    expect((await POST(req({ message: "Plan", csv }))).status).toBe(403);
    expect(d.preview).not.toHaveBeenCalled();
  });
  it("sanitizes database and authorization failures", async () => {
    d.preview.mockRejectedValue(new Error("postgres private detail"));
    const response = await POST(req({ message: "Plan", csv }));
    expect(response.status).toBe(500); expect(await response.text()).not.toContain("postgres");
    d.access.mockRejectedValue(new Error("secret auth failure"));
    const status = await GET(); expect(status.status).toBe(500); expect(await status.text()).not.toContain("secret");
  });
  it("stops oversized multichunk bodies before buffering the remaining stream", async () => {
    const stream = oversizedStreamRequest();
    const response = await POST(stream.request);
    expect(response.status).toBe(400);
    expect(stream.pulls()).toBe(3);
    expect(stream.cancelled()).toBe(true);
    expect(d.preview).not.toHaveBeenCalled();
  });
  it("sanitizes body stream failures", async () => {
    const body = new ReadableStream<Uint8Array>({ pull(controller) { controller.error(new Error("private stream details")); } });
    const response = await POST(new Request("http://localhost", { method: "POST", body, duplex: "half" } as RequestInit & { duplex: "half" }));
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("private stream details");
  });

});

describe("assistant availability route", () => {
  const body = { action: "chat", message: "SN011 2028-04-20 13:00–14:00 有没有冲突？" };
  it("returns no-store source-attributed availability from the configured snapshot", async () => {
    const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const folder = await mkdtemp(join(tmpdir(), "assistant-availability-test-"));
    const snapshot = join(folder, "snapshot.json");
    try {
      const capturedAt = new Date().toISOString();
      await writeFile(snapshot, JSON.stringify({
        version: 1, name: "Fictional 25Live fixture", method: "browser_observation", sourceUrl: null,
        capturedAt, timezone: "America/New_York",
        scope: { from: "2028-04-20", to: "2028-04-20", startMinute: 0, endMinute: 1440, includesRequested: true, complete: false },
        rooms: [{ name: "SN011", sourceName: "Fixture room SN011", sourceSpaceId: "fixture-space-19", capacity: 72 }],
        occurrences: [{ id: "observed-1", room: "SN011", date: "2028-04-20", startMinute: 787, endMinute: 832, eventStartMinute: 792, eventEndMinute: 827, label: "Fictional Design Workshop", visibility: "visible", status: "Confirmed", reference: null }],
      }));
      vi.stubEnv("TWENTYFIVE_LIVE_AVAILABILITY_FILE", snapshot);
      const response = await POST(req(body));
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toMatchObject({
        mode: "tools", availability: { status: "busy", source: { method: "browser_observation", capturedAt }, conflicts: [{ label: "Fictional Design Workshop" }] },
      });
      expect(d.access).toHaveBeenCalledTimes(3);
      expect(d.storedCourses).not.toHaveBeenCalled();
      expect(d.rooms).not.toHaveBeenCalled();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("returns no-store forbidden when authorization expires before the room source read", async () => {
    d.access.mockResolvedValueOnce({ email: "admin@unc.edu", role: "ADMIN" }).mockResolvedValueOnce({ email: "admin@unc.edu", role: "ADMIN" }).mockResolvedValueOnce(null);
    const response = await POST(req(body));
    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).not.toHaveProperty("availability");
    expect(d.access).toHaveBeenCalledTimes(3);
  });
});
