import type { Course, Meeting, Prisma, Room, RoomReservation } from "@prisma/client";
import { findCalendarMismatches, isCourseMirror, type CourseSlot } from "@/lib/course-match";
import { prisma } from "@/lib/prisma";
import { seriesId } from "@/lib/sheet-rows";
import type { MeetingSlot } from "@/lib/scheduling";
import { courseLabel } from "./labels";

export interface Occupant extends MeetingSlot {
  label: string;
  kind: "course" | "reservation";
  /** Same for every date of one repeating booking; the meeting ID for courses. */
  seriesKey: string;
}

type MeetingRow = Meeting & { course: Course; room: Room | null };
type ReservationRow = RoomReservation & { room: Room };

type CourseOf<M> = CourseSlot & { meeting: M };

const coursesOf = <M extends MeetingRow>(meetings: M[]): CourseOf<M>[] =>
  meetings.map((m) => ({
    code: m.course.code,
    section: m.course.section,
    term: m.course.term,
    classNumber: m.course.classNumber,
    roomName: m.room?.name ?? null,
    days: m.days,
    startMinute: m.startMinute,
    endMinute: m.endMinute,
    startDate: m.startDate,
    endDate: m.endDate,
    meetingDates: m.meetingDates,
    excludedDates: m.excludedDates,
    meeting: m,
  }));

/**
 * Calendar bookings that are a course's copy at the wrong time or in the wrong room (Google Calendar
 * and 25Live disagree about the same class). Reported on their own, not as room conflicts.
 */
export function calendarMismatches<R extends ReservationRow, M extends MeetingRow>(reservations: R[], meetings: M[]): { reservation: R; meeting: M }[] {
  const active = reservations.filter((r) => r.status === "ACTIVE" && r.source === "GOOGLE_CALENDAR");
  const found = findCalendarMismatches(active.map((r) => ({ ...r, roomName: r.room.name })), coursesOf(meetings));
  return [...found.entries()].map(([i, c]) => ({ reservation: active[i], meeting: c.meeting }));
}

/**
 * Calendar bookings that count as their own booking: not cancelled, not the calendar's copy of a course
 * we already have from 25Live (that would make every course clash with itself). A possible out-of-date
 * copy is reported by calendarMismatches but remains occupied until the source is reconciled.
 */
export function standaloneReservations<R extends ReservationRow>(reservations: R[], meetings: MeetingRow[]): R[] {
  const courses = coursesOf(meetings);
  return reservations.filter((r) => r.status === "ACTIVE" && !isCourseMirror({ ...r, roomName: r.room.name }, courses));
}

/** Everything that takes up room time: course meetings and standalone room bookings. */
export async function loadOccupants(
  where: { roomId?: string; excludeMeetingId?: string; excludeMeetingIds?: string[]; excludeReservationIds?: string[] } = {},
  database: Pick<Prisma.TransactionClient, "meeting" | "roomReservation"> = prisma,
): Promise<Occupant[]> {
  const [meetings, reservations] = await Promise.all([
    database.meeting.findMany({ where: { roomId: where.roomId ?? { not: null } }, include: { course: true, room: true } }),
    database.roomReservation.findMany({ where: where.roomId ? { roomId: where.roomId } : undefined, include: { room: true } }),
  ]);
  const excluded = new Set(where.excludeReservationIds ?? []);
  const excludedMeetings = new Set([...(where.excludeMeetingIds ?? []), ...(where.excludeMeetingId ? [where.excludeMeetingId] : [])]);
  return [
    ...meetings.filter((m) => !excludedMeetings.has(m.id)).map((m) => ({ ...m, label: courseLabel(m.course), kind: "course" as const, seriesKey: m.id })),
    ...standaloneReservations(reservations, meetings)
      .filter((r) => !excluded.has(r.id))
      .map((r) => ({ ...r, label: r.title, kind: "reservation" as const, seriesKey: `${r.roomId}|${seriesId(r.externalId)}` })),
  ];
}
