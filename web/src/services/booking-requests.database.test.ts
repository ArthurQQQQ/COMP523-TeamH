import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as calendarIntegration from "@/integrations/google-calendar";
import { mockCalendarClient } from "@/integrations/google-calendar/mock";
import { prisma } from "@/lib/prisma";
import { decideBookingRequest, listBookingRequests, retryRequestCalendar, submitBookingRequest } from "./booking-requests";
import { updateBooking } from "./bookings";
import type { WorkspaceAccess } from "./workspace-access";

const enabled = process.env.RUN_BOOKING_REQUEST_DB_TESTS === "1";
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.pathname !== "/booking_requests_demo") {
    throw new Error("Booking request tests need an isolated local booking_requests_demo database.");
  }
}

describe.skipIf(!enabled)("staff approval on disposable PostgreSQL and a private mock calendar", () => {
  const marker = randomUUID();
  const student: WorkspaceAccess = { email: marker + "@example.invalid", role: "VIEWER", source: "grant", instructorId: null, unitId: null, unit: null };
  const staff: WorkspaceAccess = { ...student, role: "SCHEDULER", email: "staff-" + student.email };
  const calendarId = "room-" + marker + "@mock.calendar";
  let roomId: string, mockDir: string;
  const form = (startMinute: number) => ({ submissionKey: randomUUID(), title: "Fictional " + startMinute, roomId, date: "2050-01-10", startMinute, endMinute: startMinute + 30 });
  beforeAll(async () => {
    mockDir = await mkdtemp(join(tmpdir(), "booking-requests-test-"));
    vi.stubEnv("MOCK_DATA_DIR", mockDir);
    vi.stubEnv("GOOGLE_CALENDAR_MODE", "mock");
    vi.stubEnv("GOOGLE_CALENDAR_WRITE", "false");
    vi.stubEnv("COMP523_DEMO_ACCOUNTS", "true");
    vi.stubEnv("COMP523_DEMO_SERVER", "true");
    vi.stubEnv("TWENTYFIVE_LIVE_MODE", "mock");
    vi.stubEnv("SHEETS_MODE", "off");
    vi.stubEnv("AUTH_SECRET", "isolated-booking-request-test-secret");
    vi.stubEnv("BOOKING_REQUEST_ROOM_NAMES", "Test " + marker);
    roomId = (await prisma.room.create({ data: { name: "Test " + marker, googleCalendarId: calendarId, capacity: 10 } })).id;
  });
  afterAll(async () => {
    await prisma.bookingRequest.deleteMany({ where: { requestedBy: student.email } });
    if (roomId) await prisma.room.delete({ where: { id: roomId } });
    await rm(mockDir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  it("limits requester visibility, rejects unauthorized changes and forged calendar targets", async () => {
    const input = form(400);
    await expect(submitBookingRequest(null, input)).rejects.toMatchObject({ status: 403 });
    await expect(submitBookingRequest(student, { ...input, calendarId: "another-calendar" })).rejects.toMatchObject({ status: 400 });
    const [id, duplicate] = await Promise.all([submitBookingRequest(student, input), submitBookingRequest(student, input)]);
    expect(duplicate).toBe(id);
    await expect(submitBookingRequest(student, { ...input, title: "Changed" })).rejects.toMatchObject({ status: 409 });
    expect((await listBookingRequests({ ...student, email: "other-" + student.email })).some(r => r.id === id)).toBe(false);
    for (const unauthorized of [null, student, { ...student, role: "FACULTY" as const }]) {
      await expect(decideBookingRequest(unauthorized, id, "APPROVED")).rejects.toMatchObject({ status: 403 });
    }
    await decideBookingRequest(staff, id, "DECLINED");
    await expect(decideBookingRequest(staff, id, "APPROVED")).rejects.toMatchObject({ status: 409 });
    expect(await prisma.roomReservation.count({ where: { roomId } })).toBe(0);
    expect(await mockCalendarClient.listEvents(calendarId)).toHaveLength(0);
  });

  it("serializes simultaneous approvals, rechecks concurrent bookings and publishes once to the assigned calendar", async () => {
    const input = form(600), next = { ...input, submissionKey: randomUUID() };
    const first = await submitBookingRequest(student, input), second = await submitBookingRequest(student, next);
    await Promise.all([decideBookingRequest(staff, first, "APPROVED", true), decideBookingRequest(staff, first, "APPROVED", true)]);
    await expect(decideBookingRequest(staff, second, "APPROVED")).rejects.toMatchObject({ status: 409 });
    expect(await prisma.bookingRequest.findUnique({ where: { id: second } })).toMatchObject({ status: "PENDING", reservationId: null });
    expect(await prisma.bookingRequest.findUnique({ where: { id: first } })).toMatchObject({ decidedBy: staff.email, calendarResult: "MOCK" });
    const events = await mockCalendarClient.listEvents(calendarId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ summary: input.title, start: { dateTime: "2050-01-10T10:00:00" } });
    expect(await prisma.roomReservation.count({ where: { roomId, googleEventId: events[0].id } })).toBe(1);
  });

  it("enforces room eligibility at submission and again at approval", async () => {
    const input = form(700);
    const id = await submitBookingRequest(student, input);
    const prior = process.env.BOOKING_REQUEST_ROOM_NAMES;
    vi.stubEnv("BOOKING_REQUEST_ROOM_NAMES", "");
    try {
      await expect(submitBookingRequest(student, form(710))).rejects.toMatchObject({ status: 400 });
      await expect(decideBookingRequest(staff, id, "APPROVED", true)).rejects.toMatchObject({ status: 403 });
      expect(await prisma.bookingRequest.findUnique({ where: { id } })).toMatchObject({ status: "PENDING", reservationId: null });
    } finally { vi.stubEnv("BOOKING_REQUEST_ROOM_NAMES", prior); }
  });

  it("keeps staff local-only approval local, even when retrying", async () => {
    const id = await submitBookingRequest(student, form(740));
    const client = vi.spyOn(calendarIntegration, "getCalendarClient");
    try {
      await decideBookingRequest(staff, id, "APPROVED");
      await retryRequestCalendar(staff, id);
      expect(await prisma.bookingRequest.findUnique({ where: { id } })).toMatchObject({ status: "APPROVED", publishCalendar: false, calendarResult: "LOCAL" });
      expect(client).not.toHaveBeenCalled();
    } finally { client.mockRestore(); }
  });

  it("does not publish to mock storage outside an enabled disposable demo", async () => {
    const id = await submitBookingRequest(student, form(770));
    const client = vi.spyOn(calendarIntegration, "getCalendarClient");
    vi.stubEnv("COMP523_DEMO_SERVER", "false");
    try {
      await decideBookingRequest(staff, id, "APPROVED", true);
      expect(await prisma.bookingRequest.findUnique({ where: { id } })).toMatchObject({ status: "APPROVED", publishCalendar: false, calendarResult: "LOCAL" });
      expect(client).not.toHaveBeenCalled();
    } finally {
      client.mockRestore();
      vi.stubEnv("COMP523_DEMO_SERVER", "true");
    }
  });

  it("uses a fixed target, checks Google free/busy, and recovers lost write receipts from the same provider event", async () => {
    const id = await submitBookingRequest(student, form(810));
    const before = process.env.GOOGLE_CALENDAR_MODE;
    vi.stubEnv("GOOGLE_CALENDAR_MODE", "live");
    vi.stubEnv("GOOGLE_CALENDAR_WRITE", "true");
    vi.stubEnv("BOOKING_REQUEST_GOOGLE_CALENDAR_IDS", "another@fixture.invalid");
    // All provider operations here stay in the private mock file, even when simulating live mode.
    const free = vi.fn(async () => false), get = vi.fn(mockCalendarClient.getEvent!), insert = vi.fn(mockCalendarClient.insertEvent);
    const client = vi.spyOn(calendarIntegration, "getCalendarClient").mockReturnValue({ ...mockCalendarClient, mode: "live", getEvent: get, insertEvent: insert, isIntervalFree: free });
    try {
      await decideBookingRequest(staff, id, "APPROVED", true);
      expect(client).not.toHaveBeenCalled();
      expect(await prisma.bookingRequest.findUnique({ where: { id } })).toMatchObject({ calendarResult: "LOCAL", targetCalendarId: calendarId });
      vi.stubEnv("BOOKING_REQUEST_GOOGLE_CALENDAR_IDS", calendarId);
      await retryRequestCalendar(staff, id);
      expect(free).toHaveBeenCalledWith(calendarId, "2050-01-10T18:30:00Z", "2050-01-10T19:00:00Z");
      expect(insert).not.toHaveBeenCalled();
      expect(await prisma.bookingRequest.findUnique({ where: { id } })).toMatchObject({ calendarResult: "BUSY" });
      free.mockResolvedValue(true);
      insert.mockImplementationOnce(async (target, event) => {
        await mockCalendarClient.insertEvent(target, event);
        throw new Error("Lost response after server accepted the simulated event");
      });
      await retryRequestCalendar(staff, id);
      expect(await prisma.bookingRequest.findUnique({ where: { id } })).toMatchObject({ calendarResult: "FAILED" });
      await expect(retryRequestCalendar(student, id)).rejects.toMatchObject({ status: 403 });
      await retryRequestCalendar(staff, id);
      const confirmed = await prisma.bookingRequest.findUniqueOrThrow({ where: { id } });
      expect(confirmed).toMatchObject({ calendarResult: "GOOGLE", reservationId: expect.any(String) });
      expect(insert).toHaveBeenCalledTimes(1);
      expect((await mockCalendarClient.listEvents(calendarId)).filter(event => event.summary === "Fictional 810")).toHaveLength(1);
      await expect(updateBooking(confirmed.reservationId!, { roomId: "unauthorized-room", title: "Moved", startDate: "2050-01-10", startMinute: 810, endMinute: 840 }, { actor: staff.email })).rejects.toMatchObject({ status: 409 });
    } finally {
      client.mockRestore(); vi.stubEnv("GOOGLE_CALENDAR_MODE", before); vi.stubEnv("GOOGLE_CALENDAR_WRITE", "false");
      vi.stubEnv("BOOKING_REQUEST_GOOGLE_CALENDAR_IDS", undefined);
    }
  });
});
