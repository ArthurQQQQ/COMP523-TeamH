import { beforeEach, describe, expect, it, vi } from "vitest";
import bundle from "../../fixtures/history/unc-cs-2026-11-26.json";
const db = vi.hoisted(() => ({ historicalCourseEvidence: { findMany: vi.fn(), createMany: vi.fn() }, accessAudit: { create: vi.fn() }, $transaction: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { importHistoricalEvidence } from "./historical-evidence-import";
const small = () => ({ records: [structuredClone(bundle.records[0]), structuredClone(bundle.records[1])] });
beforeEach(() => { vi.resetAllMocks(); db.$transaction.mockImplementation((callback) => callback(db)); db.historicalCourseEvidence.findMany.mockResolvedValue([]); db.historicalCourseEvidence.createMany.mockImplementation(({ data }) => Promise.resolve({ count: data.length })); });

describe("atomic historical evidence import", () => {
  it("creates source-only pending rows with immutable raw metadata and an actor audit", async () => {
    expect(await importHistoricalEvidence(small(), "SCHEDULER@UNC.EDU")).toMatchObject({ total: 2, created: 2, unchanged: 0 });
    const created = db.historicalCourseEvidence.createMany.mock.calls[0][0].data;
    expect(created[0]).toMatchObject({ id: "5927ae205848197a3b45b11e", reviewStatus: "PENDING", classNumber: "4290", sourceRow: 2, roomName: null, importedBy: "scheduler@unc.edu", rawEvidence: bundle.records[0] });
    expect(created[0]).not.toHaveProperty("instructorId");
    expect(created[0]).not.toHaveProperty("preferenceSatisfied");
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
    expect(db.accessAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ actorEmail: "scheduler@unc.edu", action: "HISTORICAL_EVIDENCE_IMPORTED", details: expect.objectContaining({ created: 2, unchanged: 0 }) }) });
  });
  it("keeps previously confirmed and rejected decisions without any update on reimport", async () => {
    await importHistoricalEvidence(small(), "scheduler@unc.edu");
    const records = db.historicalCourseEvidence.createMany.mock.calls[0][0].data;
    db.historicalCourseEvidence.findMany.mockResolvedValue(records.map((record: object, index: number) => ({ ...record, reviewStatus: index ? "REJECTED" : "CONFIRMED", reviewedBy: "reviewer@unc.edu", reviewedAt: new Date(), reviewNote: "Existing decision" })));
    db.historicalCourseEvidence.createMany.mockClear();
    expect(await importHistoricalEvidence(small(), "scheduler@unc.edu")).toMatchObject({ total: 2, created: 0, unchanged: 2 });
    expect(db.historicalCourseEvidence.createMany).not.toHaveBeenCalled();
  });
  it("rejects changed immutable evidence before creating any rows", async () => {
    await importHistoricalEvidence(small(), "scheduler@unc.edu");
    db.historicalCourseEvidence.findMany.mockResolvedValue(db.historicalCourseEvidence.createMany.mock.calls[0][0].data);
    db.historicalCourseEvidence.createMany.mockClear();
    const changed = small(); changed.records[1].title = "Altered source title";
    await expect(importHistoricalEvidence(changed, "scheduler@unc.edu")).rejects.toMatchObject({ status: 409 });
    expect(db.historicalCourseEvidence.createMany).not.toHaveBeenCalled();
  });
  it("validates the whole bundle and actor before starting its transaction", async () => {
    const invalid = small(); invalid.records[1].source.sha256 = "bad";
    await expect(importHistoricalEvidence(invalid, "scheduler@unc.edu")).rejects.toMatchObject({ status: 400 });
    await expect(importHistoricalEvidence(small(), "not an actor")).rejects.toMatchObject({ status: 403 });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("surfaces transaction failures without reporting a successful import", async () => {
    db.$transaction.mockRejectedValueOnce({ code: "P2034" });
    await expect(importHistoricalEvidence(small(), "scheduler@unc.edu")).rejects.toMatchObject({ status: 409 });
    db.accessAudit.create.mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(importHistoricalEvidence(small(), "scheduler@unc.edu")).rejects.toThrow("audit unavailable");
  });
});
