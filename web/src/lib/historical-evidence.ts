import { z } from "zod";
import { normalizeHistoryCourseCode } from "./course-history-identity";

export type HistoricalEvidenceReviewStatus = "PENDING" | "CONFIRMED" | "REJECTED";
export type HistoricalEvidenceKind = "published_course_schedule" | "historical_planning_draft";

/** Source observations remain separate from current courses, profiles and occupancy. */
export interface HistoricalEvidenceRecord {
  id: string;
  term: string;
  courseCode: string | null;
  courseAliases: string[];
  courseCodeRaw?: string | null;
  section: string;
  classNumber: string | null;
  title: string;
  instructorName: string | null;
  roomRaw: string | null;
  roomName: string | null;
  scheduleRaw: string | null;
  notes: string | null;
  evidenceKind: HistoricalEvidenceKind;
  reviewStatus: HistoricalEvidenceReviewStatus;
  sourceName: string;
  sourceUrl: string;
  sourceHash: string;
  sourceRow: number;
  retrievedAt: string;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
  reviewNote?: string | null;
}

export interface HistoricalEvidenceQuery {
  query?: string;
  courseCode?: string;
  topic?: string;
  instructorName?: string;
  beforeTerm?: string;
  term?: string;
  reviewStatus?: HistoricalEvidenceReviewStatus;
  offset?: number;
  limit?: number;
}

export interface HistoricalEvidenceResult {
  total: number;
  matchedTotal: number;
  counts: { pending: number; confirmed: number; rejected: number; planningDrafts: number };
  records: HistoricalEvidenceRecord[];
  offset: number;
  limit: number;
  hasMore: boolean;
  note: string;
}

/** Full token equality only. No nickname, omitted middle name or initial expansion. */
export function normalizeHistoricalInstructorName(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("en-US").replace(/,/gu, " ").trim().split(/\s+/u).filter(Boolean).sort().join(" ");
}

/** Only an explicit single-person label may support a teacher-specific room claim. */
export function isSingleHistoricalInstructorName(value: string | null | undefined): boolean {
  if (typeof value !== "string") return false;
  const name = value.normalize("NFKC").trim();
  if (!name || /[;&/＋+|\r\n]|\band\b/iu.test(name) || (name.match(/,/gu)?.length ?? 0) > 1) return false;
  const words = name.toLocaleLowerCase("en-US").replace(/[^\p{L}]/gu, " ").replace(/\s+/gu, " ");
  if (/\b(?:t\s*b\s*[adc]|staff|faculty|instructor|unknown|pending|unassigned|team|to be (?:announced|assigned|determined))\b/u.test(words)) return false;
  const compact = name.toLocaleLowerCase("en-US").replace(/[^\p{L}]/gu, "");
  if (["tba", "tbd", "tbc", "tobeannounced", "tobeassigned", "tobedetermined", "staff", "staffmember", "faculty", "instructor", "unknown", "pending", "unassigned", "notavailable", "na", "none", "null", "team", "teachingteam", "coursestaff", "departmentstaff"].includes(compact)) return false;
  const tokens = name.replace(/,/gu, " ").split(/\s+/u).filter(Boolean);
  return tokens.every((token) => /\p{L}/u.test(token)) && tokens.filter((token) => token.replace(/[^\p{L}]/gu, "").length >= 2).length >= 2;
}

const nullableRaw = z.string().max(20_000).nullable();
const timestamp = z.iso.datetime({ offset: true }).refine((value) => {
  const literalDay = value.slice(0, 10), date = new Date(`${literalDay}T00:00:00Z`);
  return Number.isFinite(Date.parse(value)) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === literalDay;
}, "Use a real retrieval date.");
const Source = z.object({
  name: z.string().min(1).max(200),
  row: z.number().int().min(1),
  url: z.url().max(4_000).refine((value) => ["https:", "http:"].includes(new URL(value).protocol), "Use an HTTP source link."),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  retrievedAt: timestamp,
}).strict();
const SourceRow = z.object({
  recordId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/u),
  term: z.string().regex(/^\d{4}(SP|SU|FA)$/u),
  courseCode: nullableRaw,
  courseCodeRaw: nullableRaw,
  sectionRaw: z.string().min(1).max(200),
  classNumber: z.string().regex(/^\d{1,20}$/u).nullable(),
  title: z.string().min(1).max(2_000),
  specialTopicRequiresReview: z.boolean(),
  instructorNameRaw: nullableRaw,
  instructorId: z.null(),
  roomRaw: nullableRaw,
  roomCodeCandidate: z.string().regex(/^[A-Z]{2}\d{3}$/u).nullable(),
  scheduleRaw: nullableRaw,
  enrollmentCapRaw: nullableRaw,
  planningNoteRaw: nullableRaw,
  sourceConfirmationRaw: nullableRaw,
  courseNumberFilledFromPreviousSourceRow: z.boolean(),
  evidenceKind: z.enum(["published_course_schedule", "historical_planning_draft"]),
  reviewStatus: z.literal("pending_department_review"),
  verified: z.literal(false),
  preferenceSatisfied: z.null(),
  source: Source,
}).strict();
const Bundle = z.object({ summary: z.record(z.string(), z.unknown()).optional(), records: z.array(SourceRow).min(1).max(10_000) }).strict();

export interface PreparedHistoricalEvidence extends HistoricalEvidenceRecord {
  courseCodeRaw: string | null;
  instructorNameNormalized: string | null;
  rawEvidence: z.infer<typeof SourceRow>;
}

function explicitCourseAliases(raw: string | null): string[] {
  if (!raw) return [];
  const single = normalizeHistoryCourseCode(raw);
  if (single) return [single];
  const combined = /^([A-Z]{2,8})\s*(\d{1,4}[A-Z]?)(?:\s*\/\s*(?:[A-Z]{2,8}\s*)?\d{1,4}[A-Z]?)+$/u.exec(raw.normalize("NFKC").trim().toUpperCase());
  if (!combined) return [];
  return [...new Set(raw.normalize("NFKC").trim().toUpperCase().split(/\s*\/\s*/u).flatMap((part) => {
    const code = normalizeHistoryCourseCode(/^\d/u.test(part) ? `${combined[1]} ${part}` : part);
    return code ? [code] : [];
  }))];
}

/** Derives aliases only from literal combined codes or explicit source cross-list/joint declarations. */
export function deriveHistoricalCourseAliases(raw: string | null | undefined, notes?: string | null): string[] {
  const aliases = explicitCourseAliases(raw ?? null);
  const text = notes?.normalize("NFKC").trim() ?? "";
  if (!aliases.length || !text) return aliases;
  const crossList = /(?:^|;)\s*\*?\s*cross[\s-]+listed\s+as\s+([a-z]{2,8}\s*\d{1,4}[a-z]?)(?:\s*-\s*\d{1,4}[a-z]?)?\s*(?=;|$)/giu;
  for (const match of text.matchAll(crossList)) {
    const code = normalizeHistoryCourseCode(match[1]);
    if (code) aliases.push(code);
  }
  // Department is inherited only when the row itself is a member of the explicit joint list.
  const department = /^([A-Z]{2,8}) /u.exec(aliases[0])?.[1];
  const joint = /(?:^|;)\s*joint\s+(\d{1,4}[a-z]?(?:\s*\/\s*\d{1,4}[a-z]?)+)\s*(?=;|$)/giu;
  if (department) for (const match of text.matchAll(joint)) {
    const members = match[1].split(/\s*\/\s*/u).flatMap((part) => {
      const code = normalizeHistoryCourseCode(`${department} ${part}`);
      return code ? [code] : [];
    });
    if (members.some((code) => aliases.includes(code))) aliases.push(...members);
  }
  return [...new Set(aliases)];
}

/** Parses the evidence envelope, never accepts caller-supplied review decisions. */
export function parseHistoricalEvidenceBundle(input: unknown): PreparedHistoricalEvidence[] {
  const parsed = Bundle.parse(input);
  const ids = new Set<string>(), sources = new Set<string>();
  const rows = parsed.records.map((raw): PreparedHistoricalEvidence => {
    const sourceIdentity = JSON.stringify([raw.source.url, raw.source.sha256, raw.source.row]);
    if (ids.has(raw.recordId) || sources.has(sourceIdentity)) throw new Error("The bundle repeats a source row or record ID.");
    ids.add(raw.recordId); sources.add(sourceIdentity);
    const courseCodeRaw = raw.courseCodeRaw ?? raw.courseCode;
    const courseAliases = deriveHistoricalCourseAliases(courseCodeRaw, raw.planningNoteRaw);
    const declaredAliases = explicitCourseAliases(raw.courseCode);
    if (raw.courseCode && courseCodeRaw && declaredAliases.some((code) => !courseAliases.includes(code))) throw new Error("Course interpretation conflicts with the literal source code.");
    return {
      id: raw.recordId, term: raw.term, courseCode: normalizeHistoryCourseCode(courseCodeRaw), courseCodeRaw, courseAliases,
      section: raw.sectionRaw, classNumber: raw.classNumber, title: raw.title,
      instructorName: raw.instructorNameRaw, instructorNameNormalized: raw.instructorNameRaw ? normalizeHistoricalInstructorName(raw.instructorNameRaw) : null,
      roomRaw: raw.roomRaw, roomName: raw.roomCodeCandidate, scheduleRaw: raw.scheduleRaw, notes: raw.planningNoteRaw,
      evidenceKind: raw.evidenceKind, reviewStatus: "PENDING", sourceName: raw.source.name, sourceUrl: raw.source.url,
      sourceHash: raw.source.sha256, sourceRow: raw.source.row, retrievedAt: raw.source.retrievedAt, rawEvidence: raw,
    };
  });
  if (parsed.summary) {
    if (parsed.summary.records !== undefined && parsed.summary.records !== rows.length) throw new Error("Bundle count does not match its source rows.");
    if (parsed.summary.planningDraftRecords !== undefined && parsed.summary.planningDraftRecords !== rows.filter((row) => row.evidenceKind === "historical_planning_draft").length) throw new Error("Bundle draft count does not match its source rows.");
    if (parsed.summary.bySource !== undefined) {
      const counts = Object.fromEntries([...new Set(rows.map((row) => row.sourceName))].sort().map((name) => [name, rows.filter((row) => row.sourceName === name).length]));
      const declared = z.record(z.string(), z.number().int().min(0)).parse(parsed.summary.bySource);
      if (JSON.stringify(Object.fromEntries(Object.entries(declared).sort())) !== JSON.stringify(counts)) throw new Error("Bundle source counts do not match its source rows.");
    }
  }
  return rows;
}
