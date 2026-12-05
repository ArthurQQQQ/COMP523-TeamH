import { beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
const a = vi.hoisted(() => ({ admin: vi.fn(), access: vi.fn() }));
vi.mock("@/auth", () => ({ requireAdmin: a.admin, requireWorkspaceAccess: a.access }));
import { adminAction } from "./api";
beforeEach(() => vi.resetAllMocks());
it("does not expand existing staff-only operations to faculty", async () => {
  a.admin.mockResolvedValue(null); a.access.mockResolvedValue({ email: "faculty@unc.edu", role: "FACULTY" }); const run = vi.fn();
  expect((await adminAction(new Request("http://localhost", { method: "POST", body: "{}" }), z.object({}), run)).status).toBe(403);
  expect(run).not.toHaveBeenCalled(); expect(a.access).not.toHaveBeenCalled();
});
