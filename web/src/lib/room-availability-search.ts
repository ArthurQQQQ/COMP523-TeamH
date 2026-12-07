import { z } from "zod";
import { RoomAvailabilityQuerySchema } from "./room-availability";

const minute = z.number().int().min(0).max(1440);
const date = z.iso.date();
const capacity = z.number().int().positive();
const room = RoomAvailabilityQuerySchema.shape.room;

export const RoomAvailabilitySearchQuerySchema = z.strictObject({
  room: room.nullable(),
  minCapacity: capacity.nullable(),
  from: date,
  to: date,
  startMinute: minute,
  endMinute: minute,
  durationMinutes: z.number().int().positive().max(1440),
  requireLive: z.boolean(),
}).refine((query) => query.from <= query.to &&
  Date.parse(query.to) - Date.parse(query.from) <= 30 * 86400_000 &&
  query.startMinute + query.durationMinutes <= query.endMinute);

export type RoomAvailabilitySearchQuery = z.infer<typeof RoomAvailabilitySearchQuerySchema>;

export const RoomAvailabilitySearchEvidenceSchema = z.strictObject({
  query: RoomAvailabilitySearchQuerySchema,
  reason: z.enum(["candidates", "no_candidates", "outside_scope", "source_unavailable", "live_unavailable"]),
  matches: z.array(z.strictObject({
    room,
    capacity: capacity.nullable(),
    date,
    startMinute: minute,
    endMinute: minute,
  })).max(5),
  source: z.strictObject({
    name: z.string().min(1).max(160),
    capturedAt: z.iso.datetime({ offset: true }),
    from: date,
    to: date,
    startMinute: minute,
    endMinute: minute,
  }).nullable(),
  requiresLiveRecheck: z.literal(true),
});

export type RoomAvailabilitySearchEvidence = z.infer<typeof RoomAvailabilitySearchEvidenceSchema>;

const nyClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function newYorkClock(now: Date) {
  const parts = Object.fromEntries(nyClock.formatToParts(now).map(({ type, value }) => [type, value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    nextMinute: Number(parts.hour) * 60 + Number(parts.minute) + Number(Number(parts.second) > 0 || now.getMilliseconds() > 0),
  };
}

export function addCalendarDays(date: string, days: number) {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}
