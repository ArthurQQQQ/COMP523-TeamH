import { courseLabel } from "@/services/labels";
import { calendarMismatches, loadOccupants, standaloneReservations, type Occupant } from "@/services/occupancy";
import { prisma } from "./prisma";
import { checkCapacity, findConflicts, formatTimeRange, sharedMeetingDates, WEEKDAYS, type Weekday } from "./scheduling";

/** Everything the schedule views need, with conflicts and capacity issues precomputed and labeled. */
export async function getSchedule(term?: string) {
  const [rooms, meetings, allReservations, occupants, lastSyncs] = await Promise.all([
    prisma.room.findMany({ orderBy: { name: "asc" } }),
    prisma.meeting.findMany({
      where: term ? { course: { term } } : undefined,
      include: { course: true, room: true },
      orderBy: [{ course: { code: "asc" } }, { startMinute: "asc" }],
    }),
    prisma.roomReservation.findMany({ include: { room: true }, orderBy: { startDate: "asc" } }),
    loadOccupants(),
    prisma.syncRun.findMany({ where: { status: "SUCCESS" }, orderBy: { finishedAt: "desc" }, distinct: ["system"] }),
  ]);

  const reservations = standaloneReservations(allReservations, meetings);
  const labelById = new Map(occupants.map((o) => [o.id, o.label]));
  const roomNameById = new Map(rooms.map((r) => [r.id, r.name]));

  const conflicts = findConflicts(occupants).map((c) => ({
    ...c,
    label: labelById.get(c.meetingId)!,
    otherLabel: labelById.get(c.otherMeetingId)!,
    roomName: roomNameById.get(c.roomId)!,
  }));
  const capacityIssues = meetings
    .map((m) => checkCapacity(m.id, m.room, m.course.expectedEnrollment))
    .filter((issue) => issue !== null)
    .map((issue) => ({ ...issue, label: labelById.get(issue.meetingId)!, roomName: roomNameById.get(issue.roomId)! }));
  const conflictGroups = groupConflicts(conflicts, new Map(occupants.map((o) => [o.id, o])));
  const unassigned = meetings.filter((m) => !m.roomId).map((m) => ({ meetingId: m.id, label: courseLabel(m.course) }));

  // The calendar has a course at another time or room than 25Live. Calendar bookings are one row per
  // date, so one wrong weekly event shows up once per week: report each (course, event) pair once.
  // Checked against every term's meetings, since calendar rows aren't tied to a term.
  const allMeetings = term ? await prisma.meeting.findMany({ include: { course: true, room: true } }) : meetings;
  const mismatchMap = new Map<string, CalendarMismatch>();
  for (const { reservation: r, meeting: m } of calendarMismatches(allReservations, allMeetings)) {
    const key = [m.id, r.roomId, r.title, r.startMinute, r.endMinute].join("|");
    const found = mismatchMap.get(key);
    if (found) {
      found.calendarDays = WEEKDAYS.filter((d) => found.calendarDays.includes(d) || r.days.includes(d));
      found.reservationIds.push(r.id);
      continue;
    }
    mismatchMap.set(key, {
      meetingId: m.id,
      label: courseLabel(m.course),
      calendarTitle: r.title,
      calendarRoom: r.room.name,
      calendarDays: r.days,
      calendarTime: formatTimeRange(r.startMinute, r.endMinute),
      scheduleRoom: m.room?.name ?? null,
      scheduleDays: m.days,
      scheduleTime: formatTimeRange(m.startMinute, m.endMinute),
      reservationIds: [r.id],
    });
  }
  const mismatches = [...mismatchMap.values()].filter((x) => !term || meetings.some((m) => m.id === x.meetingId));

  return { rooms, meetings, reservations, conflicts, conflictGroups, capacityIssues, unassigned, calendarMismatches: mismatches, lastSyncs };
}

/** Google Calendar has a course at a different time or room than our schedule (25Live). */
export interface CalendarMismatch {
  meetingId: string;
  label: string;
  calendarTitle: string;
  calendarRoom: string;
  calendarDays: Weekday[];
  calendarTime: string;
  scheduleRoom: string | null;
  scheduleDays: Weekday[];
  scheduleTime: string;
  /** Every date's row of the calendar event. */
  reservationIds: string[];
}

export interface ConflictSideInfo {
  label: string;
  kind: "course" | "reservation";
  /** The course meeting, or every clashing date of the booking. */
  ids: string[];
  days: Weekday[];
  startMinute: number;
  endMinute: number;
}

export interface ConflictGroup {
  key: string;
  roomId: string;
  roomName: string;
  label: string;
  otherLabel: string;
  time: string;
  days: Weekday[];
  /** Actual dates on which these two occupancies overlap. */
  dates: Date[];
  /** Same title at the same time: most likely the same thing booked twice. */
  duplicate: boolean;
  meetingIds: string[];
  sides: [ConflictSideInfo, ConflictSideInfo];
}

/**
 * Calendar bookings are stored one row per date, so one recurring clash shows up once per week.
 * Collapse those into one entry per pair of bookings (per pair of series).
 */
function groupConflicts(
  conflicts: { meetingId: string; otherMeetingId: string; roomId: string; roomName: string; label: string; otherLabel: string; days: Weekday[] }[],
  byId: Map<string, Occupant>,
): ConflictGroup[] {
  const groups = new Map<string, ConflictGroup>();
  const side = (o: Occupant): ConflictSideInfo => ({ label: o.label, kind: o.kind, ids: [], days: [], startMinute: o.startMinute, endMinute: o.endMinute });
  for (const c of conflicts) {
    const a = byId.get(c.meetingId)!;
    const b = byId.get(c.otherMeetingId)!;
    const [first, second] = a.label < b.label || (a.label === b.label && a.seriesKey <= b.seriesKey) ? [a, b] : [b, a];
    const time = formatTimeRange(first.startMinute, first.endMinute);
    const key = [c.roomName, first.seriesKey, second.seriesKey, time].join("|");
    const group = groups.get(key) ?? {
      key,
      roomId: c.roomId,
      roomName: c.roomName,
      label: first.label,
      otherLabel: second.label,
      time,
      days: [],
      dates: [],
      duplicate: first.label === second.label && first.startMinute === second.startMinute && first.endMinute === second.endMinute,
      meetingIds: [],
      sides: [side(first), side(second)],
    };
    group.days = WEEKDAYS.filter((d) => group.days.includes(d) || c.days.includes(d));
    for (const [s, o] of [[group.sides[0], first], [group.sides[1], second]] as const) {
      if (!s.ids.includes(o.id)) s.ids.push(o.id);
      s.days = WEEKDAYS.filter((d) => s.days.includes(d) || o.days.includes(d));
    }
    const knownDates = new Set(group.dates.map((date) => date.toISOString().slice(0, 10)));
    for (const date of sharedMeetingDates(a, b)) {
      if (!knownDates.has(date)) group.dates.push(new Date(`${date}T00:00:00Z`));
    }
    group.meetingIds.push(a.id, b.id);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, dates: g.dates.sort((x, y) => x.getTime() - y.getTime()), meetingIds: [...new Set(g.meetingIds)] }))
    .sort((x, y) => Number(x.duplicate) - Number(y.duplicate) || x.roomName.localeCompare(y.roomName) || x.label.localeCompare(y.label));
}

export type ScheduleData = Awaited<ReturnType<typeof getSchedule>>;
