import { beforeEach, describe, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({ admin: vi.fn(), preview: vi.fn() }));
vi.mock("@/auth", () => ({ requireAdmin: deps.admin }));
vi.mock("@/services/semester-planning", () => ({ previewSemesterPlan: deps.preview }));

import { GET, POST } from "./route";
import { ServiceError } from "@/services/errors";

const csv = "id,title,enrollment,days,start,end,startDate,endDate\nnew-1,Example course,30,MWF,09:00,09:50,2027-01-11,2027-04-30";
const request = (body: unknown) => new Request("http://localhost/api/planning/semester", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

beforeEach(() => { vi.clearAllMocks(); deps.admin.mockResolvedValue("planner@unc.edu"); });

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

describe("semester planning API", () => {
  it("publishes only a read-only tool description", async () => {
    const response = await GET();
    expect((await response.json()).tool).toMatchObject({ name: "preview_semester_plan", readOnly: true, requiresAdmin: true });
    expect(deps.preview).not.toHaveBeenCalled();
  });

  it("rejects unauthorised callers before reading the stored schedule", async () => {
    deps.admin.mockResolvedValue(null);
    expect((await POST(request({ csv }))).status).toBe(403);
    expect(deps.preview).not.toHaveBeenCalled();
  });

  it("rejects malformed and oversized requests without running a planner", async () => {
    expect((await POST(request({ csv: "x".repeat(100_001) }))).status).toBe(400);
    expect((await POST(request({ csv, apply: true }))).status).toBe(400);
    expect((await POST(request({ csv: "invalid" }))).status).toBe(400);
    expect(deps.preview).not.toHaveBeenCalled();
  });

  it("passes parsed course rows to the read-only preview", async () => {
    deps.preview.mockResolvedValue({ plan: { status: "DRAFT", requiresLiveRecheck: true } });
    const response = await POST(request({ csv }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(deps.preview).toHaveBeenCalledOnce();
    expect(deps.preview.mock.calls[0][0][0]).toMatchObject({ id: "new-1", enrollment: 30, days: ["MON", "WED", "FRI"] });
  });

  it("accepts only the explicit historical policy with ordinary course identity fields", async () => {
    deps.preview.mockResolvedValue({ plan: { status: "DRAFT", requiresLiveRecheck: true } });
    const identifiedCsv = `${csv.split("\n")[0]},term,courseCode,instructorName\n${csv.split("\n")[1]},2027SP,COMP541,Montek Singh`;
    const response = await POST(request({ csv: identifiedCsv, policy: "historical-evidence" }));
    expect(response.status).toBe(200);
    expect(deps.preview.mock.calls[0]).toEqual([[expect.objectContaining({ courseCode: "COMP 541", instructorName: "Montek Singh" })], "historical-evidence"]);
    expect((await POST(request({ csv, policy: "historical-evidence", publishedTeachingRooms: { "new-1": ["room-1"] } }))).status).toBe(400);
  });

  it("does not expose database failure details as a successful proposal", async () => {
    deps.preview.mockRejectedValue(new Error("private database detail"));
    const response = await POST(request({ csv }));
    expect(response.status).toBe(500);
    const body = await response.text();
    expect(body).not.toContain("private database detail");
    expect(body).toContain("No rooms were reserved");
  });
  it("returns actionable identity errors as validation failures", async () => {
    deps.preview.mockRejectedValue(new ServiceError("Confirm all meeting patterns before replanning this course.", 400));
    const response = await POST(request({ csv }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Confirm all meeting patterns before replanning this course." });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
  it("stops oversized multichunk bodies before buffering the remaining stream", async () => {
    const stream = oversizedStreamRequest();
    const response = await POST(stream.request);
    expect(response.status).toBe(400);
    expect(stream.pulls()).toBe(3);
    expect(stream.cancelled()).toBe(true);
    expect(deps.preview).not.toHaveBeenCalled();
  });
  it("sanitizes body stream failures", async () => {
    const body = new ReadableStream<Uint8Array>({ pull(controller) { controller.error(new Error("private stream details")); } });
    const response = await POST(new Request("http://localhost", { method: "POST", body, duplex: "half" } as RequestInit & { duplex: "half" }));
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("private stream details");
  });

});
