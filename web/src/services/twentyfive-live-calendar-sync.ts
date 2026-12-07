import { createHash } from "node:crypto";
import { getCalendarClient } from "@/integrations/google-calendar";
import { integrationMode, type IntegrationMode } from "@/integrations/types";
import { bookingToEvent, eventDifferences, eventToSlot, isAdopted, managedKey, TWENTYFIVE_LIVE_HOLD_KEY_PREFIX, type CalendarEvent } from "@/lib/calendar-events";
import { isISODate } from "@/lib/planner-validation";
import { prisma } from "@/lib/prisma";
import { formatTimeRange, toDateString, weekdayOf } from "@/lib/scheduling";
import { ServiceError } from "./errors";

const DAY_MS = 86_400_000;
const MAX_ROWS = 2_500;

export interface TwentyFiveLiveHoldSyncResult {
  mode: IntegrationMode;
  checked: number;
  created: string[];
  moved: string[];
  updated: string[];
  unchanged: number;
  skipped: string[];
  failures: string[];
}

function sameCalendarSlot(event: CalendarEvent, date: Date, startMinute: number, endMinute: number) {
  const slot = eventToSlot(event);
  return slot && slot.startMinute === startMinute && slot.endMinute === endMinute &&
    slot.startDate <= date && date <= slot.endDate && slot.days.includes(weekdayOf(date));
}

/** Preview or publish recorded 25Live non-course occurrences to their mapped room calendars. */
export async function syncTwentyFiveLiveReservationsToCalendar({ from, to, dryRun }: {
  from: string; to: string; dryRun: boolean;
}): Promise<TwentyFiveLiveHoldSyncResult> {
  if (!isISODate(from) || !isISODate(to) || from > to) throw new ServiceError("Choose a valid date range for 25Live room holds.", 400);
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (end.getTime() - start.getTime() >= 366 * DAY_MS) throw new ServiceError("Choose no more than 366 days of 25Live room holds.", 400);

  const mode = integrationMode("GOOGLE_CALENDAR_MODE");
  const result: TwentyFiveLiveHoldSyncResult = { mode, checked: 0, created: [], moved: [], updated: [], unchanged: 0, skipped: [], failures: [] };
  if (mode === "off") return { ...result, skipped: ["Google Calendar is off."] };
  const client = getCalendarClient();
  if (!dryRun && !client.canWrite) throw new ServiceError("Google Calendar writes are off. Review the preview and the integration permissions.", 403);

  const holds = await prisma.roomReservation.findMany({
    where: { source: "TWENTYFIVE_LIVE", status: "ACTIVE", startDate: { gte: start, lte: end } },
    select: { room: { select: { name: true, googleCalendarId: true } }, externalId: true, startDate: true, endDate: true, startMinute: true, endMinute: true },
    orderBy: [{ startDate: "asc" }, { startMinute: "asc" }, { id: "asc" }],
    take: MAX_ROWS + 1,
  });
  if (holds.length > MAX_ROWS) throw new ServiceError("Narrow the date range to review fewer than 2,501 room holds.", 400);
  result.checked = holds.length;
  const calendarIds = [...new Set(holds.flatMap(({ room }) => room.googleCalendarId ? [room.googleCalendarId] : []))];
  const roomEvents = new Map<string, CalendarEvent[]>();
  // Include both neighboring UTC days so the intended local dates are in range.
  const bounds = { timeMin: new Date(start.getTime() - DAY_MS).toISOString(), timeMax: new Date(end.getTime() + 2 * DAY_MS).toISOString(), expandRecurring: true };
  await Promise.all(calendarIds.map(async id => {
    try { roomEvents.set(id, (await client.listEvents(id, bounds)).filter((event) => event.status !== "cancelled")); }
    catch { /* A room without a trusted read can never be written. */ }
  }));

  for (const hold of holds) {
    const { externalId, room, startDate, endDate, startMinute, endMinute } = hold;
    const label = `${room.name} · ${toDateString(startDate)} · ${formatTimeRange(startMinute, endMinute)}`;
    const target = room.googleCalendarId;
    if (!target) { result.skipped.push(`${label}: no room calendar is mapped`); continue; }
    if (!externalId || startDate.getTime() !== endDate.getTime() || !Number.isInteger(startMinute) || !Number.isInteger(endMinute) || startMinute < 0 || endMinute >= 1440 || startMinute >= endMinute) {
      result.skipped.push(`${label}: review the source date and time before publishing`);
      continue;
    }
    const events = roomEvents.get(target);
    if (!events) { result.failures.push(`${label}: the mapped calendar could not be read`); continue; }

    // Include room in the identity because one source reservation can hold multiple rooms.
    const fingerprint = createHash("sha256").update(JSON.stringify([externalId, room.name])).digest("hex");
    const key = TWENTYFIVE_LIVE_HOLD_KEY_PREFIX + fingerprint;
    const id = `ss25live${fingerprint}`;
    const matches = events.filter((event) => event.id === id || managedKey(event) === key);
    const own = matches[0];
    if (matches.length > 1 || (own && (own.id !== id || managedKey(own) !== key || isAdopted(own) || own.recurringEventId || own.recurrence?.length || own.attendees?.length))) {
      result.failures.push(`${label}: the calendar reference is ambiguous; review before publishing`);
      continue;
    }
    if (events.some((event) => event !== own && sameCalendarSlot(event, startDate, startMinute, endMinute))) {
      result.skipped.push(`${label}: another event already records this interval; review the calendar`);
      continue;
    }

    const desired = { ...bookingToEvent({ key, title: "25Live room hold", description: null, roomName: room.name,
      days: [weekdayOf(startDate)], startDate, endDate, startMinute, endMinute }), id, transparency: "opaque" };
    const differs = own && (eventDifferences(own, desired).length > 0 || Boolean(own.description) || own.transparency === "transparent" ||
      (own.start?.timeZone && own.start.timeZone !== desired.start?.timeZone) || (own.end?.timeZone && own.end.timeZone !== desired.end?.timeZone));
    if (own && !differs) { result.unchanged++; continue; }

    try {
      if (!dryRun) {
        if (own) await client.updateEvent(target, id, desired);
        else await client.insertEvent(target, desired);
      }
      (own ? result.updated : result.created).push(label);
      // Track both proposed and completed actions so equal slots in one run cannot be duplicated.
      if (own) events.splice(events.indexOf(own), 1, desired);
      else events.push(desired);
    } catch {
      result.failures.push(`${label}: the calendar did not confirm the change; refresh and review the result`);
    }
  }
  return result;
}
