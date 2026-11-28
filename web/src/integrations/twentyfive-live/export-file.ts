// 25Live as a one-time export: the "Reservations by Date" report saved as CSV (one row per event per
// date per room). ITS sends this file instead of API access; TWENTYFIVE_LIVE_MODE=file reads it.
//
// - Course sections ("COMP 110 001 7695 2269") are folded back into weekly meeting patterns.
// - Combined sections that share a room and time all term ("ENGL 268 001 BG …" and "ENGL 268H 001 BG …")
//   become one meeting, so they don't show up as a conflict with each other.
// - Everything else (meetings, workshops, exams) becomes one booking per date.
// - Rows with no location, or in rooms outside config/rooms.json, are left out and counted. Classes held
//   outside Sitterson and Brooks are kept as a separate read-only list (see `otherBuildingCourses`).
import fs from "node:fs";
import path from "node:path";
import { normalizeRoomName } from "@/lib/scheduling";
import type { TwentyFiveLiveClient, TwentyFiveLiveEvent, TwentyFiveLiveReservation, TwentyFiveLiveSpace } from "./types";

/** Splits CSV text into rows, handling quoted fields, doubled quotes, and CRLF line ends. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows.filter((r) => r.some((f) => f.trim()));
}

const COLUMNS = {
  name: "Event Name",
  day: "Day",
  setup: "Setup",
  start: "Event Start",
  end: "Event End",
  takedown: "Takedown",
  location: "Location",
  formalName: "Formal Name",
  expected: "Exp. Head Count",
  registered: "Reg. Head Count",
  title: "Event Title",
  type: "Event Type",
  organization: "Organization",
} as const;

type ExportRow = Record<keyof typeof COLUMNS, string>;

/** "COMP 110 001 7695 2269", "ENGL 268H 001 BG 9429 2269": subject, catalog, section, combined tag, class number, term. */
const SECTION = /^([A-Z]{2,5}) (\d{2,3}[A-Z]?) (\d{3})(?: ([A-Z]{2}))? (\d+) (\d{4})$/;
const DAY_LETTERS = "MTWRFSU";

export interface ExportData {
  spaces: TwentyFiveLiveSpace[];
  reservations: TwentyFiveLiveReservation[];
  events: TwentyFiveLiveEvent[];
  /** Course sections held outside Sitterson and Brooks: shown in the app, but not scheduled or checked for conflicts. */
  otherBuildingCourses: OtherBuildingCourse[];
  /** What was left out or merged, for the import report. */
  notes: string[];
}

export interface OtherBuildingCourse {
  term: string;
  classNumber: string;
  combinedSections: { classNumber: string; code: string; section: string }[];
  code: string; // "COMP 110"
  section: string;
  title: string;
  building: string; // "Hanes Art Center"
  room: string; // "AR-0121", 25Live's room code
  days: string; // "TR"
  startTime: string; // "11:00"
  endTime: string;
  startDate: string;
  endDate: string;
  meetingDates: string[];
  expectedEnrollment: number;
}

interface SectionGroup {
  row: ExportRow;
  room: string;
  dates: Set<string>;
}

/** Combined sections (same room, times, and dates, all tagged as combined) folded into one weekly meeting. */
function foldSections(groups: Iterable<SectionGroup>) {
  const merged = new Map<string, { row: ExportRow; room: string; dates: string[]; partners: ExportRow[] }>();
  for (const { row, room, dates } of [...groups].sort((a, b) => a.row.name.localeCompare(b.row.name))) {
    const sorted = [...dates].sort();
    const match = SECTION.exec(row.name)!;
    const tagged = match[4];
    const key = tagged ? [match[6], tagged, room, row.start, row.end, sorted.join()].join("|") : `solo|${row.name}|${room}|${row.start}|${row.end}`;
    const existing = merged.get(key);
    if (existing) existing.partners.push(row);
    else merged.set(key, { row, room, dates: sorted, partners: [] });
  }
  return [...merged.values()].map(({ row, room, dates, partners }) => {
    const [, subject, catalog, section, , classNumber, term] = SECTION.exec(row.name)!;
    const days = [...new Set(dates.map((d) => DAY_LETTERS[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7]))]
      .sort((a, b) => DAY_LETTERS.indexOf(a) - DAY_LETTERS.indexOf(b))
      .join("");
    const others = partners.map((p) => SECTION.exec(p.name)!).map((m) => `${m[1]} ${m[2]}.${m[3]}`);
    const combinedSections = partners.map((p) => SECTION.exec(p.name)!).map((m) => ({ classNumber: m[5], code: `${m[1]} ${m[2]}`, section: m[3] }));
    // Combined sections each carry the shared total, so take the largest rather than adding them up.
    const headCount = Math.max(...[row, ...partners].map((r) => Number(r.expected) || Number(r.registered) || 0));
    const title = titleCase(row.title) + (others.length ? ` (combined with ${others.join(", ")})` : "");
    return { row, room, dates, subject, catalog, section, classNumber, term, days, others, combinedSections, headCount, title };
  });
}

/** Reads the export. `rooms` are the room names we schedule (config/rooms.json). */
export function readExport(csv: string, rooms: string[]): ExportData {
  const [header = [], ...lines] = parseCsv(csv.replace(/^﻿/, ""));
  const index = Object.fromEntries(Object.entries(COLUMNS).map(([key, column]) => [key, header.indexOf(column)])) as Record<keyof typeof COLUMNS, number>;
  const missing = Object.entries(index).filter(([key, i]) => key !== "formalName" && i < 0).map(([key]) => COLUMNS[key as keyof typeof COLUMNS]);
  if (missing.length) throw new Error(`The 25Live export is missing columns: ${missing.join(", ")}.`);
  const rows: ExportRow[] = lines.map((cells) => Object.fromEntries(Object.entries(index).map(([key, i]) => [key, (cells[i] ?? "").trim()])) as ExportRow);

  const known = new Set(rooms.map(normalizeRoomName));
  const spaceIds = new Map<string, number>();
  const outside = new Map<string, number>();
  let noLocation = 0;
  const courseGroups = new Map<string, SectionGroup>();
  const otherBuildingGroups = new Map<string, SectionGroup>();
  const events = new Map<string, TwentyFiveLiveEvent>();

  for (const row of rows) {
    if (!row.location) {
      noLocation++;
      continue;
    }
    // "SN-FB009", "SN-SN014": building prefix, then the room.
    const room = normalizeRoomName(row.location.replace(/^[A-Z]+-/, ""));
    if (!known.has(room)) {
      outside.set(row.location, (outside.get(row.location) ?? 0) + 1);
      // "SN-" is Sitterson and Brooks; a class in any other building goes on the separate list.
      if (SECTION.test(row.name) && !row.location.startsWith("SN-")) {
        const key = [row.name, row.location, row.start, row.end].join("|");
        const group = otherBuildingGroups.get(key) ?? { row: { ...row }, room: row.location, dates: new Set<string>() };
        group.row.expected = String(Math.max(Number(group.row.expected) || Number(group.row.registered) || 0, Number(row.expected) || Number(row.registered) || 0));
        group.dates.add(isoDate(row.day));
        otherBuildingGroups.set(key, group);
      }
      continue;
    }
    if (!spaceIds.has(room)) spaceIds.set(room, spaceIds.size + 1);
    const date = isoDate(row.day);

    if (SECTION.test(row.name)) {
      const key = [row.name, room, row.start, row.end].join("|");
      const group = courseGroups.get(key) ?? { row: { ...row }, room, dates: new Set<string>() };
      group.row.expected = String(Math.max(Number(group.row.expected) || Number(group.row.registered) || 0, Number(row.expected) || Number(row.registered) || 0));
      group.dates.add(date);
      courseGroups.set(key, group);
      continue;
    }

    // The room is held from setup to takedown; usually the same as the event itself.
    const start = row.setup || row.start;
    const end = row.takedown || row.end;
    // Finals of combined sections ("EXAM: ENGL 268 001 BG …" and "EXAM: ENGL 268H 001 BG …") are one exam.
    const exam = /^EXAM: (.+)$/.exec(row.name);
    const combinedExam = exam && SECTION.exec(exam[1])?.[4];
    if (combinedExam) {
      const twin = [...events.values()].find(
        (e) => e.name.startsWith("EXAM: ") && e.space_id === spaceIds.get(room) && e.date === date && e.start_time === to24h(start) && e.end_time === to24h(end),
      );
      if (twin) {
        twin.name += ` / ${shortSection(exam[1])}`;
        continue;
      }
    }
    const name = combinedExam ? `EXAM: ${shortSection(exam[1])}` : row.name;
    const series = [slug(row.name), room, to24h(start).replace(":", "")].join(":");
    const externalId = `25live:${series}_${date.replaceAll("-", "")}`;
    const details = [
      row.title && row.title !== row.name ? row.title : null,
      row.type || null,
      row.expected ? `Expected ${row.expected} people` : null,
      start !== row.start || end !== row.end ? `Event ${row.start}–${row.end}, room held ${start}–${end}` : null,
    ].filter(Boolean);
    events.set(externalId, {
      external_id: externalId,
      space_id: spaceIds.get(room)!,
      name,
      description: details.length ? details.join(" · ") : null,
      organization: row.organization || null,
      date,
      start_time: to24h(start),
      end_time: to24h(end),
    });
  }

  const reservationsOut: TwentyFiveLiveReservation[] = [];
  const mergeNotes: string[] = [];
  for (const { row, room, dates, subject, catalog, section, classNumber, term, days, others, combinedSections, headCount, title } of foldSections(courseGroups.values())) {
    if (others.length) mergeNotes.push(`${subject} ${catalog}.${section} with ${others.join(", ")} in ${room}`);
    reservationsOut.push({
      reservation_id: `25live:${termName(term)}:${classNumber}:${room}:${to24h(row.start).replace(":", "")}:${to24h(row.end).replace(":", "")}`,
      event_name: row.name,
      term_code: termName(term),
      subject,
      catalog_number: catalog,
      section,
      class_number: classNumber,
      combined_sections: combinedSections.map((s) => {
        const [subject, catalog_number] = s.code.split(" ");
        return { class_number: s.classNumber, subject, catalog_number, section: s.section };
      }),
      title,
      expected_head_count: headCount,
      space_id: spaceIds.get(room)!,
      meeting_pattern: { days, start_time: to24h(row.start), end_time: to24h(row.end) },
      start_date: dates[0],
      end_date: dates[dates.length - 1],
      meeting_dates: dates,
    });
  }

  const otherBuildingCourses: OtherBuildingCourse[] = foldSections(otherBuildingGroups.values())
    .map(({ row, room, dates, subject, catalog, section, classNumber, term, combinedSections, days, headCount, title }) => ({
      term: termName(term),
      classNumber,
      combinedSections,
      code: `${subject} ${catalog}`,
      section,
      title,
      // "Hanes Art Center, Room 0121, GPC, …" -> "Hanes Art Center"
      building: row.formalName.split(",")[0].trim() || room,
      room,
      days,
      startTime: to24h(row.start),
      endTime: to24h(row.end),
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      meetingDates: dates,
      expectedEnrollment: headCount,
    }))
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }) || a.section.localeCompare(b.section));

  const notes = [
    `${noLocation} rows had no location (mostly independent study like COMP 991) and were left out.`,
    ...(outside.size
      ? [`${[...outside.values()].reduce((a, b) => a + b, 0)} rows were in rooms we don't schedule and were left out: ${[...outside.entries()].sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l} (${n})`).join(", ")}.`]
      : []),
    ...(mergeNotes.length ? [`Combined sections treated as one meeting: ${mergeNotes.join("; ")}.`] : []),
  ];

  return {
    spaces: [...spaceIds].map(([name, id]) => ({ space_id: id, space_name: name, max_capacity: 0 })),
    reservations: reservationsOut,
    events: [...events.values()],
    otherBuildingCourses,
    notes,
  };
}

/** Serves an export file through the same client interface as the mock and (future) API. */
export function exportFileClient(file: string, rooms: string[]): TwentyFiveLiveClient {
  let data: ExportData | null = null;
  const load = () => (data ??= readExport(fs.readFileSync(path.resolve(file), "utf8"), rooms));
  return {
    mode: "file",
    async listSpaces() {
      return load().spaces;
    },
    async listReservations(termCode) {
      const all = load().reservations;
      return termCode ? all.filter((r) => r.term_code === termCode) : all;
    },
    async listEvents() {
      return load().events;
    },
    async notes() {
      return load().notes;
    },
    async listOtherBuildingCourses() {
      return load().otherBuildingCourses;
    },
  };
}

/** "8/17/2026" -> "2026-08-17" */
function isoDate(day: string): string {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(day);
  if (!m) throw new Error(`Can't read date "${day}" in the 25Live export.`);
  const iso = `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) {
    throw new Error(`Invalid calendar date "${day}" in the 25Live export.`);
  }
  return iso;
}

/** "9:05 AM" -> "09:05", "3:30 PM" -> "15:30" */
function to24h(time: string): string {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(time);
  if (!m) throw new Error(`Can't read time "${time}" in the 25Live export.`);
  const hour = (Number(m[1]) % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${m[2]}`;
}

/** UNC source terms: final 2 = spring, 9 = fall. Separate summer sessions retain raw identities. */
function termName(code: string): string {
  const m = /^2(\d{2})([29])$/.exec(code);
  return m ? `20${m[1]}${m[2] === "2" ? "SP" : "FA"}` : code;
}

/** 25Live titles are upper case: "READING AND RESEARCH" -> "Reading and Research". */
function titleCase(title: string): string {
  if (title !== title.toUpperCase()) return title;
  const small = new Set(["and", "of", "in", "the", "for", "to", "a", "an", "on", "with"]);
  return title
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ")
    .replace(/\b(Ii|Iii|Iv)\b/g, (s) => s.toUpperCase());
}

/** "ENGL 268H 001 BG 9429 2269" -> "ENGL 268H.001" */
function shortSection(name: string): string {
  const m = SECTION.exec(name);
  return m ? `${m[1]} ${m[2]}.${m[3]}` : name;
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
