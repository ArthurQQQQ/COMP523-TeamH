// FR-7 / FR-8: keep our data in step with the department's Google Calendars (one calendar per room).
//   pull: room calendars -> Room rows, and every event in them -> RoomReservation rows
//   push: write each course meeting as a weekly event on its room's calendar
//   diff: report where the calendars disagree with the schedule
import type { Prisma, Room } from "@prisma/client";
import { getCalendarClient, type CalendarClient } from "@/integrations/google-calendar";
import {
  BOOKING_KEY_PREFIX,
  TWENTYFIVE_LIVE_HOLD_KEY_PREFIX,
  eventDifferences,
  eventToSlot,
  htmlToText,
  isAdopted,
  managedKey,
  MANAGED_BY,
  meetingToEvent,
  roomResponse,
  type CalendarEvent,
  type EventMeeting,
} from "@/lib/calendar-events";
import { isExplicitCourseTitle, parseCourseTitle } from "@/lib/course-match";
import { isHistorySpecialCourse } from "@/lib/course-history-identity";
import { prisma } from "@/lib/prisma";
import { meetingDatesFor, type MeetingDatePattern, type Weekday } from "@/lib/scheduling";
import { configuredRooms, parseRoomCalendarName } from "@/lib/rooms";
import { ServiceError } from "./errors";
import { courseLabel } from "./labels";
import { recordSync } from "./sync-runs";

type MeetingWithCourse = Prisma.MeetingGetPayload<{ include: { course: true; room: true } }>;
type LocatedEvent = { calendarId: string; event: CalendarEvent };

/** Default pull window: Monday of this week through 16 weeks later. */
export function defaultWindow(): { from: Date; to: Date } {
  const from = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  from.setUTCDate(from.getUTCDate() - ((from.getUTCDay() + 6) % 7));
  const to = new Date(from);
  to.setUTCDate(to.getUTCDate() + 16 * 7);
  return { from, to };
}

// ---------------------------------------------------------------------------------------------
// Rooms

export interface RoomSyncResult {
  rooms: { name: string; capacity: number; calendarCapacity: number; calendar: string }[];
  /** Rooms whose calendar says a different seat count than config/rooms.json. */
  capacityMismatches: { name: string; config: number; calendar: number }[];
  /** Rooms in config/rooms.json with no calendar visible to this account. */
  withoutCalendar: string[];
  /** Calendars that don't look like rooms (personal, holidays, ...). */
  otherCalendars: string[];
}

/** Creates/updates a Room for every calendar named like "FB009 seats 80". */
export async function syncRoomsFromCalendars(client: CalendarClient = getCalendarClient()): Promise<RoomSyncResult> {
  const config = configuredRooms();
  const result: RoomSyncResult = { rooms: [], capacityMismatches: [], withoutCalendar: [], otherCalendars: [] };
  const seen = new Set<string>();

  for (const cal of await client.listCalendars()) {
    const parsed = parseRoomCalendarName(cal.summary);
    if (!parsed) {
      result.otherCalendars.push(cal.summary);
      continue;
    }
    const configured = config.get(parsed.name);
    const capacity = configured?.capacity ?? parsed.capacity;
    if (configured && configured.capacity !== parsed.capacity) {
      result.capacityMismatches.push({ name: parsed.name, config: configured.capacity, calendar: parsed.capacity });
    }
    const room = await prisma.$transaction(async (db) => {
      const existing = await db.room.findUnique({ where: { name: parsed.name }, select: { metadataOverrides: true } });
      const data = { category: configured?.category ?? null, googleCalendarId: cal.id };
      return db.room.upsert({
        where: { name: parsed.name },
        create: { name: parsed.name, capacity, ...data },
        update: { ...data, ...(existing?.metadataOverrides.includes("capacity") ? {} : { capacity }) },
      });
    }, { isolationLevel: "Serializable" });
    result.rooms.push({ name: parsed.name, capacity: room.capacity, calendarCapacity: parsed.capacity, calendar: cal.summary });
    seen.add(parsed.name);
  }

  result.withoutCalendar = [...config.keys()].filter((name) => !seen.has(name));
  return result;
}

// ---------------------------------------------------------------------------------------------
// Pull

export interface PullResult {
  mode: string;
  rooms: RoomSyncResult;
  window: { from: Date; to: Date };
  reservations: number;
  /** Bookings the room turned down (shown struck through in Google Calendar); not imported. */
  declined: number;
  perRoom: { room: string; count: number }[];
  /** Managed events (our own course events) are not counted here. */
  skipped: { title: string; reason: string }[];
}

export function pullReservationsFromCalendar(window = defaultWindow()): Promise<PullResult> {
  const client = getCalendarClient();

  return recordSync(
    "GOOGLE_CALENDAR",
    async () => {
      const rooms = await syncRoomsFromCalendars(client);
      const roomRows = await prisma.room.findMany({ where: { googleCalendarId: { not: null } }, orderBy: { name: "asc" } });
      const result: PullResult = { mode: client.mode, rooms, window, reservations: 0, declined: 0, perRoom: [], skipped: [] };
      const rows: Prisma.RoomReservationCreateManyInput[] = [];
      const now = new Date();

      for (const room of roomRows) {
        const events = await client.listEvents(room.googleCalendarId!, {
          expandRecurring: true,
          timeMin: window.from.toISOString(),
          timeMax: window.to.toISOString(),
        });
        let count = 0;
        for (const event of events) {
          if (managedKey(event) || !event.id || event.status === "cancelled") continue;
          if (roomResponse(event, room.googleCalendarId!) === "declined") {
            result.declined++;
            continue;
          }
          const title = event.summary ?? "(untitled)";
          const slot = eventToSlot(event);
          if (!slot) {
            result.skipped.push({ title, reason: `${room.name}: all-day or multi-day event` });
            continue;
          }
          rows.push({
            roomId: room.id,
            title,
            description: htmlToText(event.description)?.slice(0, 4000) ?? null,
            // When the room calendar itself is the organizer, the person is whoever created the event.
            organizer:
              (event.organizer?.self || event.organizer?.email === room.googleCalendarId
                ? (event.creator?.displayName ?? event.creator?.email)
                : (event.organizer?.displayName ?? event.organizer?.email)) ?? null,
            htmlLink: event.htmlLink ?? null,
            ...slot,
            source: "GOOGLE_CALENDAR",
            externalId: event.id,
            lastSyncedAt: now,
          });
          count++;
        }
        result.perRoom.push({ room: room.name, count });
      }

      // Mirror the calendars: add new events, update changed ones, drop ones that are gone. Rows are
      // updated in place so a booking cancelled in this app stays cancelled, and keeps its history.
      const existing = await prisma.roomReservation.findMany({ where: { source: "GOOGLE_CALENDAR" } });
      const key = (r: { roomId: string; externalId: string }) => `${r.roomId}|${r.externalId}`;
      const byKey = new Map(existing.map((r) => [key(r), r]));
      const seen = new Set(rows.map(key));
      const fields = ["title", "description", "organizer", "htmlLink", "startMinute", "endMinute"] as const;
      const changed = rows.filter((row) => {
        const old = byKey.get(key(row));
        if (!old) return false;
        return (
          fields.some((f) => (old[f] ?? null) !== (row[f] ?? null)) ||
          old.days.join() !== (row.days as string[]).join() ||
          old.startDate.getTime() !== (row.startDate as Date).getTime() ||
          old.endDate.getTime() !== (row.endDate as Date).getTime()
        );
      });
      await prisma.$transaction([
        prisma.roomReservation.deleteMany({ where: { id: { in: existing.filter((r) => !seen.has(key(r))).map((r) => r.id) } } }),
        prisma.roomReservation.createMany({ data: rows.filter((row) => !byKey.has(key(row))), skipDuplicates: true }),
        ...changed.map((row) => prisma.roomReservation.update({ where: { id: byKey.get(key(row))!.id }, data: row })),
        prisma.roomReservation.updateMany({ where: { source: "GOOGLE_CALENDAR" }, data: { lastSyncedAt: now } }),
      ]);
      result.reservations = rows.length;
      return result;
    },
    (r) => ({
      ok: true,
      message: `pull: ${r.rooms.rooms.length} rooms, ${r.reservations} reservations, ${r.declined} declined, ${r.skipped.length} skipped`,
    }),
  );
}

// ---------------------------------------------------------------------------------------------
// Push

function scheduleKey(m: { id: string; externalId: string | null }): string {
  return m.externalId ?? m.id;
}

function toEventMeeting(m: MeetingWithCourse): EventMeeting {
  return {
    key: scheduleKey(m),
    days: m.days,
    startMinute: m.startMinute,
    endMinute: m.endMinute,
    startDate: m.startDate,
    endDate: m.endDate,
    courseCode: m.course.code,
    section: m.course.section,
    title: m.course.title,
    roomName: m.room?.name ?? null,
    instructorName: m.course.instructorName,
  };
}

/** Our own events on every room calendar. */
async function listManagedEvents(client: CalendarClient, rooms: Room[]): Promise<LocatedEvent[]> {
  const lists = await Promise.all(
    rooms
      .filter((r) => r.googleCalendarId)
      .map(async (r) => (await client.listEvents(r.googleCalendarId!, { managedOnly: true })).map((event) => ({ calendarId: r.googleCalendarId!, event }))),
  );
  return lists.flat();
}

function findEventFor(m: MeetingWithCourse, events: LocatedEvent[]): LocatedEvent | undefined {
  const matches = events.filter((event) => managedKey(event.event) === scheduleKey(m));
  if (matches.length > 1) throw new ServiceError("Several managed calendar events identify this meeting. Review the source mappings before writing.", 409);
  if (!matches.length && m.googleEventId && events.some(event => event.event.id === m.googleEventId)) {
    throw new ServiceError("The stored calendar link belongs to another meeting. Review the source mapping before writing.", 409);
  }
  // An event ID is not globally unique and never overrides another meeting's managed key.
  return matches[0];
}

export interface PushResult {
  mode: string;
  created: string[];
  updated: string[];
  /** Moved to a different room's calendar. */
  moved: string[];
  removed: string[];
  unchanged: number;
  skipped: string[];
  failures: string[];
  /** Department events that were updated in place instead of adding a second event. */
  adopted: string[];
}

/** Where a meeting was before an edit, to find the department's own event for it. */
export interface PreviousSlot {
  roomId: string | null;
  days: Weekday[];
  startMinute: number;
  endMinute: number;
  startDate: Date;
  endDate: Date;
  meetingDates?: string[];
  excludedDates?: string[];
}

function sameDates(a: MeetingDatePattern, b: MeetingDatePattern): boolean {
  const dates = meetingDatesFor(a), other = meetingDatesFor(b);
  return dates.length > 0 && dates.length === other.length && dates.every((date, index) => date === other[index]);
}

/** Source exceptions or unsupported recurrence must not be erased by taking over an event. */
function supportedAdoptionRecurrence(event: CalendarEvent): boolean {
  const lines = event.recurrence ?? [];
  if (lines.length === 0) return true;
  if (lines.length !== 1 || !lines[0].startsWith("RRULE:")) return false;
  const parts = lines[0].slice(6).split(";").map(part => part.split("="));
  const keys = parts.map(([key]) => key);
  return new Set(keys).size === keys.length && parts.every(([key, value]) => Boolean(value) && ["FREQ", "BYDAY", "UNTIL", "INTERVAL"].includes(key));
}

/**
 * Adopt only one explicitly identified course event at an exact known current or previous slot.
 * An uncertain related event blocks writes, rather than causing a guessed move or a second booking.
 */
async function findDepartmentCopy(client: CalendarClient, m: MeetingWithCourse, rooms: Room[], previous?: PreviousSlot): Promise<LocatedEvent | undefined> {
  const roomOf = (roomId: string | null | undefined) => rooms.find(room => room.id === roomId);
  const patterns = [m, ...(previous ? [previous] : [])].map(slot => ({ ...slot, room: roomOf(slot.roomId) }));
  const calendars = [...new Set(patterns.map(slot => slot.room?.googleCalendarId).filter((id): id is string => Boolean(id)))];
  const from = new Date(Math.min(...patterns.map(slot => slot.startDate.getTime())));
  const through = new Date(Math.max(...patterns.map(slot => slot.endDate.getTime())));
  const found: LocatedEvent[] = [];
  let uncertain = false;
  const timeZone = process.env.CALENDAR_TIMEZONE || "America/New_York";
  for (const calendarId of calendars) {
    const events = await client.listEvents(calendarId, { timeMin: from.toISOString(), timeMax: new Date(through.getTime() + 86_400_000).toISOString(), expandRecurring: false });
    for (const event of events) {
      if (managedKey(event) || event.status === "cancelled") continue;
      const parsed = parseCourseTitle(event.summary ?? "");
      if (!parsed || parsed.code !== m.course.code || (parsed.section !== null && parsed.section !== m.course.section)) continue;
      const slot = eventToSlot(event);
      if (slot && (slot.endDate < from || slot.startDate > through)) continue;
      const room = rooms.find(item => item.googleCalendarId === calendarId);
      const timezoneMatches = [event.start, event.end].every(value => value?.timeZone === timeZone);
      const matches = Boolean(slot && event.id && timezoneMatches && supportedAdoptionRecurrence(event) &&
        isExplicitCourseTitle(event.summary ?? "", m.course, isHistorySpecialCourse(m.course.code)) &&
        (!parsed.room || parsed.room === room?.name) && patterns.some(pattern =>
          pattern.room?.googleCalendarId === calendarId && slot.startMinute === pattern.startMinute && slot.endMinute === pattern.endMinute &&
          // Avoid expanding an unbounded source recurrence when it cannot match this term.
          slot.endDate <= pattern.endDate && sameDates(slot, pattern)));
      if (matches) found.push({ calendarId, event });
      else uncertain = true;
    }
  }
  if (uncertain || found.length > 1) {
    throw new ServiceError("A related department calendar event has uncertain identity, dates or timing. Review it before synchronizing; no event was changed.", 409);
  }
  return found[0];
}

/** Keeps the department's title, with the room in it changed: "COMP 301.001 - SN011 (…)" -> "… - SN014 (…)". */
function retitle(summary: string, newRoom: string | null): string {
  const room = parseCourseTitle(summary)?.room;
  if (!room || !newRoom) return summary;
  const pattern = new RegExp(room.replace(/^([A-Z]+)(\d+)$/i, "$1[\\s-]*$2"), "i");
  return summary.replace(pattern, newRoom);
}

/**
 * Creates, updates, or moves the event on the room calendar for each meeting (all meetings if omitted).
 * When the app has no event for a meeting yet but the department does, that event is updated in place
 * (and marked as taken over) rather than adding a duplicate. Department events are never deleted.
 */
export async function pushMeetingsToCalendar(
  meetingIds?: string[],
  options: { previous?: Map<string, PreviousSlot>; dryRun?: boolean } = {},
): Promise<PushResult> {
  const client = getCalendarClient();
  if (!client.canWrite && !options.dryRun) {
    throw new ServiceError("Writing to Google Calendar is turned off (GOOGLE_CALENDAR_WRITE is not true).");
  }
  const dry = Boolean(options.dryRun);
  const rooms = await prisma.room.findMany();
  const [meetings, managed] = await Promise.all([
    prisma.meeting.findMany({ where: meetingIds ? { id: { in: meetingIds } } : undefined, include: { course: true, room: true }, orderBy: { course: { code: "asc" } } }),
    listManagedEvents(client, rooms),
  ]);
  const result: PushResult = { mode: client.mode, created: [], updated: [], moved: [], removed: [], unchanged: 0, skipped: [], failures: [], adopted: [] };

  for (const m of meetings) {
    const label = courseLabel(m.course);
    if (m.planStatus === "DRAFT") { result.skipped.push(`${label}: Drafts are not written to room calendars.`); continue; }
    const target = m.room?.googleCalendarId ?? null;
    let existing: LocatedEvent | undefined;
    let adopted = false;
    try {
      if (!sameDates(m, { ...m, meetingDates: [], excludedDates: [] })) {
        throw new ServiceError("Calendar export cannot represent this meeting's exact dates or exclusions yet. No calendar event was changed.", 409);
      }
      existing = findEventFor(m, managed);
      adopted = existing ? isAdopted(existing.event) : false;
      if (!existing) {
        existing = await findDepartmentCopy(client, m, rooms, options.previous?.get(m.id));
        adopted = Boolean(existing);
      }
      if (adopted && existing && (!supportedAdoptionRecurrence(existing.event) ||
          ![existing.event.start, existing.event.end].every(value => value?.timeZone === (process.env.CALENDAR_TIMEZONE || "America/New_York")) ||
          !isExplicitCourseTitle(existing.event.summary ?? "", m.course, isHistorySpecialCourse(m.course.code)))) {
        throw new ServiceError("The adopted department event has changed identity, timezone or recurrence exceptions. Review it before synchronizing.", 409);
      }
      const desired = meetingToEvent(toEventMeeting(m));
      if (adopted && existing) {
        // Keep the department's own title and description; only when and where change.
        desired.summary = retitle(existing.event.summary ?? desired.summary!, m.room?.name ?? null);
        desired.description = existing.event.description ?? undefined;
        desired.extendedProperties = { private: { managedBy: MANAGED_BY, scheduleKey: scheduleKey(m), adopted: "true" } };
      }
      // A department event already at the right time in the right room is left exactly as it is.
      const inPlace = adopted && existing && existing.calendarId === target && sameSlot(existing.event, m);
      const takeOver = () => {
        if (adopted && existing && !isAdopted(existing.event)) result.adopted.push(`${label} ("${existing.event.summary}")`);
      };
      let eventId: string | null | undefined = existing?.event.id;
      if (!target) {
        if (existing && !adopted) {
          if (!dry) await client.deleteEvent(existing.calendarId, existing.event.id!);
          result.removed.push(label);
          eventId = null;
        } else {
          result.skipped.push(`${label}: ${m.room ? `${m.room.name} has no calendar` : "no room in our buildings"}${existing ? " (the department's event was left as it is)" : ""}`);
          if (!existing) eventId = null;
        }
      } else if (inPlace) {
        result.unchanged++;
        eventId = isAdopted(existing!.event) ? eventId : m.googleEventId;
      } else if (existing && existing.calendarId !== target) {
        if (!dry) {
          await client.moveEvent(existing.calendarId, existing.event.id!, target);
          eventId = (await client.updateEvent(target, existing.event.id!, desired)).id;
        }
        takeOver();
        result.moved.push(label);
      } else if (!existing) {
        if (!dry) eventId = (await client.insertEvent(target, desired)).id;
        result.created.push(label);
      } else if (adopted ? !sameSlot(existing.event, m) : eventDifferences(existing.event, desired).length) {
        if (!dry) eventId = (await client.updateEvent(target, existing.event.id!, desired)).id;
        takeOver();
        result.updated.push(label);
      } else {
        result.unchanged++;
      }
      if (!dry) await prisma.meeting.update({ where: { id: m.id }, data: { googleEventId: eventId ?? null, lastSyncedAt: new Date() } });
    } catch (err) {
      result.failures.push(`${label}: ${(err as Error).message}`);
    }
  }
  return result;
}

/** Compare dates as well as wall-clock time; an adopted source must not silently lose exceptions. */
function sameSlot(event: CalendarEvent, m: MeetingWithCourse): boolean {
  const slot = eventToSlot(event);
  return Boolean(slot && supportedAdoptionRecurrence(event) && slot.startMinute === m.startMinute && slot.endMinute === m.endMinute &&
    slot.endDate <= m.endDate && sameDates(slot, m));
}

export function pushAllToCalendar(): Promise<PushResult> {
  return recordSync("GOOGLE_CALENDAR", () => pushMeetingsToCalendar(), (r) => ({
    ok: r.failures.length === 0,
    message: `push: ${r.created.length} created, ${r.updated.length} updated, ${r.moved.length} moved, ${r.unchanged} unchanged, ${r.failures.length} failed`,
  }));
}

// ---------------------------------------------------------------------------------------------
// Diff / listing

export interface CalendarDiff {
  mode: string;
  meetings: {
    label: string;
    status: "in sync" | "missing" | "outdated" | "wrong room" | "no calendar";
    differences: ReturnType<typeof eventDifferences>;
  }[];
  /** Events we created whose meeting no longer exists. */
  orphaned: string[];
}

export async function diffCalendar(): Promise<CalendarDiff> {
  const client = getCalendarClient();
  const rooms = await prisma.room.findMany();
  const [meetings, managed] = await Promise.all([
    prisma.meeting.findMany({ include: { course: true, room: true }, orderBy: { course: { code: "asc" } } }),
    listManagedEvents(client, rooms),
  ]);
  const roomByCalendar = new Map(rooms.map((r) => [r.googleCalendarId, r.name]));
  const keys = new Set(meetings.map(scheduleKey));

  return {
    mode: client.mode,
    meetings: meetings.map((m) => {
      const label = courseLabel(m.course);
      const target = m.room?.googleCalendarId;
      const actual = findEventFor(m, managed);
      if (!target) return { label, status: "no calendar" as const, differences: [] };
      if (!actual) return { label, status: "missing" as const, differences: [] };
      if (actual.calendarId !== target) {
        const on = roomByCalendar.get(actual.calendarId) ?? actual.calendarId;
        return { label, status: "wrong room" as const, differences: [{ field: "room", actual: on, expected: m.room!.name }] };
      }
      const differences = eventDifferences(actual.event, meetingToEvent(toEventMeeting(m)));
      return { label, status: differences.length ? ("outdated" as const) : ("in sync" as const), differences };
    }),
    orphaned: managed
      .filter((e) => {
        const key = managedKey(e.event)!;
        return !keys.has(key) && !key.startsWith(BOOKING_KEY_PREFIX) && !key.startsWith(TWENTYFIVE_LIVE_HOLD_KEY_PREFIX);
      })
      .map((e) => e.event.summary ?? e.event.id ?? "?"),
  };
}

/** Events on the room calendars in a window, for display. */
export async function listCalendarEvents(options: { room?: string; window?: { from: Date; to: Date } } = {}) {
  const client = getCalendarClient();
  const window = options.window ?? defaultWindow();
  const rooms = await prisma.room.findMany({
    where: { googleCalendarId: { not: null }, ...(options.room ? { name: options.room } : {}) },
    orderBy: { name: "asc" },
  });
  const perRoom = await Promise.all(
    rooms.map(async (room) => ({
      room: room.name,
      events: await client.listEvents(room.googleCalendarId!, {
        expandRecurring: true,
        timeMin: window.from.toISOString(),
        timeMax: window.to.toISOString(),
      }),
    })),
  );
  return { mode: client.mode, window, perRoom };
}

/**
 * Removes the events this app created for these meetings (when a planned section is deleted or goes back
 * to Draft). Department events the app took over are left on the calendar.
 */
export async function removeMeetingEvents(
  meetings: { id: string; externalId: string | null; googleEventId: string | null }[],
  options: { dryRun?: boolean } = {},
): Promise<{ removed: number; kept: number }> {
  const client = getCalendarClient();
  if ((!client.canWrite && !options.dryRun) || !meetings.length) return { removed: 0, kept: 0 };
  const rooms = await prisma.room.findMany();
  const managed = await listManagedEvents(client, rooms);
  let removed = 0;
  let kept = 0;
  for (const m of meetings) {
    const key = scheduleKey(m);
    const event = (m.googleEventId ? managed.find((e) => e.event.id === m.googleEventId) : undefined) ?? managed.find((e) => managedKey(e.event) === key);
    if (!event) continue;
    if (isAdopted(event.event)) {
      kept++;
      continue;
    }
    if (!options.dryRun) await client.deleteEvent(event.calendarId, event.event.id!);
    removed++;
  }
  return { removed, kept };
}
