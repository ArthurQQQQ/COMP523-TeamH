import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const d = vi.hoisted(() => ({ admin: vi.fn(), preview: vi.fn(), rooms: vi.fn() }));
vi.mock("@/auth", () => ({ requireAdmin: d.admin }));
vi.mock("@/services/semester-planning", () => ({ previewSemesterPlan: d.preview }));
vi.mock("@/lib/prisma", () => ({ prisma: { room: { findMany: d.rooms } } }));
import { GET, POST } from "./route";
const csv = "id,title,enrollment,days,start,end,startDate,endDate\nnew-1,Example course,30,MWF,09:00,09:50,2027-01-11,2027-04-30";
const req = (body: unknown) => new Request("http://localhost/api/planning/assistant", { method: "POST", body: JSON.stringify(body) });
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("OPENROUTER_ENABLED", "false"); d.admin.mockResolvedValue("admin@unc.edu"); });

afterEach(() => vi.unstubAllEnvs());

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
  it("protects configuration and preview endpoints with admin authorization", async () => {
    d.admin.mockResolvedValue(null);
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
    expect(d.admin).toHaveBeenCalledTimes(3);
  });
  it("rejects an expired session before tool reads", async () => {
    d.admin.mockResolvedValueOnce("admin@unc.edu").mockResolvedValueOnce("admin@unc.edu").mockResolvedValueOnce(null);
    expect((await POST(req({ message: "Plan", csv }))).status).toBe(403);
    expect(d.preview).not.toHaveBeenCalled();
  });
  it("sanitizes database and authorization failures", async () => {
    d.preview.mockRejectedValue(new Error("postgres private detail"));
    const response = await POST(req({ message: "Plan", csv }));
    expect(response.status).toBe(500); expect(await response.text()).not.toContain("postgres");
    d.admin.mockRejectedValue(new Error("secret auth failure"));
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
