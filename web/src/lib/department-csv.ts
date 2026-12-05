import type { ExportData } from "@/integrations/twentyfive-live/export-file";
import type { TwentyFiveLiveReservation } from "@/integrations/twentyfive-live/types";
import { ServiceError } from "@/services/errors";
import type { AnnualCsvSummary } from "./annual-csv";
import { normalizeHistoryCourseCode } from "./course-history-identity";
import { configuredRooms } from "./rooms";
import { normalizeRoomName } from "./scheduling";

export const DEPARTMENT_CSV_COLUMNS = ["Term", "Class Number", "Course Code", "Section", "Title", "Date", "Start", "End", "Room", "Enrollment"] as const;
const key = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase("en-US").replace(/[\s_-]+/gu, "");
const normalizedText = (value: string) => value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("en-US");
const fail = (message: string): never => { throw new ServiceError(message, 400); };

/** Autodetection is based on explicit course identity headers, never on guessed cell contents. */
export function isDepartmentCsvHeader(header: string[]): boolean {
  return header.some((value) => ["term", "classnumber", "coursecode"].includes(key(value)));
}
function isoDate(value: string, row: number, year: number): string {
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value || Number(value.slice(0, 4)) !== year) {
    return fail(`CSV row ${row}: Date must be a real YYYY-MM-DD date in ${year}.`);
  }
  return value;
}
function clock(value: string, row: number, end = false): string {
  if ((end && value === "24:00") || /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value)) return value;
  return fail(`CSV row ${row}: use 24-hour HH:MM times; 24:00 is allowed only for End.`);
}

interface CourseIdentity { term: string; classNumber: string; code: string; section: string; title: string; instructor: string | null; enrollment: number }
interface Pattern { course: CourseIdentity; room: string; start: string; end: string; dates: Set<string>; sourceRows: number[] }

/** One explicit course occurrence per row. Missing rows never assert that a room is free. */
export function prepareDepartmentRows(input: { header: string[]; rows: string[][]; year: number; filename: string }): { data: ExportData; summary: AnnualCsvSummary; sourceRows: Record<string, number[]> } {
  const { header, rows, year, filename } = input;
  const names = header.map(key);
  if (new Set(names).size !== names.length) return fail("The department table has duplicate normalized headers.");
  const missing = DEPARTMENT_CSV_COLUMNS.filter((column) => !names.includes(key(column)));
  if (missing.length) return fail(`The department table is missing required columns: ${missing.join(", ")}.`);
  const get = (row: string[], column: string) => (row[names.indexOf(key(column))] ?? "").trim();
  const inventory = configuredRooms();
  const courses = new Map<string, CourseIdentity>();
  const sections = new Map<string, string>();
  const patterns = new Map<string, Pattern>();
  const allDates: string[] = [];
  const omittedRooms = new Map<string, number>();
  let omittedRows = 0, repeatedOccurrences = 0;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index], number = index + 2;
    if (row.length !== header.length) return fail(`CSV row ${number} has ${row.length} fields; the header has ${header.length}.`);
    if (row.some((cell) => cell.length > 2_000)) return fail(`CSV row ${number} contains an excessively long field.`);
    const term = get(row, "Term").toUpperCase();
    if (!/^\d{4}(SP|SU|FA)$/u.test(term) || Number(term.slice(0, 4)) !== year) return fail(`CSV row ${number}: Term must be ${year}SP, ${year}SU or ${year}FA.`);
    const classNumber = get(row, "Class Number");
    if (!/^\d{1,32}$/u.test(classNumber)) return fail(`CSV row ${number}: Class Number must be a digit string; preserve any leading zeros.`);
    const code = normalizeHistoryCourseCode(get(row, "Course Code"));
    if (!code) return fail(`CSV row ${number}: Course Code must include a department and course number, such as COMP 790.`);
    const section = get(row, "Section");
    if (!/^[A-Za-z0-9]{1,12}$/u.test(section)) return fail(`CSV row ${number}: Section must contain 1–12 letters or digits.`);
    const title = get(row, "Title");
    if (!title) return fail(`CSV row ${number}: Title is required, including the actual topic for a special-topics course.`);
    const enrollment = get(row, "Enrollment");
    if (!/^\d+$/u.test(enrollment) || !Number.isSafeInteger(Number(enrollment)) || Number(enrollment) > 1_000_000) return fail(`CSV row ${number}: Enrollment must be a nonnegative whole number up to 1,000,000.`);
    const instructor = get(row, "Instructor") || null;
    const date = isoDate(get(row, "Date"), number, year); allDates.push(date);
    const start = clock(get(row, "Start"), number), end = clock(get(row, "End"), number, true);
    if (start >= end) return fail(`CSV row ${number}: End must follow Start within the same day.`);
    const identity = JSON.stringify([term, classNumber]);
    const sectionKey = JSON.stringify([term, code, section]);
    if (sections.has(sectionKey) && sections.get(sectionKey) !== classNumber) return fail(`CSV row ${number}: the same term/course/section has different Class Numbers. Review the section identity.`);
    sections.set(sectionKey, classNumber);
    const prior = courses.get(identity);
    if (prior && (prior.code !== code || prior.section !== section || normalizedText(prior.title) !== normalizedText(title) || (prior.instructor && instructor && normalizedText(prior.instructor) !== normalizedText(instructor)))) {
      return fail(`CSV row ${number}: the same term and Class Number has conflicting course details, topic title or instructor.`);
    }
    const course = prior ?? { term, classNumber, code, section, title, instructor, enrollment: Number(enrollment) };
    course.enrollment = Math.max(course.enrollment, Number(enrollment));
    course.instructor ??= instructor;
    courses.set(identity, course);
    const rawRoom = get(row, "Room");
    const room = normalizeRoomName(rawRoom.replace(/^[A-Z]+-/iu, ""));
    if (!rawRoom || !inventory.has(room)) {
      omittedRows++; const label = rawRoom || "Room missing";
      omittedRooms.set(label, (omittedRooms.get(label) ?? 0) + 1); continue;
    }
    const patternKey = JSON.stringify([term, classNumber, room, start, end]);
    const pattern = patterns.get(patternKey) ?? { course, room, start, end, dates: new Set<string>(), sourceRows: [] };
    if (pattern.dates.has(date)) repeatedOccurrences++;
    pattern.dates.add(date); pattern.sourceRows.push(number); patterns.set(patternKey, pattern);
  }
  if (!patterns.size) return fail("No department table rows can be scheduled in the configured rooms. Review Room values and the managed inventory.");
  const roomNames = [...new Set([...patterns.values()].map((pattern) => pattern.room))].sort();
  const spaceIds = new Map(roomNames.map((room, index) => [room, index + 1]));
  const sourceRows: Record<string, number[]> = {};
  const dayLetters = "UMTWRFS";
  const reservations: TwentyFiveLiveReservation[] = [...patterns.values()].map((pattern) => {
    const { course, room, start, end } = pattern;
    const dates = [...pattern.dates].sort();
    const [subject, catalog_number] = course.code.split(" ");
    const id = `department:${course.term}:${course.classNumber}:${room}:${start.replace(":", "")}:${end.replace(":", "")}`;
    sourceRows[id] = pattern.sourceRows;
    return { reservation_id: id, event_name: `${course.code} ${course.section}`, term_code: course.term, class_number: course.classNumber,
      subject, catalog_number, section: course.section, title: course.title, instructor: course.instructor ?? undefined,
      expected_head_count: course.enrollment, space_id: spaceIds.get(room)!,
      meeting_pattern: { days: [...new Set(dates.map((date) => dayLetters[new Date(`${date}T00:00:00Z`).getUTCDay()]))].join(""), start_time: start, end_time: end },
      start_date: dates[0], end_date: dates.at(-1)!, meeting_dates: dates };
  });
  const dates = allDates.sort();
  const notes = [
    "Department table snapshot of explicit course occurrences. This is not a live 25Live connection and does not include unrecorded events.",
    "Observed date bounds do not establish complete annual coverage or current availability. Missing rows and prior years are retained; local edits are preserved.",
    ...(repeatedOccurrences ? [`${repeatedOccurrences} repeated course occurrence row(s) were collapsed; every original source row number is retained.`] : []),
    ...[...omittedRooms.entries()].slice(0, 10).map(([room, count]) => `${count} row(s) omitted outside the managed room inventory: ${room}.`),
  ].map((note) => note.length > 500 ? `${note.slice(0, 499)}…` : note);
  return {
    data: { spaces: roomNames.map((room) => ({ space_id: spaceIds.get(room)!, space_name: room, max_capacity: inventory.get(room)!.capacity })), reservations, events: [], otherBuildingCourses: [], notes },
    summary: { sourceKind: "department_table", year, filename, rows: rows.length, courses: new Set(reservations.map((row) => `${row.term_code}|${row.class_number}`)).size,
      bookings: 0, rooms: roomNames.length, terms: [...new Set(reservations.map((row) => row.term_code))].sort(), from: dates[0], to: dates.at(-1)!, omittedRows, notes }, sourceRows,
  };
}
