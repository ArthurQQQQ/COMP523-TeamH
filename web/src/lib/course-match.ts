// Department room calendars already hold an event for most course sections, titled like
// "COMP 523.001 - FB009 (Instructor A)". When 25Live gives us the same section, that calendar event is
// a mirror of the course, not a second booking, and must not count as a conflict.
import { meetingDatesFor, normalizeRoomName, type Weekday } from "./scheduling";

// Also "COMP 590.080 SN011 (Instructor F)" (no dash) and a bare "COMP 631" (no room: the calendar it's on is the room).
const COURSE_TITLE = /^\s*COMP\s*(\d{2,3}[A-Z]?)(?:[.-](\d{3}))?(?:\s*-?\s*([A-Z]{2})\s*-?\s*(\d{2,3})\b|\s*(?:\(|$))/i;

export interface CourseTitle {
  code: string; // "COMP 523"
  section: string | null; // "001", when the title has one
  room: string | null; // "FB009", when the title names one
}

export function parseCourseTitle(title: string): CourseTitle | null {
  const m = COURSE_TITLE.exec(title);
  if (!m) return null;
  return { code: `COMP ${m[1].toUpperCase()}`, section: m[2] ?? null, room: m[3] ? normalizeRoomName(m[3] + m[4].padStart(3, "0")) : null };
}

interface Slot {
  roomName: string | null;
  days: Weekday[];
  startMinute: number;
  endMinute: number;
  startDate?: Date | string;
  endDate?: Date | string;
  meetingDates?: string[];
  excludedDates?: string[];
  term?: string | null;
  classNumber?: string | null;
}

export interface CourseSlot extends Slot {
  code: string;
  section: string;
}

/** Suppress only a matching explicit section and complete date pattern; uncertainty stays occupied. */
export function isCourseMirror(booking: Slot & { title: string }, courses: CourseSlot[]): boolean {
  const parsed = parseCourseTitle(booking.title);
  if (!parsed?.section || !booking.startDate || !booking.endDate) return false;
  const dates = meetingDatesFor({ ...booking, startDate: booking.startDate, endDate: booking.endDate });
  if (!dates.length) return false;
  return courses.some(
    (c) =>
      c.code === parsed.code &&
      c.section === parsed.section &&
      (!booking.term || !c.term || booking.term === c.term) &&
      (!booking.classNumber || !c.classNumber || booking.classNumber === c.classNumber) &&
      c.roomName === booking.roomName &&
      c.startMinute === booking.startMinute &&
      c.endMinute === booking.endMinute &&
      Boolean(c.startDate && c.endDate && matchingDates(dates, { ...c, startDate: c.startDate, endDate: c.endDate })),
  );
}

function matchingDates(dates: string[], course: Parameters<typeof meetingDatesFor>[0]): boolean {
  const other = meetingDatesFor(course);
  return dates.length === other.length && dates.every((date, index) => date === other[index]);
}
