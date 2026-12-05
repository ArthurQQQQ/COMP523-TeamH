// FR-9 / FR-10: pull rooms and course meetings from 25Live into our database.
import { Prisma, type Room } from "@prisma/client";
import { getTwentyFiveLiveClient } from "@/integrations/twentyfive-live";
import { mapReservation, mapSpace } from "@/integrations/twentyfive-live/map";
import { prisma } from "@/lib/prisma";
import { configuredRooms } from "@/lib/rooms";
import type { TwentyFiveLiveClient, TwentyFiveLiveEvent } from "@/integrations/twentyfive-live/types";
import { normalizeRoomName, parseTime, toDateString, weekdayOf } from "@/lib/scheduling";
import { planDifferences, type PlanSlot } from "@/lib/plan";
import { slotOf } from "./planner";
import { describeChanges } from "./changes";
import { courseLabel } from "./labels";
import { recordSync } from "./sync-runs";
import { reconcileMeetingIdentities, reservationIdentity, sectionIdentities } from "./twentyfive-live-identity";
import type { ImportedMeeting } from "@/integrations/twentyfive-live/map";

export interface ImportResult {
  mode: string;
  rooms: number;
  created: string[];
  updated: string[];
  unchanged: number;
  /** Meetings an admin edited here; left alone unless `overwrite` is set. */
  keptLocal: string[];
  /** A sourced 25Live snapshot now has a local plan exactly as planned. */
  landed: string[];
  /** Local plan-only rows unambiguously linked to a sourced 25Live meeting. */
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

export interface ImportOptions { term?: string; overwrite?: boolean; prune?: boolean }
type ImportedSource = "TWENTYFIVE_LIVE" | "DEPARTMENT_TABLE";
export interface ImportContext {
  /** Internal CSV scope, never forwarded from the ordinary sync request body. */
  calendarYear?: number;
  /** Internal validated CSV metadata, never a client-selected source or authority. */
  sourceSystem?: ImportedSource;
  sourceSnapshot?: { kind: "department_table"; filename: string; digest: string; importedAt: string; rowsByExternalId: Record<string, number[]> };
  onImported?: (db: Prisma.TransactionClient, result: ImportResult) => Promise<void>;
}
export async function importFrom25Live(options: ImportOptions = {}): Promise<ImportResult> {
  return importTwentyFiveLiveClient(getTwentyFiveLiveClient(), options);
}

/** The upload path supplies an already validated in-memory snapshot, never an environment/API client. */
export async function importTwentyFiveLiveClient(client: TwentyFiveLiveClient, options: ImportOptions = {}, context: ImportContext = {}): Promise<ImportResult> {
  const system = context.sourceSystem ?? "TWENTYFIVE_LIVE";
  const sourceLabel = system === "DEPARTMENT_TABLE" ? "Department table" : "25Live";
  if ((system === "DEPARTMENT_TABLE") !== Boolean(context.sourceSnapshot)) throw new Error("Department table imports require their validated source provenance.");
  const scope = context.calendarYear === undefined ? null : {
    from: new Date(`${context.calendarYear}-01-01T00:00:00Z`), to: new Date(`${context.calendarYear + 1}-01-01T00:00:00Z`),
  };
  return recordSync(
    system,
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

      // Parse the complete batch before writing. Identity ambiguity aborts the transaction below.
      const imported = reservations.map((raw) => {
        try { return mapReservation(raw); }
        catch (error) { throw new Error(`${sourceLabel} reservation ${raw.reservation_id}: ${(error as Error).message}`); }
      });
      const batchIdentities = new Map<string, string>();
      for (const meeting of imported) {
        for (const identity of sectionIdentities(meeting)) {
          const section = `${identity.code}.${identity.section}`;
          const existing = batchIdentities.get(identity.externalId);
          if (existing && existing !== section) throw new Error("The source gives conflicting section details for one Class Number.");
          batchIdentities.set(identity.externalId, section);
        }
      }
      const events = client.listEvents ? await client.listEvents() : null;
      await prisma.$transaction(async (db) => {
        // Configured capacities remain authoritative until an administrator confirms a change.
        const config = configuredRooms();
        const roomBySpace = new Map<number, Room>();
        for (const space of spaces) {
          const data = mapSpace(space);
          const name = normalizeRoomName(data.name);
          const configured = config.get(name);
          const existingRoom = await db.room.findUnique({ where: { name }, select: { metadataOverrides: true } });
          const room = await db.room.upsert({
            where: { name },
            create: { name, building: data.building, capacity: configured?.capacity ?? data.capacity, category: configured?.category ?? null },
            update: data.building && !existingRoom?.metadataOverrides.includes("building") ? { building: data.building } : {},
          });
          roomBySpace.set(space.space_id, room);
        }

        const groups = new Map<string, { course: Awaited<ReturnType<typeof resolveCourse>>; meetings: ImportedMeeting[] }>();
        for (const meeting of imported) {
          const course = await resolveCourse(db, meeting, !options.overwrite, system);
          const group = groups.get(course.id) ?? { course, meetings: [] };
          group.meetings.push(meeting);
          groups.set(course.id, group);
        }
        const seen: string[] = [];
        for (const { course, meetings } of groups.values()) {
          const stored = await db.meeting.findMany({ where: { courseId: course.id }, include: { room: true } });
          // A course can have several source patterns. Use the largest enrollment in this
          // snapshot, rather than whichever pattern happened to resolve last.
          if (scope && !(stored.some((meeting) => meeting.source === "LOCAL") && !options.overwrite)) {
            await db.course.update({ where: { id: course.id }, data: { expectedEnrollment: Math.max(...meetings.map((meeting) => meeting.expectedEnrollment)) } });
          }
          const aliases = await db.courseSourceIdentity.findMany({
            where: { system, externalId: { in: meetings.map((item) => reservationIdentity(item.term, item.externalId)) } },
          });
          const slots = meetings.map((r) => {
            const room = r.spaceId === null ? null : roomBySpace.get(r.spaceId);
            if (r.spaceId !== null && !room) throw new Error(`25Live meeting ${r.externalId} refers to an unknown room.`);
            return {
              roomId: room?.id ?? null, campusRoom: null, days: r.days, startMinute: r.startMinute, endMinute: r.endMinute,
              startDate: r.startDate, endDate: r.endDate, meetingDates: r.meetingDates, excludedDates: [],
            };
          });
          const matches = reconcileMeetingIdentities(meetings.map((r, index) => ({
            ...slots[index], externalId: r.externalId,
            aliasMeetingId: aliases.find((alias) => alias.externalId === reservationIdentity(r.term, r.externalId))?.meetingId,
          })), stored);
          for (let index = 0; index < meetings.length; index++) {
            const r = meetings[index];
            const slot = slots[index];
            const existing = stored.find((item) => item.id === matches.get(r.externalId));
            const label = courseLabel(course);
            const roomName = slot.roomId ? [...roomBySpace.values()].find((room) => room.id === slot.roomId)?.name ?? null : null;
            const live: PlanSlot = { roomName, days: slot.days, startMinute: slot.startMinute, endMinute: slot.endMinute,
              startDate: toDateString(slot.startDate), endDate: toDateString(slot.endDate) };
            const liveJson = live as unknown as Prisma.InputJsonValue;
            if (existing?.source === "LOCAL" && !options.overwrite) {
              seen.push(existing.id);
              await saveReservationAlias(db, course.id, existing.id, r, system);
              if (system === "TWENTYFIVE_LIVE") {
                const linked = existing.externalId === null;
                if (!planDifferences(slotOf(existing), live).length) {
                  await db.meeting.update({ where: { id: existing.id }, data: { ...slot,
                    externalId: existing.externalId ?? r.externalId, source: system, planStatus: "IN_25LIVE", live: liveJson,
                    sourceImport: snapshotProvenance(context, r.externalId), lastSyncedAt: new Date() } });
                  if (existing.planStatus !== "IN_25LIVE") await db.changeLog.create({ data: { meetingId: existing.id,
                    field: "status", oldValue: existing.planStatus ?? "DRAFT", newValue: "IN_25LIVE", changedBy: sourceLabel, source: system } });
                  result.landed.push(label);
                } else {
                  await db.meeting.update({ where: { id: existing.id }, data: { externalId: existing.externalId ?? r.externalId,
                    live: liveJson, lastSyncedAt: new Date() } });
                  result.keptLocal.push(label);
                }
                if (linked) result.matchedPlans.push(label);
              } else result.keptLocal.push(label);
              continue;
            }
            const sourcePlan = system === "TWENTYFIVE_LIVE"
              ? { planStatus: "IN_25LIVE" as const, live: liveJson }
              : { planStatus: "DRAFT" as const };
            const changes = existing ? describeChanges({ ...existing, roomName: existing.room?.name ?? null }, { ...slot, roomName }) : [];
            if (existing) {
              if (existing.startDate.getTime() !== slot.startDate.getTime() || existing.endDate.getTime() !== slot.endDate.getTime() ||
                  existing.meetingDates.join() !== slot.meetingDates.join() || existing.excludedDates.length) {
                await db.changeLog.create({ data: {
                  meetingId: existing.id, field: "dates", oldValue: JSON.stringify({ from: existing.startDate, to: existing.endDate, dates: existing.meetingDates, excluded: existing.excludedDates }),
                  newValue: JSON.stringify({ from: slot.startDate, to: slot.endDate, dates: slot.meetingDates }), changedBy: sourceLabel, source: system,
                } });
                result.updated.push(label);
              } else if (changes.length) result.updated.push(label);
              else result.unchanged++;
              if (changes.length) await db.changeLog.createMany({ data: changes.map((change) => ({ ...change, meetingId: existing.id, changedBy: sourceLabel, source: system })) });
              await db.meeting.update({ where: { id: existing.id }, data: { ...slot, ...sourcePlan, source: system, sourceImport: snapshotProvenance(context, r.externalId), lastSyncedAt: new Date() } });
              // Keep the old ID as well as the new source ID when a room or time changes.
              if (existing.externalId) await saveReservationAlias(db, course.id, existing.id, { ...r, externalId: existing.externalId }, system);
              await saveReservationAlias(db, course.id, existing.id, r, system);
              seen.push(existing.id);
            } else {
              const created = await db.meeting.create({ data: { ...slot, ...sourcePlan, courseId: course.id, externalId: r.externalId, source: system, sourceImport: snapshotProvenance(context, r.externalId), lastSyncedAt: new Date() } });
              await saveReservationAlias(db, course.id, created.id, r, system);
              seen.push(created.id);
              result.created.push(label);
            }
          }
        }

        const stale = await db.meeting.findMany({
          where: {
            ...(options.prune ? { externalId: { not: null }, source: system } : { source: system }),
            id: { notIn: seen },
            ...(options.term ? { course: { term: options.term } } : {}),
            ...(scope ? { startDate: { lt: scope.to }, endDate: { gte: scope.from } } : {}),
          },
          include: { course: true },
        });
        if (options.prune) {
          await db.meeting.deleteMany({ where: { id: { in: stale.map((meeting) => meeting.id) } } });
          // Restrict cleanup to the imported source's courses; preserve user-created empty courses.
          await db.course.deleteMany({ where: { meetings: { none: {} }, sourceIdentities: { some: { system } }, ...(options.term ? { term: options.term } : {}) } });
          result.pruned.meetings = stale.length;
        } else result.missing = stale.map((meeting) => courseLabel(meeting.course));
        if (events) await importBookings(db, events, roomBySpace, result, options.prune ?? false, scope, system, context);
        await context.onImported?.(db, result);
      }, { isolationLevel: "Serializable", maxWait: 10000, timeout: 60000 });
      return result;
    },
    (r) => ({
      ok: r.errors.length === 0,
      message:
        `${r.created.length} created, ${r.updated.length} updated, ${r.unchanged} unchanged, ${r.keptLocal.length} kept local, ` +
        `${r.landed.length} requested changes now in the 25Live snapshot, ${r.matchedPlans.length} planned sections linked, ` +
        `${r.bookings.created + r.bookings.updated + r.bookings.unchanged} bookings, ${r.errors.length} errors`,
    }),
  );
}

function snapshotProvenance(context: ImportContext, externalId: string): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (!context.sourceSnapshot) return Prisma.DbNull;
  const { kind, filename, digest, importedAt, rowsByExternalId } = context.sourceSnapshot;
  const sourceRowNumbers = rowsByExternalId[externalId];
  if (!sourceRowNumbers?.length) throw new Error("The department table row mapping is missing. No partial import was accepted.");
  return { kind, filename, digest, importedAt, sourceRowNumbers };
}

async function resolveCourse(db: Prisma.TransactionClient, meeting: ImportedMeeting, protectLocalCourse = false, system: ImportedSource = "TWENTYFIVE_LIVE") {
  const identities = sectionIdentities(meeting);
  const aliases = await db.courseSourceIdentity.findMany({
    where: system === "DEPARTMENT_TABLE" ? { OR: [
      { system, externalId: { in: identities.map((identity) => identity.externalId) } },
      // Class Numbers are scoped to the same UNC term across approved source formats.
      // A known combined-section alias must trigger review rather than create a duplicate course.
      { term: meeting.term, classNumber: { in: identities.flatMap((identity) => identity.classNumber ? [identity.classNumber] : []) } },
    ] } : { system, externalId: { in: identities.map((identity) => identity.externalId) } },
  });
  const existing = await db.course.findMany({
    where: { OR: [
      ...identities.map((identity) => ({ term: identity.term, code: identity.code, section: identity.section })),
      ...identities.filter((identity) => identity.classNumber !== null).map((identity) => ({ term: identity.term, classNumber: identity.classNumber })),
      ...aliases.map((alias) => ({ id: alias.courseId })),
    ] },
  });
  if (existing.length > 1) throw new Error(`25Live class ${meeting.term}/${meeting.classNumber ?? meeting.code} matches multiple stored courses. Review the section aliases before importing.`);
  const old = existing[0];
  if (old?.classNumber && !identities.some((identity) => identity.classNumber === old.classNumber)) {
    throw new Error(`25Live section ${meeting.code}.${meeting.section} has a different Class Number from the stored course. Review the identities before importing.`);
  }
  const locallyEdited = old && protectLocalCourse && await db.meeting.findFirst({ where: { courseId: old.id, source: "LOCAL" }, select: { id: true } });
  const data = {
    term: meeting.term, classNumber: meeting.classNumber, code: meeting.code, section: meeting.section,
    title: locallyEdited ? old.title : meeting.title, instructorName: locallyEdited ? old.instructorName : meeting.instructorName ?? old?.instructorName ?? null, expectedEnrollment: locallyEdited ? old.expectedEnrollment : meeting.expectedEnrollment,
  };
  const course = old
    ? await db.course.update({ where: { id: old.id }, data })
    : await db.course.create({ data });
  for (const identity of identities) {
    await db.courseSourceIdentity.upsert({
      where: { system_externalId: { system, externalId: identity.externalId } },
      create: { ...identity, courseId: course.id, system },
      update: { courseId: course.id, ...identity },
    });
  }
  return course;
}

async function saveReservationAlias(db: Prisma.TransactionClient, courseId: string, meetingId: string, meeting: ImportedMeeting, system: ImportedSource = "TWENTYFIVE_LIVE") {
  const externalId = reservationIdentity(meeting.term, meeting.externalId);
  const existing = await db.courseSourceIdentity.findUnique({ where: { system_externalId: { system, externalId } } });
  if (existing && (existing.courseId !== courseId || (existing.meetingId && existing.meetingId !== meetingId))) {
    throw new Error("The source reservation is already mapped to another course meeting. Review the identities before importing.");
  }
  const data = { courseId, meetingId, term: meeting.term, classNumber: meeting.classNumber, code: meeting.code, section: meeting.section };
  await db.courseSourceIdentity.upsert({
    where: { system_externalId: { system, externalId } },
    create: { ...data, system, externalId },
    update: data,
  });
}

/**
 * Mirrors 25Live's non-course bookings like the Google Calendar pull does: add new ones, update changed
 * ones in place (a booking cancelled in this app stays cancelled), and drop ones that are gone only with `prune`.
 */
async function importBookings(
  db: Prisma.TransactionClient,
  events: TwentyFiveLiveEvent[],
  roomBySpace: Map<number, Room>,
  result: ImportResult,
  prune: boolean,
  scope: { from: Date; to: Date } | null = null,
  system: ImportedSource = "TWENTYFIVE_LIVE",
  context: ImportContext = {},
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
      source: system,
      sourceImport: snapshotProvenance(context, e.external_id),
      externalId: e.external_id,
      lastSyncedAt: now,
    });
  }

  const existing = await db.roomReservation.findMany({ where: { source: system, ...(scope ? { startDate: { gte: scope.from, lt: scope.to } } : {}) } });
  const key = (r: { roomId: string; externalId: string }) => `${r.roomId}|${r.externalId}`;
  const byKey = new Map(existing.map((r) => [key(r), r]));
  const seen = new Set(rows.map(key));
  const fields = ["title", "description", "organizer", "startMinute", "endMinute"] as const;
  const changed = rows.filter((row) => {
    const old = byKey.get(key(row));
    return old && fields.some((f) => (old[f] ?? null) !== (row[f] ?? null));
  });
  const gone = existing.filter((r) => !seen.has(key(r)));

  await Promise.all([
    ...(prune ? [db.roomReservation.deleteMany({ where: { id: { in: gone.map((r) => r.id) } } })] : []),
    db.roomReservation.createMany({ data: rows.filter((row) => !byKey.has(key(row))), skipDuplicates: true }),
    ...changed.map((row) => db.roomReservation.update({ where: { id: byKey.get(key(row))!.id }, data: row })),
    db.roomReservation.updateMany({ where: { source: system, ...(scope ? { id: { in: existing.filter((row) => seen.has(key(row))).map((row) => row.id) } } : {}) }, data: { lastSyncedAt: now } }),
  ]);
  result.bookings = {
    created: rows.filter((row) => !byKey.has(key(row))).length,
    updated: changed.length,
    unchanged: rows.length - changed.length - rows.filter((row) => !byKey.has(key(row))).length,
    missing: prune ? 0 : gone.length,
  };
  if (prune) result.pruned.bookings = gone.length;
}
