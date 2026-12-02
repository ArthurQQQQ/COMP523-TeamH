import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), find: vi.fn(), update: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
import { reviewHistoricalEvidence } from "./historical-review";

const actor = "scheduler@unc.edu";
const now = new Date("2026-12-02T12:00:00.000Z");
const source = {
  id: "history-fixture", reviewStatus: "PENDING", reviewedBy: null, reviewedAt: null, reviewNote: null,
  sourceName: "Fictional published schedule", sourceUrl: "https://example.invalid/history.csv", sourceHash: "a".repeat(64), sourceRow: 7,
  term: "2025FA", evidenceKind: "published_course_schedule", courseCode: "COMP 790", classNumber: "00123",
  instructorName: "Example Instructor", rawEvidence: { original: "Unchanged raw observation" },
};
const input = { id: source.id, reviewStatus: "CONFIRMED", reviewNote: "Compared the course and room with the linked source row.", expectedStatus: "PENDING", expectedReviewedAt: null };
const database = { historicalCourseEvidence: { findUnique: mocks.find, updateMany: mocks.update }, accessAudit: { create: mocks.audit } };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation(async (run) => run(database));
  mocks.find.mockResolvedValue(source); mocks.update.mockResolvedValue({ count: 1 }); mocks.audit.mockResolvedValue({});
});

describe("historical source review", () => {
  it("compares the loaded version, writes only review fields and audits the authenticated actor in one transaction", async () => {
    expect(await reviewHistoricalEvidence(input, actor, now)).toEqual({ id: source.id, reviewStatus: "CONFIRMED", reviewedBy: actor, reviewedAt: now.toISOString(), reviewNote: input.reviewNote });
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: source.id, reviewStatus: "PENDING", reviewedAt: null }, data: { reviewStatus: "CONFIRMED", reviewedBy: actor, reviewedAt: now, reviewNote: input.reviewNote } });
    expect(mocks.audit).toHaveBeenCalledWith({ data: { actorEmail: actor, action: "HISTORICAL_EVIDENCE_REVIEWED", details: {
      recordId: source.id, source: { name: source.sourceName, url: source.sourceUrl, hash: source.sourceHash, row: 7, term: source.term, kind: source.evidenceKind },
      before: { reviewStatus: "PENDING", reviewedBy: null, reviewedAt: null, reviewNote: null },
      after: { reviewStatus: "CONFIRMED", reviewedBy: actor, reviewedAt: now.toISOString(), reviewNote: input.reviewNote },
    } } });
    expect(mocks.update.mock.invocationCallOrder[0]).toBeLessThan(mocks.audit.mock.invocationCallOrder[0]);
    expect(source.rawEvidence).toEqual({ original: "Unchanged raw observation" });
  });

  it.each(["actor", "reviewedBy", "reviewedAt", "rawEvidence", "courseCode", "classNumber", "sourceUrl", "evidenceKind"])("rejects injected authority or source changes (%s) before accessing the database", async (key) => {
    await expect(reviewHistoricalEvidence({ ...input, [key]: "forged" }, actor)).rejects.toMatchObject({ status: 400 });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each([
    { reviewStatus: "CONFIRMED", reviewNote: "   " }, { reviewStatus: "REJECTED", reviewNote: "" },
    { reviewNote: "a".repeat(2_001) }, { expectedReviewedAt: "not-a-time" }, { expectedStatus: undefined }, { id: " " },
  ])("requires a bounded decision note and explicit valid version (%j)", async (change) => {
    await expect(reviewHistoricalEvidence({ ...input, ...change }, actor)).rejects.toMatchObject({ status: 400 });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns pending without upgrading a planning draft into published history", async () => {
    mocks.find.mockResolvedValue({ ...source, evidenceKind: "historical_planning_draft", reviewStatus: "CONFIRMED", reviewedAt: now, reviewedBy: actor, reviewNote: "Confirmed this is a draft." });
    const result = await reviewHistoricalEvidence({ ...input, reviewStatus: "PENDING", reviewNote: "", expectedStatus: "CONFIRMED", expectedReviewedAt: now.toISOString() }, actor, now);
    expect(result).toMatchObject({ reviewStatus: "PENDING", reviewNote: null, reviewedAt: "2026-12-02T12:00:00.001Z" });
    expect(Object.keys(mocks.update.mock.calls[0][0].data).sort()).toEqual(["reviewNote", "reviewStatus", "reviewedAt", "reviewedBy"]);
    expect(mocks.audit.mock.calls[0][0].data.details.source.kind).toBe("historical_planning_draft");
  });

  it.each([{ reviewStatus: "REJECTED" }, { reviewedAt: new Date("2026-12-01T00:00:00Z") }])("rejects a stale loaded version without changing or auditing (%j)", async (change) => {
    mocks.find.mockResolvedValue({ ...source, ...change });
    await expect(reviewHistoricalEvidence(input, actor, now)).rejects.toMatchObject({ status: 409 });
    expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("rejects a concurrent review that wins after the initial read", async () => {
    mocks.update.mockResolvedValue({ count: 0 });
    await expect(reviewHistoricalEvidence(input, actor, now)).rejects.toMatchObject({ status: 409 });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("propagates audit failure out of the transaction instead of committing an unaudited review", async () => {
    let committed: unknown = source;
    mocks.transaction.mockImplementation(async (run) => {
      let tentative: unknown = source;
      mocks.update.mockImplementation(async ({ data }) => { tentative = { ...source, ...data }; return { count: 1 }; });
      const result = await run(database);
      committed = tentative;
      return result;
    });
    mocks.audit.mockRejectedValue(new Error("audit unavailable"));
    await expect(reviewHistoricalEvidence(input, actor, now)).rejects.toThrow("audit unavailable");
    expect(mocks.update).toHaveBeenCalledTimes(1); expect(committed).toEqual(source);
  });

  it("distinguishes a missing source and missing server actor", async () => {
    mocks.find.mockResolvedValue(null);
    await expect(reviewHistoricalEvidence(input, actor)).rejects.toMatchObject({ status: 404 });
    mocks.transaction.mockClear();
    await expect(reviewHistoricalEvidence(input, " ")).rejects.toMatchObject({ status: 403 });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
