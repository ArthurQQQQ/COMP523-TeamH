import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const control = vi.hoisted(() => ({ failAudit: false }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const client = new PrismaClient();
  return { prisma: client.$extends({ query: { accessAudit: { create({ args, query }) {
    if (control.failAudit) throw new Error("Fictional audit failure for rollback acceptance");
    return query(args);
  } } } }) };
});
import { prisma } from "@/lib/prisma";
import { reviewHistoricalEvidence } from "./historical-review";

const enabled = process.env.RUN_HISTORICAL_REVIEW_DB_TESTS === "1";
if (enabled) {
  if (!process.env.DATABASE_URL) throw new Error("Set an explicit disposable fullcore DATABASE_URL for historical review persistence checks.");
  const target = new URL(process.env.DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(target.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.port !== "55429" || !/^\/comp523_fullcore_[a-zA-Z0-9_]+_demo$/u.test(target.pathname)) throw new Error("Historical review persistence checks require a loopback port 55429 comp523_fullcore_*_demo database.");
}

describe.skipIf(!enabled)("historical review database acceptance", () => {
  const marker = `fictional-review-${randomUUID()}`;
  const actor = `${marker}@example.invalid`;
  const body = { id: marker, reviewStatus: "CONFIRMED", reviewNote: "Fictional fixture confirmation.", expectedStatus: "PENDING", expectedReviewedAt: null };
  beforeAll(async () => {
    await prisma.historicalCourseEvidence.create({ data: {
      id: marker, term: "2025FA", courseCode: "COMP 790", courseCodeRaw: "COMP 790", courseAliases: ["COMP 790"], section: "001", classNumber: "00123",
      title: marker, instructorName: "Fictional Review Instructor", instructorNameNormalized: "fictional instructor review", roomRaw: "FB007", roomName: "FB007", scheduleRaw: "MWF 10:00",
      evidenceKind: "published_course_schedule", sourceName: marker, sourceUrl: `https://example.invalid/${marker}.csv`, sourceHash: "a".repeat(64), sourceRow: 1,
      retrievedAt: new Date("2026-11-26T12:00:00Z"), rawEvidence: { literal: "Immutable fictional source row" }, importedBy: actor,
    } });
  });
  afterAll(async () => {
    control.failAudit = false;
    await prisma.historicalCourseEvidence.deleteMany({ where: { id: marker, importedBy: actor } });
    await prisma.accessAudit.deleteMany({ where: { actorEmail: actor } });
    await prisma.$disconnect();
  });

  it("allows exactly one competing review and preserves the raw source and historical identity", async () => {
    const before = await prisma.historicalCourseEvidence.findUniqueOrThrow({ where: { id: marker } });
    const outcomes = await Promise.allSettled([
      reviewHistoricalEvidence(body, actor),
      reviewHistoricalEvidence({ ...body, reviewStatus: "REJECTED", reviewNote: "Fictional fixture rejection." }, actor),
    ]);
    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find((result) => result.status === "rejected");
    expect(rejected?.status === "rejected" ? rejected.reason : null).toMatchObject({ status: 409 });
    const after = await prisma.historicalCourseEvidence.findUniqueOrThrow({ where: { id: marker } });
    const withoutReview = (row: typeof before) => { const { reviewStatus, reviewedBy, reviewedAt, reviewNote, ...source } = row; void reviewStatus; void reviewedBy; void reviewedAt; void reviewNote; return source; };
    expect(withoutReview(after)).toEqual(withoutReview(before));
    expect(after.reviewedBy).toBe(actor);
    expect(await prisma.accessAudit.count({ where: { actorEmail: actor, action: "HISTORICAL_EVIDENCE_REVIEWED" } })).toBe(1);
  });

  it("rolls the real database write back if its audit cannot be created", async () => {
    const before = await prisma.historicalCourseEvidence.findUniqueOrThrow({ where: { id: marker } });
    const audits = await prisma.accessAudit.count({ where: { actorEmail: actor } });
    control.failAudit = true;
    try {
      await expect(reviewHistoricalEvidence({ ...body, reviewStatus: "PENDING", reviewNote: "Fictional rollback attempt.", expectedStatus: before.reviewStatus, expectedReviewedAt: before.reviewedAt?.toISOString() ?? null }, actor)).rejects.toThrow("Fictional audit failure");
    } finally { control.failAudit = false; }
    expect(await prisma.historicalCourseEvidence.findUniqueOrThrow({ where: { id: marker } })).toEqual(before);
    expect(await prisma.accessAudit.count({ where: { actorEmail: actor } })).toBe(audits);
  });
});
