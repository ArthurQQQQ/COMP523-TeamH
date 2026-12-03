import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ admin: vi.fn(), read: vi.fn() }));
vi.mock("@/auth", () => ({ requireAdmin: mocks.admin }));
vi.mock("@/services/conflict-review", () => ({ reviewScheduleConflicts: mocks.read }));
import { GET } from "./route";
const request = (query = "") => new Request(`http://localhost/api/planning/conflict-alerts${query}`);
beforeEach(() => { vi.resetAllMocks(); mocks.admin.mockResolvedValue("scheduler@unc.edu"); mocks.read.mockResolvedValue({ counts: { overlap: 1, possibleDuplicate: 0, sourceDisagreement: 1 }, items: [] }); });
describe("in-app staff conflict alerts", () => {
  it("returns fresh evidence only for currently authorized scheduling staff", async () => {
    const response = await GET(request()); expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("no-store"); expect(await response.json()).toMatchObject({ counts: { overlap: 1, sourceDisagreement: 1 } });
    mocks.admin.mockResolvedValue(null); expect((await GET(request())).status).toBe(403); expect(mocks.read).toHaveBeenCalledTimes(1);
  });
  it("rejects forged controls and hides internal failures without any write operation", async () => {
    expect((await GET(request("?actor=other"))).status).toBe(400); expect(mocks.read).not.toHaveBeenCalled();
    mocks.read.mockRejectedValue(new Error("private details")); const response = await GET(request()); expect(response.status).toBe(500); expect(await response.text()).not.toContain("private details");
  });
});
