import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import type { Weekday } from "@/lib/scheduling";
import { copyTerm, importPlanSheet, saveSection, type SectionInput } from "./planner";

const enabled = process.env.RUN_PLANNER_DB_TESTS === "1";
if (enabled) {
  const url = new URL(process.env.COMP523_PLANNER_TEST_DATABASE_URL ?? "postgresql://invalid/invalid");
  if (url.toString() !== new URL(process.env.DATABASE_URL ?? "postgresql://invalid/invalid").toString() || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.port !== "55429" || !url.pathname.endsWith("_demo")) throw new Error("Planner persistence tests require an explicit matching loopback disposable _demo database on port 55429.");
}

describe.skipIf(!enabled)("planner atomic persistence on an explicit disposable database", () => {
  const id = randomUUID().replaceAll("-", "").slice(0, 8);
  const marker = `Fictional planner ${id}`;
  const actor = `planner-${id}@example.invalid`;
  const options = { actor, syncCalendar: false, syncSheet: false };
  let roomId: string;
  let baseline: Awaited<ReturnType<typeof snapshot>>;
  const works: Promise<unknown>[] = [];
  const run = async (work: () => Promise<void>) => { const pending = work(); works.push(pending); await pending; };
  const input = (suffix: string, change: Partial<SectionInput> = {}): SectionInput => ({
    term: "2036SP", code: "TEST 790", section: `${id}${suffix}`, title: `${marker} ${suffix}`, instructorName: "Fictional instructor", expectedEnrollment: 5,
    roomId, days: ["MON"], startMinute: 600, endMinute: 630, startDate: "2036-01-07", endDate: "2036-01-28", planStatus: "CONFIRMED", planNote: null, ...change,
  });
  async function snapshot() {
    const courses = await prisma.course.findMany({ where: { title: { not: { startsWith: marker } } }, orderBy: { id: "asc" } });
    const ids = courses.map((course) => course.id);
    return {
      courses,
      meetings: await prisma.meeting.findMany({ where: { courseId: { in: ids } }, orderBy: { id: "asc" } }),
      rooms: await prisma.room.findMany({ where: { name: { not: { startsWith: marker } } }, orderBy: { id: "asc" } }),
      reservations: await prisma.roomReservation.findMany({ orderBy: { id: "asc" } }),
    };
  }
  beforeAll(async () => {
    baseline = await snapshot();
    roomId = (await prisma.room.create({ data: { name: marker, capacity: 20, category: "Classroom" } })).id;
  });
  afterAll(async () => {
    try {
      await Promise.allSettled(works);
      const owned = await prisma.course.findMany({ where: { title: { startsWith: marker } }, select: { id: true } });
      await prisma.changeLog.deleteMany({ where: { changedBy: actor } });
      await prisma.course.deleteMany({ where: { id: { in: owned.map((course) => course.id) }, title: { startsWith: marker } } });
      if (roomId) await prisma.room.deleteMany({ where: { id: roomId, name: marker } });
      expect(await snapshot()).toEqual(baseline);
    } finally { await prisma.$disconnect(); }
  }, 30_000);
  it("admits one concurrent Confirmed save and rejects its overlapping competitor", () => run(async () => {
    const results = await Promise.allSettled([saveSection(null, input("A"), options), saveSection(null, input("B"), options)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find((result) => result.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    const saved = await prisma.meeting.findMany({ where: { roomId, startMinute: 600 }, include: { course: true } });
    expect(saved).toHaveLength(1); expect(saved[0].planStatus).toBe("CONFIRMED");
  }));
  it("serializes equivalent campus room spellings through the same lock", () => run(async () => {
    const results = await Promise.allSettled([
      saveSection(null, input("C", { roomId: null, campusRoom: `${marker} Carroll 0111` }), options),
      saveSection(null, input("D", { roomId: null, campusRoom: `${marker.replaceAll(" ", "-").toLowerCase()}-carroll-0111` }), options),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find((result) => result.status === "rejected")).toMatchObject({ reason: { status: 409 } });
  }));
  it("keeps valid adjacent time slots and dry runs read-only", () => run(async () => {
    const preview = await saveSection(null, input("E", { startMinute: 630, endMinute: 660 }), { ...options, dryRun: true });
    expect(preview.saved).toBe(false);
    expect(await prisma.course.count({ where: { title: `${marker} E` } })).toBe(0);
    const results = await Promise.all([
      saveSection(null, input("E", { startMinute: 630, endMinute: 660 }), options),
      saveSection(null, input("F", { startMinute: 660, endMinute: 690 }), options),
    ]);
    expect(results.every((result) => result.saved)).toBe(true);
  }));
  it("preserves sparse imported occurrences and exclusions until staff change the weekly pattern", () => run(async () => {
    const course = await prisma.course.create({ data: { term: "2027SP", code: "TEST 790", section: `${id}G`, title: `${marker} G`, expectedEnrollment: 5,
      meetings: { create: { roomId, days: ["MON"], startMinute: 780, endMinute: 810, startDate: new Date("2027-01-11"), endDate: new Date("2027-01-31"), meetingDates: ["2027-01-11", "2027-01-25"], excludedDates: ["2027-01-18"], source: "TWENTYFIVE_LIVE" } },
    }, include: { meetings: true } });
    const original = course.meetings[0];
    const section = input("G", { term: "2027SP", startDate: "2027-01-11", endDate: "2027-01-31", startMinute: 800, endMinute: 830, planStatus: "DRAFT" });
    await saveSection(original.id, section, options);
    expect(await prisma.meeting.findUniqueOrThrow({ where: { id: original.id } })).toMatchObject({ meetingDates: ["2027-01-11", "2027-01-25"], excludedDates: ["2027-01-18"] });
    await saveSection(original.id, { ...section, days: ["TUE" as Weekday] }, options);
    expect(await prisma.meeting.findUniqueOrThrow({ where: { id: original.id } })).toMatchObject({ days: ["TUE"], meetingDates: ["2027-01-12", "2027-01-19", "2027-01-26"], excludedDates: [] });
  }));
  it("rejects impossible and reversed dates before any write", () => run(async () => {
    await expect(saveSection(null, input("H", { startDate: "2036-02-31" }), options)).rejects.toThrow("valid calendar");
    await expect(copyTerm({ from: "2036SP", to: "2037SP", startDate: "2037-02-31", endDate: "2037-05-01", keepRooms: true }, { actor })).rejects.toThrow("valid calendar");
    await expect(importPlanSheet({ term: "2036SP", text: "unused", startDate: "2036-05-01", endDate: "2036-01-01" }, { actor })).rejects.toThrow("before the first");
    expect(await prisma.course.count({ where: { title: `${marker} H` } })).toBe(0);
  }));
});
