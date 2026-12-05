import { createHash } from "node:crypto";
import { z } from "zod";
import { readExport, type ExportData } from "@/integrations/twentyfive-live/export-file";
import { configuredRooms } from "./rooms";
import { normalizeRoomName } from "./scheduling";
import { ServiceError } from "@/services/errors";
import { isDepartmentCsvHeader, prepareDepartmentRows } from "./department-csv";

export const MAX_ANNUAL_CSV_BYTES = 10_000_000;
export const MAX_ANNUAL_CSV_ROWS = 50_000;
export const MAX_ANNUAL_JSON_BYTES = 22_000_000;
export interface AnnualCsvSummary {
  sourceKind?: "its_export" | "department_table";
  year: number; filename: string; rows: number; courses: number; bookings: number; rooms: number;
  terms: string[]; from: string; to: string; omittedRows: number; notes: string[];
}
export interface AnnualCsvPreview { kind: "preview"; digest: string; summary: AnnualCsvSummary }
export interface AnnualCsvImported {
  kind: "imported"; digest: string; summary: AnnualCsvSummary;
  result: { created: number; updated: number; unchanged: number; keptLocal: number; bookings: { created: number; updated: number; unchanged: number }; notes: string[] };
}
export interface AnnualCsvHistory {
  imports: { id: string; year: number; filename: string; digest: string; importedAt: string; actorEmail: string; summary: AnnualCsvSummary }[];
  limit: 20;
}
const filename = z.string().trim().min(5).max(255).refine((name) => /\.csv$/i.test(name) && !/[\\/\u0000-\u001f\u007f]/.test(name), "Choose a CSV filename without a directory path.");
const fields = { year: z.number().int().min(1900).max(2200), filename, csv: z.string().min(1) };
const CsvInput = z.object(fields).strict();
export const AnnualCsvAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview"), ...fields }).strict(),
  z.object({ action: z.literal("import"), ...fields, previewDigest: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
]);
const columns = ["Event Name", "Day", "Setup", "Event Start", "Event End", "Takedown", "Location", "Formal Name", "Exp. Head Count", "Reg. Head Count", "Event Title", "Event Type", "Organization"];
const SECTION = /^([A-Z]{2,5}) (\d{2,3}[A-Z]?) (\d{3})(?: ([A-Z]{2}))? (\d+) (\d{4})$/;
const fail = (message: string): never => { throw new ServiceError(message, 400); };

/** Strict RFC-style field boundaries; the legacy file parser intentionally stays permissive. */
function strictRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", state: "start" | "plain" | "quoted" | "closed" = "start";
  const finishField = () => { row.push(field); field = ""; state = "start"; };
  const finishRow = () => { finishField(); if (row.some((cell) => cell.trim())) rows.push(row); row = []; if (rows.length > MAX_ANNUAL_CSV_ROWS + 1) fail("Choose a CSV with no more than 50,000 data rows."); };
  for (let index = 0; index < csv.length; index++) {
    const char = csv[index];
    if (state === "quoted") {
      if (char === '"') { if (csv[index + 1] === '"') { field += '"'; index++; } else state = "closed"; }
      else field += char;
      continue;
    }
    if (char === ",") { finishField(); continue; }
    if (char === "\r" || char === "\n") { if (char === "\r" && csv[index + 1] === "\n") index++; finishRow(); continue; }
    if (state === "closed") fail(`CSV row ${rows.length + 1} has text after a closing quote.`);
    if (char === '"') { if (state !== "start") fail(`CSV row ${rows.length + 1} has an unexpected quote.`); state = "quoted"; }
    else { field += char; state = "plain"; }
  }
  if (state === "quoted") fail("The CSV ends inside an unclosed quoted field.");
  if (field || row.length || state === "closed") finishRow();
  return rows;
}
const serialized = (rows: string[][]) => rows.map((row) => row.map((cell) => /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell).join(",")).join("\r\n");
function date(value: string, row: number, year: number): string {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (!match) return fail(`CSV row ${row}: Day must be a valid M/D/YYYY date in ${year}.`);
  const result = `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
  const parsed = new Date(`${result}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== result || Number(match[3]) !== year) return fail(`CSV row ${row}: Day must be a valid calendar date in ${year}.`);
  return result;
}
function minute(value: string, row: number): number {
  const match = /^(\d{1,2}):([0-5]\d)\s*(AM|PM)$/i.exec(value);
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 12) return fail(`CSV row ${row}: use times from 1:00 AM through 12:59 PM, with minutes 00–59.`);
  return Number(match[1]) % 12 * 60 + Number(match[2]) + (match[3].toUpperCase() === "PM" ? 720 : 0);
}

/** Parses and validates the whole file before any database access or mutation. */
export function prepareAnnualCsv(input: unknown): { digest: string; summary: AnnualCsvSummary; data: ExportData; sourceRows?: Record<string, number[]> } {
  const parsed = CsvInput.safeParse(input);
  if (!parsed.success) return fail("Choose a calendar year (1900–2200), a CSV filename and nonempty CSV contents. Extra fields are not accepted.");
  const { year, filename, csv } = parsed.data;
  if (Buffer.byteLength(csv, "utf8") > MAX_ANNUAL_CSV_BYTES) return fail("Choose a CSV no larger than 10 MB.");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(csv) || /\p{Surrogate}/u.test(csv)) return fail("The CSV contains invalid control characters or Unicode. Save it as UTF-8 CSV.");
  const [rawHeader, ...rows] = strictRows(csv.replace(/^\uFEFF/, ""));
  if (!rawHeader || !rows.length) return fail("Choose a CSV with a header and at least one data row.");
  const header = rawHeader.map((name) => name.trim());
  if (header.some((name) => name.length > 160) || header.length > 100 || new Set(header.map((name) => name.toLowerCase())).size !== header.length) return fail("The CSV has duplicate headers or too many columns.");
  const digest = createHash("sha256").update(JSON.stringify([year, filename, csv])).digest("hex");
  const missing = columns.filter((name) => name !== "Formal Name" && !header.includes(name));
  // Preserve complete ITS exports even when they include optional department-like columns.
  if (missing.length && isDepartmentCsvHeader(header)) return { digest, ...prepareDepartmentRows({ header, rows, year, filename }) };
  if (missing.length) return fail(`The CSV is missing required columns: ${missing.join(", ")}.`);
  const get = (row: string[], name: string) => (row[header.indexOf(name)] ?? "").trim();
  const knownRooms = new Set(configuredRooms().keys());
  const dates: string[] = [];
  const eventIdentities = new Map<string, string>();
  const courseIdentities = new Map<string, string>();
  let omittedRows = 0;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index], number = index + 2;
    if (row.length !== header.length) return fail(`CSV row ${number} has ${row.length} fields; the header has ${header.length}.`);
    if (row.some((cell) => cell.length > 2_000)) return fail(`CSV row ${number} contains an excessively long field.`);
    const day = date(get(row, "Day"), number, year); dates.push(day);
    const start = minute(get(row, "Event Start"), number), end = minute(get(row, "Event End"), number);
    const setup = get(row, "Setup") ? minute(get(row, "Setup"), number) : start;
    const takedown = get(row, "Takedown") ? minute(get(row, "Takedown"), number) : end;
    if (start >= end || setup > start || takedown < end) return fail(`CSV row ${number}: event and room-hold times must be ordered within the same day.`);
    for (const column of ["Exp. Head Count", "Reg. Head Count"]) {
      const count = get(row, column);
      if (count && (!/^\d+$/.test(count) || !Number.isSafeInteger(Number(count)) || Number(count) > 1_000_000)) return fail(`CSV row ${number}: head counts must be nonnegative whole numbers up to 1,000,000.`);
    }
    const location = get(row, "Location"), room = normalizeRoomName(location.replace(/^[A-Z]+-/, ""));
    if (!location || !knownRooms.has(room)) omittedRows++;
    const name = get(row, "Event Name");
    if (!name) return fail(`CSV row ${number}: Event Name is required.`);
    if (name.length > 500) return fail(`CSV row ${number}: Event Name must be no longer than 500 characters.`);
    const section = SECTION.exec(name);
    if (section && (setup !== start || takedown !== end)) return fail(`CSV row ${number}: Course setup/takedown buffers need separate room-hold rows before import.`);
    if (section) {
      const key = `${section[6]}|${section[5]}`;
      const signature = JSON.stringify([section[1], section[2], section[3], get(row, "Event Title").normalize("NFKC").replace(/\s+/gu, " ").toLocaleLowerCase("en-US")]);
      if (courseIdentities.has(key) && courseIdentities.get(key) !== signature) return fail(`CSV row ${number}: the same source term and Class Number has conflicting course details or topic titles.`);
      courseIdentities.set(key, signature);
    }
    if (section && section[5].length > 32) return fail(`CSV row ${number}: Class Number is too long.`);
    if (section && /^2\d{3}$/.test(section[6]) && Number(`20${section[6].slice(1, 3)}`) !== year) return fail(`CSV row ${number}: the source course term does not belong to selected year ${year}.`);
    if (!section && location && knownRooms.has(room)) {
      const key = [name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), room, day, setup].join("|");
      const signature = JSON.stringify([name, get(row,"Event Title"), get(row,"Organization"), get(row,"Event Type"), setup,takedown,start,end,get(row,"Exp. Head Count"),get(row,"Reg. Head Count")]);
      if (eventIdentities.has(key) && eventIdentities.get(key) !== signature) return fail(`CSV row ${number}: conflicting duplicate event identity. Separate the source events before importing.`);
      eventIdentities.set(key, signature);
    }
  }
  const data = readExport(serialized([header, ...rows]), [...knownRooms]);
  if (!data.reservations.length && !data.events.length) return fail("No rows can be scheduled in the configured CS rooms. Check Location values and the room list.");
  const terms = [...new Set(data.reservations.map((row) => row.term_code))].sort();
  const sortedDates = dates.sort();
  const notes = ["Observed date bounds do not establish complete annual coverage or current availability. Prior years, absent rows and locally edited meetings are retained.",
    ...(terms.some((term) => !/^\d{4}(SP|FA)$/.test(term)) ? ["Summer sessions and unrecognized terms retain their distinct source term codes. They are not merged into one semester; the room planner's normalized-term workflow may require separate review."] : []),
    ...data.notes,
    ...(data.notes.some((note) => note.length > 500) ? ["Long omission notes were shortened. The omitted-row total above includes all omitted rows."] : []),
  ].slice(0, 20).map((note) => note.length > 500 ? `${note.slice(0, 499)}…` : note);
  return { digest, data, summary: { sourceKind: "its_export", year, filename, rows: rows.length, courses: new Set(data.reservations.map((row) => `${row.term_code}|${row.class_number ?? row.event_name}`)).size, bookings: data.events.length, rooms: data.spaces.length, terms, from: sortedDates[0], to: sortedDates.at(-1)!, omittedRows, notes } };
}
