import { parseDayPattern, parseTime, type Weekday } from "@/lib/scheduling";
import type { TwentyFiveLiveReservation, TwentyFiveLiveSpace } from "./types";

export interface ImportedRoom {
  name: string;
  building: string | null;
  capacity: number;
}

export interface ImportedMeeting {
  externalId: string;
  term: string;
  code: string;
  section: string;
  classNumber: string | null;
  combinedSections: { classNumber: string; code: string; section: string }[];
  title: string;
  instructorName: string | null;
  expectedEnrollment: number;
  spaceId: number | null;
  days: Weekday[];
  startMinute: number;
  endMinute: number;
  startDate: Date;
  endDate: Date;
  meetingDates: string[];
}

export function mapSpace(space: TwentyFiveLiveSpace): ImportedRoom {
  return { name: space.space_name, building: space.building_name ?? null, capacity: space.max_capacity };
}

/** Throws if the reservation's meeting pattern can't be read. */
export function mapReservation(r: TwentyFiveLiveReservation): ImportedMeeting {
  const inferredClassNumber = /^[A-Z]{2,5} \d{2,3}[A-Z]? \d{3}(?: [A-Z]{2})? (\d+) \d{4}$/.exec(r.event_name)?.[1];
  const classNumber = r.class_number ?? inferredClassNumber ?? null;
  if (classNumber !== null && !/^\d{1,32}$/.test(classNumber)) throw new Error("Class Number must be a digit string.");
  const startDate = calendarDate(r.start_date);
  const endDate = calendarDate(r.end_date);
  if (startDate > endDate) throw new Error("Course end date precedes its start date.");
  const days = parseDayPattern(r.meeting_pattern.days);
  const startMinute = parseTime(r.meeting_pattern.start_time);
  const endMinute = r.meeting_pattern.end_time === "24:00" ? 1440 : parseTime(r.meeting_pattern.end_time);
  if (startMinute >= endMinute) throw new Error("Course end time must follow its start time.");
  const meetingDates = r.meeting_dates === undefined ? [] : exactDates(r.meeting_dates, r.start_date, r.end_date, days);
  const combinedSections = (r.combined_sections ?? []).map((section) => {
    if (!/^\d{1,32}$/.test(section.class_number)) throw new Error("Combined Class Number must be a digit string.");
    return { classNumber: section.class_number, code: `${section.subject} ${section.catalog_number}`, section: section.section };
  });
  return {
    externalId: r.reservation_id,
    term: r.term_code,
    code: `${r.subject} ${r.catalog_number}`,
    section: r.section,
    classNumber,
    combinedSections,
    title: r.title,
    instructorName: r.instructor ?? null,
    expectedEnrollment: r.expected_head_count,
    spaceId: r.space_id,
    days,
    startMinute,
    endMinute,
    startDate,
    endDate,
    meetingDates,
  };
}

function calendarDate(value: string): Date {
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error("Course dates must be valid YYYY-MM-DD calendar dates.");
  }
  return parsed;
}

function exactDates(dates: string[], from: string, to: string, days: Weekday[]): string[] {
  if (!Array.isArray(dates) || dates.length === 0 || dates.length > 3660) throw new Error("Exact course dates must be a nonempty bounded list.");
  const weekdays: Weekday[] = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const unique = new Set<string>();
  for (const date of dates) {
    const parsed = calendarDate(date);
    if (date < from || date > to || !days.includes(weekdays[parsed.getUTCDay()])) throw new Error("Exact course date lies outside its meeting pattern.");
    if (unique.has(date)) throw new Error("Exact course dates contain a duplicate.");
    unique.add(date);
  }
  return [...unique].sort();
}
