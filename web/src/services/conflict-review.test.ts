import { beforeEach, describe, expect, it, vi } from "vitest";

const database = vi.hoisted(() => ({ meetings: vi.fn(), reservations: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  meeting: { findMany: database.meetings }, roomReservation: { findMany: database.reservations },
} }));
import { reviewScheduleConflicts } from "./conflict-review";

describe("reviewScheduleConflicts", () => {
  it("compares known campus-room sections by normalized name and exact dates without claiming other bookings", async () => {
    const timing = { days: ["MON"], startMinute: 540, endMinute: 590, startDate: new Date("2026-08-17"), endDate: new Date("2026-08-31"), excludedDates: [], source: "LOCAL", externalId: null, roomId: null, room: null, googleEventId: null };
    database.meetings.mockResolvedValue([
      { ...timing, id: "campus-a", campusRoom: "Carroll 0111", meetingDates: ["2026-08-17", "2026-08-24"], course: { code: "COMP 211", section: "001", term: "2026FA", classNumber: "01111" } },
      { ...timing, id: "campus-b", campusRoom: "carroll-0111", meetingDates: ["2026-08-24", "2026-08-31"], course: { code: "COMP 301", section: "001", term: "2026FA", classNumber: "02222" } },
    ]);
    database.reservations.mockResolvedValue([]);
    const result = await reviewScheduleConflicts();
    expect(result.counts.overlap).toBe(1);
    expect(result.items[0].overlappingDates).toEqual(["2026-08-24"]);
    expect(result.items[0].sides.map((side) => side.roomId)).toEqual(["campus:CARROLL0111", "campus:CARROLL0111"]);
    expect(result.scopeNote).toContain("Other campus bookings and current availability are unknown");
  });
  beforeEach(() => {
    vi.clearAllMocks();
    const timing = { days: ["MON"], startMinute: 540, endMinute: 590,
      startDate: new Date("2026-08-17"), endDate: new Date("2026-08-17") };
    database.meetings.mockResolvedValue([{
      ...timing, id: "course-pattern", source: "TWENTYFIVE_LIVE", externalId: "native-25live",
      roomId: "fb007", room: { id: "fb007", name: "FB007" }, googleEventId: "calendar-copy",
      meetingDates: ["2026-08-17"], excludedDates: [],
      course: { code: "COMP 790", section: "001", title: "Fictional topic", term: "2026FA", classNumber: "01234" },
    }]);
    database.reservations.mockResolvedValue([{
      ...timing, id: "calendar-record", title: "COMP 790.001 - FB007", source: "GOOGLE_CALENDAR", externalId: "calendar-copy",
      roomId: "fb007", room: { id: "fb007", name: "FB007" }, googleEventId: null,
    }]);
  });

  it("includes all source records before display mirror filtering", async () => {
    const result = await reviewScheduleConflicts();
    expect(result.counts.possibleDuplicate).toBe(1);
    expect(result.items[0].sides.map((side) => side.externalId)).toEqual(["native-25live", "calendar-copy"]);
    expect(database.reservations).toHaveBeenCalledWith({ where: { status: "ACTIVE" }, include: { room: true }, orderBy: { id: "asc" } });
    expect(database.meetings).toHaveBeenCalledTimes(1);
  });

  it("reports a verified cross-source link whose time has changed", async () => {
    const original = await database.reservations();
    database.reservations.mockResolvedValue([{ ...original[0], startMinute: 600, endMinute: 650 }]);
    expect((await reviewScheduleConflicts()).items[0].classification).toBe("source_disagreement");
  });

  it("keeps a department snapshot distinguishable from a conflicting calendar source", async () => {
    const rows = await database.meetings();
    const sourceImport = { kind: "department_table", filename: "fictional-department.csv", digest: "a".repeat(64), sourceRowNumbers: [2], importedAt: "2026-12-02T18:00:00.000Z" };
    database.meetings.mockResolvedValue([{ ...rows[0], source: "DEPARTMENT_TABLE", sourceImport: { ...sourceImport, rawRows: ["not public"] } }]);
    const result = await reviewScheduleConflicts();
    expect(result.items[0].sides[0]).toMatchObject({ source: "DEPARTMENT_TABLE", sourceImport });
    expect(result.items[0].sides[1].source).toBe("GOOGLE_CALENDAR");
    expect(JSON.stringify(result)).not.toContain("not public");
  });
});
