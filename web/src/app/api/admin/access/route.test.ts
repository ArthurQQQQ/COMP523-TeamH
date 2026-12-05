import { beforeEach, describe, expect, it, vi } from "vitest";
const d = vi.hoisted(() => ({ admin: vi.fn(), list: vi.fn(), change: vi.fn() }));
vi.mock("@/auth", () => ({ requireWorkspaceAdministrator: d.admin }));
vi.mock("@/services/workspace-access", () => ({ listWorkspaceAccess: d.list, changeWorkspaceAccess: d.change }));
import { GET, PUT } from "./route";
import { ServiceError } from "@/services/errors";
const request = (body: unknown) => new Request("http://localhost/api/admin/access", { method: "PUT", body: JSON.stringify(body) });
beforeEach(() => { vi.resetAllMocks(); d.admin.mockResolvedValue("owner@unc.edu"); });

describe("account permission API", () => {
  it("denies unauthenticated and non-admin callers before reading or mutating permissions", async () => {
    d.admin.mockResolvedValue(null);
    expect((await GET()).status).toBe(403); expect((await PUT(request({}))).status).toBe(403);
    expect(d.list).not.toHaveBeenCalled(); expect(d.change).not.toHaveBeenCalled();
  });
  it("never takes the audit actor from the request and uses private no-store responses", async () => {
    const body = { kind: "grant", email: "faculty@unc.edu" }; d.change.mockResolvedValue({ id: "grant" });
    const response = await PUT(request(body));
    expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(d.change).toHaveBeenCalledWith(body, "owner@unc.edu");
    d.list.mockResolvedValue({ units: [], grants: [] });
    expect((await GET()).headers.get("Cache-Control")).toBe("no-store");
  });
  it("preserves expected validation status but does not expose database or credential errors", async () => {
    d.change.mockRejectedValue(new ServiceError("Keep an administrator.", 409));
    expect((await PUT(request({}))).status).toBe(409);
    d.admin.mockRejectedValue(new Error("private secret"));
    const response = await GET(); expect(response.status).toBe(500); expect(await response.text()).not.toContain("secret");
  });
  it("rejects malformed JSON without reaching persistence", async () => {
    expect((await PUT(new Request("http://localhost", { method: "PUT", body: "{" }))).status).toBe(400);
    expect(d.change).not.toHaveBeenCalled();
  });
});
