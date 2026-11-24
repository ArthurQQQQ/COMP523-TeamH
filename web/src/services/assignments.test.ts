import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  meeting: vi.fn(), room: vi.fn(), occupants: vi.fn(), update: vi.fn(),
  logs: vi.fn(), transaction: vi.fn(), reservations: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  meeting: { findUnique: mocks.meeting, update: mocks.update },
  room: { findUnique: mocks.room },
  roomReservation: { findMany: mocks.reservations, update: vi.fn() },
  changeLog: { createMany: mocks.logs }, $transaction: mocks.transaction,
} }));
vi.mock("./occupancy", () => ({ loadOccupants: mocks.occupants }));
vi.mock("./google-calendar-sync", () => ({ pushMeetingsToCalendar: vi.fn() }));
vi.mock("./sheet-sync", () => ({ syncSheet: vi.fn() }));
vi.mock("@/integrations/google-calendar", () => ({ getCalendarClient: vi.fn() }));

import { assignMeeting } from "./assignments";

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
    mocks.transaction.mockResolvedValue([]);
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
    expect(mocks.transaction).not.toHaveBeenCalled();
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
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
