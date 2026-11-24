import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { TwentyFiveLiveReservation, TwentyFiveLiveSpace } from "@/integrations/twentyfive-live/types";

const mocks = vi.hoisted(() => ({ client: vi.fn() }));
vi.mock("@/integrations/twentyfive-live", () => ({ getTwentyFiveLiveClient: mocks.client }));
// This regression exercises import data transactions; sync audit records have their own lifecycle.
vi.mock("./sync-runs", () => ({ recordSync: (_system: unknown, work: () => Promise<unknown>) => work() }));

import { prisma } from "@/lib/prisma";
import { importFrom25Live } from "./twentyfive-live-import";

const enabled = process.env.RUN_25LIVE_DB_TESTS === "1";
if (enabled && new URL(process.env.DATABASE_URL ?? "postgresql://invalid/invalid").pathname !== "/comp523_agent_demo") {
  throw new Error("25Live database regression requires the isolated comp523_agent_demo database.");
}

describe.skipIf(!enabled)("25Live isolated database import regression", () => {
  const marker = randomUUID();
  const term = `IMPORT-TEST-${marker}`;
  const roomNames = ["A", "B"].map((suffix) => `IMPORT${marker.replaceAll("-", "").toUpperCase()}${suffix}`);
  let imported = false;

  afterAll(async () => {
    if (imported) {
      await prisma.course.deleteMany({ where: { term } });
      await prisma.room.deleteMany({ where: { name: { in: roomNames } } });
    }
    await prisma.$disconnect();
  });

  it("reimports moves with stable IDs and rolls back the entire ambiguous batch", async () => {
    const spaces: TwentyFiveLiveSpace[] = roomNames.map((name, index) => ({
      space_id: index + 1, space_name: name, max_capacity: 100, building_name: "Test building",
    }));
    const original: TwentyFiveLiveReservation = {
      reservation_id: `source:${marker}:original`, event_name: "COMP 790 001 01234 2269", term_code: term,
      subject: "COMP", catalog_number: "790", section: "001", class_number: "01234",
      combined_sections: [{ class_number: "01235", subject: "COMP", catalog_number: "790", section: "002" }],
      title: "Isolated import regression", expected_head_count: 20, space_id: 1,
      meeting_pattern: { days: "MW", start_time: "09:00", end_time: "09:50" },
      start_date: "2026-08-17", end_date: "2026-12-02", meeting_dates: ["2026-08-17", "2026-12-02"],
    };
    let records = [original];
    mocks.client.mockReturnValue({ mode: "file", listSpaces: async () => spaces, listReservations: async () => records });
    imported = true;
    await importFrom25Live({ term });
    const first = await prisma.course.findUniqueOrThrow({
      where: { term_classNumber: { term, classNumber: "01234" } },
      include: { meetings: true, sourceIdentities: true },
    });
    expect(first.meetings).toHaveLength(1);
    expect(first.meetings[0].meetingDates).toEqual(original.meeting_dates);
    expect(first.sourceIdentities.filter((alias) => alias.meetingId === null).map((alias) => alias.classNumber).sort()).toEqual(["01234", "01235"]);
    const meetingId = first.meetings[0].id;

    records = [{ ...original, reservation_id: `source:${marker}:moved`, space_id: 2,
      meeting_pattern: { days: "MW", start_time: "10:00", end_time: "10:50" } }];
    await importFrom25Live({ term });
    const moved = await prisma.meeting.findUniqueOrThrow({ where: { id: meetingId }, include: { room: true, sourceIdentities: true } });
    expect(moved.room?.name).toBe(roomNames[1]);
    expect(moved.startMinute).toBe(600);
    expect(moved.externalId).toBe(original.reservation_id);
    expect(moved.sourceIdentities.map((alias) => alias.externalId)).toEqual(expect.arrayContaining([
      `reservation:${term}:${original.reservation_id}`, `reservation:${term}:${records[0].reservation_id}`,
    ]));

    // An older source ID remains an alias and can be imported again without a duplicate meeting.
    records = [original];
    await importFrom25Live({ term });
    expect(await prisma.meeting.count({ where: { courseId: first.id } })).toBe(1);
    expect((await prisma.meeting.findUniqueOrThrow({ where: { id: meetingId } })).startMinute).toBe(540);
    expect(await prisma.course.count({ where: { term } })).toBe(1);

    const confirmedRoom = await prisma.room.findUniqueOrThrow({ where: { name: roomNames[0] } });
    await prisma.room.update({ where: { id: confirmedRoom.id }, data: {
      building: "Administrator-confirmed building", capacity: 35, features: ["Confirmed feature"],
      metadataOverrides: ["building", "capacity", "features"],
    } });
    await importFrom25Live({ term });
    expect(await prisma.room.findUniqueOrThrow({ where: { id: confirmedRoom.id } })).toMatchObject({
      building: "Administrator-confirmed building", capacity: 35, features: ["Confirmed feature"],
    });

    await prisma.meeting.create({ data: {
      courseId: first.id, roomId: moved.roomId, days: ["MON", "WED"], startMinute: 840, endMinute: 890,
      startDate: new Date("2026-08-17T00:00:00Z"), endDate: new Date("2026-12-02T00:00:00Z"),
      source: "TWENTYFIVE_LIVE", externalId: `source:${marker}:second-pattern`,
    } });
    const snapshot = async () => ({
      courses: await prisma.course.findMany({ where: { term }, orderBy: { id: "asc" } }),
      meetings: await prisma.meeting.findMany({ where: { courseId: first.id }, orderBy: { id: "asc" } }),
      aliases: await prisma.courseSourceIdentity.findMany({ where: { courseId: first.id }, orderBy: { id: "asc" } }),
      rooms: await prisma.room.findMany({ where: { name: { in: roomNames } }, orderBy: { id: "asc" } }),
      changes: await prisma.changeLog.findMany({ where: { meeting: { courseId: first.id } }, orderBy: { id: "asc" } }),
    });
    const before = await snapshot();
    spaces[0].building_name = "This must roll back";
    records = [
      { ...original, title: "This must roll back", reservation_id: `source:${marker}:ambiguous-a`, meeting_pattern: { days: "MW", start_time: "11:00", end_time: "11:50" } },
      { ...original, title: "This must roll back", reservation_id: `source:${marker}:ambiguous-b`, space_id: 2, meeting_pattern: { days: "MW", start_time: "13:00", end_time: "13:50" } },
    ];
    await expect(importFrom25Live({ term })).rejects.toThrow(/More than one weekly pattern changed/);
    expect(await snapshot()).toEqual(before);
  });
});
