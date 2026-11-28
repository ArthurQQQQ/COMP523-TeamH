import { beforeEach, describe, expect, it, vi } from "vitest";
const deps = vi.hoisted(() => ({ authorize: vi.fn(), preview: vi.fn() }));
vi.mock("@/auth", () => ({ requireAdmin: deps.authorize }));
vi.mock("@/services/historical-preview", () => ({ previewHistoricalCourse: deps.preview }));
import { POST } from "./route";
import { ServiceError } from "@/services/errors";
const request = (body: unknown) => new Request("http://localhost/api/planning/historical-preview", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
beforeEach(() => { vi.clearAllMocks(); deps.authorize.mockResolvedValue("scheduler@unc.edu"); });
describe("historical draft boundary", () => {
  it("rejects unauthorized reads before touching historical evidence", async () => {
    deps.authorize.mockResolvedValue(null);
    const response = await POST(request({ recordId: "source" }));
    expect(response.status).toBe(403); expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(deps.preview).not.toHaveBeenCalled();
  });
  it("returns an actual read-only draft without caching it", async () => {
    deps.preview.mockResolvedValue({ plan: { status: "DRAFT", requiresLiveRecheck: true } });
    const response = await POST(request({ recordId: "source" }));
    expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ plan: { status: "DRAFT" } });
  });
  it("rejects oversized bodies and sanitizes failures", async () => {
    expect((await POST(request({ message: "x".repeat(120_001) }))).status).toBe(400);
    expect(deps.preview).not.toHaveBeenCalled();
    deps.preview.mockRejectedValue(new Error("private database detail"));
    const response = await POST(request({ recordId: "source" }));
    expect(response.status).toBe(500); expect(await response.text()).not.toContain("private database detail");
  });
  it("returns actionable source-validation errors", async () => {
    deps.preview.mockRejectedValue(new ServiceError("Choose a published course record.", 400));
    const response = await POST(request({ recordId: "source" }));
    expect(response.status).toBe(400); expect(await response.json()).toEqual({ error: "Choose a published course record." });
  });
});
