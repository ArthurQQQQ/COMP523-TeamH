import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ admin: vi.fn(), read: vi.fn(), csv: vi.fn() }));
vi.mock("@/auth", () => ({ requireAdmin: mocks.admin }));
vi.mock("@/services/instructor-preferences-export", () => ({ instructorPreferencesExport: mocks.read, instructorPreferencesCsv: mocks.csv }));
import { GET } from "./route";
const request = (query = "format=csv") => new Request(`http://localhost/api/planning/preferences-export?${query}`);
beforeEach(() => { vi.resetAllMocks(); mocks.admin.mockResolvedValue("scheduler@unc.edu"); mocks.read.mockResolvedValue({ generatedAt: "2026-12-03T12:00:00Z", total: 0, instructors: [] }); mocks.csv.mockReturnValue("name\r\n"); });
describe("staff preference download", () => {
  it("reauthorizes every request and denies Faculty before reading any profile", async () => {
    expect((await GET(request())).status).toBe(200);
    mocks.admin.mockResolvedValue(null);
    const denied = await GET(request()); expect(denied.status).toBe(403); expect(denied.headers.get("Cache-Control")).toBe("no-store");
    expect(mocks.read).toHaveBeenCalledTimes(1);
  });
  it.each(["", "format=csv&format=json", "format=xml", "format=csv&actor=forged", "format=json&instructorId=other"])("rejects unsupported export controls %s", async (query) => {
    expect((await GET(request(query))).status).toBe(400); expect(mocks.read).not.toHaveBeenCalled();
  });
  it("downloads CSV or JSON with static filenames and hides internal failures", async () => {
    const csv = await GET(request()); expect(csv.headers.get("Content-Disposition")).toContain('filename="instructor-preferences-2026-12-03.csv"'); expect(await csv.text()).toBe("name\r\n");
    expect(await (await GET(request("format=json"))).json()).toMatchObject({ total: 0 });
    mocks.read.mockRejectedValue(new Error("private database details"));
    const failed = await GET(request()); expect(failed.status).toBe(500); expect(await failed.text()).not.toContain("private");
  });
});
