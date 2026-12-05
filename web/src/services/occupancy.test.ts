import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { calendarMismatches, standaloneReservations } from "./occupancy";

// Read projections contain only the fields consumed by these pure occupancy helpers.
const course = { id: "meeting", course: { code: "COMP 301", section: "001", term: "2026FA", classNumber: "01234" },
  room: { name: "SN011" }, roomId: "room", days: ["WED"], startMinute: 900, endMinute: 960,
  startDate: new Date("2026-08-18"), endDate: new Date("2026-12-08"), meetingDates: [], excludedDates: [] };
const booking = { id: "reservation", title: "COMP 301.001", status: "ACTIVE", source: "GOOGLE_CALENDAR",
  room: { name: "SN011" }, roomId: "room", days: ["WED"], startMinute: 840, endMinute: 900,
  startDate: new Date("2026-08-19"), endDate: new Date("2026-08-19"), meetingDates: [], excludedDates: [] };
const meetings = [course] as unknown as Parameters<typeof standaloneReservations>[1];

describe("calendar mismatch occupancy", () => {
  it("reports a dated explicit-section mismatch while retaining the calendar's occupied time", () => {
    const reservations = [booking] as unknown as Parameters<typeof standaloneReservations>[0];
    expect(calendarMismatches(reservations, meetings)).toEqual([{ reservation: booking, meeting: course }]);
    expect(standaloneReservations(reservations, meetings)).toEqual([booking]);
  });
  it("never erases occupancy using a bare course code or a conflicting Class Number", () => {
    const reservations = [{ ...booking, title: "COMP 301" }, { ...booking, id: "other-class", title: "COMP 301 001 54321 2269" }] as unknown as Parameters<typeof standaloneReservations>[0];
    expect(calendarMismatches(reservations, meetings)).toEqual([]);
    expect(standaloneReservations(reservations, meetings)).toEqual(reservations);
  });
});
