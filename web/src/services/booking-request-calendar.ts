import { createHash } from "node:crypto";
import { Temporal } from "temporal-polyfill";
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
  GOOGLE: "Published to the room’s Google Calendar.", MOCK: "Published to the simulated room calendar.",
  LOCAL: "Saved locally. Calendar publication is disabled or no approved target is configured.",
  BUSY: "The room’s Google Calendar is busy. Staff need to reconcile this local approval.",
  FAILED: "Calendar publication could not be verified. Staff can retry.",
  REMOVED: "Calendar removal confirmed.",
};

export async function syncRequestCalendar(id: string): Promise<{ ok: boolean; message: string }> {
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
    if (request.targetMode !== mode || (mode === "live" && !permittedCalendar(target))) {
      return finish(r.googleEventId ? "FAILED" : "LOCAL");
    }
    if (r.status !== "CANCELLED" && (!approvedRequestRooms().includes(r.room.name) || r.room.googleCalendarId !== target)) return finish("FAILED");
    const key = BOOKING_KEY_PREFIX + r.id;
    const eventId = createHash("sha256").update(key).digest("hex");
    try {
      const client = getCalendarClient();
      if (!client.canWrite || !client.getEvent) return finish("FAILED");
      const event = bookingToEvent({ ...r, key, roomName: r.room.name });
      const zone = "America/New_York";
      if (event.start?.timeZone !== zone || event.end?.timeZone !== zone) return finish("FAILED");
      const start = Temporal.PlainDateTime.from(event.start.dateTime!).toZonedDateTime(zone, { disambiguation: "reject" }).toInstant().toString();
      const end = Temporal.PlainDateTime.from(event.end.dateTime!).toZonedDateTime(zone, { disambiguation: "reject" }).toInstant().toString();
      let existing = await client.getEvent(target, eventId);
      if (existing?.status === "cancelled") existing = null;
      if (existing && managedKey(existing) !== key) return finish("FAILED");
      if (r.status === "CANCELLED") {
        if (existing) await client.deleteEvent(target, eventId);
        const remaining = await client.getEvent(target, eventId);
        if (remaining && remaining.status !== "cancelled") return finish("FAILED");
        await db.roomReservation.update({ where: { id: r.id }, data: { googleEventId: null, lastSyncedAt: new Date() } });
        return finish("REMOVED");
      }
      if (!existing) {
        if (mode === "live") {
          if (!client.isIntervalFree) return finish("FAILED");
          if (!await client.isIntervalFree(target, start, end)) return finish("BUSY");
        }
        await client.insertEvent(target, { ...event, id: eventId });
        existing = await client.getEvent(target, eventId);
      }
      if (!existing || existing.id !== eventId || existing.status === "cancelled" || managedKey(existing) !== key || eventDifferences(existing, event).length) return finish("FAILED");
      await db.roomReservation.update({ where: { id: r.id }, data: { googleEventId: eventId, lastSyncedAt: new Date() } });
      return finish(mode === "live" ? "GOOGLE" : "MOCK");
    } catch {
      return finish("FAILED");
    }
  }, { timeout: 30_000 });
}
