import { beforeEach, describe, expect, it, vi } from "vitest";
const d = vi.hoisted(() => ({ enabled: vi.fn(), allowed: vi.fn(), token: vi.fn(), prepare: vi.fn() }));
vi.mock("@/lib/demo-accounts", () => ({ demoAccountsEnabled: d.enabled, demoSessionRequestAllowed: d.allowed, createDemoToken: d.token, prepareDemoAccount: d.prepare, DEMO_COOKIE: "comp523-demo-account", DEMO_SESSION_SECONDS: 14400 }));
import { POST, DELETE } from "./route";
const request = (body: unknown) => new Request("http://127.0.0.1:3024/api/demo/session", { method: "POST", headers: { Origin: "http://127.0.0.1:3024", "Content-Type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => { vi.clearAllMocks(); d.enabled.mockReturnValue(true); d.allowed.mockReturnValue(true); d.token.mockReturnValue("fictional-signed-token"); d.prepare.mockResolvedValue(undefined); });
describe("isolated demo account sessions", () => {
  it("sets a signed HTTP-only same-site session only for a fixed account", async () => {
    const response = await POST(request({ account: "faculty" })); expect(response.status).toBe(200);
    expect(d.prepare).toHaveBeenCalledWith("faculty"); expect(d.token).toHaveBeenCalledWith("faculty");
    expect(response.headers.get("set-cookie")).toMatch(/comp523-demo-account=fictional-signed-token/);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/);
    expect(response.headers.get("set-cookie")).toMatch(/SameSite=lax/i);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("rejects arbitrary emails, roles and injected authority", async () => {
    for (const body of [{ account: "other" }, { account: "faculty", role: "ADMIN" }, { account: "faculty", email: "owner@unc.edu" }]) expect((await POST(request(body))).status).toBe(400);
    expect(d.token).not.toHaveBeenCalled(); expect(d.prepare).not.toHaveBeenCalled();
  });
  it("is unavailable outside guarded demo mode and denies cross-origin changes", async () => {
    d.enabled.mockReturnValue(false); expect((await POST(request({ account: "admin" }))).status).toBe(404);
    d.enabled.mockReturnValue(true); d.allowed.mockReturnValue(false);
    expect((await POST(request({ account: "admin" }))).status).toBe(403);
    expect((await DELETE(request({}))).status).toBe(403); expect(d.prepare).not.toHaveBeenCalled();
  });
  it("clears the demo session on explicit sign-out", async () => {
    const response = await DELETE(request({})); expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toMatch(/Max-Age=0/);
  });
  it("returns a neutral failure without leaking backend details or setting a session", async () => {
    d.prepare.mockRejectedValue(new Error("private fixture database address"));
    const response = await POST(request({ account: "faculty" })); expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("private fixture"); expect(response.headers.get("set-cookie")).toBeNull();
  });
});
