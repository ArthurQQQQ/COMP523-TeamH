import { createHash } from "node:crypto";
import { Temporal } from "temporal-polyfill";
import { z } from "zod";
import {
  AvailabilitySnapshotSchema,
  RoomAvailabilityQuerySchema,
  type AvailabilitySnapshot,
} from "@/lib/room-availability";

const TIME_ZONE = "America/New_York";
export const MAX_ICAL_BYTES = 2 * 1024 * 1024;
const MAX_RECORDS = 10_000;
const MAX_SCOPE_DAYS = 366;

export const RoomICalendarMetadataSchema = z.strictObject({
  name: z.string().trim().min(1).max(160),
  room: AvailabilitySnapshotSchema.shape.rooms.element,
  capturedAt: z.iso.datetime({ offset: true }),
  from: z.iso.date(),
  to: z.iso.date(),
  floatingTimezone: z.literal(TIME_ZONE).optional(),
});
type Metadata = z.input<typeof RoomICalendarMetadataSchema>;
type Room = z.output<typeof RoomICalendarMetadataSchema>["room"];
type Occurrence = AvailabilitySnapshot["occurrences"][number];

interface Property {
  value: string;
  params: string;
}

type Event = Map<string, Property>;
const EVENT_PROPERTIES = new Set(["UID", "SUMMARY", "LOCATION", "CLASS", "STATUS", "TRANSP", "DTSTART", "DTEND", "DURATION", "RRULE", "RDATE", "EXDATE", "EXRULE", "RECURRENCE-ID"]);
const RECURRENCE_PROPERTIES = ["RRULE", "RDATE", "EXDATE", "EXRULE", "RECURRENCE-ID"];

function readEvents(text: string): (Event | null)[] {
  if (Buffer.byteLength(text, "utf8") > MAX_ICAL_BYTES) throw new Error("The iCalendar input exceeds 2 MiB.");
  const components: string[] = [];
  const events: (Event | null)[] = [];
  let event: Event | null = null;
  let opened = false;
  let version = false;

  // RFC 5545 continuation lines remove exactly the newline and the first whitespace.
  for (const line of text.replace(/\r?\n[ \t]/gu, "").split(/\r?\n/u)) {
    if (!line.trim()) continue;
    const match = /^([A-Z0-9-]+)((?:;(?:"[^"]*"|[^:"])*)?):(.*)$/iu.exec(line);
    if (!match) throw new Error("Malformed iCalendar content line.");
    const [, rawName, params, value] = match;
    const name = rawName.toUpperCase();
    const component = value.toUpperCase();
    const parent = components[components.length - 1];
    if (name === "BEGIN") {
      if (!/^[A-Z0-9-]+$/u.test(component) || (components.length === 0 && (opened || component !== "VCALENDAR"))) {
        throw new Error("Expected one iCalendar container.");
      }
      if (components.length === 0) opened = true;
      if (components.length >= 12) throw new Error("iCalendar components are nested too deeply.");
      if (component === "VEVENT") {
        if (parent !== "VCALENDAR") throw new Error("Unexpected iCalendar event nesting.");
        event = new Map();
      }
      components.push(component);
    } else if (name === "END") {
      if (components.pop() !== component) throw new Error("Malformed iCalendar component boundaries.");
      if (component === "VEVENT") {
        events.push(event);
        event = null;
        if (events.length > MAX_RECORDS) throw new Error("Too many iCalendar event records.");
      }
    } else if (parent === "VCALENDAR" && name === "VERSION") {
      version = value === "2.0";
    } else if (parent === "VCALENDAR" && name === "METHOD" && !["PUBLISH", "REQUEST"].includes(component)) {
      throw new Error("Expected a calendar export, not an iCalendar transaction.");
    } else if (parent === "VEVENT" && event && EVENT_PROPERTIES.has(name)) {
      if (event.has(name)) {
        // Multiple recurrence properties are legal. Their presence is enough to exclude the series.
        if (!RECURRENCE_PROPERTIES.includes(name)) event = null;
      } else {
        event.set(name, { value, params });
      }
    } else if (!parent) {
      throw new Error("Data after the iCalendar container.");
    }
  }
  if (!opened || !version || components.length) throw new Error("Incomplete iCalendar 2.0 export.");
  return events;
}

function textValue(property: Property | undefined, max: number) {
  return property?.value
    .replace(/\\([nN,;\\])/gu, (_whole, escape) => /^[nN]$/u.test(escape) ? " " : escape)
    .replace(/[\u0000-\u001F\u007F\s]+/gu, " ")
    .trim().slice(0, max);
}

function parseDateTime({ value, params }: Property, floatingTimezone?: typeof TIME_ZONE) {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/u.exec(value);
  if (!match || /;VALUE=(?!DATE(?:-TIME)?(?:;|$))/iu.test(params)) throw new Error("Unsupported iCalendar date.");
  const [, year, month, day, hours, minutes, seconds, utc] = match;
  const date = `${year}-${month}-${day}`;
  const plain = Temporal.PlainDate.from(date);
  const timezone = params.match(/;TZID=(?:"([^"]+)"|([^;]+))/iu);
  const namedZone = timezone?.[1] ?? timezone?.[2];
  if (!hours && /;VALUE=DATE(?:;|$)/iu.test(params) && !namedZone) return { plain, timed: null };
  if (!hours || /;VALUE=DATE(?:;|$)/iu.test(params)) throw new Error("Unverified iCalendar date type.");
  const time = `${hours}:${minutes}:${seconds}`;
  if (utc && !namedZone) {
    const timed = Temporal.Instant.from(`${date}T${time}Z`).toZonedDateTimeISO(TIME_ZONE);
    // The app stores New York wall-clock minutes without a UTC offset discriminator.
    timed.toPlainDateTime().toZonedDateTime(TIME_ZONE, { disambiguation: "reject" });
    return { plain, timed };
  }
  if (utc || (namedZone ?? floatingTimezone) !== TIME_ZONE) throw new Error("Unverified iCalendar time zone.");
  return {
    plain,
    timed: Temporal.PlainDateTime.from(`${date}T${time}`).toZonedDateTime(TIME_ZONE, { disambiguation: "reject" }),
  };
}

function times(event: Event, floatingTimezone?: typeof TIME_ZONE) {
  const startProperty = event.get("DTSTART");
  if (!startProperty) throw new Error("Missing iCalendar start.");
  const start = parseDateTime(startProperty, floatingTimezone);
  const endProperty = event.get("DTEND");
  const end = endProperty ? parseDateTime(endProperty, floatingTimezone) : null;
  if (event.has("DURATION") || (end && Boolean(start.timed) !== Boolean(end.timed))) throw new Error("Unsupported event duration.");
  if (start.timed) {
    if (!end?.timed || Temporal.ZonedDateTime.compare(start.timed, end.timed) >= 0) throw new Error("Missing or invalid timed event end.");
    return {
      from: start.timed.toPlainDate(),
      to: end.timed.toPlainDate(),
      startMinute: start.timed.hour * 60 + start.timed.minute,
      endMinute: end.timed.hour * 60 + end.timed.minute + (end.timed.second ? 1 : 0),
    };
  }
  const exclusiveEnd = end?.plain ?? start.plain.add({ days: 1 });
  if (Temporal.PlainDate.compare(start.plain, exclusiveEnd) >= 0) throw new Error("Invalid all-day event end.");
  return { from: start.plain, to: exclusiveEnd, startMinute: 0, endMinute: 0 };
}

function isRoomMatch(event: Event, room: Room) {
  const location = textValue(event.get("LOCATION"), 240);
  if (!location) return true; // The operator explicitly binds the source to this room.
  if (location.localeCompare(room.sourceName, undefined, { sensitivity: "accent" }) === 0) return true;
  const canonical = RoomAvailabilityQuerySchema.shape.room.safeParse(location);
  return canonical.success && canonical.data === room.name;
}

export function normalizeRoomICalendar(text: string, input: Metadata) {
  const metadata = RoomICalendarMetadataSchema.parse(input);
  const scopeStart = Temporal.PlainDate.from(metadata.from);
  const scopeEnd = Temporal.PlainDate.from(metadata.to);
  const days = scopeStart.until(scopeEnd).days + 1;
  if (days < 1 || days > MAX_SCOPE_DAYS) throw new Error("The explicit export scope must span 1–366 days.");
  const events = readEvents(text);
  const byUid = new Map<string, number>();
  const recurringUids = new Set<string>();
  for (const event of events) {
    const uid = event?.get("UID")?.value;
    if (!event || !uid) continue;
    byUid.set(uid, (byUid.get(uid) ?? 0) + 1);
    if (RECURRENCE_PROPERTIES.some((property) => event.has(property))) recurringUids.add(uid);
  }

  const counts = { eventRecords: events.length, occupiedEventRecords: 0, datedBlocks: 0, cancelled: 0, transparent: 0, unsupported: 0, outsideRoom: 0, outsideScope: 0 };
  const occurrences: Occurrence[] = [];
  for (const event of events) {
    const uid = event?.get("UID")?.value;
    const status = event?.get("STATUS")?.value.toUpperCase();
    if (status === "CANCELLED") { counts.cancelled++; continue; }
    if (event?.get("TRANSP")?.value.toUpperCase() === "TRANSPARENT") { counts.transparent++; continue; }
    if (!event || !uid || recurringUids.has(uid) || byUid.get(uid) !== 1) { counts.unsupported++; continue; }
    if (!isRoomMatch(event, metadata.room)) { counts.outsideRoom++; continue; }

    let interval: ReturnType<typeof times>;
    try { interval = times(event, metadata.floatingTimezone); }
    catch { counts.unsupported++; continue; }
    const first = Temporal.PlainDate.compare(interval.from, scopeStart) < 0 ? scopeStart : interval.from;
    const last = Temporal.PlainDate.compare(interval.to, scopeEnd) > 0 ? scopeEnd : interval.to;
    const visibility = event.get("CLASS")?.value.toUpperCase();
    const publicSummary = visibility === "PUBLIC" ? textValue(event.get("SUMMARY"), 240) : null;
    const eventVisibility = visibility === "PRIVATE" || visibility === "CONFIDENTIAL" ? "private" : publicSummary ? "visible" : "unknown";
    const label = publicSummary || (eventVisibility === "private" ? "Private reservation" : "Undisclosed reservation");
    const id = createHash("sha256").update(uid).digest("hex");
    const before = occurrences.length;
    for (let day = first; Temporal.PlainDate.compare(day, last) <= 0; day = day.add({ days: 1 })) {
      const date = day.toString();
      const startMinute = day.equals(interval.from) ? interval.startMinute : 0;
      const endMinute = day.equals(interval.to) ? interval.endMinute : 1440;
      if (startMinute >= endMinute) continue;
      if (occurrences.length >= MAX_RECORDS) throw new Error("Too many dated iCalendar blocks.");
      occurrences.push({
        id: `ical-${id}-${date}`, room: metadata.room.name, date, startMinute, endMinute,
        eventStartMinute: startMinute, eventEndMinute: endMinute, label, visibility: eventVisibility,
        status: null, reference: null,
      });
    }
    if (occurrences.length > before) counts.occupiedEventRecords++;
    else counts.outsideScope++;
  }
  counts.datedBlocks = occurrences.length;

  const snapshot = AvailabilitySnapshotSchema.parse({
    version: 1,
    name: metadata.name,
    method: "ical_export",
    sourceUrl: null,
    capturedAt: metadata.capturedAt,
    timezone: TIME_ZONE,
    scope: { from: metadata.from, to: metadata.to, startMinute: 0, endMinute: 1440, includesRequested: null, complete: false },
    rooms: [metadata.room],
    occurrences,
  });
  return { snapshot, counts };
}
