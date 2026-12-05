import { beforeEach, describe, expect, it, vi } from "vitest";
const d = vi.hoisted(() => ({ admin: vi.fn(), read: vi.fn(), write: vi.fn() }));
vi.mock("@/auth", () => ({ requireAdmin: d.admin }));
vi.mock("@/services/scheduling-records", () => ({ schedulingRecords: d.read, changeSchedulingRecord: d.write }));
import { GET, PUT } from "./route";
import { ServiceError } from "@/services/errors";
const request = (body: unknown) => new Request("http://localhost/api/planning/records", { method: "PUT", body: JSON.stringify(body) });
beforeEach(() => { vi.clearAllMocks(); d.admin.mockResolvedValue("admin@invalid.edu"); });

describe("scheduling records API", () => {
  it("protects both reads and writes before accessing records", async () => {
    d.admin.mockResolvedValue(null);
    expect((await GET()).status).toBe(403);
    expect((await PUT(request({ kind: "room" }))).status).toBe(403);
    expect(d.read).not.toHaveBeenCalled(); expect(d.write).not.toHaveBeenCalled();
  });
  it("returns private no-store records and persists validated admin changes", async () => {
    d.read.mockResolvedValue({ instructors: [], rooms: [], history: [] });
    const result = await GET();
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.json()).toEqual({ instructors: [], rooms: [], history: [] });
    d.write.mockResolvedValue({ id: "new" });
    expect((await PUT(request({ kind: "instructor" }))).status).toBe(200);
    expect(d.write).toHaveBeenCalledWith({ kind: "instructor" }, "admin@invalid.edu");
  });
  it("reports validation failures without exposing database or auth details", async () => {
    d.write.mockRejectedValue(new ServiceError("Choose a recorded room.", 400));
    expect(await (await PUT(request({}))).json()).toEqual({ error: "Choose a recorded room." });
    d.admin.mockRejectedValue(new Error("private credential detail"));
    const response = await GET();
    expect(response.status).toBe(500); expect(await response.text()).not.toContain("private");
    const writeFailure = await PUT(request({}));
    expect(writeFailure.status).toBe(500); expect(await writeFailure.text()).not.toContain("private");
  });
  it("rejects malformed JSON without reaching persistence", async () => {
    const result = await PUT(new Request("http://localhost", { method: "PUT", body: "{" }));
    expect(result.status).toBe(400); expect(d.write).not.toHaveBeenCalled();
  });
});
