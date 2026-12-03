// FR-9 / FR-10: pull rooms and course meetings from 25Live into our database.
import type { Prisma, Room } from "@prisma/client";
import { getTwentyFiveLiveClient } from "@/integrations/twentyfive-live";
import { mapReservation, mapSpace } from "@/integrations/twentyfive-live/map";
import { prisma } from "@/lib/prisma";
import { configuredRooms } from "@/lib/rooms";
import type { TwentyFiveLiveEvent } from "@/integrations/twentyfive-live/types";
import { normalizeRoomName, parseTime, toDateString, weekdayOf } from "@/lib/scheduling";
import { planDifferences, type PlanSlot } from "@/lib/plan";
import { describeChanges } from "./changes";
import { courseLabel } from "./labels";
import { slotOf } from "./planner";
import { recordSync } from "./sync-runs";

export interface ImportResult {
  mode: string;
  rooms: number;
  created: string[];
  updated: string[];
  unchanged: number;
  /** Meetings an admin edited here; left alone unless `overwrite` is set. */
  keptLocal: string[];
  /** Planned meetings that 25Live now has exactly as planned (a requested change went through). */
  landed: string[];
  /** Sections added in the planner that 25Live now has; linked to it instead of added twice. */
  matchedPlans: string[];
  /** Meetings we imported before that 25Live no longer returns. Not deleted unless `prune` is set. */
  missing: string[];
  /** Non-course bookings (meetings, events, exams), one per date, when the source has them. */
  bookings: { created: number; updated: number; unchanged: number; missing: number };
  /** Rows that were left out or merged, from the source. */
  notes: string[];
  /** With `prune`: old 25Live meetings and bookings that were deleted because this import doesn't have them. */
  pruned: { meetings: number; bookings: number };
  errors: string[];
}

export async function importFrom25Live(options: { term?: string; overwrite?: boolean; prune?: boolean } = {}): Promise<ImportResult> {
  const client = getTwentyFiveLiveClient();

  return recordSync(
    "TWENTYFIVE_LIVE",
    async () => {
      const [spaces, reservations] = await Promise.all([client.listSpaces(), client.listReservations(options.term)]);
      const result: ImportResult = {
        mode: client.mode,
        rooms: spaces.length,
        created: [],
        updated: [],
        unchanged: 0,
        keptLocal: [],
        landed: [],
        matchedPlans: [],
        missing: [],
        bookings: { created: 0, updated: 0, unchanged: 0, missing: 0 },
        notes: (await client.notes?.()) ?? [],
        pruned: { meetings: 0, bookings: 0 },
        errors: [],
      };

      // Rooms are keyed by canonical name so 25Live and Google Calendar land on the same row.
      // Capacity comes from config/rooms.json when listed; 25Live only fills in rooms we don't know yet.
      const config = configuredRooms();
      const roomBySpace = new Map<number, Room>();
      for (const space of spaces) {
        const data = mapSpace(space);
        const name = normalizeRoomName(data.name);
        const configured = config.get(name);
        const room = await prisma.room.upsert({
          where: { name },
          create: { name, building: data.building, capacity: configured?.capacity ?? data.capacity, category: configured?.category ?? null },
          update: data.building ? { building: data.building } : {},
        });
        roomBySpace.set(space.space_id, room);
      }

      const seen: string[] = [];
      for (const raw of reservations) {
        let r;
        try {
          r = mapReservation(raw);
        } catch (err) {
          result.errors.push(`${raw.reservation_id}: ${(err as Error).message}`);
          continue;
        }
        seen.push(r.externalId);

        const courseKey = { term: r.term, code: r.code, section: r.section };
        const courseData = { title: r.title, instructorName: r.instructorName, expectedEnrollment: r.expectedEnrollment };
        // A course with a meeting planned here keeps its planned title, instructor and enrollment.
        const found = await prisma.course.findUnique({ where: { term_code_section: courseKey }, include: { meetings: { select: { source: true } } } });
        const course = !found
          ? await prisma.course.create({ data: { ...courseKey, ...courseData } })
          : found.meetings.some((m) => m.source === "LOCAL") && !options.overwrite
            ? found
            : await prisma.course.update({ where: { id: found.id }, data: courseData });

        const room = r.spaceId != null ? (roomBySpace.get(r.spaceId) ?? null) : null;
        const slot = { roomId: room?.id ?? null, days: r.days, startMinute: r.startMinute, endMinute: r.endMinute, startDate: r.startDate, endDate: r.endDate };
        const live: PlanSlot = { ...slot, roomName: room?.name ?? null, startDate: toDateString(r.startDate), endDate: toDateString(r.endDate) };
        const liveJson = live as unknown as Prisma.InputJsonValue;
        const label = courseLabel(course);
        let existing = await prisma.meeting.findUnique({ where: { externalId: r.externalId }, include: { room: true } });

        if (!existing) {
          // A section added in the planner before 25Live had it: link it rather than add it twice.
          const planned = await prisma.meeting.findMany({ where: { courseId: course.id, externalId: null }, include: { room: true } });
          const match = planned.find((p) => p.startMinute === r.startMinute && p.days.join() === r.days.join()) ?? planned[0];
          if (match) {
            await prisma.meeting.update({ where: { id: match.id }, data: { externalId: r.externalId, live: liveJson, lastSyncedAt: new Date() } });
            result.matchedPlans.push(label);
            if (!options.overwrite) {
              if (!planDifferences(slotOf(match), live).length) {
                await markLanded(match.id, slot);
                result.landed.push(label);
              }
              continue;
            }
            existing = await prisma.meeting.findUniqueOrThrow({ where: { id: match.id }, include: { room: true } });
          } else {
            await prisma.meeting.create({
              data: { ...slot, courseId: course.id, externalId: r.externalId, source: "TWENTYFIVE_LIVE", planStatus: "IN_25LIVE", live: liveJson, lastSyncedAt: new Date() },
            });
            result.created.push(label);
            continue;
          }
        }
        if (existing.source === "LOCAL" && !options.overwrite) {
          // Keep the plan, but remember what 25Live has so the planner can compare. When they match,
          // the requested change went through.
          if (!planDifferences(slotOf(existing), live).length) {
            await markLanded(existing.id, slot);
            result.landed.push(label);
          } else {
            await prisma.meeting.update({ where: { id: existing.id }, data: { live: liveJson, lastSyncedAt: new Date() } });
            result.keptLocal.push(label);
          }
          continue;
        }

        const changes = describeChanges({ ...existing, roomName: existing.room?.name ?? null }, { ...slot, roomName: room?.name ?? null });
        await prisma.$transaction([
          prisma.changeLog.createMany({
            data: changes.map((c) => ({ ...c, meetingId: existing.id, changedBy: "25Live", source: "TWENTYFIVE_LIVE" as const })),
          }),
          prisma.meeting.update({
            where: { id: existing.id },
            data: { ...slot, courseId: course.id, source: "TWENTYFIVE_LIVE", planStatus: "IN_25LIVE", live: liveJson, lastSyncedAt: new Date() },
          }),
        ]);
        if (changes.length) result.updated.push(label);
        else result.unchanged++;
      }

      // Pruning also drops meetings that came from 25Live and were edited here since (source LOCAL),
      // because the source no longer has them at all.
      const stale = await prisma.meeting.findMany({
        where: {
          ...(options.prune ? { externalId: { not: null, notIn: seen } } : { source: "TWENTYFIVE_LIVE", externalId: { notIn: seen } }),
          ...(options.term ? { course: { term: options.term } } : {}),
        },
        include: { course: true },
      });
      if (options.prune) {
        await prisma.meeting.deleteMany({ where: { id: { in: stale.map((m) => m.id) } } });
        await prisma.course.deleteMany({ where: { meetings: { none: {} } } });
        result.pruned.meetings = stale.length;
      } else {
        result.missing = stale.map((m) => courseLabel(m.course));
      }

      if (client.listEvents) await importBookings(await client.listEvents(), roomBySpace, result, options.prune ?? false);
      return result;
    },
    (r) => ({
      ok: r.errors.length === 0,
      message:
        `${r.created.length} created, ${r.updated.length} updated, ${r.unchanged} unchanged, ${r.keptLocal.length} kept local, ` +
        `${r.landed.length} requested changes now in 25Live, ${r.matchedPlans.length} planned sections linked, ` +
        `${r.bookings.created + r.bookings.updated + r.bookings.unchanged} bookings, ${r.errors.length} errors`,
    }),
  );
}

/** 25Live now has the plan: take its dates and mark the meeting "In 25Live". */
async function markLanded(meetingId: string, slot: { startDate: Date; endDate: Date } & Record<string, unknown>) {
  const m = await prisma.meeting.findUniqueOrThrow({ where: { id: meetingId }, include: { room: true } });
  await prisma.$transaction([
    prisma.meeting.update({
      where: { id: meetingId },
      data: {
        startDate: slot.startDate,
        endDate: slot.endDate,
        source: "TWENTYFIVE_LIVE",
        planStatus: "IN_25LIVE",
        live: { ...slotOf(m), startDate: toDateString(slot.startDate), endDate: toDateString(slot.endDate) } as unknown as Prisma.InputJsonValue,
        lastSyncedAt: new Date(),
      },
    }),
    ...(m.planStatus !== "IN_25LIVE"
      ? [prisma.changeLog.create({ data: { meetingId, field: "status", oldValue: m.planStatus, newValue: "IN_25LIVE", changedBy: "25Live", source: "TWENTYFIVE_LIVE" } })]
      : []),
  ]);
}

/**
 * Mirrors 25Live's non-course bookings like the Google Calendar pull does: add new ones, update changed
 * ones in place (a booking cancelled in this app stays cancelled), and drop ones that are gone only with `prune`.
 */
async function importBookings(
  events: TwentyFiveLiveEvent[],
  roomBySpace: Map<number, Room>,
  result: ImportResult,
  prune: boolean,
) {
  const now = new Date();
  const rows: Prisma.RoomReservationCreateManyInput[] = [];
  for (const e of events) {
    const room = roomBySpace.get(e.space_id);
    if (!room) continue;
    const date = new Date(`${e.date}T00:00:00Z`);
    rows.push({
      roomId: room.id,
      title: e.name,
      description: e.description,
      organizer: e.organization,
      days: [weekdayOf(date)],
      startMinute: parseTime(e.start_time),
      endMinute: parseTime(e.end_time),
      startDate: date,
      endDate: date,
      source: "TWENTYFIVE_LIVE",
      externalId: e.external_id,
      lastSyncedAt: now,
    });
  }

  const existing = await prisma.roomReservation.findMany({ where: { source: "TWENTYFIVE_LIVE" } });
  const key = (r: { roomId: string; externalId: string }) => `${r.roomId}|${r.externalId}`;
  const byKey = new Map(existing.map((r) => [key(r), r]));
  const seen = new Set(rows.map(key));
  const fields = ["title", "description", "organizer", "startMinute", "endMinute"] as const;
  const changed = rows.filter((row) => {
    const old = byKey.get(key(row));
    return old && fields.some((f) => (old[f] ?? null) !== (row[f] ?? null));
  });
  const gone = existing.filter((r) => !seen.has(key(r)));

  await prisma.$transaction([
    ...(prune ? [prisma.roomReservation.deleteMany({ where: { id: { in: gone.map((r) => r.id) } } })] : []),
    prisma.roomReservation.createMany({ data: rows.filter((row) => !byKey.has(key(row))), skipDuplicates: true }),
    ...changed.map((row) => prisma.roomReservation.update({ where: { id: byKey.get(key(row))!.id }, data: row })),
    prisma.roomReservation.updateMany({ where: { source: "TWENTYFIVE_LIVE" }, data: { lastSyncedAt: now } }),
  ]);
  result.bookings = {
    created: rows.filter((row) => !byKey.has(key(row))).length,
    updated: changed.length,
    unchanged: rows.length - changed.length - rows.filter((row) => !byKey.has(key(row))).length,
    missing: prune ? 0 : gone.length,
  };
  if (prune) result.pruned.bookings = gone.length;
}
