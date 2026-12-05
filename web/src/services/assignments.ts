// FR-4 / FR-5 / FR-6 / FR-8 / FR-11: change a meeting's room or time.
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { checkCapacity, conflictsForProposal, meetingDatesFor, weekdayOf, WEEKDAYS, type CapacityIssue, type Weekday } from "@/lib/scheduling";
import { describeChanges, type FieldChange } from "./changes";
import { ServiceError } from "./errors";
import { pushMeetingsToCalendar } from "./google-calendar-sync";
import { loadOccupants } from "./occupancy";
import { withRoomOccupancyWrite } from "./occupancy-write";
import { syncSheet, type SheetSyncResult } from "./sheet-sync";
import { getCalendarClient } from "@/integrations/google-calendar";
import { isCourseMirror } from "@/lib/course-match";
import { courseLabel } from "./labels";

function getCalendarClientSafe() {
  try {
    return getCalendarClient();
  } catch {
    return null;
  }
}

export interface AssignmentChanges {
  roomId?: string | null;
  days?: Weekday[];
  startMinute?: number;
  endMinute?: number;
}

export interface AssignmentResult {
  saved: boolean;
  changes: FieldChange[];
  conflicts: { with: string; days: Weekday[] }[];
  capacityIssue: CapacityIssue | null;
  calendarSync?: { ok: boolean; message: string };
  sheetSync?: SheetSyncResult;
}

/**
 * Checks a proposed change for conflicts and capacity, then (unless `dryRun`) saves it,
 * logs it, and pushes it to Google Calendar. Throws ServiceError with status 409 on conflict.
 */
type AssignmentOptions = { actor: string; dryRun?: boolean; syncCalendar?: boolean; syncSheet?: boolean };
type CurrentMeeting = Prisma.MeetingGetPayload<{ include: { course: true; room: true } }>;

export async function assignMeeting(
  meetingId: string,
  changes: AssignmentChanges,
  options: AssignmentOptions,
): Promise<AssignmentResult> {
  const observed = await prisma.meeting.findUnique({ where: { id: meetingId }, include: { course: true, room: true } });
  if (!observed) throw new ServiceError("Meeting not found.", 404);
  const targetRoom = changes.roomId === undefined ? observed.roomId : changes.roomId;
  const lockedRooms = [observed.roomId, targetRoom];
  const previousSlot = (meeting: CurrentMeeting) => ({
    roomId: meeting.roomId, days: meeting.days, startMinute: meeting.startMinute, endMinute: meeting.endMinute,
    startDate: meeting.startDate, endDate: meeting.endDate,
    meetingDates: meeting.meetingDates, excludedDates: meeting.excludedDates,
  });
  const { result, previous } = options.dryRun
    ? { result: await checkAndSaveAssignment(prisma, observed, meetingId, changes, options), previous: previousSlot(observed) }
    : await withRoomOccupancyWrite(lockedRooms, async (database) => {
      const current = await database.meeting.findUnique({ where: { id: meetingId }, include: { course: true, room: true } });
      if (!current) throw new ServiceError("Meeting not found.", 404);
      if (!lockedRooms.includes(current.roomId)) throw new ServiceError("This course moved while it was being edited. Reload it before saving.", 409);
      return { result: await checkAndSaveAssignment(database, current, meetingId, changes, options), previous: previousSlot(current) };
    }, { kind: "meeting", id: meetingId });
  if (!result.saved) return result;

  // The local save stands even if the calendar is unreachable (NFR-3); report it separately (NFR-5).
  if (options.syncCalendar !== false && !getCalendarClientSafe()?.canWrite) {
    result.calendarSync = { ok: true, message: "Saved here. Google Calendar writes are off, so the room calendars were not changed." };
  } else if (options.syncCalendar !== false) {
    try {
      const push = await pushMeetingsToCalendar([meetingId], {
        previous: new Map([[meetingId, previous]]),
      });
      result.calendarSync = push.failures.length
        ? { ok: false, message: push.failures[0] }
        : {
            ok: true,
            message: push.adopted.length
              ? `Updated the department's Google Calendar event for it (${push.mode}).`
              : `${push.created.length ? "Created" : "Updated"} the Google Calendar event (${push.mode}).`,
          };
    } catch (err) {
      result.calendarSync = { ok: false, message: `Saved, but the Google Calendar update failed: ${(err as Error).message}` };
    }
  }
  if (options.syncSheet !== false) result.sheetSync = await syncSheet();
  return result;
}

async function checkAndSaveAssignment(
  database: Prisma.TransactionClient,
  current: CurrentMeeting,
  meetingId: string,
  changes: AssignmentChanges,
  options: AssignmentOptions,
): Promise<AssignmentResult> {
  if (changes.days && (!changes.days.length || changes.days.some((day) => !WEEKDAYS.includes(day)))) {
    throw new ServiceError("Choose at least one valid weekday.");
  }
  const daysChanged = changes.days && WEEKDAYS.some((day) => current.days.includes(day) !== changes.days!.includes(day));
  const recurrence = daysChanged ? rebuildWeekdays(current, changes.days!) : null;
  const proposed = { ...current, ...changes, ...recurrence };
  if (proposed.endMinute <= proposed.startMinute) throw new ServiceError("End time must be after start time.");
  const room = proposed.roomId ? await database.room.findUnique({ where: { id: proposed.roomId } }) : null;
  if (proposed.roomId && !room) throw new ServiceError("Room not found.");

  const occupants = proposed.roomId ? await loadOccupants({ roomId: proposed.roomId, excludeMeetingId: meetingId }, database) : [];
  const labelById = new Map(occupants.map((o) => [o.id, o.label]));
  const conflicts = conflictsForProposal(proposed, occupants).map((c) => ({ with: labelById.get(c.otherMeetingId)!, days: c.days }));
  const capacityIssue = checkCapacity(meetingId, room, current.course.expectedEnrollment);
  const fieldChanges = describeChanges({ ...current, roomName: current.room?.name ?? null }, { ...proposed, roomName: room?.name ?? null });
  const result: AssignmentResult = { saved: false, changes: fieldChanges, conflicts, capacityIssue };

  if (options.dryRun || !fieldChanges.length) return result;
  if (conflicts.length) throw new ServiceError("This change creates a room conflict.", 409, result);

  // Moving a course out of a room makes its event on that room's calendar out of date. Cancel that copy
  // here, or it would start counting as a separate booking in the old room.
  const staleCopies =
    current.roomId && current.room && proposed.roomId !== current.roomId
      ? (await database.roomReservation.findMany({ where: { roomId: current.roomId, status: "ACTIVE" } })).filter((r) =>
          isCourseMirror({ ...r, roomName: current.room!.name }, [
            {
              code: current.course.code, section: current.course.section, term: current.course.term,
              classNumber: current.course.classNumber, roomName: current.room!.name,
              days: current.days, startMinute: current.startMinute, endMinute: current.endMinute,
              startDate: current.startDate, endDate: current.endDate,
              meetingDates: current.meetingDates, excludedDates: current.excludedDates,
            },
          ]),
        )
      : [];

  for (const reservation of staleCopies) {
    await database.roomReservation.update({
      where: { id: reservation.id },
      data: { status: "CANCELLED", changes: { create: { field: "status", oldValue: "Active", newValue: `Cancelled: ${courseLabel(current.course)} moved out of ${current.room!.name}`, changedBy: options.actor } } },
    });
  }
  await database.changeLog.createMany({ data: [
    ...fieldChanges.map((change) => ({ ...change, meetingId, changedBy: options.actor })),
    ...(recurrence ? [{
      field: "meetingDates", oldValue: meetingDatesFor(current).join("|"),
      newValue: `Weekly dates selected by administrator: ${recurrence.meetingDates.join("|")}`,
      meetingId, changedBy: options.actor,
    }] : []),
  ] });
  // Once edited here, preserve the existing local-over-import behavior.
  await database.meeting.update({ where: { id: meetingId }, data: { ...changes, ...recurrence, source: "LOCAL" } });
  result.saved = true;
  return result;
}

/** A weekday edit creates the administrator's new weekly pattern inside the existing term. */
function rebuildWeekdays(current: { startDate: Date; endDate: Date; excludedDates?: string[] }, days: Weekday[]) {
  const normalized = WEEKDAYS.filter((day) => days.includes(day));
  const excludedDates = (current.excludedDates ?? []).filter((date) => normalized.includes(weekdayOf(new Date(`${date}T00:00:00Z`))));
  const meetingDates = meetingDatesFor({ startDate: current.startDate, endDate: current.endDate, days: normalized, excludedDates });
  if (!meetingDates.length) throw new ServiceError("The selected weekdays have no remaining meeting dates in this date range.");
  return { days: normalized, meetingDates, excludedDates };
}
