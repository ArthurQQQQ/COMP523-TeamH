import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
const sdk = vi.hoisted(() => ({
  metadata: vi.fn(), get: vi.fn(), freebusy: vi.fn(), insert: vi.fn(), remove: vi.fn(), factory: vi.fn(),
}));
vi.mock("googleapis", () => ({ google: {
  auth: { JWT: class {} },
  calendar: sdk.factory,
} }));
import { openBookingPilot, pilotEventId, pilotTarget, PILOT_ROOM, PILOT_TITLE } from "./request-pilot";
import { submitBookingRequest, decideBookingRequest, retryRequestCalendar } from "@/services/booking-requests";
import { cancelBookings } from "@/services/bookings";
import { prisma } from "@/lib/prisma";
import type { WorkspaceAccess } from "@/services/workspace-access";
import type { CalendarEvent } from "@/lib/calendar-events";

const id = "fictional-request", target = "fictionalonly@group.calendar.google.com";
const email = "fixture@example-fixture.iam.gserviceaccount.com";
const metadata = { id: target, summary: "ScheduleSync — COMP523 Sandbox", timeZone: "America/New_York" };
const request = { id, requestedBy: "student@localhost.invalid", title: PILOT_TITLE, room: { name: PILOT_ROOM } };
const databaseEnabled = process.env.RUN_BOOKING_PILOT_DB_TESTS === "1";
if (databaseEnabled) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.pathname !== "/booking_pilot_demo") throw new Error("Pilot tests need a local disposable booking_pilot_demo database.");
}

beforeEach(() => {
  vi.resetAllMocks();
  if (!databaseEnabled) vi.stubEnv("DATABASE_URL", "postgresql://localhost/booking_pilot_demo");
  for (const [key, value] of Object.entries({
    COMP523_DEMO_SERVER: "true", COMP523_DEMO_ACCOUNTS: "true", AUTH_SECRET: "fictional-local-test-signing-configuration", SHEETS_MODE: "off",
    TWENTYFIVE_LIVE_MODE: "mock", GOOGLE_CALENDAR_MODE: "mock", GOOGLE_CALENDAR_WRITE: "false", BOOKING_REQUEST_ROOM_NAMES: PILOT_ROOM,
    BOOKING_REQUEST_PILOT_ENABLED: "true", BOOKING_REQUEST_PILOT_REQUEST_ID: id, BOOKING_REQUEST_PILOT_CALENDAR_ID: target,
    BOOKING_REQUEST_PILOT_SERVICE_EMAIL: email, BOOKING_REQUEST_PILOT_SERVICE_ACCOUNT_JSON: JSON.stringify({ type: "service_account", client_email: email, private_key: "fake-test-value" }),
  })) vi.stubEnv(key, value);
  sdk.factory.mockReturnValue({ calendars: { get: sdk.metadata }, events: { get: sdk.get, insert: sdk.insert, delete: sdk.remove }, freebusy: { query: sdk.freebusy } });
  sdk.metadata.mockResolvedValue({ data: metadata });
});
afterEach(() => vi.unstubAllEnvs());

describe("single sandbox target and event", () => {
  it("requires the selected local student request, room, title and loopback review", () => {
    expect(pilotTarget(request, true)).toBe(target);
    expect(pilotTarget({ ...request, id: "another-request" }, true)).toBeNull();
    for (const row of [{ ...request, room: { name: "FB008" } }, { ...request, title: "Real event" }, { ...request, requestedBy: "other@example.invalid" }]) {
      expect(() => pilotTarget(row, true)).toThrow();
    }
    expect(() => pilotTarget(request, false)).toThrow();
    vi.stubEnv("BOOKING_REQUEST_PILOT_CALENDAR_ID", "primary");
    expect(() => pilotTarget(request, true)).toThrow();
    expect(sdk.factory).not.toHaveBeenCalled();
  });

  it.each([["NODE_ENV", "production"], ["GOOGLE_CALENDAR_MODE", "live"], ["GOOGLE_CALENDAR_WRITE", "true"],
    ["SHEETS_MODE", "live"], ["COMP523_DEMO_SERVER", "false"], ["BOOKING_REQUEST_PILOT_ENABLED", "false"],
    ["BOOKING_REQUEST_PILOT_SERVICE_EMAIL", "another@example-fixture.iam.gserviceaccount.com"]])(
    "keeps provider access closed when %s is %s", async (key, value) => {
      vi.stubEnv(key, value);
      await expect(openBookingPilot(id, target, pilotEventId(id))).rejects.toThrow();
      expect(sdk.factory).not.toHaveBeenCalled();
    },
  );

  it.each([{ ...metadata, id: "another@group.calendar.google.com" }, { ...metadata, summary: "Another calendar" }, { ...metadata, timeZone: "UTC" }])(
    "rejects a mismatched exact-target readback before inspecting any event", async info => {
      sdk.metadata.mockResolvedValue({ data: info });
      await expect(openBookingPilot(id, target, pilotEventId(id))).rejects.toThrow("not verified");
      expect(sdk.metadata).toHaveBeenCalledExactlyOnceWith({ calendarId: target, fields: "id,summary,timeZone" });
      expect(sdk.get).not.toHaveBeenCalled(); expect(sdk.freebusy).not.toHaveBeenCalled(); expect(sdk.insert).not.toHaveBeenCalled();
    },
  );

  it("exposes only get/free-busy/insert on the bound target and stable event ID", async () => {
    const eid = pilotEventId(id);
    await expect(openBookingPilot(id, target, "1".repeat(64))).rejects.toThrow();
    const client = await openBookingPilot(id, target, eid);
    expect(client).not.toHaveProperty("deleteEvent"); expect(client).not.toHaveProperty("moveEvent");
    await expect(client.getEvent("different", eid)).rejects.toThrow();
    await expect(client.getEvent(target, "different")).rejects.toThrow();
    await expect(client.insertEvent(target, { id: eid, summary: PILOT_TITLE, location: PILOT_ROOM, attendees: [{ email: "uninvited@example.invalid" }] })).rejects.toThrow();
    expect(sdk.get).not.toHaveBeenCalled(); expect(sdk.insert).not.toHaveBeenCalled();
  });
});

describe.skipIf(!databaseEnabled)("local staff approval with a fictional Google SDK", () => {
  it("publishes and verifies one event that inherits the private calendar ACL", async () => {
    const student: WorkspaceAccess = { email: "student@localhost.invalid", role: "VIEWER", source: "development", unitId: null, unit: null, instructorId: null };
    const admin: WorkspaceAccess = { ...student, email: "demo@localhost.invalid", role: "ADMIN" };
    // Dedicated test DB; each run owns its room, request and reservation.
    const room = await prisma.room.create({ data: { name: PILOT_ROOM, capacity: 12, googleCalendarId: "room@mock.calendar" } });
    const form = { submissionKey: randomUUID(), roomId: room.id, title: PILOT_TITLE, date: "2050-01-10", startMinute: 810, endMinute: 840 };
    let record: CalendarEvent | null = null;
    sdk.get.mockImplementation(async () => {
      if (!record) throw { response: { status: 404 } };
      return { data: record };
    });
    sdk.freebusy.mockResolvedValue({ data: { calendars: { [target]: { busy: [] } } } });
    sdk.insert.mockImplementation(async ({ requestBody }: { requestBody: CalendarEvent }) => {
      record = { ...requestBody, visibility: undefined,
        start: { dateTime: "2050-01-10T13:30:00-05:00" }, end: { dateTime: "2050-01-10T14:00:00-05:00" } };
      throw new Error("Fictional lost insertion receipt");
    });
    try {
      const selected = await submitBookingRequest(student, form);
      vi.stubEnv("BOOKING_REQUEST_PILOT_REQUEST_ID", selected);
      await expect(decideBookingRequest(student, selected, "APPROVED", true, true)).rejects.toMatchObject({ status: 403 });
      await expect(decideBookingRequest(admin, selected, "APPROVED", true, false)).rejects.toMatchObject({ status: 403 });
      expect(await prisma.bookingRequest.findUnique({ where: { id: selected } })).toMatchObject({ status: "PENDING", reservationId: null });
      expect(sdk.metadata).not.toHaveBeenCalled();
      await decideBookingRequest(admin, selected, "APPROVED", true, true);
      expect(sdk.freebusy).toHaveBeenCalledExactlyOnceWith({ requestBody: { timeMin: "2050-01-10T18:30:00Z", timeMax: "2050-01-10T19:00:00Z", items: [{ id: target }] } });
      expect(sdk.insert).toHaveBeenCalledExactlyOnceWith({ calendarId: target, sendUpdates: "none", requestBody: expect.objectContaining({ id: pilotEventId(selected), visibility: "default", summary: PILOT_TITLE, location: PILOT_ROOM }) });
      expect(await prisma.bookingRequest.findUnique({ where: { id: selected } })).toMatchObject({ targetMode: "pilot", calendarResult: "FAILED" });
      await retryRequestCalendar(admin, selected, true);
      const saved = await prisma.bookingRequest.findUniqueOrThrow({ where: { id: selected } });
      expect(saved.calendarResult).toBe("PILOT");
      const reservation = await prisma.roomReservation.findUniqueOrThrow({ where: { id: saved.reservationId! } });
      expect(reservation.googleEventId).toBe(pilotEventId(selected));
      const other = await submitBookingRequest(student, { ...form, submissionKey: randomUUID(), startMinute: 900, endMinute: 930 });
      // Local approval of another request still never reaches Google.
      await decideBookingRequest(admin, other, "APPROVED", false, true);
      await cancelBookings([reservation.id], { actor: admin.email, syncSheet: false });
      await retryRequestCalendar(admin, selected, true);
      expect((await prisma.bookingRequest.findUniqueOrThrow({ where: { id: selected } })).calendarResult).toBe("PILOT_CANCELLED");
      expect(sdk.insert).toHaveBeenCalledTimes(1); expect(sdk.remove).not.toHaveBeenCalled();
    } finally {
      await prisma.bookingRequest.deleteMany({ where: { roomId: room.id } });
      await prisma.room.delete({ where: { id: room.id } });
    }
  });
});
