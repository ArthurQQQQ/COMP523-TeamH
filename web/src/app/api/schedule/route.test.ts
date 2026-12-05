import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ access: vi.fn(), schedule: vi.fn() }));
vi.mock("@/auth", () => ({ requireWorkspaceAccess: mocks.access }));
vi.mock("@/lib/schedule-data", () => ({ getSchedule: mocks.schedule }));
import { GET } from "./route";
beforeEach(() => { vi.resetAllMocks(); mocks.schedule.mockResolvedValue({ rooms: [] }); });
it("requires fresh approved access before reading any schedule and honors revocation", async () => {
  const request = new Request("http://localhost/api/schedule?term=2026FA");
  mocks.access.mockResolvedValueOnce({ email: "viewer@unc.edu", role: "VIEWER" }).mockResolvedValueOnce(null);
  const permitted = await GET(request);
  expect(permitted.status).toBe(200);
  expect(permitted.headers.get("Cache-Control")).toBe("no-store");
  expect(mocks.schedule).toHaveBeenCalledExactlyOnceWith("2026FA");
  const revoked = await GET(request);
  expect(revoked.status).toBe(403);
  expect(revoked.headers.get("Cache-Control")).toBe("no-store");
  expect(mocks.schedule).toHaveBeenCalledTimes(1);
});
