import { createHash } from "node:crypto";
import { Temporal } from "temporal-polyfill";
import { openBookingPilot, pilotEventId, pilotTarget } from "@/integrations/google-calendar/request-pilot";
import { getCalendarClient } from "@/integrations/google-calendar";
import { BOOKING_KEY_PREFIX, bookingToEvent, eventDifferences, managedKey } from "@/lib/calendar-events";
import { demoAccountsEnabled } from "@/lib/demo-accounts";
import { prisma } from "@/lib/prisma";

export const approvedRequestRooms = () => {
  const configured = process.env.BOOKING_REQUEST_ROOM_NAMES ?? (
    demoAccountsEnabled() ? "FB007,FB008,FB009" : "");
  return configured.split(",").map(name => name.trim()).filter(Boolean);
};

export function requestCalendarMode() {
  if (process.env.GOOGLE_CALENDAR_MODE === "live" && process.env.GOOGLE_CALENDAR_WRITE === "true") return "live";
  return demoAccountsEnabled() ? "mock" : null;
}

function permittedCalendar(target: string) {
  return target.toLowerCase() !== "primary" && (process.env.BOOKING_REQUEST_GOOGLE_CALENDAR_IDS ?? "").split(",").some(id => id.trim() === target);
}

const receipt = {
  PILOT: "Published to the Google test calendar.", PILOT_CANCELLED: "The Google test calendar was unchanged by local cancellation.",
  GOOGLE: "Published to the room’s Google Calendar.", MOCK: "Published to the simulated room calendar.",
  LOCAL: "Saved locally. Calendar publication is disabled or no approved target is configured.",
  BUSY: "The room’s Google Calendar is busy. Staff need to reconcile this local approval.",
  FAILED: "Calendar publication could not be verified. Staff can retry.",
  REMOVED: "Calendar removal confirmed.",
};

export async function syncRequestCalendar(id: string, loopbackPilot = false): Promise<{ ok: boolean; message: string }> {
  // Separate from the occupancy transaction: serialize publication/reconciliation of just this request.
  // A stable provider ID and exact readback also recover a remote success followed by process loss.
  return prisma.$transaction(async db => {
    await db.$queryRaw`SELECT "id" FROM "BookingRequest" WHERE "id" = ${id} FOR UPDATE`;
    const request = await db.bookingRequest.findUniqueOrThrow({ where: { id }, include: { reservation: { include: { room: true } } } });
    const r = request.reservation;
    if (!r || request.status !== "APPROVED") return { ok: false, message: "A staff-approved booking is required." };
    const finish = async (state: keyof typeof receipt) => {
      await db.bookingRequest.update({ where: { id }, data: { calendarResult: state } });
      return { ok: !["FAILED", "BUSY"].includes(state), message: receipt[state] };
    };
    const target = request.targetCalendarId;
    const mode = requestCalendarMode();
    if (!request.publishCalendar || !target || !request.targetMode) return finish("LOCAL");
    const pilot = request.targetMode === "pilot";
    if (pilot) {
      if (r.status === "CANCELLED") return finish("PILOT_CANCELLED");
      try {
        if (request.decidedBy !== "demo@localhost.invalid" || pilotTarget({ ...request, room: r.room }, loopbackPilot) !== target ||
          r.title !== request.title || r.roomId !== request.roomId || r.startDate.getTime() !== request.date.getTime() ||
          r.endDate.getTime() !== request.date.getTime() || r.startMinute !== request.startMinute || r.endMinute !== request.endMinute) return finish("FAILED");
      } catch { return finish("FAILED"); }
    } else if (request.targetMode !== mode || (mode === "live" && !permittedCalendar(target))) {
      return finish(r.googleEventId ? "FAILED" : "LOCAL");
    }
    if (r.status !== "CANCELLED" && (!approvedRequestRooms().includes(r.room.name) || (!pilot && r.room.googleCalendarId !== target))) return finish("FAILED");
    const key = BOOKING_KEY_PREFIX + r.id;
    const eventId = pilot ? pilotEventId(request.id) : createHash("sha256").update(key).digest("hex");
    let phase = "calendar setup";
    try {
      const client = pilot ? await openBookingPilot(request.id, target, eventId) : getCalendarClient();
      if (!client.canWrite || !client.getEvent) return finish("FAILED");
      const event = bookingToEvent({ ...r, key, roomName: r.room.name });
      const zone = "America/New_York";
      if (event.start?.timeZone !== zone || event.end?.timeZone !== zone) return finish("FAILED");
      const start = Temporal.PlainDateTime.from(event.start.dateTime!).toZonedDateTime(zone, { disambiguation: "reject" }).toInstant().toString();
      const end = Temporal.PlainDateTime.from(event.end.dateTime!).toZonedDateTime(zone, { disambiguation: "reject" }).toInstant().toString();
      phase = "event lookup";
      let existing = await client.getEvent(target, eventId);
      if (existing?.status === "cancelled") {
        if (pilot) return finish("FAILED");
        existing = null;
      }
      if (existing && managedKey(existing) !== key) return finish("FAILED");
      if (r.status === "CANCELLED") {
        if (!("deleteEvent" in client)) return finish("FAILED");
        if (existing) await client.deleteEvent(target, eventId);
        const remaining = await client.getEvent(target, eventId);
        if (remaining && remaining.status !== "cancelled") return finish("FAILED");
        await db.roomReservation.update({ where: { id: r.id }, data: { googleEventId: null, lastSyncedAt: new Date() } });
        return finish("REMOVED");
      }
      if (!existing) {
        if (pilot || mode === "live") {
          if (!client.isIntervalFree) return finish("FAILED");
          phase = "availability lookup";
          if (!await client.isIntervalFree(target, start, end)) return finish("BUSY");
        }
        phase = "event insertion";
        await client.insertEvent(target, { ...event, id: eventId });
        phase = "event readback";
        existing = await client.getEvent(target, eventId);
      }
      if (!existing || existing.id !== eventId || existing.status === "cancelled" || managedKey(existing) !== key || eventDifferences(existing, event).length) return finish("FAILED");
      if (pilot && ((existing.visibility && existing.visibility !== "default") || existing.attendees?.length ||
        Temporal.Instant.compare(Temporal.Instant.from(existing.start!.dateTime!), start) !== 0 ||
        Temporal.Instant.compare(Temporal.Instant.from(existing.end!.dateTime!), end) !== 0)) return finish("FAILED");
      await db.roomReservation.update({ where: { id: r.id }, data: { googleEventId: eventId, lastSyncedAt: new Date() } });
      return finish(pilot ? "PILOT" : mode === "live" ? "GOOGLE" : "MOCK");
    } catch (error) {
      if (pilot) {
        const status = (error as { response?: { status?: number } } | null)?.response?.status;
        console.warn(`Google booking pilot failed during ${phase}${Number.isInteger(status) ? ` (HTTP ${status})` : ""}.`);
      }
      return finish("FAILED");
    }
  }, { timeout: 30_000 });
}
