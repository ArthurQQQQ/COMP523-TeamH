import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const d = vi.hoisted(() => ({ access: vi.fn(), search: vi.fn(), publicHistory: vi.fn(), privateHistory: vi.fn(), rooms: vi.fn(), preview: vi.fn() }));
vi.mock("@/auth", () => ({ requireWorkspaceAccess: d.access, requireAdmin: async () => null }));
vi.mock("@/lib/prisma", () => ({ prisma: { room: { findMany: d.rooms } } }));
vi.mock("@/services/scheduling-records", () => ({ searchCourses: d.search, roomStatistics: vi.fn() }));
vi.mock("@/services/semester-planning", () => ({ previewSemesterPlan: d.preview }));
vi.mock("@/services/historical-evidence", () => ({ searchAgentHistoricalEvidence: d.privateHistory, searchPublishedHistoricalEvidence: d.publicHistory }));
import { GET, POST } from "./route";
const faculty = { email: "faculty@unc.edu", role: "FACULTY", instructorId: "own-instructor" };
const body = (value: unknown) => new Request("http://localhost/api/planning/assistant", { method: "POST", body: JSON.stringify(value) });
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("OPENROUTER_ENABLED", "false"); d.access.mockResolvedValue(faculty); d.search.mockResolvedValue({ query: "COMP211", total: 0, truncated: false, courses: [] }); });
afterEach(() => vi.unstubAllEnvs());
describe("Faculty query Agent route", () => {
  it("allows Faculty status and public course search with fresh grant checks", async () => {
    expect((await GET()).status).toBe(200);
    expect((await POST(body({ action: "search", message: "COMP211" }))).status).toBe(200);
    expect(d.search).toHaveBeenCalledWith("COMP211", undefined); expect(d.access).toHaveBeenCalledTimes(4);
  });
  it.each([null, { email: "viewer@unc.edu", role: "VIEWER" }])("denies Viewer or anonymous Agent access", async (access) => {
    d.access.mockResolvedValue(access);
    expect((await GET()).status).toBe(403); expect((await POST(body({ action: "search", message: "COMP211" }))).status).toBe(403);
    expect(d.search).not.toHaveBeenCalled();
  });
  it("binds Faculty history to the published-only query", async () => {
    d.publicHistory.mockResolvedValue({ total: 0, matchedTotal: 0, counts: { pending: 0, confirmed: 0, rejected: 0, planningDrafts: 0 }, records: [], offset: 0, limit: 25, hasMore: false, note: "Public published sources only." });
    const result = await POST(body({ action: "history", message: "COMP211" }));
    expect(result.status).toBe(200); expect(d.publicHistory).toHaveBeenCalled(); expect(d.privateHistory).not.toHaveBeenCalled();
  });
  it("denies planning and ignores no forged client capability", async () => {
    expect((await POST(body({ action: "plan", message: "Plan rooms", csv: "ignored" }))).status).toBe(403);
    expect((await POST(body({ action: "search", message: "COMP211", capability: "staff" }))).status).toBe(400); expect(d.preview).not.toHaveBeenCalled();
  });
  it("stops after revocation or a role change before a read", async () => {
    d.access.mockResolvedValueOnce(faculty).mockResolvedValueOnce(null);
    expect((await POST(body({ action: "search", message: "COMP211" }))).status).toBe(403); expect(d.search).not.toHaveBeenCalled();
    d.access.mockResolvedValueOnce({ ...faculty, role: "ADMIN" }).mockResolvedValueOnce(faculty);
    expect((await POST(body({ action: "search", message: "COMP211" }))).status).toBe(403); expect(d.search).not.toHaveBeenCalled();
  });
});
