import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  meeting: vi.fn(), room: vi.fn(), occupants: vi.fn(), update: vi.fn(),
  logs: vi.fn(), transaction: vi.fn(), reservations: vi.fn(), lock: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  meeting: { findUnique: mocks.meeting, update: mocks.update },
  room: { findUnique: mocks.room },
  roomReservation: { findMany: mocks.reservations, update: vi.fn() },
  changeLog: { createMany: mocks.logs }, $transaction: mocks.transaction, $executeRaw: mocks.lock,
} }));
vi.mock("./occupancy", () => ({ loadOccupants: mocks.occupants }));
vi.mock("./google-calendar-sync", () => ({ pushMeetingsToCalendar: vi.fn() }));
vi.mock("./sheet-sync", () => ({ syncSheet: vi.fn() }));
vi.mock("@/integrations/google-calendar", () => ({ getCalendarClient: vi.fn() }));

import { assignMeeting } from "./assignments";
import { prisma } from "@/lib/prisma";

const options = { actor: "test-admin", syncCalendar: false, syncSheet: false };

describe("assignment edits of imported exact meeting dates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.meeting.mockResolvedValue({
      id: "meeting-1", roomId: "room-1", days: ["MON"], startMinute: 540, endMinute: 590,
      startDate: new Date("2026-08-17"), endDate: new Date("2026-08-31"),
      meetingDates: ["2026-08-17"], excludedDates: ["2026-08-24", "2026-08-25"],
      source: "TWENTYFIVE_LIVE", room: { id: "room-1", name: "FB007", capacity: 50 },
      course: { code: "COMP 790", section: "001", term: "2026FA", classNumber: "01234", expectedEnrollment: 20 },
    });
    mocks.room.mockResolvedValue({ id: "room-1", name: "FB007", capacity: 50 });
    mocks.occupants.mockResolvedValue([]);
    mocks.reservations.mockResolvedValue([]);
    mocks.transaction.mockImplementation(async (run) => run(prisma)); mocks.lock.mockResolvedValue(1);
  });

  it("preserves imported occurrence dates during a time-only edit", async () => {
    await assignMeeting("meeting-1", { startMinute: 550 }, options);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "meeting-1" }, data: { startMinute: 550, source: "LOCAL" },
    });
    expect(mocks.logs.mock.calls[0][0].data).toHaveLength(1);
    expect(mocks.logs.mock.calls[0][0].data[0].field).toBe("time");
  });

  it("checks the new weekly dates before saving a weekday edit", async () => {
    mocks.occupants.mockResolvedValue([{
      id: "busy-tuesday", label: "Tuesday reservation", roomId: "room-1", days: ["TUE"],
      startMinute: 540, endMinute: 590, startDate: new Date("2026-08-18"), endDate: new Date("2026-08-18"),
      meetingDates: ["2026-08-18"], excludedDates: [],
    }]);
    await expect(assignMeeting("meeting-1", { days: ["TUE"] }, options)).rejects.toMatchObject({ status: 409 });
    expect(mocks.lock).toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("saves the checked dates and records the explicit recurrence change", async () => {
    const result = await assignMeeting("meeting-1", { days: ["TUE"] }, options);
    expect(result.saved).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "meeting-1" }, data: {
        days: ["TUE"], meetingDates: ["2026-08-18"], excludedDates: ["2026-08-25"], source: "LOCAL",
      },
    });
    expect(mocks.logs.mock.calls[0][0].data).toContainEqual({
      field: "meetingDates", oldValue: "2026-08-17", newValue: "Weekly dates selected by administrator: 2026-08-18",
      meetingId: "meeting-1", changedBy: "test-admin",
    });
  });

  it("does not expand the imported dates when the selected weekdays are unchanged", async () => {
    expect((await assignMeeting("meeting-1", { days: ["MON"] }, options)).saved).toBe(false);
    expect(mocks.logs).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("checks the room using the transaction after locking and commits before external work", async () => {
    const events: string[] = [];
    mocks.transaction.mockImplementation(async (run) => { events.push("begin"); const result = await run(prisma); events.push("commit"); return result; });
    mocks.lock.mockImplementation(async (_sql, key: string) => { events.push(key); return 1; });
    mocks.occupants.mockImplementation(async () => { events.push("read occupancy"); return []; });
    mocks.update.mockImplementation(async () => { events.push("write meeting"); return {}; });
    await assignMeeting("meeting-1", { startMinute: 550 }, options);
    expect(events).toEqual(["begin", "comp523:meeting:meeting-1", "comp523:room:room-1", "read occupancy", "write meeting", "commit"]);
    expect(mocks.occupants).toHaveBeenCalledWith(expect.objectContaining({ roomId: "room-1" }), prisma);
  });

  it("locks even an unassigned meeting before a time-only edit can race an assignment", async () => {
    const current = await mocks.meeting(); mocks.meeting.mockResolvedValue({ ...current, roomId: null, room: null });
    await assignMeeting("meeting-1", { startMinute: 550 }, options);
    expect(mocks.lock).toHaveBeenCalledTimes(1);
    expect(mocks.lock.mock.calls[0][1]).toBe("comp523:meeting:meeting-1");
  });

  it("rejects a concurrent move to an unlocked room before checking or writing", async () => {
    const observed = await mocks.meeting();
    mocks.meeting.mockResolvedValueOnce(observed).mockResolvedValueOnce({ ...observed, roomId: "unexpected-room" });
    await expect(assignMeeting("meeting-1", { roomId: "room-2" }, options)).rejects.toMatchObject({ status: 409 });
    expect(mocks.occupants).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled();
  });
});
