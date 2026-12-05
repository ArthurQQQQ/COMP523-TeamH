import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceError } from "@/services/errors";

const mocked = vi.hoisted(() => ({ access: vi.fn(), read: vi.fn(), save: vi.fn() }));
vi.mock("@/auth", () => ({ requireWorkspaceAccess: mocked.access }));
vi.mock("@/services/faculty-account", () => ({ facultyAccount: mocked.read, changeOwnPreferences: mocked.save }));
import { GET, PUT } from "./route";

const access = { email: "faculty@unc.edu", role: "FACULTY", instructorId: "linked-instructor", unitId: "unit", unit: { id: "unit", name: "CS", school: "UNC" }, source: "grant" };
const preferences = { preferredRoomIds: ["room-a"], preferredBuilding: "SN", requiredFeatures: [], notes: null };
const request = (body: unknown) => new Request("http://localhost/api/account", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => { vi.resetAllMocks(); mocked.access.mockResolvedValue(access); mocked.read.mockResolvedValue({ email: access.email, instructor: { id: access.instructorId }, history: [] }); mocked.save.mockResolvedValue({ id: access.instructorId }); });

describe("account API", () => {
  it("rejects unsigned reads before querying private faculty records", async () => {
    mocked.access.mockResolvedValue(null);
    const response = await GET();
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocked.read).not.toHaveBeenCalled();
  });
  it("rejects unsigned writes before parsing or saving a payload", async () => {
    mocked.access.mockResolvedValue(null);
    const response = await PUT(new Request("http://localhost/api/account", { method: "PUT", body: "not JSON" }));
    expect(response.status).toBe(403);
    expect(mocked.save).not.toHaveBeenCalled();
  });
  it("passes the current access record to private reads and prevents caching", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocked.read).toHaveBeenCalledWith(access);
    expect(await response.json()).toMatchObject({ email: access.email, instructor: { id: "linked-instructor" } });
  });
  it("allows a viewer account to read its own profile but preserves the service's write denial", async () => {
    const viewer = { ...access, role: "VIEWER" };
    mocked.access.mockResolvedValue(viewer);
    expect((await GET()).status).toBe(200);
    expect(mocked.read).toHaveBeenCalledWith(viewer);
    mocked.save.mockRejectedValueOnce(new ServiceError("Read only", 403));
    expect((await PUT(request(preferences))).status).toBe(403);
  });
  it("uses server access for mutations and does not accept a client-selected actor parameter", async () => {
    const response = await PUT(request(preferences));
    expect(response.status).toBe(200);
    expect(mocked.save).toHaveBeenCalledWith(preferences, access);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("preserves 400 and 404 validation outcomes without leaking unexpected backend details", async () => {
    mocked.save.mockRejectedValueOnce(new ServiceError("Protected identity field", 400));
    expect((await PUT(request({ ...preferences, instructorId: "someone-else" }))).status).toBe(400);
    mocked.save.mockRejectedValueOnce(new ServiceError("Linked profile missing", 404));
    expect((await PUT(request(preferences))).status).toBe(404);
    mocked.read.mockRejectedValueOnce(new Error("private-database-address secret-password"));
    const failed = await GET();
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toMatch(/private-database|secret-password/);
  });
});
