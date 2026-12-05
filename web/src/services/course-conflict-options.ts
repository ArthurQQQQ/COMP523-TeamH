import type { ConflictEvidenceSide, ConflictReview } from "@/lib/conflict-evidence";
import { prisma } from "@/lib/prisma";
import { isISODate } from "@/lib/planner-validation";
import { buildingName } from "@/lib/room-search";
import { meetingDatesFor, meetingsConflict, sharedMeetingDates, toDateString, WEEKDAYS, type MeetingDatePattern, type Weekday } from "@/lib/scheduling";
import { loadOccupants } from "./occupancy";

/** A read-only replacement-room shortlist for one explicitly selected stored course. */
export interface CourseConflictOptions {
  course: { id: string; term: string; code: string; section: string; classNumber: string | null; title: string; enrollment: number };
  original: { meetingId: string; roomId: string; roomName: string; days: Weekday[]; startMinute: number; endMinute: number; startDate: string; endDate: string };
  overlapDates: string[];
  checkedDates: string[];
  checkedDateCount: number;
  checkedRoomCount: number;
  eligibleRoomCount: number;
  alternatives: { roomId: string; roomName: string; building: string | null; capacity: number; spareSeats: number; sameBuilding: boolean }[];
  omittedAlternativeCount: number;
  coverage: "loaded_records_only";
  requiresLiveRecheck: true;
  readOnly: true;
}

const sameDates = (a: string[], b: string[]) => a.length === b.length && a.every((date, index) => date === b[index]);
const validTime = (slot: { startMinute: number; endMinute: number }) => Number.isInteger(slot.startMinute) && Number.isInteger(slot.endMinute) && slot.startMinute >= 0 && slot.startMinute < slot.endMinute && slot.endMinute <= 1440;
function dateSet(values: string[] | undefined): string[] | undefined {
  if (!values || values.some((date) => !isISODate(date)) || new Set(values).size !== values.length) return undefined;
  return [...values].sort();
}

/** Clip other occupancy to this course's range, never expand an unbounded source recurrence. */
function datesFor(slot: MeetingDatePattern, range?: { from: string; to: string }): string[] | undefined {
  try {
    const from = slot.startDate instanceof Date ? toDateString(slot.startDate) : slot.startDate;
    const to = slot.endDate instanceof Date ? toDateString(slot.endDate) : slot.endDate;
    if (!isISODate(from) || !isISODate(to) || to < from || slot.days.some((day) => !WEEKDAYS.includes(day)) || new Set(slot.days).size !== slot.days.length) return undefined;
    const exact = dateSet(slot.meetingDates ?? []), excluded = dateSet(slot.excludedDates ?? []);
    if (!exact || !excluded || exact.some((date) => date < from || date > to) || (!exact.length && !slot.days.length)) return undefined;
    if (!range && Date.parse(to) - Date.parse(from) > 365 * 86_400_000) return undefined;
    const first = range && range.from > from ? range.from : from;
    const last = range && range.to < to ? range.to : to;
    if (last < first) return [];
    return meetingDatesFor({ ...slot, startDate: first, endDate: last });
  } catch { return undefined; }
}

function recordedDates(side: ConflictEvidenceSide): string[] | undefined {
  const dates = dateSet(side.recordedDates);
  return dates && Number.isInteger(side.recordedDateCount) && dates.length === side.recordedDateCount ? dates : undefined;
}

function roomBuilding(room: { building: string | null; name: string }): string | null {
  const recorded = room.building?.trim();
  if (recorded) {
    const key = recorded.toLowerCase();
    if (["sn", "sitterson", "sitterson hall"].includes(key)) return "Sitterson Hall";
    if (["fb", "brooks", "brooks building"].includes(key)) return "Brooks Building";
    return recorded;
  }
  return buildingName(room.name.replace(/[\s-]+/gu, "").toUpperCase());
}

/**
 * Never moves a course or reserves a room. Call only after resolving one explicit course ID.
 * Both conflict evidence and current loaded occupancy must agree on its actual affected dates.
 */
export async function getCourseConflictOptions(courseId: string, conflicts: ConflictReview): Promise<CourseConflictOptions | undefined> {
  if (!courseId.trim() || courseId.length > 160 || conflicts.omittedItems !== 0 || conflicts.counts.overlap < 1) return undefined;
  return prisma.$transaction(async (database) => {
    const course = await database.course.findUnique({
      where: { id: courseId },
      select: { id: true, term: true, code: true, section: true, classNumber: true, title: true, expectedEnrollment: true, instructorId: true,
        instructor: { select: { requiredFeatures: true } }, meetings: { include: { room: { select: { id: true, name: true, building: true } } } } },
    });
    if (!course || course.meetings.length !== 1 || !Number.isInteger(course.expectedEnrollment) || course.expectedEnrollment <= 0 || (course.instructorId && !course.instructor)) return undefined;
    const meeting = course.meetings[0];
    if (!meeting.roomId || !meeting.room || meeting.campusRoom?.trim() || !validTime(meeting)) return undefined;
    const checkedDates = datesFor(meeting);
    if (!checkedDates?.length) return undefined;
    const matching = conflicts.items.filter((item) => item.classification === "overlap" && item.sides.some((side) => side.kind === "course" && side.id === meeting.id));
    if (!matching.length) return undefined;
    const affected = new Set<string>();
    for (const item of matching) {
      const selected = item.sides.filter((side) => side.kind === "course" && side.id === meeting.id);
      if (selected.length !== 1) return undefined;
      const side = selected[0], other = item.sides.find((entry) => entry !== side)!;
      const ownDates = recordedDates(side), otherDates = recordedDates(other), overlap = dateSet(item.overlappingDates);
      if (!ownDates || !otherDates || !overlap?.length || overlap.length !== item.overlappingDateCount || !sameDates(ownDates, checkedDates) ||
        side.roomId !== meeting.roomId || side.roomName !== meeting.room.name || side.term !== course.term || side.classNumber !== course.classNumber ||
        side.startMinute !== meeting.startMinute || side.endMinute !== meeting.endMinute || other.roomId !== meeting.roomId || !validTime(other) ||
        !(side.startMinute < other.endMinute && other.startMinute < side.endMinute) ||
        !sameDates(overlap, ownDates.filter((date) => otherDates.includes(date)))) return undefined;
      overlap.forEach((date) => affected.add(date));
    }
    const overlapDates = [...affected].sort();
    const requirements = course.instructor?.requiredFeatures ?? [];
    if (requirements.some((feature) => !feature.trim())) return undefined;
    // Same feature identity rule as semester-planner: trim whitespace and lowercase.
    const requiredFeatures = requirements.map((feature) => feature.trim().toLowerCase());
    const [inventory, occupants] = await Promise.all([
      database.room.findMany({ select: { id: true, name: true, building: true, capacity: true, category: true, features: true }, orderBy: { id: "asc" } }),
      loadOccupants({ excludeMeetingId: meeting.id }, database),
    ]);
    const classrooms = inventory.filter((room) => room.id !== meeting.roomId && room.category === "Classroom");
    const eligible = classrooms.filter((room) => Number.isInteger(room.capacity) && room.capacity > 0 && room.capacity >= course.expectedEnrollment &&
      requiredFeatures.every((feature) => room.features.some((value) => value.trim().toLowerCase() === feature)));
    const relevantRooms = new Set([meeting.roomId, ...eligible.map((room) => room.id)]);
    const range = { from: toDateString(meeting.startDate), to: toDateString(meeting.endDate) };
    const loaded: typeof occupants = [];
    for (const occupant of occupants) {
      if (!occupant.roomId || !relevantRooms.has(occupant.roomId)) continue;
      const dates = datesFor(occupant, range);
      if (!dates || !validTime(occupant)) return undefined;
      if (dates.length) loaded.push({ ...occupant, meetingDates: dates, excludedDates: [] });
    }
    const original = { ...meeting, meetingDates: checkedDates, excludedDates: [] };
    const currentOverlap = [...new Set(loaded.filter((occupant) => meetingsConflict(original, occupant)).flatMap((occupant) => sharedMeetingDates(original, occupant)))].sort();
    if (!sameDates(currentOverlap, overlapDates)) return undefined;
    const originalBuilding = roomBuilding(meeting.room);
    const alternatives = eligible.filter((room) => !loaded.some((occupant) => meetingsConflict({ ...original, roomId: room.id }, occupant))).map((room) => {
      const building = roomBuilding(room);
      return { roomId: room.id, roomName: room.name, building, capacity: room.capacity, spareSeats: room.capacity - course.expectedEnrollment,
        sameBuilding: originalBuilding !== null && building !== null && originalBuilding.toLowerCase() === building.toLowerCase() };
    }).sort((a, b) => Number(b.sameBuilding) - Number(a.sameBuilding) || a.spareSeats - b.spareSeats || a.roomName.localeCompare(b.roomName, "en") || a.roomId.localeCompare(b.roomId, "en"));
    return { course: { id: course.id, term: course.term, code: course.code, section: course.section, classNumber: course.classNumber, title: course.title, enrollment: course.expectedEnrollment },
      original: { meetingId: meeting.id, roomId: meeting.roomId, roomName: meeting.room.name, days: meeting.days, startMinute: meeting.startMinute, endMinute: meeting.endMinute, startDate: range.from, endDate: range.to },
      overlapDates, checkedDates, checkedDateCount: checkedDates.length, checkedRoomCount: classrooms.length, eligibleRoomCount: eligible.length,
      alternatives: alternatives.slice(0, 3), omittedAlternativeCount: Math.max(0, alternatives.length - 3), coverage: "loaded_records_only", requiresLiveRecheck: true, readOnly: true };
  }, { isolationLevel: "RepeatableRead" });
}
