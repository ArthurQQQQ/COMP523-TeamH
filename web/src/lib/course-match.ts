// Department room calendars already hold an event for most course sections, titled like
// "COMP 523.001 - FB009 (Instructor A)". When 25Live gives us the same section, that calendar event is
// a mirror of the course, not a second booking, and must not count as a conflict.
import { normalizeRoomName, type Weekday } from "./scheduling";

// Also "COMP 590.080 SN011 (Instructor F)" (no dash), a bare "COMP 631" or "COMP301" (no room: the calendar
// it's on is the room), and 25Live-style names: "COMP 301 001", "COMP 301 001 0243 2269" (section, then
// class number and term). Anything after the course that isn't a room or "(" — "COMP 301 Office Hours" —
// is a different event.
const COURSE_TITLE = /^\s*COMP\s*(\d{2,3}[A-Z]?)(?:(?:\s*[.-]\s*|\s+)(\d{3})(?!\d))?(?:\s+\d{4,5})*(?:\s*-?\s*([A-Z]{2})\s*-?\s*(\d{2,3})\b|\s*(?:\(|$))/i;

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
}

export interface CourseSlot extends Slot {
  code: string;
  section: string;
}

/** True when a calendar booking is the calendar's copy of one of these course meetings. */
export function isCourseMirror(booking: Slot & { title: string }, courses: CourseSlot[]): boolean {
  const parsed = parseCourseTitle(booking.title);
  if (!parsed) return false;
  return courses.some(
    (c) =>
      c.code === parsed.code &&
      (parsed.section === null || c.section === parsed.section) &&
      c.roomName === booking.roomName &&
      c.startMinute === booking.startMinute &&
      c.endMinute === booking.endMinute &&
      booking.days.some((d) => c.days.includes(d)),
  );
}

/**
 * Calendar bookings that are a course's copy with the wrong time or room: the title names a course we
 * have (and its section, if it gives one), on a day the course meets, in the same room or at the same
 * time, but not exactly matching. That's the same class with an out-of-date calendar entry, not a second
 * booking. A course whose exact copy is also on the calendar is skipped: then this is something else
 * (a review session, say). Returns booking index -> the course it copies.
 */
export function findCalendarMismatches<B extends Slot & { title: string }, C extends CourseSlot>(bookings: B[], courses: C[]): Map<number, C> {
  const mirrored = new Set<C>();
  bookings.forEach((b) => {
    const parsed = parseCourseTitle(b.title);
    if (!parsed) return;
    for (const c of courses) if (isCourseMirror(b, [c])) mirrored.add(c);
  });
  const found = new Map<number, C>();
  bookings.forEach((b, i) => {
    const parsed = parseCourseTitle(b.title);
    if (!parsed || isCourseMirror(b, courses)) return;
    const sameTime = (c: C) => c.startMinute === b.startMinute && c.endMinute === b.endMinute;
    const candidates = courses.filter(
      (c) =>
        !mirrored.has(c) &&
        c.code === parsed.code &&
        (parsed.section === null || c.section === parsed.section) &&
        b.days.some((d) => c.days.includes(d)) &&
        (c.roomName === b.roomName || sameTime(c)),
    );
    // Prefer the course in this room, then the one closest in time.
    const best = candidates.sort(
      (x, y) => Number(y.roomName === b.roomName) - Number(x.roomName === b.roomName) || Math.abs(x.startMinute - b.startMinute) - Math.abs(y.startMinute - b.startMinute),
    )[0];
    if (best) found.set(i, best);
  });
  return found;
}
