// Department room calendars already hold an event for most course sections, titled like
// "COMP 523.001 - FB009 (Instructor A)". When 25Live gives us the same section, that calendar event is
// a mirror of the course, not a second booking, and must not count as a conflict.
import { meetingDatesFor, normalizeRoomName, type Weekday } from "./scheduling";

// Also "COMP 590.080 SN011 (Instructor F)" (no dash) and a bare "COMP 631" (no room: the calendar it's on is the room).
const COURSE_TITLE = /^\s*COMP\s*(\d{2,3}[A-Z]?)(?:(?:\s*[.-]\s*|\s+)(\d{3})(?!\d))?((?:\s+\d{4,5})*)(?:\s*-?\s*([A-Z]{2})\s*-?\s*(\d{2,3})\b|\s*(?:\(|$))/i;

export interface CourseTitle {
  code: string; // "COMP 523"
  section: string | null; // "001", when the title has one
  room: string | null; // "FB009", when the title names one
}

export function parseCourseTitle(title: string): CourseTitle | null {
  const m = COURSE_TITLE.exec(title);
  if (!m) return null;
  return { code: `COMP ${m[1].toUpperCase()}`, section: m[2] ?? null, room: m[4] ? normalizeRoomName(m[4] + m[5].padStart(3, "0")) : null };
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
      compatibleIdentity(booking, c) &&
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


/** Explicit title identity for source writes; a bare course code never authorizes adoption. */
export function isExplicitCourseTitle(title: string, course: Pick<CourseSlot, "code" | "section" | "term" | "classNumber">, requireClassNumber = false): boolean {
  const parsed = parseCourseTitle(title);
  const metadata = COURSE_TITLE.exec(title)?.[3]?.trim();
  return Boolean(parsed?.section && parsed.code === course.code && parsed.section === course.section &&
    (!requireClassNumber || (course.classNumber && metadata)) && compatibleIdentity({ title }, course));
}

/** Numeric metadata in a title is identity evidence, not decoration to discard. */
function compatibleIdentity(booking: Pick<Slot, "term" | "classNumber"> & { title: string }, course: Pick<CourseSlot, "code" | "section" | "term" | "classNumber">): boolean {
  const numeric = COURSE_TITLE.exec(booking.title)?.[3]?.trim().split(/\s+/u).filter(Boolean) ?? [];
  if (numeric.length > 2) return false;
  const titleClass = numeric[0];
  const rawTerm = numeric[1];
  const term = rawTerm && /^2(\d{2})([29])$/u.exec(rawTerm);
  const titleTerm = rawTerm ? term ? `20${term[1]}${term[2] === "2" ? "SP" : "FA"}` : rawTerm : null;
  if ([booking.term, titleTerm].some(value => value && value !== course.term)) return false;
  if ([booking.classNumber, titleClass].some(value => value && value !== course.classNumber)) return false;
  return true;
}

/**
 * Flag a possible stale calendar copy only when an explicit section, compatible identities and real
 * overlapping dates identify one course. This is advisory; it never establishes room availability.
 */
export function findCalendarMismatches<B extends Slot & { title: string }, C extends CourseSlot>(bookings: B[], courses: C[]): Map<number, C> {
  const mirrored = new Set(courses.filter(course => bookings.some(booking => isCourseMirror(booking, [course]))));
  const found = new Map<number, C>();
  bookings.forEach((booking, index) => {
    const parsed = parseCourseTitle(booking.title);
    if (!parsed?.section || !booking.startDate || !booking.endDate || isCourseMirror(booking, courses)) return;
    const dates = meetingDatesFor({ ...booking, startDate: booking.startDate, endDate: booking.endDate });
    if (!dates.length) return;
    const candidates = courses.filter(course => {
      if (mirrored.has(course) || course.code !== parsed.code || course.section !== parsed.section ||
          !compatibleIdentity(booking, course) || !course.startDate || !course.endDate) return false;
      const sameRoom = course.roomName === booking.roomName;
      const sameTime = course.startMinute === booking.startMinute && course.endMinute === booking.endMinute;
      // At the same place and time, a partial date pattern is uncertain occupancy, not a mismatch.
      if (sameRoom === sameTime) return false;
      const other = new Set(meetingDatesFor({ ...course, startDate: course.startDate, endDate: course.endDate }));
      return dates.some(date => other.has(date));
    });
    if (candidates.length === 1) found.set(index, candidates[0]);
  });
  return found;
}
