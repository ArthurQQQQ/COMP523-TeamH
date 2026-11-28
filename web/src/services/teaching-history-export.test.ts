import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ history: vi.fn(), authorize: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { assignmentHistory: { findMany: mocks.history } } }));
vi.mock("@/auth", () => ({ requireAdmin: mocks.authorize }));
import { teachingHistoryCsv, teachingHistoryExport } from "./teaching-history-export";
import { GET } from "@/app/api/planning/history-export/route";
const fixture = () => ({
  id: "fact", instructorId: "teacher", instructor: { name: '=FORMULA("bad")', email: "fictional@unc.edu", uncStartDate: null, affiliationSource: null, affiliationConfirmedAt: null, affiliationConfirmedBy: null },
  roomId: "room", room: { name: "SN011" }, term: "2026FA", classNumber: "12345", courseCode: "COMP 79", courseTopic: 'Topic, "one"', courseLabel: "Special topics", preferenceSatisfied: null, evidenceSource: "Fixture source", verified: false, verifiedBy: null, verifiedAt: null, recordedAt: new Date("2026-11-01T00:00:00Z"),
});
beforeEach(() => { vi.resetAllMocks(); mocks.authorize.mockResolvedValue("scheduler@unc.edu"); mocks.history.mockResolvedValue([fixture()]); });
describe("teaching history handoff", () => {
  it("exports all recorded verification fields and protects spreadsheet cells", async () => {
    const result = await teachingHistoryExport();
    expect(mocks.history).toHaveBeenCalledWith(expect.objectContaining({ take: 50_001 }));
    const csv = teachingHistoryCsv(result);
    expect(csv).toContain("verified_by,verified_at,recorded_at,unc_start_date");
    expect(csv).toContain('"\'=FORMULA(""bad"")"');
    expect(csv).toContain('"Topic, ""one"""');
    expect(csv).toContain("Fixture source,false");
    expect(csv).toContain("2026-11-01T00:00:00.000Z");
  });
  it("fails instead of silently handing over a truncated history", async () => {
    mocks.history.mockResolvedValue(Array(50_001).fill(fixture()));
    await expect(teachingHistoryExport()).rejects.toMatchObject({ status: 400 });
  });
  it("checks scheduling permissions before reading history", async () => {
    mocks.authorize.mockResolvedValue(null);
    expect((await GET(new Request("http://localhost/api/planning/history-export?format=csv"))).status).toBe(403);
    expect(mocks.history).not.toHaveBeenCalled();
  });
  it("serves a private attachment and rejects extra or repeated parameters", async () => {
    const response = await GET(new Request("http://localhost/api/planning/history-export?format=json"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Disposition")).toContain("attachment; filename=\"teaching-history-");
    expect((await response.json()).history[0].verified).toBe(false);
    mocks.history.mockClear();
    for (const query of ["format=csv&format=json", "format=csv&instructorId=other", "format=xml"]) expect((await GET(new Request(`http://localhost/api/planning/history-export?${query}`))).status).toBe(400);
    expect(mocks.history).not.toHaveBeenCalled();
  });
});
