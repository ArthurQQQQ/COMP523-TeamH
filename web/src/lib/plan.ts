// Planner rules (pure, unit-tested): how a planned meeting compares with 25Live, its status, and the
// change request the department sends to the Registrar's scheduling office.
import { formatDays, formatTimeRange, normalizeRoomName, WEEKDAYS, type Weekday } from "./scheduling";

export type PlanStatus = "DRAFT" | "CONFIRMED" | "CHANGE_REQUESTED" | "IN_25LIVE";

export const PLAN_STATUS_LABEL: Record<PlanStatus, string> = {
  DRAFT: "Draft",
  CONFIRMED: "Confirmed",
  CHANGE_REQUESTED: "25Live change requested",
  IN_25LIVE: "In 25Live",
};

/** Statuses a person can pick. "In 25Live" is set by the app when the plan matches 25Live. */
export const PICKABLE_STATUSES: PlanStatus[] = ["DRAFT", "CONFIRMED", "CHANGE_REQUESTED"];

/** The parts of a meeting that 25Live knows about. Dates are ISO (YYYY-MM-DD). */
export interface PlanSlot {
  /** Null when the Registrar assigns the room. */
  roomName: string | null;
  days: Weekday[];
  startMinute: number;
  endMinute: number;
  startDate: string;
  endDate: string;
}

export interface PlanDifference {
  field: "room" | "days" | "time";
  live: string;
  planned: string;
}

/** Reads the JSON stored in Meeting.live; null when missing or malformed. */
export function readLive(value: unknown): PlanSlot | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<PlanSlot>;
  if (!Array.isArray(v.days) || typeof v.startMinute !== "number" || typeof v.endMinute !== "number") return null;
  return {
    roomName: typeof v.roomName === "string" ? v.roomName : null,
    days: v.days,
    startMinute: v.startMinute,
    endMinute: v.endMinute,
    startDate: String(v.startDate ?? ""),
    endDate: String(v.endDate ?? ""),
  };
}

/** Shown for a meeting with no room: the Registrar assigns a campus classroom. */
export const REGISTRAR_ASSIGNS = "Registrar assigns";

/** Same external campus room however typed; this is a local comparison key, not a room inventory ID. */
export const campusRoomKey = (name: string) => `campus:${name.replace(/[\s-]+/g, "").toUpperCase()}`;

/**
 * What a change request would ask 25Live to change. Dates are left out on purpose: a plan's first and
 * last class day rarely match 25Live's to the day, and the Registrar sets them from the term anyway.
 */
export function planDifferences(planned: PlanSlot, live: PlanSlot | null): PlanDifference[] {
  if (!live) return [];
  const diffs: PlanDifference[] = [];
  if ((planned.roomName ?? null) !== (live.roomName ?? null)) {
    diffs.push({ field: "room", live: live.roomName ?? REGISTRAR_ASSIGNS, planned: planned.roomName ?? REGISTRAR_ASSIGNS });
  }
  if (formatDays(planned.days) !== formatDays(live.days)) {
    diffs.push({ field: "days", live: formatDays(live.days), planned: formatDays(planned.days) });
  }
  if (planned.startMinute !== live.startMinute || planned.endMinute !== live.endMinute) {
    diffs.push({
      field: "time",
      live: formatTimeRange(live.startMinute, live.endMinute),
      planned: formatTimeRange(planned.startMinute, planned.endMinute),
    });
  }
  return diffs;
}

/**
 * The status to store after a save: "In 25Live" exactly when 25Live already has the plan; a row that no
 * longer matches drops back to Draft unless the person picked something else.
 */
export function effectiveStatus(requested: PlanStatus, inLive: boolean, differences: PlanDifference[]): PlanStatus {
  if (inLive && differences.length === 0) return "IN_25LIVE";
  return requested === "IN_25LIVE" ? "DRAFT" : requested;
}

/** "2026FA" -> "Fall 2026". Unknown codes are returned as they are. */
export function termLabel(term: string): string {
  const m = /^(\d{4})(FA|SP|S1|S2|SU)$/.exec(term);
  if (!m) return term;
  const season = { FA: "Fall", SP: "Spring", S1: "Summer I", S2: "Summer II", SU: "Summer" }[m[2]];
  return `${season} ${m[1]}`;
}

/** Accepts "2027SP", "Spring 2027", "spring2027", "Fall 2026" … and returns "2027SP" style, or null. */
export function parseTerm(input: string): string | null {
  const s = input.trim().toUpperCase().replace(/\s+/g, " ");
  const code = /^(\d{4}) ?(FA|SP|S1|S2|SU)$/.exec(s);
  if (code) return `${code[1]}${code[2]}`;
  const named = /^(FALL|SPRING|SUMMER I|SUMMER II|SUMMER) ?(\d{4})$/.exec(s);
  if (!named) return null;
  const season = { FALL: "FA", SPRING: "SP", "SUMMER I": "S1", "SUMMER II": "S2", SUMMER: "SU" }[named[1]];
  return `${named[2]}${season}`;
}

/** Terms in time order: by year, then Spring, Summer, Fall. */
export function compareTerms(a: string, b: string): number {
  const order = { SP: 1, S1: 2, SU: 2, S2: 3, FA: 4 } as Record<string, number>;
  const key = (t: string) => {
    const m = /^(\d{4})(\w+)$/.exec(t);
    return m ? Number(m[1]) * 10 + (order[m[2]] ?? 5) : 0;
  };
  return key(a) - key(b) || a.localeCompare(b);
}

export interface RequestRow {
  term: string;
  code: string;
  section: string;
  title: string;
  instructor: string | null;
  enrollment: number;
  planned: PlanSlot;
  live: PlanSlot | null;
  note: string | null;
}

const slotText = (s: PlanSlot) => `${formatDays(s.days)} ${formatTimeRange(s.startMinute, s.endMinute)}, ${s.roomName ?? "room to be assigned by the Registrar"}`;

/**
 * Plain text for the Registrar's Classroom Scheduling Request form (Formstack), used after the
 * ConnectCarolina change deadline:
 * one numbered entry per meeting, with what 25Live has now and what the department wants.
 */
export function changeRequestText(rows: RequestRow[], requestedBy: string, today: Date): string {
  const terms = [...new Set(rows.map((r) => termLabel(r.term)))].join(", ");
  const lines = [
    `Class scheduling change request — UNC Computer Science (${terms})`,
    `Requested by: ${requestedBy}`,
    `Date: ${today.toISOString().slice(0, 10)}`,
    "",
  ];
  rows.forEach((r, i) => {
    lines.push(`${i + 1}. ${r.code}-${r.section} ${r.title}${r.instructor ? ` (${r.instructor})` : ""}, cap ${r.enrollment}`);
    if (!r.live) {
      lines.push(`   New meeting, not in 25Live yet.`);
      lines.push(`   Requested: ${slotText(r.planned)}, ${r.planned.startDate} to ${r.planned.endDate}`);
    } else {
      const diffs = planDifferences(r.planned, r.live);
      lines.push(`   Currently in 25Live: ${slotText(r.live)}`);
      lines.push(`   Requested: ${slotText(r.planned)}`);
      if (diffs.length) lines.push(`   Change: ${diffs.map((d) => `${d.field} ${d.live} -> ${d.planned}`).join("; ")}`);
    }
    if (r.note?.trim()) lines.push(`   Note: ${r.note.trim()}`);
    lines.push("");
  });
  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Changes after the ConnectCarolina deadline go through this form (UNC sign-in). Before the deadline the
 * department edits the course entry in ConnectCarolina itself.
 */
export const CLASSROOM_REQUEST_FORM_URL = "https://unc-ch.formstack.com/forms/classroom_scheduling_request_form";

// ---- The department's planning spreadsheet ---------------------------------------------------------
// Its columns are Course Num | Sec | Meeting pattern | Instructor | Room | Cap | TODO | Status, with
// patterns like "MoWeFr 9:05AM - 9:55AM" and rooms like "Sitterson SN014" or "Carroll 0111".

const DAY_CODE: Record<Weekday, string> = { MON: "Mo", TUE: "Tu", WED: "We", THU: "Th", FRI: "Fr", SAT: "Sa", SUN: "Su" };

const clock = (minute: number) => {
  const h = Math.floor(minute / 60);
  return `${((h + 11) % 12) + 1}:${String(minute % 60).padStart(2, "0")}${h < 12 ? "AM" : "PM"}`;
};

/** ["MON","WED","FRI"], 9:05–9:55 -> "MoWeFr 9:05AM - 9:55AM" (ConnectCarolina's meeting pattern). */
export function formatMeetingPattern(days: Weekday[], startMinute: number, endMinute: number): string {
  return `${WEEKDAYS.filter((d) => days.includes(d)).map((d) => DAY_CODE[d]).join("")} ${clock(startMinute)} - ${clock(endMinute)}`;
}

/** "MoWeFr 9:05AM - 9:55AM", "TuTh 3:30 PM-4:45 PM" -> days and minutes; null if it can't be read. */
export function parseMeetingPattern(input: string): { days: Weekday[]; startMinute: number; endMinute: number } | null {
  const m = /^\s*((?:Mo|Tu|We|Th|Fr|Sa|Su)+)\s+(\d{1,2}):(\d{2})\s*([AP]M)\s*[-–]\s*(\d{1,2}):(\d{2})\s*([AP]M)\s*$/i.exec(input);
  if (!m) return null;
  const codes = m[1].match(/../g)!.map((c) => c[0].toUpperCase() + c[1].toLowerCase());
  const days = WEEKDAYS.filter((d) => codes.includes(DAY_CODE[d]));
  const minute = (h: string, mm: string, ap: string) => ((Number(h) % 12) + (ap.toUpperCase() === "PM" ? 12 : 0)) * 60 + Number(mm);
  const startMinute = minute(m[2], m[3], m[4]);
  const endMinute = minute(m[5], m[6], m[7]);
  if (Number(m[2]) > 12 || Number(m[5]) > 12 || Number(m[3]) > 59 || Number(m[6]) > 59 || endMinute <= startMinute) return null;
  return { days, startMinute, endMinute };
}

/** Our rooms (SN014, FB007) as the sheet writes them: "Sitterson SN014". Campus rooms stay as they are. */
export function sheetRoom(roomName: string | null): string {
  if (!roomName) return "";
  return /^(SN|FB)\d/.test(roomName) ? `Sitterson ${roomName}` : roomName;
}

/** "Sitterson SN014" / "SN 014" -> { room: "SN014" }; "Carroll 0111" -> { campusRoom: "Carroll 0111" }; "" -> Registrar assigns. */
export function readSheetRoom(input: string, ourRooms: string[]): { room: string | null; campusRoom: string | null } {
  const text = input.trim().replace(/\s+/g, " ");
  if (!text) return { room: null, campusRoom: null };
  const name = normalizeRoomName(text.replace(/^(Sitterson|Brooks|Fred Brooks)\s+/i, ""));
  const ours = ourRooms.find((r) => normalizeRoomName(r) === name);
  return ours ? { room: ours, campusRoom: null } : { room: null, campusRoom: text };
}

/** "1" -> "001", like 25Live and ConnectCarolina. */
export const padSection = (s: string) => (/^\d{1,2}$/.test(s.trim()) ? s.trim().padStart(3, "0") : s.trim().toUpperCase());

/** "001" -> "1", like the sheet. */
export const shortSection = (s: string) => (/^\d+$/.test(s) ? String(Number(s)) : s);

/** The sheet's free-text Status as one of ours. */
export function readSheetStatus(text: string): PlanStatus {
  const s = text.toLowerCase();
  if (/submit|request|formstack|sent/.test(s)) return "CHANGE_REQUESTED";
  if (/confirm|final|done|ok\b/.test(s)) return "CONFIRMED";
  return "DRAFT";
}

export interface SheetPlanRow {
  /** 1-based line in what was pasted, for messages. */
  line: number;
  code: string;
  section: string;
  days: Weekday[];
  startMinute: number;
  endMinute: number;
  instructor: string | null;
  room: string;
  cap: number;
  todo: string;
  status: string;
}

const HEADERS: Record<string, keyof Omit<SheetPlanRow, "line" | "days" | "startMinute" | "endMinute"> | "pattern"> = {
  "course num": "code",
  course: "code",
  sec: "section",
  section: "section",
  "meeting pattern": "pattern",
  instructor: "instructor",
  room: "room",
  cap: "cap",
  todo: "todo",
  status: "status",
};

function splitTable(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const tab = lines.some((l) => l.includes("\t"));
  return lines.map((line) => {
    if (tab) return line.split("\t");
    // CSV with quotes ("a, b" stays one cell)
    const cells: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") {
        cells.push(cell);
        cell = "";
      } else cell += c;
    }
    cells.push(cell);
    return cells;
  });
}

/**
 * Reads rows copied from the planning sheet (pasted from Google Sheets, so tab-separated, or a CSV
 * download). The header row is found by its names, so extra or reordered columns are fine.
 */
export function parsePlanSheet(text: string, defaultSubject = "COMP", sourceTerm?: string): { rows: SheetPlanRow[]; errors: string[] } {
  const table = splitTable(text);
  const headerAt = table.findIndex((cells) => cells.some((c) => /^course( num)?$/i.test(c.trim())) && cells.some((c) => /meeting pattern/i.test(c)));
  if (headerAt < 0) return { rows: [], errors: ['Couldn\'t find the header row. Copy it too: "Course Num", "Sec", "Meeting pattern", …'] };
  const columns = table[headerAt].map((c) => HEADERS[c.trim().toLowerCase()]);
  const termColumn = table[headerAt].findIndex(c => c.trim().toLowerCase() === "term");
  if (sourceTerm && termColumn === -1) return { rows: [], errors: ["Add a Term column to the connected input tab."] };
  const rows: SheetPlanRow[] = [];
  const errors: string[] = [];
  table.slice(headerAt + 1).forEach((cells, i) => {
    const line = headerAt + i + 2;
    const get = (key: string) => (cells[columns.indexOf(key as never)] ?? "").trim();
    if (!cells.some((c) => c.trim())) return;
    const num = get("code");
    if (!num) return;
    if (sourceTerm) {
      const rowTerm = parseTerm(cells[termColumn] ?? "");
      if (!rowTerm) return void errors.push(`Line ${line}: enter a valid term, such as 2027SP.`);
      if (rowTerm !== sourceTerm) return;
    }
    const code = /^[A-Za-z]{2,5}\s*\d/.test(num) ? num.toUpperCase().replace(/^([A-Z]+)\s*/, "$1 ") : `${defaultSubject} ${num.toUpperCase()}`;
    if (!/^[A-Z]{2,5} \d{2,3}[A-Z]?$/.test(code)) return void errors.push(`Line ${line}: can't read course "${num}".`);
    const pattern = parseMeetingPattern(get("pattern"));
    if (!pattern) return void errors.push(`Line ${line} (${code}): can't read meeting pattern "${get("pattern")}". Use e.g. "MoWeFr 9:05AM - 9:55AM".`);
    const cap = Number(get("cap").replace(/,/g, "") || 0);
    if (!Number.isInteger(cap) || cap < 0) return void errors.push(`Line ${line} (${code}): can't read cap "${get("cap")}".`);
    rows.push({
      line,
      code,
      section: padSection(get("section") || "1"),
      ...pattern,
      instructor: get("instructor") || null,
      room: get("room"),
      cap,
      todo: get("todo"),
      status: get("status"),
    });
  });
  return { rows, errors };
}

export const PLAN_COLUMNS = [
  "Course Num",
  "Sec",
  "Meeting pattern",
  "Instructor",
  "Room",
  "Cap",
  "TODO",
  "Status",
  "Term",
  "Title",
  "Room seats",
  "Differs from 25Live",
  "Problems",
  "Last updated",
];

export interface PlanSheetRow {
  term: string;
  code: string;
  section: string;
  title: string;
  instructor: string | null;
  enrollment: number;
  planned: PlanSlot;
  capacity: number | null;
  status: PlanStatus;
  differences: PlanDifference[];
  /** True when 25Live has this meeting. */
  inLive: boolean;
  problems: string[];
  note: string | null;
  updatedAt: Date;
}

/**
 * The Plan tab of the client's spreadsheet: a read-only copy of the planner, one row per meeting. The first
 * eight columns are the department's own planning-sheet layout; ours follow.
 */
export function buildPlanRows(rows: PlanSheetRow[]): string[][] {
  const sorted = [...rows].sort(
    (a, b) => compareTerms(a.term, b.term) || a.code.localeCompare(b.code) || a.section.localeCompare(b.section) || a.planned.startMinute - b.planned.startMinute,
  );
  return [
    PLAN_COLUMNS,
    ...sorted.map((r) => [
      r.code.startsWith("COMP ") ? r.code.slice(5) : r.code,
      shortSection(r.section),
      formatMeetingPattern(r.planned.days, r.planned.startMinute, r.planned.endMinute),
      r.instructor ?? "",
      sheetRoom(r.planned.roomName),
      String(r.enrollment),
      r.note ?? "",
      PLAN_STATUS_LABEL[r.status],
      termLabel(r.term),
      r.title,
      r.capacity == null ? "" : String(r.capacity),
      !r.inLive ? "Not in 25Live yet" : r.differences.map((d) => `${d.field}: ${d.live} -> ${d.planned}`).join("; "),
      r.problems.join("; "),
      r.updatedAt.toISOString(),
    ]),
  ];
}
