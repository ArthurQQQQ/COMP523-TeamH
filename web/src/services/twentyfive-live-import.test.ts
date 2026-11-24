import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TwentyFiveLiveReservation } from "@/integrations/twentyfive-live/types";

const mocks = vi.hoisted(() => ({ client: vi.fn(), transaction: vi.fn() }));
vi.mock("@/integrations/twentyfive-live", () => ({ getTwentyFiveLiveClient: mocks.client }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("./sync-runs", () => ({ recordSync: (_system: unknown, work: () => Promise<unknown>) => work() }));

import { importFrom25Live } from "./twentyfive-live-import";

const course = { id: "course-1", term: "2026FA", code: "COMP 790", section: "001", title: "Topics", classNumber: "01234", instructorName: null, expectedEnrollment: 20 };
const source: TwentyFiveLiveReservation = {
  reservation_id: "25live:2026FA:01234:SN014:0900:0950", event_name: "COMP 790 001 01234 2269",
  term_code: "2026FA", subject: "COMP", catalog_number: "790", section: "001", class_number: "01234",
  title: "Topics", expected_head_count: 20, space_id: 1,
  meeting_pattern: { days: "MW", start_time: "09:00", end_time: "09:50" },
  start_date: "2026-08-17", end_date: "2026-12-02", meeting_dates: ["2026-08-17", "2026-12-02"],
};

function testDatabase() {
  return {
    room: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockResolvedValue({ id: "room-1", name: "SN014", building: null, capacity: 120, category: "Classroom" }) },
    course: {
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue(course),
      update: vi.fn().mockResolvedValue(course),
      deleteMany: vi.fn(),
    },
    meeting: {
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: "stable-meeting" }),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    courseSourceIdentity: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn(),
    },
    changeLog: { create: vi.fn(), createMany: vi.fn() },
  };
}

let db: ReturnType<typeof testDatabase>;
let records: TwentyFiveLiveReservation[];
beforeEach(() => {
  vi.clearAllMocks();
  db = testDatabase();
  records = [source];
  mocks.client.mockReturnValue({
    mode: "file", listSpaces: async () => [{ space_id: 1, space_name: "SN014", max_capacity: 120 }],
    listReservations: async () => records,
  });
  mocks.transaction.mockImplementation(async (work: (transaction: typeof db) => Promise<unknown>) => work(db));
});

describe("25Live identity import boundary", () => {
  it("persists stable section identities and exact exported occurrences", async () => {
    await importFrom25Live();
    expect(db.course.create).toHaveBeenCalledWith({ data: expect.objectContaining({ term: "2026FA", classNumber: "01234" }) });
    expect(db.meeting.create).toHaveBeenCalledWith({ data: expect.objectContaining({ meetingDates: ["2026-08-17", "2026-12-02"] }) });
    expect(db.courseSourceIdentity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ externalId: "class:2026FA:01234", courseId: "course-1", classNumber: "01234" }),
    }));
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
  });

  it("updates an unambiguous moved meeting while keeping its original ID", async () => {
    db.course.findMany.mockResolvedValue([course]);
    const stored = {
      id: "stable-meeting", courseId: "course-1", externalId: "25live:01234:FB009:1000",
      roomId: "previous-room", room: { name: "FB009" }, source: "TWENTYFIVE_LIVE",
      days: ["MON", "WED"], startMinute: 600, endMinute: 650,
      startDate: new Date("2026-08-17T00:00:00Z"), endDate: new Date("2026-12-02T00:00:00Z"),
      meetingDates: [], excludedDates: [],
    };
    db.meeting.findMany.mockImplementation(async (query: { where: { courseId?: string } }) => query.where.courseId ? [stored] : []);
    const result = await importFrom25Live();
    expect(db.meeting.create).not.toHaveBeenCalled();
    expect(db.meeting.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "stable-meeting" }, data: expect.objectContaining({ roomId: "room-1", startMinute: 540 }),
    }));
    const aliases = db.courseSourceIdentity.upsert.mock.calls.map(([input]) => input.create.externalId);
    expect(aliases).toContain("reservation:2026FA:25live:01234:FB009:1000");
    expect(aliases).toContain("reservation:2026FA:25live:2026FA:01234:SN014:0900:0950");
    expect(result.updated).toEqual(["COMP 790-001"]);
  });

  it("keeps every combined Class Number aligned to the same course", async () => {
    records = [{ ...source, combined_sections: [{ class_number: "01235", subject: "COMP", catalog_number: "790", section: "002" }] }];
    await importFrom25Live();
    expect(db.courseSourceIdentity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ externalId: "class:2026FA:01235", courseId: "course-1", section: "002" }),
    }));
  });

  it("rejects a legacy section collision instead of overwriting a different class", async () => {
    db.course.findMany.mockResolvedValue([{ ...course, classNumber: "09999" }]);
    await expect(importFrom25Live()).rejects.toThrow(/different Class Number/);
    expect(db.course.update).not.toHaveBeenCalled();
    expect(db.meeting.create).not.toHaveBeenCalled();
  });

  it("validates conflicting Class Number metadata before any import transaction", async () => {
    records = [source, { ...source, reservation_id: "other", section: "999" }];
    await expect(importFrom25Live()).rejects.toThrow(/conflicting section details/);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("preserves an administrator-confirmed building during later imports", async () => {
    db.room.findUnique.mockResolvedValue({ metadataOverrides: ["building"] });
    mocks.client.mockReturnValue({ mode: "file", listSpaces: async () => [{ space_id: 1, space_name: "SN014", building_name: "Source building", max_capacity: 120 }], listReservations: async () => records });
    await importFrom25Live();
    expect(db.room.upsert.mock.calls[0][0].update).toEqual({});
  });

  it("refreshes source building metadata when it has no manual override", async () => {
    db.room.findUnique.mockResolvedValue({ metadataOverrides: [] });
    mocks.client.mockReturnValue({ mode: "file", listSpaces: async () => [{ space_id: 1, space_name: "SN014", building_name: "Source building", max_capacity: 120 }], listReservations: async () => records });
    await importFrom25Live();
    expect(db.room.upsert.mock.calls[0][0].update).toEqual({ building: "Source building" });
  });
});
