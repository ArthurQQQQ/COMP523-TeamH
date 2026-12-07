// Planner: the department's term plan, edited here instead of in a spreadsheet. Every row is a course
// meeting, so the conflict and capacity checks, the calendars and the change log all apply to plans too.
import type { Course, Meeting, Prisma, Room } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  changeRequestText,
  campusRoomKey as campusKey,
  compareTerms,
  effectiveStatus,
  parsePlanSheet,
  PLAN_STATUS_LABEL,
  planDifferences,
  readLive,
  readSheetRoom,
  readSheetStatus,
  type PlanDifference,
  type PlanSlot,
  type PlanStatus,
} from "@/lib/plan";
import { checkCapacity, conflictsForProposal, formatDays, meetingDatesFor, meetingsConflict, formatTimeRange, toDateString, weekdayOf, WEEKDAYS, type Weekday } from "@/lib/scheduling";
import { ServiceError } from "./errors";
import { courseLabel } from "./labels";
import { loadOccupants } from "./occupancy";
import { isISODate } from "@/lib/planner-validation";
import { withRoomOccupancyWrite } from "./occupancy-write";
import { getCalendarClient } from "@/integrations/google-calendar";
import { integrationMode } from "@/integrations/types";
import { pushMeetingsToCalendar, removeMeetingEvents } from "./google-calendar-sync";
import { syncSheet, type SheetSyncResult } from "./sheet-sync";
import { syncTwentyFiveLiveReservationsToCalendar, type TwentyFiveLiveHoldSyncResult } from "./twentyfive-live-calendar-sync";

type MeetingRow = Meeting & { course: Course; room: Room | null };

export interface SectionInput {
  term: string;
  code: string;
  section: string;
  title: string;
  instructorName: string | null;
  expectedEnrollment: number;
  roomId: string | null;
  /** A pre-assigned campus classroom outside our buildings ("Carroll 0111"); ignored when roomId is set. */
  campusRoom?: string | null;
  days: Weekday[];
  startMinute: number;
  endMinute: number;
  startDate: string;
  endDate: string;
  planStatus: PlanStatus;
  planNote: string | null;
}

export interface SectionCheck {
  conflicts: { with: string; days: Weekday[] }[];
  capacity: { capacity: number; expectedEnrollment: number } | null;
  /** What differs from 25Live; empty if it matches or 25Live doesn't have it. */
  differences: PlanDifference[];
  /** True when 25Live has this meeting at all. */
  inLive: boolean;
  status: PlanStatus;
}

export interface SaveResult {
  saved: boolean;
  id: string | null;
  check: SectionCheck;
  calendarSync?: { ok: boolean; message: string };
  sheetSync?: SheetSyncResult;
}

const calendarWritable = () => {
  try {
    return integrationMode("GOOGLE_CALENDAR_MODE") !== "off" && getCalendarClient().canWrite;
  } catch {
    return false;
  }
};

/**
 * Keeps the room calendars in step with the plan. A section that is Confirmed or further along goes on
 * its room's Google Calendar when it is added, moved, or leaves Draft; a section back in Draft comes off
 * (only events this app created; a department event it updated stays). Drafts are never written.
 */
async function syncSectionToCalendar(
  meeting: { id: string; externalId: string | null; googleEventId: string | null; planStatus: PlanStatus },
  before: { roomId: string | null; days: Weekday[]; startMinute: number; endMinute: number; startDate: Date; endDate: Date; meetingDates: string[]; excludedDates: string[]; planStatus: PlanStatus } | null,
  slotChanged: boolean,
): Promise<{ ok: boolean; message: string } | undefined> {
  const draft = meeting.planStatus === "DRAFT";
  const wantsPush = !draft && (slotChanged || !before || before.planStatus === "DRAFT");
  const wantsRemove = draft && Boolean(meeting.googleEventId);
  if (!wantsPush && !wantsRemove) return undefined;
  if (!calendarWritable()) {
    return wantsPush ? { ok: true, message: "Google Calendar writes are off, so the room calendar was not changed." } : undefined;
  }
  try {
    if (wantsRemove) {
      const r = await removeMeetingEvents([meeting]);
      await prisma.meeting.update({ where: { id: meeting.id }, data: { googleEventId: null } });
      return { ok: true, message: r.removed ? "Back to Draft: removed its Google Calendar event." : "Back to Draft: the department's calendar event was left as it is." };
    }
    const previous = before ? new Map([[meeting.id, {
      roomId: before.roomId, days: before.days, startMinute: before.startMinute, endMinute: before.endMinute,
      startDate: before.startDate, endDate: before.endDate, meetingDates: before.meetingDates, excludedDates: before.excludedDates,
    }]]) : undefined;
    const p = await pushMeetingsToCalendar([meeting.id], { previous });
    if (p.failures.length) return { ok: false, message: `Saved, but Google Calendar wasn't updated: ${p.failures[0]}` };
    const where = `(${p.mode})`;
    if (p.adopted.length) return { ok: true, message: `Updated the department's Google Calendar event ${p.adopted[0].replace(/^\S+ \S+ /, "")} ${p.moved.length ? "and moved it to the new room's calendar " : ""}${where}.` };
    if (p.created.length) return { ok: true, message: `Added to the room's Google Calendar ${where}.` };
    if (p.moved.length) return { ok: true, message: `Moved to the new room's Google Calendar ${where}.` };
    if (p.updated.length) return { ok: true, message: `Updated the Google Calendar event ${where}.` };
    if (p.removed.length) return { ok: true, message: `No room in our buildings now, so its Google Calendar event was removed ${where}.` };
    if (p.skipped.length) return { ok: true, message: `Not on Google Calendar: ${p.skipped[0].replace(/^[^:]+: /, "")}.` };
    return { ok: true, message: `Google Calendar already matches ${where}.` };
  } catch (err) {
    return { ok: false, message: `Saved, but Google Calendar wasn't updated: ${(err as Error).message}` };
  }
}

type SlotSource = { room: { name: string } | null; campusRoom?: string | null; days: Weekday[]; startMinute: number; endMinute: number; startDate: Date; endDate: Date };

export function slotOf(m: SlotSource): PlanSlot {
  return {
    roomName: m.room?.name ?? m.campusRoom ?? null,
    days: m.days,
    startMinute: m.startMinute,
    endMinute: m.endMinute,
    startDate: toDateString(m.startDate),
    endDate: toDateString(m.endDate),
  };
}

/** Terms that have courses, oldest first. */
export async function planTerms(): Promise<string[]> {
  const rows = await prisma.course.findMany({ distinct: ["term"], select: { term: true } });
  return rows.map((r) => r.term).sort(compareTerms);
}

/** The same campus room however it was typed: "Carroll 0111", "carroll  0111". */
export { campusRoomKey as campusKey } from "@/lib/plan";

/** Planned sections in a campus room. We don't see that room's other bookings, only our own sections. */
async function campusOccupants(campusRoom: string, excludeMeetingId?: string, database: Prisma.TransactionClient = prisma) {
  const key = campusKey(campusRoom);
  const meetings = await database.meeting.findMany({ where: { roomId: null, campusRoom: { not: null }, id: excludeMeetingId ? { not: excludeMeetingId } : undefined }, include: { course: true } });
  return meetings.filter((m) => campusKey(m.campusRoom!) === key).map((m) => ({ ...m, roomId: key, label: courseLabel(m.course) }));
}

/** Checks a proposed section against everything else; nothing is saved. */
async function checkSection(input: SectionInput, existing: MeetingRow | null, database: Prisma.TransactionClient = prisma): Promise<SectionCheck> {
  if (input.endMinute <= input.startMinute) throw new ServiceError("End time must be after start time.");
  assertDateRange(input.startDate, input.endDate);
  if (!input.days.length || input.days.some((day) => !WEEKDAYS.includes(day))) throw new ServiceError("Pick at least one valid day.");
  const room = input.roomId ? await database.room.findUnique({ where: { id: input.roomId } }) : null;
  if (input.roomId && !room) throw new ServiceError("Room not found.");

  const campusRoom = input.roomId ? null : input.campusRoom?.trim() || null;
  const id = existing?.id ?? "proposed";
  const slot = {
    id,
    roomId: input.roomId ?? (campusRoom ? campusKey(campusRoom) : null),
    days: input.days,
    startMinute: input.startMinute,
    endMinute: input.endMinute,
    startDate: new Date(`${input.startDate}T00:00:00Z`),
    endDate: new Date(`${input.endDate}T00:00:00Z`),
    ...sectionRecurrence(input, existing),
  };
  const occupants = input.roomId
    ? await loadOccupants({ roomId: input.roomId, excludeMeetingId: existing?.id }, database)
    : campusRoom
      ? await campusOccupants(campusRoom, existing?.id, database)
      : [];
  const labelById = new Map(occupants.map((o) => [o.id, o.label]));
  // A booking stored one row per date clashes once per date; name it once.
  const seen = new Set<string>();
  const conflicts = conflictsForProposal(slot, occupants)
    .map((c) => ({ with: labelById.get(c.otherMeetingId)!, days: c.days }))
    .filter((c) => !seen.has(c.with) && seen.add(c.with))
    .sort((a, b) => a.with.localeCompare(b.with));
  const capacityIssue = checkCapacity(id, room, input.expectedEnrollment);

  const live = readLive(existing?.live);
  const differences = planDifferences(slotOf({ ...slot, room, campusRoom }), live);
  return {
    conflicts,
    capacity: capacityIssue ? { capacity: capacityIssue.capacity, expectedEnrollment: capacityIssue.expectedEnrollment } : null,
    differences,
    inLive: Boolean(live),
    status: effectiveStatus(input.planStatus, Boolean(live), differences),
  };
}

function describe(m: { days: Weekday[]; startMinute: number; endMinute: number; room: { name: string } | null; campusRoom?: string | null }) {
  return `${formatDays(m.days)} ${formatTimeRange(m.startMinute, m.endMinute)}, ${m.room?.name ?? m.campusRoom ?? "Registrar assigns"}`;
}

function assertDateRange(start: string, end: string) {
  if (!isISODate(start) || !isISODate(end)) throw new ServiceError("Use valid calendar dates (YYYY-MM-DD).");
  if (end < start) throw new ServiceError("The last class day is before the first.");
  if ((Date.parse(end) - Date.parse(start)) / 86_400_000 >= 366) throw new ServiceError("A term plan may span at most 366 days.");
}

/** Preserve source occurrences unless staff explicitly select another weekly pattern/range. */
function sectionRecurrence(input: SectionInput, existing: MeetingRow | null) {
  const sameDays = existing && WEEKDAYS.every((day) => existing.days.includes(day) === input.days.includes(day));
  if (existing && sameDays && toDateString(existing.startDate) === input.startDate && toDateString(existing.endDate) === input.endDate) {
    return { meetingDates: existing.meetingDates, excludedDates: existing.excludedDates };
  }
  const excludedDates = (existing?.excludedDates ?? []).filter((date) => date >= input.startDate && date <= input.endDate && input.days.includes(weekdayOf(new Date(`${date}T00:00:00Z`))));
  const meetingDates = meetingDatesFor({ startDate: input.startDate, endDate: input.endDate, days: input.days, excludedDates });
  if (!meetingDates.length) throw new ServiceError("The selected weekdays have no remaining meeting dates in this date range.");
  return { meetingDates, excludedDates };
}

const roomLockKey = (slot: { roomId: string | null; campusRoom?: string | null }) => slot.roomId ?? (slot.campusRoom ? campusKey(slot.campusRoom) : null);
type SaveOptions = { actor: string; dryRun?: boolean; syncSheet?: boolean; syncCalendar?: boolean };

/**
 * Adds a section (no `id`) or changes one. Conflicts don't block saving a draft, because rearranging a
 * plan often passes through one (swapping two rooms); they block marking it Confirmed or requested.
 */
export async function saveSection(id: string | null, input: SectionInput, options: SaveOptions): Promise<SaveResult> {
  assertDateRange(input.startDate, input.endDate);
  const observed = id ? await prisma.meeting.findUnique({ where: { id }, include: { course: true, room: true } }) : null;
  if (id && !observed) throw new ServiceError("Section not found.", 404);
  const lockedRooms = [observed ? roomLockKey(observed) : null, roomLockKey(input)];
  const execute = async (database: Prisma.TransactionClient, existing: MeetingRow | null) => {
    if (existing && (existing.course.term !== input.term || existing.course.code !== input.code || existing.course.section !== input.section)) {
      throw new ServiceError("Term, course and section can't be changed. Add a new section instead.");
    }
    if (!/^[A-Z]{2,5} \d{2,3}[A-Z]?$/.test(input.code)) throw new ServiceError('Course must look like "COMP 523".');
    if (!input.section.trim()) throw new ServiceError("Section is required.");
    const check = await checkSection(input, existing, database);
    const result: SaveResult = { saved: false, id, check };
    if (options.dryRun) return { result, saved: null, existing, slotChanged: false };
    if (check.conflicts.length && (check.status === "CONFIRMED" || check.status === "CHANGE_REQUESTED")) {
      throw new ServiceError(`Resolve the conflict with ${check.conflicts[0].with} before marking this ${check.status === "CONFIRMED" ? "Confirmed" : "requested"}.`, 409, result);
    }
    const courseKey = { term: input.term, code: input.code, section: input.section.trim() };
    const courseData = { title: input.title.trim(), instructorName: input.instructorName?.trim() || null, expectedEnrollment: input.expectedEnrollment };
    const recurrence = sectionRecurrence(input, existing);
    const meetingData = {
      roomId: input.roomId,
      campusRoom: input.roomId ? null : input.campusRoom?.trim() || null,
      days: WEEKDAYS.filter((day) => input.days.includes(day)),
      startMinute: input.startMinute,
      endMinute: input.endMinute,
      startDate: new Date(`${input.startDate}T00:00:00Z`),
      endDate: new Date(`${input.endDate}T00:00:00Z`),
      ...recurrence,
      planStatus: check.status,
      planNote: input.planNote?.trim() || null,
      source: check.inLive && !check.differences.length ? ("TWENTYFIVE_LIVE" as const) : ("LOCAL" as const),
    };
    const room = input.roomId ? await database.room.findUnique({ where: { id: input.roomId } }) : null;
    const after = { ...meetingData, room };
    const logs: { field: string; oldValue: string | null; newValue: string | null }[] = [];
    if (existing) {
      if (describe(existing) !== describe(after)) logs.push({ field: "plan", oldValue: describe(existing), newValue: describe(after) });
      if (existing.planStatus !== check.status) logs.push({ field: "status", oldValue: existing.planStatus, newValue: check.status });
      if ((existing.planNote ?? null) !== meetingData.planNote) logs.push({ field: "note", oldValue: existing.planNote, newValue: meetingData.planNote });
      for (const field of ["title", "instructorName", "expectedEnrollment"] as const) {
        if (String(existing.course[field] ?? "") !== String(courseData[field] ?? "")) logs.push({ field, oldValue: String(existing.course[field] ?? ""), newValue: String(courseData[field] ?? "") });
      }
      if (existing.meetingDates.join("|") !== recurrence.meetingDates.join("|") || existing.excludedDates.join("|") !== recurrence.excludedDates.join("|")) {
        logs.push({ field: "meetingDates", oldValue: existing.meetingDates.join("|"), newValue: recurrence.meetingDates.join("|") });
      }
    }
    const course = await database.course.upsert({ where: { term_code_section: courseKey }, create: { ...courseKey, ...courseData }, update: courseData });
    const saved = existing
      ? await database.meeting.update({ where: { id: existing.id }, data: meetingData })
      : await database.meeting.create({ data: { ...meetingData, courseId: course.id } });
    if (existing && logs.length) await database.changeLog.createMany({ data: logs.map((log) => ({ ...log, meetingId: saved.id, changedBy: options.actor })) });
    if (!existing) await database.changeLog.create({ data: { meetingId: saved.id, field: "plan", oldValue: null, newValue: `Added ${courseLabel(course)}: ${describe(after)}`, changedBy: options.actor } });
    result.saved = true;
    result.id = saved.id;
    const slotChanged = !existing || describe(existing) !== describe(after) || toDateString(existing.startDate) !== input.startDate || toDateString(existing.endDate) !== input.endDate || existing.meetingDates.join("|") !== recurrence.meetingDates.join("|");
    return { result, saved, existing, slotChanged };
  };
  const outcome = options.dryRun
    ? await execute(prisma, observed)
    : await withRoomOccupancyWrite(lockedRooms, async (database) => {
      const current = id ? await database.meeting.findUnique({ where: { id }, include: { course: true, room: true } }) : null;
      if (id && !current) throw new ServiceError("Section not found.", 404);
      if (current && !lockedRooms.includes(roomLockKey(current))) throw new ServiceError("This section moved while it was being edited. Reload it before saving.", 409);
      return execute(database, current);
    }, id ? { kind: "meeting", id } : undefined);
  if (!outcome.saved) return outcome.result;
  // Network integrations run only after the locked local decision has committed.
  if (options.syncCalendar !== false) outcome.result.calendarSync = await syncSectionToCalendar(outcome.saved, outcome.existing, outcome.slotChanged);
  if (options.syncSheet !== false) outcome.result.sheetSync = await syncSheet();
  return outcome.result;
}

/** Deletes a section that only exists in the plan. 25Live's sections can't be deleted here. */
export async function deleteSection(id: string, options: { actor: string; syncSheet?: boolean }): Promise<{ deleted: string; sheetSync?: SheetSyncResult }> {
  const m = await prisma.meeting.findUnique({ where: { id }, include: { course: true, room: true } });
  if (!m) throw new ServiceError("Section not found.", 404);
  if (m.externalId || m.live) throw new ServiceError("This section is in 25Live. Ask the Registrar to cancel it with a change request instead.");
  const label = courseLabel(m.course);
  if (m.googleEventId && calendarWritable()) await removeMeetingEvents([m]).catch(() => undefined);
  await prisma.$transaction(async (tx) => {
    await tx.changeLog.create({ data: { field: "plan", oldValue: `${label}: ${describe(m)}`, newValue: `Deleted ${label} (${m.course.term})`, changedBy: options.actor } });
    await tx.meeting.delete({ where: { id } });
    await tx.course.deleteMany({ where: { id: m.courseId, meetings: { none: {} } } });
  });
  return { deleted: label, sheetSync: options.syncSheet !== false ? await syncSheet() : undefined };
}

/**
 * Starts a new term's plan from an earlier term: same courses, days, times and rooms, on the new
 * term's dates, as Drafts. Sections the new term already has are skipped.
 */
export async function copyTerm(
  input: { from: string; to: string; startDate: string; endDate: string; keepRooms: boolean },
  options: { actor: string },
): Promise<{ to: string; created: number; skipped: number; sheetSync?: SheetSyncResult }> {
  assertDateRange(input.startDate, input.endDate);
  if (input.from === input.to) throw new ServiceError("Pick a different term to copy into.");
  if (input.endDate <= input.startDate) throw new ServiceError("The last class day must be after the first.");
  const meetings = await prisma.meeting.findMany({ where: { course: { term: input.from } }, include: { course: true }, orderBy: { createdAt: "asc" } });
  if (!meetings.length) throw new ServiceError(`${input.from} has no sections to copy.`);
  const existing = new Set((await prisma.course.findMany({ where: { term: input.to }, select: { code: true, section: true } })).map((c) => `${c.code}|${c.section}`));

  let created = 0;
  let skipped = 0;
  await prisma.$transaction(
    async (tx) => {
      const courseIds = new Map<string, string>();
      for (const m of meetings) {
        const key = `${m.course.code}|${m.course.section}`;
        if (existing.has(key)) {
          skipped++;
          continue;
        }
        let courseId = courseIds.get(key);
        if (!courseId) {
          const c = await tx.course.create({
            data: { term: input.to, code: m.course.code, section: m.course.section, title: m.course.title, instructorName: m.course.instructorName, expectedEnrollment: m.course.expectedEnrollment },
          });
          courseId = c.id;
          courseIds.set(key, courseId);
        }
        const copy = await tx.meeting.create({
          data: {
            courseId,
            roomId: input.keepRooms ? m.roomId : null,
            // Pre-assigned campus rooms carry over from term to term.
            campusRoom: m.campusRoom,
            days: m.days,
            startMinute: m.startMinute,
            endMinute: m.endMinute,
            startDate: new Date(`${input.startDate}T00:00:00Z`),
            endDate: new Date(`${input.endDate}T00:00:00Z`),
            source: "LOCAL",
            planStatus: "DRAFT",
          },
        });
        await tx.changeLog.create({ data: { meetingId: copy.id, field: "plan", oldValue: null, newValue: `Copied from ${input.from}`, changedBy: options.actor } });
        created++;
      }
    },
    { timeout: 60_000 },
  );
  return { to: input.to, created, skipped, sheetSync: await syncSheet() };
}

/**
 * The text of a change request for the Registrar, for the chosen sections. With `markRequested`, those
 * sections become "25Live change requested". Sections with a conflict or with nothing to change are
 * left out and listed in `skipped`.
 */
export async function prepareChangeRequest(
  ids: string[],
  options: { actor: string; markRequested?: boolean },
): Promise<{ text: string; included: string[]; skipped: { label: string; reason: string }[]; sheetSync?: SheetSyncResult }> {
  const meetings = await prisma.meeting.findMany({ where: { id: { in: ids } }, include: { course: true, room: true } });
  const included: MeetingRow[] = [];
  const skipped: { label: string; reason: string }[] = [];
  for (const m of meetings.sort((a, b) => courseLabel(a.course).localeCompare(courseLabel(b.course)))) {
    const label = courseLabel(m.course);
    const live = readLive(m.live);
    if (live && !planDifferences(slotOf(m), live).length) {
      skipped.push({ label, reason: "already matches 25Live" });
      continue;
    }
    const check = await checkSection(
      {
        term: m.course.term, code: m.course.code, section: m.course.section, title: m.course.title, instructorName: m.course.instructorName,
        expectedEnrollment: m.course.expectedEnrollment, roomId: m.roomId, campusRoom: m.campusRoom, days: m.days, startMinute: m.startMinute, endMinute: m.endMinute,
        startDate: toDateString(m.startDate), endDate: toDateString(m.endDate), planStatus: m.planStatus, planNote: m.planNote,
      },
      m,
    );
    if (check.conflicts.length) {
      skipped.push({ label, reason: `conflicts with ${check.conflicts[0].with}` });
      continue;
    }
    included.push(m);
  }
  if (!included.length) return { text: "", included: [], skipped };

  const text = changeRequestText(
    included.map((m) => ({
      term: m.course.term, code: m.course.code, section: m.course.section, title: m.course.title, instructor: m.course.instructorName,
      enrollment: m.course.expectedEnrollment, planned: slotOf(m), live: readLive(m.live), note: m.planNote,
    })),
    options.actor,
    new Date(),
  );
  if (!options.markRequested) return { text, included: included.map((m) => courseLabel(m.course)), skipped };

  const now = new Date();
  await prisma.$transaction([
    prisma.meeting.updateMany({ where: { id: { in: included.map((m) => m.id) } }, data: { planStatus: "CHANGE_REQUESTED", requestedAt: now } }),
    prisma.changeLog.createMany({
      data: included.map((m) => ({ meetingId: m.id, field: "status", oldValue: m.planStatus, newValue: "CHANGE_REQUESTED", changedBy: options.actor })),
    }),
  ]);
  return { text, included: included.map((m) => courseLabel(m.course)), skipped, sheetSync: await syncSheet() };
}


export interface SheetImportLine {
  line: number;
  label: string;
  action: "add" | "update" | "unchanged" | "error";
  /** What happens or happened, e.g. "room SN011 -> SN014; conflict with COMP 301-001". */
  detail: string;
}

/**
 * Brings rows copied from the department's planning sheet into a term's plan. Each row adds a section or
 * updates the one with the same course and section (its n-th meeting for the n-th row). Every row goes
 * through the same checks as an edit: a row with a conflict is saved as a Draft. Rows the sheet doesn't
 * have are left alone. With dryRun, nothing is saved and the result says what would happen.
 */
export async function importPlanSheet(
  input: { term: string; text: string; startDate?: string; endDate?: string; connectedSource?: boolean },
  options: { actor: string; dryRun?: boolean },
): Promise<{ lines: SheetImportLine[]; errors: string[]; added: number; updated: number; sheetSync?: SheetSyncResult }> {
  if ((input.startDate && !isISODate(input.startDate)) || (input.endDate && !isISODate(input.endDate))) throw new ServiceError("Use valid calendar dates (YYYY-MM-DD).");
  if (input.startDate && input.endDate) assertDateRange(input.startDate, input.endDate);
  const { rows, errors } = parsePlanSheet(input.text, undefined, input.connectedSource ? input.term : undefined);
  if (!rows.length && !errors.length) throw new ServiceError("Nothing to import: paste the sheet's rows, header row included.");

  const [rooms, termMeetings, titles] = await Promise.all([
    prisma.room.findMany({ select: { id: true, name: true } }),
    prisma.meeting.findMany({ where: { course: { term: input.term } }, include: { course: true, room: true }, orderBy: { startMinute: "asc" } }),
    prisma.course.findMany({ select: { code: true, title: true }, orderBy: { updatedAt: "desc" } }),
  ]);
  const titleOf = new Map<string, string>();
  for (const c of titles) if (!titleOf.has(c.code)) titleOf.set(c.code, c.title);
  const startDate = input.startDate || termMeetings.map((m) => toDateString(m.startDate)).sort()[0];
  const endDate = input.endDate || termMeetings.map((m) => toDateString(m.endDate)).sort().at(-1);
  if (!startDate || !endDate) throw new ServiceError("This term has no sections yet, so give its first and last day of classes.");

  const used = new Map<string, number>();
  const lines: SheetImportLine[] = [];
  // Earlier rows of this paste, so a preview also catches two pasted rows in the same room at once.
  const pasted: { label: string; slot: Parameters<typeof meetingsConflict>[0] }[] = [];
  let added = 0;
  let updated = 0;
  for (const row of rows) {
    const label = `${row.code}-${row.section}`;
    const nth = used.get(label) ?? 0;
    used.set(label, nth + 1);
    const matchingMeetings = termMeetings.filter((m) => m.course.code === row.code && m.course.section === row.section);
    if (input.connectedSource && new Set(matchingMeetings.map(m => m.courseId)).size > 1) {
      lines.push({ line: row.line, label, action: "error", detail: "Multiple courses share this section. Review the Class Number in Term Planner." });
      continue;
    }
    const existing = matchingMeetings[nth] ?? null;
    const where = readSheetRoom(row.room, rooms.map((r) => r.name));
    const roomId = where.room ? rooms.find((r) => r.name === where.room)!.id : null;
    const note = [row.todo, row.status && readSheetStatus(row.status) === "DRAFT" ? `Sheet status: ${row.status}` : ""].filter(Boolean).join("\n") || null;
    const wanted: SectionInput = {
      term: input.term,
      code: row.code,
      section: row.section,
      title: existing?.course.title ?? titleOf.get(row.code) ?? row.code,
      instructorName: row.instructor,
      expectedEnrollment: row.cap,
      roomId,
      campusRoom: where.campusRoom,
      days: row.days,
      startMinute: row.startMinute,
      endMinute: row.endMinute,
      startDate: existing ? toDateString(existing.startDate) : startDate,
      endDate: existing ? toDateString(existing.endDate) : endDate,
      planStatus: row.status ? readSheetStatus(row.status) : (existing?.planStatus ?? "DRAFT"),
      planNote: existing && !note ? existing.planNote : note,
    };

    const changes: string[] = [];
    if (existing) {
      if (describe(existing) !== describe({ ...wanted, room: rooms.find((r) => r.id === roomId) ?? null })) {
        changes.push(`${describe(existing)} -> ${describe({ ...wanted, room: rooms.find((r) => r.id === roomId) ?? null })}`);
      }
      if ((existing.course.instructorName ?? null) !== wanted.instructorName) changes.push(`instructor ${existing.course.instructorName ?? "none"} -> ${wanted.instructorName ?? "none"}`);
      if (existing.course.expectedEnrollment !== wanted.expectedEnrollment) changes.push(`cap ${existing.course.expectedEnrollment} -> ${wanted.expectedEnrollment}`);
      if ((existing.planNote ?? null) !== (wanted.planNote ?? null)) changes.push("note");
      if (row.status && existing.planStatus !== wanted.planStatus && existing.planStatus !== "IN_25LIVE") changes.push(`status -> ${wanted.planStatus}`);
      if (!changes.length) {
        lines.push({ line: row.line, label, action: "unchanged", detail: "same as the plan" });
        continue;
      }
    }

    try {
      let result = await saveSection(existing?.id ?? null, wanted, { actor: options.actor, dryRun: true, syncSheet: false });
      const notes: string[] = [];
      const slot = {
        id: existing?.id ?? `row-${row.line}`,
        roomId: roomId ?? (where.campusRoom ? campusKey(where.campusRoom) : null),
        days: wanted.days,
        startMinute: wanted.startMinute,
        endMinute: wanted.endMinute,
        startDate: new Date(`${wanted.startDate}T00:00:00Z`),
        endDate: new Date(`${wanted.endDate}T00:00:00Z`),
      };
      const clashes = [...new Set([...result.check.conflicts.map((c) => c.with), ...pasted.filter((p) => meetingsConflict(slot, p.slot)).map((p) => p.label)])];
      pasted.push({ label, slot });
      if (clashes.length) {
        notes.push(`conflict with ${clashes.join(", ")}`);
        if (wanted.planStatus !== "DRAFT") {
          wanted.planStatus = "DRAFT";
          notes.push("saved as Draft");
          result = await saveSection(existing?.id ?? null, wanted, { actor: options.actor, dryRun: true, syncSheet: false });
        }
      }
      // Only the sheet's status differs, and a conflict keeps it a Draft anyway: nothing to do.
      if (existing && changes.every((c) => c.startsWith("status")) && existing.planStatus === result.check.status) {
        lines.push({ line: row.line, label, action: "unchanged", detail: notes.length ? `same as the plan (stays ${PLAN_STATUS_LABEL[result.check.status]}: ${notes[0]})` : "same as the plan" });
        continue;
      }
      if (result.check.capacity) notes.push(`cap ${result.check.capacity.expectedEnrollment} > ${result.check.capacity.capacity} seats`);
      if (where.campusRoom) notes.push(`campus room ${where.campusRoom}`);
      // Bulk: the calendar is updated when sections are saved one by one, not by an import.
      if (!options.dryRun) await saveSection(existing?.id ?? null, wanted, { actor: `${options.actor} (sheet import)`, syncSheet: false, syncCalendar: false });
      if (existing) updated++;
      else added++;
      lines.push({ line: row.line, label, action: existing ? "update" : "add", detail: [...changes, ...notes].join("; ") || "new section" });
    } catch (e) {
      lines.push({ line: row.line, label, action: "error", detail: e instanceof Error ? e.message : String(e) });
    }
  }
  const sheetSync = !options.dryRun && added + updated > 0 ? await syncSheet() : undefined;
  return { lines, errors, added, updated, sheetSync };
}

/**
 * Deletes a term's plan: every section that only exists in the plan (made here, copied, or imported from
 * the sheet). Sections 25Live has are kept, since only the Registrar can remove those.
 */
export async function deleteTermPlan(term: string, options: { actor: string }): Promise<{ term: string; deleted: number; kept: number; sheetSync?: SheetSyncResult }> {
  const meetings = await prisma.meeting.findMany({ where: { course: { term } }, include: { course: true } });
  if (!meetings.length) throw new ServiceError(`${term} has no sections.`, 404);
  const planOnly = meetings.filter((m) => !m.externalId && !m.live);
  if (!planOnly.length) throw new ServiceError(`Every section of ${term} is in 25Live, so there's nothing to delete here.`);
  const onCalendar = planOnly.filter((m) => m.googleEventId);
  if (onCalendar.length && calendarWritable()) await removeMeetingEvents(onCalendar).catch(() => undefined);
  await prisma.$transaction([
    prisma.changeLog.create({
      data: { field: "plan", oldValue: `${planOnly.length} planned section(s)`, newValue: `Deleted the ${term} plan`, changedBy: options.actor },
    }),
    prisma.meeting.deleteMany({ where: { id: { in: planOnly.map((m) => m.id) } } }),
    prisma.course.deleteMany({ where: { term, meetings: { none: {} } } }),
  ]);
  return { term, deleted: planOnly.length, kept: meetings.length - planOnly.length, sheetSync: await syncSheet() };
}

export interface TermCalendarResult {
  mode: string;
  canApply: boolean;
  /** Sections Confirmed or further along that were checked. */
  checked: number;
  created: string[];
  moved: string[];
  updated: string[];
  /** Department events that are (or would be) updated in place. */
  adopted: string[];
  unchanged: number;
  /** Not on any calendar of ours (no room, or a campus room). */
  skipped: string[];
  /** Drafts whose event (one this app added) comes off. */
  removedDrafts: number;
  failures: string[];
  roomHolds?: TwentyFiveLiveHoldSyncResult;
}

/**
 * Puts a whole term on the room calendars: every section Confirmed or further along is added, moved, or
 * updated, and Drafts this app had put on a calendar come off. With dryRun, only says what would change.
 */
export async function syncTermCalendar(term: string, options: { dryRun?: boolean; includeRoomHolds?: boolean }): Promise<TermCalendarResult> {
  if (integrationMode("GOOGLE_CALENDAR_MODE") === "off") throw new ServiceError("Google Calendar is off.", 409);
  const canApply = calendarWritable();
  if (!options.dryRun && !canApply) throw new ServiceError("Google Calendar writes are off for these room calendars.", 403);
  const meetings = await prisma.meeting.findMany({ where: { course: { term } }, select: { id: true, planStatus: true, googleEventId: true, externalId: true, startDate: true, endDate: true } });
  if (!meetings.length) throw new ServiceError(`${term} has no sections.`, 404);
  const holdRange = options.includeRoomHolds ? {
    from: meetings.map(m => toDateString(m.startDate)).sort()[0],
    to: meetings.map(m => toDateString(m.endDate)).sort().at(-1)!,
  } : undefined;
  const checkedRoomHolds = holdRange ? await syncTwentyFiveLiveReservationsToCalendar({ ...holdRange, dryRun: true }) : undefined;
  const going = meetings.filter((m) => m.planStatus !== "DRAFT");
  const drafts = meetings.filter((m) => m.planStatus === "DRAFT" && m.googleEventId);
  const push = going.length ? await pushMeetingsToCalendar(going.map((m) => m.id), { dryRun: options.dryRun }) : null;
  const removed = drafts.length ? await removeMeetingEvents(drafts, { dryRun: options.dryRun }) : { removed: 0, kept: 0 };
  if (!options.dryRun && drafts.length) await prisma.meeting.updateMany({ where: { id: { in: drafts.map((m) => m.id) } }, data: { googleEventId: null } });
  const roomHolds = holdRange && !options.dryRun
    ? await syncTwentyFiveLiveReservationsToCalendar({ ...holdRange, dryRun: false }) : checkedRoomHolds;
  return {
    mode: push?.mode ?? getCalendarClient().mode,
    canApply,
    checked: going.length,
    created: push?.created ?? [],
    moved: push?.moved ?? [],
    updated: push?.updated ?? [],
    adopted: push?.adopted ?? [],
    unchanged: push?.unchanged ?? 0,
    skipped: push?.skipped ?? [],
    removedDrafts: removed.removed,
    failures: push?.failures ?? [],
    ...(roomHolds && { roomHolds }),
  };
}
