import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { importHistoricalEvidence } from "./historical-evidence-import";
import { searchHistoricalEvidence } from "./historical-evidence";

const enabled = process.env.RUN_HISTORICAL_DB_TESTS === "1";
if (enabled) {
  const target = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/invalid");
  if (target.pathname !== "/comp523_agent_demo" || !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname)) throw new Error("Historical persistence checks require the isolated loopback comp523_agent_demo database.");
}

describe.skipIf(!enabled)("historical evidence real transactional persistence", () => {
  const actor = `historical-check-${randomUUID()}@example.invalid`;
  const addedIds: string[] = [];
  let bundle: { records: { recordId: string }[] };
  let before: { courses: number; meetings: number; rooms: number; profiles: number };
  const inventoryCounts = async () => ({ courses: await prisma.course.count(), meetings: await prisma.meeting.count(), rooms: await prisma.room.count(), profiles: await prisma.instructorProfile.count() });
  beforeAll(async () => {
    bundle = JSON.parse(await readFile(new URL("../../fixtures/history/unc-cs-2026-11-26.json", import.meta.url), "utf8"));
    before = await inventoryCounts();
    const existing = new Set((await prisma.historicalCourseEvidence.findMany({ select: { id: true } })).map((row) => row.id));
    addedIds.push(...bundle.records.filter((row) => !existing.has(row.recordId)).map((row) => row.recordId));
  });
  afterAll(async () => {
    if (addedIds.length) await prisma.historicalCourseEvidence.deleteMany({ where: { id: { in: addedIds }, importedBy: actor } });
    await prisma.accessAudit.deleteMany({ where: { actorEmail: actor } });
    await prisma.$disconnect();
  });

  it("persists the actual 336 sources as pending and reimports without replacing reviews or current occupancy", async () => {
    const first = await importHistoricalEvidence(bundle, actor);
    expect(first).toMatchObject({ total: 336, created: addedIds.length, unchanged: 336 - addedIds.length });
    const imported = await prisma.historicalCourseEvidence.findMany({ where: { id: { in: bundle.records.map((row) => row.recordId) } } });
    expect(imported).toHaveLength(336);
    expect(imported.filter((row) => row.evidenceKind === "historical_planning_draft")).toHaveLength(52);
    expect(imported.every((row) => row.reviewStatus === "PENDING" || !addedIds.includes(row.id))).toBe(true);
    expect(imported.every((row) => row.sourceUrl.startsWith("https://") && /^[a-f0-9]{64}$/u.test(row.sourceHash) && row.sourceRow > 0)).toBe(true);
    const reviewed = addedIds[0];
    if (reviewed) await prisma.historicalCourseEvidence.update({ where: { id: reviewed }, data: { reviewStatus: "REJECTED", reviewedBy: actor, reviewedAt: new Date(), reviewNote: "Disposable persistence test decision" } });
    expect(await importHistoricalEvidence(bundle, actor)).toEqual({ total: 336, created: 0, unchanged: 336 });
    if (reviewed) expect(await prisma.historicalCourseEvidence.findUnique({ where: { id: reviewed } })).toMatchObject({ reviewStatus: "REJECTED", reviewNote: "Disposable persistence test decision" });
    expect(await inventoryCounts()).toEqual(before);
    const found = await searchHistoricalEvidence({ query: "COMP541 Montek", beforeTerm: "2027SP", limit: 100 });
    expect(found.records.filter((row) => row.roomName === "FB007").length).toBeGreaterThanOrEqual(3);
    expect(await prisma.accessAudit.count({ where: { actorEmail: actor, action: "HISTORICAL_EVIDENCE_IMPORTED" } })).toBe(2);
  });
});
