import { beforeEach, describe, expect, it, vi } from "vitest";

const mocked = vi.hoisted(() => ({ authorize: vi.fn(), history: vi.fn(), save: vi.fn() }));
vi.mock("@/auth", () => ({ requireWorkspaceAccess: mocked.authorize }));
vi.mock("@/services/room-evaluations", () => ({ roomEvaluationHistory: mocked.history, recordRoomEvaluation: mocked.save }));
import { GET, POST } from "./route";

const history = { generatedAt: "2026-11-01T00:00:00Z", scope: "workspace", rooms: [], instructors: [], evaluations: [], summaries: [], note: "No observations recorded" };

beforeEach(() => { vi.resetAllMocks(); mocked.authorize.mockResolvedValue({ email: "admin@unc.edu", role: "ADMIN", instructorId: null }); mocked.history.mockResolvedValue(history); });

describe("room evaluation authorization and exports", () => {
  it.each(["", "?format=csv", "?format=json"])("requires authorization even for download URLs (%s)", async (query) => {
    mocked.authorize.mockResolvedValue(null);
    expect((await GET(new Request(`http://localhost/api/planning/room-evaluations${query}`))).status).toBe(403);
    expect(mocked.history).not.toHaveBeenCalled();
  });
  it("rejects unauthorized writes before reading a payload", async () => {
    mocked.authorize.mockResolvedValue(null);
    const response = await POST(new Request("http://localhost/api/planning/room-evaluations", { method: "POST", body: "invalid JSON" }));
    expect(response.status).toBe(403);
    expect(mocked.save).not.toHaveBeenCalled();
  });
  it("derives a recorded actor from the current session rather than the request", async () => {
    mocked.save.mockResolvedValue({ id: "observation" });
    const input = { roomId: "room", observedOn: "2026-11-01", overall: 3, source: "Site visit" };
    const response = await POST(new Request("http://localhost/api/planning/room-evaluations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
    expect(response.status).toBe(201);
    expect(mocked.save).toHaveBeenCalledWith(input, "admin@unc.edu", undefined);
  });
  it("keeps JSON handoff provenance and prevents caching", async () => {
    const response = await GET(new Request("http://localhost/api/planning/room-evaluations?format=json&roomId=room-a"));
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(await response.json()).toEqual(history);
    expect(mocked.history).toHaveBeenCalledWith("room-a", undefined);
  });
  it.each(["VIEWER", "FACULTY"])("rejects a viewer or an unlinked faculty account (%s)", async (role) => {
    mocked.authorize.mockResolvedValue({ email: "person@unc.edu", role, instructorId: null });
    expect((await GET(new Request("http://localhost/api/planning/room-evaluations?format=json"))).status).toBe(403);
    expect(mocked.history).not.toHaveBeenCalled();
  });
  it("scopes faculty reads and export to the linked instructor and forces server actor/scope on writes", async () => {
    mocked.authorize.mockResolvedValue({ email: "faculty@unc.edu", role: "FACULTY", instructorId: "own-instructor" });
    const response = await GET(new Request("http://localhost/api/planning/room-evaluations?format=json&instructorId=another-person"));
    expect(response.status).toBe(200);
    expect(mocked.history).toHaveBeenCalledWith(undefined, "own-instructor");
    const input = { roomId: "room", observedOn: "2026-11-01", overall: 3, source: "Site visit" };
    await POST(new Request("http://localhost/api/planning/room-evaluations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
    expect(mocked.save).toHaveBeenCalledWith(input, "faculty@unc.edu", "own-instructor");
  });
});
