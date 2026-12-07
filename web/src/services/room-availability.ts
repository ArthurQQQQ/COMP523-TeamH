import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import {
  AvailabilitySnapshotSchema,
  evaluateAvailabilitySnapshot,
  RoomAvailabilityQuerySchema,
  ROOM_AVAILABILITY_MAX_AGE_MS,
  type AvailabilitySnapshot,
  type RoomAvailabilityEvidence,
  type RoomAvailabilityQuery,
} from "@/lib/room-availability";

import { configuredRooms } from "@/lib/rooms";
import {
  addCalendarDays,
  newYorkClock,
  RoomAvailabilitySearchQuerySchema,
  type RoomAvailabilitySearchEvidence,
  type RoomAvailabilitySearchQuery,
} from "@/lib/room-availability-search";

const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;

async function readSnapshot(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile()) return { error: "source_unreadable" } as const;
    if (info.size > MAX_SNAPSHOT_BYTES) return { error: "source_too_large" } as const;

    // The byte limit also applies if the file grows after stat().
    const buffer = Buffer.allocUnsafe(MAX_SNAPSHOT_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size);
      if (bytesRead === 0) break;
      size += bytesRead;
    }
    if (size > MAX_SNAPSHOT_BYTES) return { error: "source_too_large" } as const;

    return { bytes: buffer.subarray(0, size) } as const;
  } finally {
    await file.close();
  }
}

async function loadSnapshot(path: string, icalOnly: boolean) {
  let read: Awaited<ReturnType<typeof readSnapshot>>;
  try {
    read = await readSnapshot(path);
  } catch {
    return { error: "source_unreadable" } as const;
  }
  if (read.error) {
    return { error: read.error } as const;
  }

  let content: unknown;
  try {
    content = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read.bytes));
  } catch {
    return { error: "source_invalid" } as const;
  }
  const snapshot = AvailabilitySnapshotSchema.safeParse(content);
  if (!snapshot.success || (icalOnly && snapshot.data.method !== "ical_export")) return { error: "source_invalid" } as const;

  return { snapshot: snapshot.data, bytes: read.bytes } as const;
}

async function querySnapshot(
  query: RoomAvailabilityQuery,
  path: string,
  now: Date,
  icalOnly = false,
): Promise<RoomAvailabilityEvidence> {
  const result = await loadSnapshot(path, icalOnly);
  if (result.error) return evaluateAvailabilitySnapshot(query, null, { now, unavailableReason: result.error });
  const sha256 = createHash("sha256").update(result.bytes).digest("hex");
  return evaluateAvailabilitySnapshot(query, result.snapshot, { now, sha256 });
}

export async function queryRoomAvailability(
  input: RoomAvailabilityQuery,
  { now = new Date() }: { now?: Date } = {},
): Promise<RoomAvailabilityEvidence> {
  const query = RoomAvailabilityQuerySchema.parse(input);
  if (query.requireLive) return evaluateAvailabilitySnapshot(query, null, { now });

  const primaryPath = process.env.TWENTYFIVE_LIVE_AVAILABILITY_FILE?.trim();
  const icalPath = process.env.TWENTYFIVE_LIVE_ICAL_SNAPSHOT_FILE?.trim();
  const primary = primaryPath ? await querySnapshot(query, primaryPath, now) : null;
  if (primary?.status === "busy" || !icalPath) {
    return primary ?? evaluateAvailabilitySnapshot(query, null, { now });
  }

  const ical = await querySnapshot(query, icalPath, now, true);
  if (ical.status === "busy" || !primary || primary.source.kind === "unavailable") return ical;
  return primary;
}

type Slot = RoomAvailabilitySearchEvidence["matches"][number];
type TimeBlock = Pick<Slot, "startMinute" | "endMinute">;

function fresh(snapshot: AvailabilitySnapshot | undefined, now: Date) {
  if (!snapshot) return false;
  const age = now.getTime() - Date.parse(snapshot.capturedAt);
  return age >= 0 && age <= ROOM_AVAILABILITY_MAX_AGE_MS;
}

function firstOpening(blocks: TimeBlock[], from: number, to: number, duration: number) {
  let start = from;
  for (const block of blocks) {
    if (block.startMinute >= start + duration) break;
    start = Math.max(start, block.endMinute);
  }
  return start + duration <= to ? start : null;
}

export async function searchRoomAvailability(
  input: RoomAvailabilitySearchQuery,
  { now = new Date() }: { now?: Date } = {},
): Promise<RoomAvailabilitySearchEvidence> {
  const query = RoomAvailabilitySearchQuerySchema.parse(input);
  const evidence: RoomAvailabilitySearchEvidence = {
    query, matches: [], source: null,
    reason: query.requireLive ? "live_unavailable" : "source_unavailable",
    requiresLiveRecheck: true,
  };
  const primaryPath = process.env.TWENTYFIVE_LIVE_AVAILABILITY_FILE?.trim();
  if (query.requireLive || !primaryPath) return evidence;

  const icalPath = process.env.TWENTYFIVE_LIVE_ICAL_SNAPSHOT_FILE?.trim();
  const [primary, ical] = await Promise.all([
    loadSnapshot(primaryPath, false),
    icalPath ? loadSnapshot(icalPath, true) : null,
  ]);
  const snapshot = primary.snapshot;
  if (!snapshot || snapshot.method === "ical_export" || !fresh(snapshot, now)) return evidence;

  const { scope } = snapshot;
  evidence.source = {
    name: snapshot.name, capturedAt: snapshot.capturedAt, from: scope.from, to: scope.to,
    startMinute: scope.startMinute, endMinute: scope.endMinute,
  };
  const { date: today, nextMinute } = newYorkClock(now);
  const [from] = [query.from, scope.from, today].sort((a, b) => b.localeCompare(a));
  const to = query.to < scope.to ? query.to : scope.to;
  const start = Math.max(query.startMinute, scope.startMinute);
  const end = Math.min(query.endMinute, scope.endMinute);
  const rooms = snapshot.rooms.filter((room) => !query.room || room.name === query.room);
  if (!rooms.length || from > to || end - start < query.durationMinutes) {
    return { ...evidence, reason: "outside_scope" };
  }

  const inventory = configuredRooms();
  const fitting = rooms.map((room) => {
    const recordedCapacity = inventory.get(room.name)?.capacity ?? null;
    // A disagreement cannot justify putting in more people than either stated capacity.
    const capacity = room.capacity === null || recordedCapacity === null
      ? room.capacity ?? recordedCapacity
      : Math.min(room.capacity, recordedCapacity);
    return { room: room.name, capacity: capacity || null };
  }).filter(({ capacity }) => query.minCapacity === null || (capacity !== null && capacity >= query.minCapacity));

  // iCalendar alone cannot establish an opening. A fresh feed can still rule a slot out.
  const icalSnapshot = ical?.snapshot;
  const observed = [...snapshot.occurrences, ...(icalSnapshot && fresh(icalSnapshot, now) ? icalSnapshot.occurrences : [])];
  const occupied = new Map<string, TimeBlock[]>();
  for (const { room, date, startMinute, endMinute } of observed) {
    if (date < from || date > to) continue;
    const key = `${room}:${date}`;
    const blocks = occupied.get(key) ?? [];
    blocks.push({ startMinute, endMinute });
    occupied.set(key, blocks);
  }
  for (const blocks of occupied.values()) blocks.sort((a, b) => a.startMinute - b.startMinute);

  const matches: Slot[] = [];
  const alreadyShown = new Set<string>();
  const additionalDates: Slot[] = [];
  for (let date = from; date <= to && matches.length < 5; date = addCalendarDays(date, 1)) {
    const first = date === today ? Math.max(start, nextMinute) : start;
    const slots = fitting.flatMap(({ room, capacity }): Slot[] => {
      const startMinute = firstOpening(occupied.get(`${room}:${date}`) ?? [], first, end, query.durationMinutes);
      return startMinute === null ? [] : [{ date, room, capacity, startMinute, endMinute: startMinute + query.durationMinutes }];
    });
    slots.sort((a, b) => a.startMinute - b.startMinute ||
      (query.minCapacity ? (a.capacity ?? 0) - (b.capacity ?? 0) : 0) || a.room.localeCompare(b.room));
    for (const slot of slots) {
      // A capacity search shows each fitting room's earliest slot before showing more dates.
      if (query.room === null && alreadyShown.has(slot.room)) {
        if (additionalDates.length < 5) additionalDates.push(slot);
        continue;
      }
      matches.push(slot);
      alreadyShown.add(slot.room);
      if (matches.length === 5) break;
    }
  }
  matches.push(...additionalDates.slice(0, 5 - matches.length));
  return { ...evidence, matches, reason: matches.length ? "candidates" : "no_candidates" };
}
