import { findConflictEvidence, type ConflictReview, type ConflictSourceRecord } from "@/lib/conflict-evidence";
import { prisma } from "@/lib/prisma";
import { courseLabel } from "./labels";
import { campusRoomKey } from "@/lib/plan";

/** Read all source records, including possible mirrors omitted from the calendar view. */
export async function reviewScheduleConflicts(): Promise<ConflictReview> {
  const [meetings, reservations] = await Promise.all([
    prisma.meeting.findMany({ include: { course: true, room: true }, orderBy: { id: "asc" } }),
    prisma.roomReservation.findMany({ where: { status: "ACTIVE" }, include: { room: true }, orderBy: { id: "asc" } }),
  ]);
  const records: ConflictSourceRecord[] = [
    ...meetings.map((meeting) => ({
      ...meeting,
      roomId: meeting.roomId ?? (meeting.campusRoom?.trim() ? campusRoomKey(meeting.campusRoom) : null),
      label: courseLabel(meeting.course), kind: "course" as const,
      roomName: meeting.room?.name ?? meeting.campusRoom ?? null,
      term: meeting.course.term, classNumber: meeting.course.classNumber,
      code: meeting.course.code, section: meeting.course.section,
      canonicalMeetingId: meeting.googleEventId ? `google:${meeting.googleEventId}` : null,
    })),
    ...reservations.map((reservation) => ({
      ...reservation, label: reservation.title, kind: "reservation" as const,
      roomName: reservation.room.name,
      canonicalMeetingId: reservation.source === "GOOGLE_CALENDAR" ? `google:${reservation.externalId}`
        : reservation.googleEventId ? `google:${reservation.googleEventId}` : null,
    })),
  ];
  const review = findConflictEvidence(records);
  if (meetings.some((meeting) => !meeting.roomId && meeting.campusRoom?.trim())) {
    review.scopeNote = "Campus-room conflicts compare recorded course sections only. Other campus bookings and current availability are unknown.";
  }
  return review;
}
