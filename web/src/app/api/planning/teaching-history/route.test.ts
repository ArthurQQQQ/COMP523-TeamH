import { beforeEach, describe, expect, it, vi } from "vitest";
const d = vi.hoisted(() => ({ admin: vi.fn(), lookup: vi.fn() }));
vi.mock("@/auth", () => ({ requireAdmin: d.admin }));
vi.mock("@/services/teaching-history", () => ({ lookupTeachingHistory: d.lookup }));
import { GET } from "./route";
import { ServiceError } from "@/services/errors";
beforeEach(() => { vi.clearAllMocks(); d.admin.mockResolvedValue("scheduler@example.invalid"); d.lookup.mockResolvedValue({ instructors: [], truncated: false }); });
const request = (query = "courseCode=COMP211&term=2027SP") => new Request(`http://localhost/api/planning/teaching-history?${query}`);

describe("teaching history API", () => {
  it("rejects unauthorized access before consulting historical records", async () => {
    d.admin.mockResolvedValue(null);
    expect((await GET(request())).status).toBe(403);
    expect(d.lookup).not.toHaveBeenCalled();
  });
  it("returns authenticated no-store evidence with explicit course, term and topic", async () => {
    const response = await GET(request("courseCode=COMP790&term=2027SP&topic=NLP"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(d.lookup).toHaveBeenCalledWith({ courseCode: "COMP790", term: "2027SP", topic: "NLP" });
  });
  it("rejects unknown or repeated parameters before lookup", async () => {
    expect((await GET(request("courseCode=COMP211&term=2027SP&actor=admin"))).status).toBe(400);
    expect((await GET(request("courseCode=COMP211&courseCode=COMP301&term=2027SP"))).status).toBe(400);
    expect(d.lookup).not.toHaveBeenCalled();
  });
  it("preserves validation errors and sanitizes database and authorization failures", async () => {
    d.lookup.mockRejectedValue(new ServiceError("Provide an exact topic.", 400));
    expect(await (await GET(request())).json()).toEqual({ error: "Provide an exact topic." });
    d.lookup.mockRejectedValue(new Error("private database detail"));
    const failed = await GET(request());
    expect(failed.status).toBe(500); expect(await failed.text()).not.toContain("private");
    d.admin.mockRejectedValue(new Error("private credential detail"));
    expect(await (await GET(request())).text()).not.toContain("private");
  });
});
