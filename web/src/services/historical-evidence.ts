import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isHistorySpecialCourse, normalizeHistoryCourseCode, normalizeHistoryTopic } from "@/lib/course-history-identity";
import { deriveHistoricalCourseAliases, isSingleHistoricalInstructorName, normalizeHistoricalInstructorName, type HistoricalEvidenceQuery, type HistoricalEvidenceRecord, type HistoricalEvidenceResult } from "@/lib/historical-evidence";
import { ServiceError } from "./errors";

const term = z.string().regex(/^\d{4}(SP|SU|FA)$/u);
const text = z.string().trim().max(400);
const code = z.string().trim().min(1).max(40).refine((value) => normalizeHistoryCourseCode(value) !== null);
const Query = z.object({
  query: text.optional(), courseCode: code.optional(), topic: text.optional(), instructorName: text.optional(),
  beforeTerm: term.optional(), term: term.optional(), reviewStatus: z.enum(["PENDING", "CONFIRMED", "REJECTED"]).optional(),
  offset: z.number().int().min(0).max(50_000).default(0), limit: z.number().int().min(1).max(100).default(25),
}).strict().refine((query) => !query.term || !query.beforeTerm || termOrder(query.term) < termOrder(query.beforeTerm), "The selected term must be earlier than beforeTerm.");
const RoomQuery = z.object({ courseCode: code, topic: text.nullish(), instructorName: z.string().trim().min(1).max(400), targetTerm: term }).strict();
const READ_LIMIT = 50_000;
const note = "Pending review records are unverified source observations; published schedules and planning drafts retain their distinct labels. They do not establish verified teaching or instructor preferences. Planning drafts never provide room priority. Missing history does not establish first-time teaching, seniority, or availability. Source Class Numbers identify their historical term only.";
function termOrder(value: string): number { return Number(value.slice(0, 4)) * 3 + ["SP", "SU", "FA"].indexOf(value.slice(4)); }
function normalizeSearch(value: string): string { return value.normalize("NFKC").toLocaleLowerCase("en-US").replace(/,/gu, " ").replace(/\s+/gu, " ").trim(); }

type StoredEvidence = Awaited<ReturnType<typeof prisma.historicalCourseEvidence.findMany>>[number];
function record(row: StoredEvidence): HistoricalEvidenceRecord {
  return {
    id: row.id, term: row.term, courseCode: row.courseCode, courseCodeRaw: row.courseCodeRaw, courseAliases: [...new Set([...row.courseAliases, ...deriveHistoricalCourseAliases(row.courseCode ?? row.courseCodeRaw, row.notes)])],
    section: row.section, classNumber: row.classNumber, title: row.title, instructorName: row.instructorName,
    roomRaw: row.roomRaw, roomName: row.roomName, scheduleRaw: row.scheduleRaw, notes: row.notes,
    evidenceKind: row.evidenceKind, reviewStatus: row.reviewStatus, sourceName: row.sourceName, sourceUrl: row.sourceUrl,
    sourceHash: row.sourceHash, sourceRow: row.sourceRow, retrievedAt: row.retrievedAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null, reviewedBy: row.reviewedBy, reviewNote: row.reviewNote,
  };
}
async function readCompleteEvidence(): Promise<HistoricalEvidenceRecord[]> {
  const rows = await prisma.historicalCourseEvidence.findMany({ orderBy: [{ term: "desc" }, { sourceName: "asc" }, { sourceRow: "asc" }, { id: "asc" }], take: READ_LIMIT + 1 });
  if (rows.length > READ_LIMIT) throw new ServiceError("The historical evidence read limit was reached; no incomplete result was returned. Review the archive before continuing.", 400);
  return rows.map(record);
}
function courseMatches(row: HistoricalEvidenceRecord, courseCode: string): boolean {
  return normalizeHistoryCourseCode(row.courseCode) === courseCode || row.courseAliases.some((alias) => normalizeHistoryCourseCode(alias) === courseCode);
}
function queryMatches(row: HistoricalEvidenceRecord, query: string): boolean {
  // Token search is for discovery only; scheduling below uses exact identities.
  const expanded = normalizeSearch(query).replace(/\b([a-z]{2,8})(\d{1,4}[a-z]?)\b/gu, "$1 $2");
  const codes = [...expanded.matchAll(/\b([a-z]{2,8}) (\d{1,4}[a-z]?)\b/gu)].map((match) => normalizeHistoryCourseCode(`${match[1]} ${match[2]}`)!);
  if (codes.some((code) => !courseMatches(row, code))) return false;
  const haystack = normalizeSearch([row.courseCode, ...row.courseAliases, row.courseCodeRaw, row.title, row.instructorName, row.term, row.section, row.classNumber, row.roomRaw, row.roomName, row.notes, row.sourceName].filter(Boolean).join(" "));
  return expanded.split(" ").every((token) => haystack.includes(token));
}

/** Approved scheduling staff may inspect pending sources without promoting them to preferences. */
async function searchEvidence(input: HistoricalEvidenceQuery, publishedOnly: boolean, excludeRejected = false): Promise<HistoricalEvidenceResult> {
  const parsed = Query.safeParse(input);
  if (!parsed.success) throw new ServiceError("Use a valid course code, exact topic, historical term and a page limit from 1 to 100. Unsupported lookup fields are not accepted.", 400);
  const query = parsed.data;
  const allRows = await readCompleteEvidence();
  const rows = publishedOnly ? allRows.filter((row) => row.evidenceKind === "published_course_schedule" && row.reviewStatus !== "REJECTED").map((row) => {
    const { reviewedBy, reviewNote, ...publicRecord } = row;
    void reviewedBy; void reviewNote;
    return publicRecord;
  }) : excludeRejected ? allRows.filter((row) => row.reviewStatus !== "REJECTED") : allRows;
  const courseCode = query.courseCode ? normalizeHistoryCourseCode(query.courseCode)! : null;
  const filtered = rows.filter((row) => (!query.query || queryMatches(row, query.query))
    && (!courseCode || courseMatches(row, courseCode))
    && (!query.topic || normalizeHistoryTopic(row.title) === normalizeHistoryTopic(query.topic))
    && (!query.instructorName || normalizeHistoricalInstructorName(row.instructorName ?? "") === normalizeHistoricalInstructorName(query.instructorName))
    && (!query.beforeTerm || termOrder(row.term) < termOrder(query.beforeTerm))
    && (!query.term || row.term === query.term) && (!query.reviewStatus || row.reviewStatus === query.reviewStatus));
  return {
    total: rows.length, matchedTotal: filtered.length,
    counts: { pending: rows.filter((row) => row.reviewStatus === "PENDING").length, confirmed: rows.filter((row) => row.reviewStatus === "CONFIRMED").length, rejected: rows.filter((row) => row.reviewStatus === "REJECTED").length, planningDrafts: rows.filter((row) => row.evidenceKind === "historical_planning_draft").length },
    records: filtered.slice(query.offset, query.offset + query.limit), offset: query.offset, limit: query.limit,
    hasMore: query.offset + query.limit < filtered.length, note,
  };
}
/** Scheduling staff may inspect the complete archive. */
export async function searchHistoricalEvidence(input: HistoricalEvidenceQuery): Promise<HistoricalEvidenceResult> { return searchEvidence(input, false); }
/** Agent tools may describe draft context, but rejected source observations are never supplied. */
export async function searchAgentHistoricalEvidence(input: HistoricalEvidenceQuery): Promise<HistoricalEvidenceResult> { return searchEvidence(input, false, true); }
/** Faculty see published source observations, not internal drafts or reviewer metadata. */
export async function searchPublishedHistoricalEvidence(input: HistoricalEvidenceQuery): Promise<HistoricalEvidenceResult> { return searchEvidence(input, true); }

export async function getHistoricalEvidence(id: string): Promise<HistoricalEvidenceRecord> {
  if (!z.string().trim().min(1).max(160).safeParse(id).success) throw new ServiceError("Choose a valid historical record.", 400);
  const row = await prisma.historicalCourseEvidence.findUnique({ where: { id } });
  if (!row) throw new ServiceError("The historical source record was not found.", 404);
  return record(row);
}
export async function findHistoricalRoomEvidence(input: { courseCode: string; topic?: string | null; instructorName: string; targetTerm: string }): Promise<HistoricalEvidenceRecord[]> {
  const parsed = RoomQuery.safeParse(input);
  if (!parsed.success) throw new ServiceError("Historical room evidence requires a course, full instructor name and valid target term.", 400);
  const query = parsed.data, courseCode = normalizeHistoryCourseCode(query.courseCode)!;
  if (isHistorySpecialCourse(courseCode) && !normalizeHistoryTopic(query.topic)) return [];
  const teacher = normalizeHistoricalInstructorName(query.instructorName);
  if (!isSingleHistoricalInstructorName(query.instructorName)) return [];
  const rows = await readCompleteEvidence();
  return rows.filter((row) => row.evidenceKind === "published_course_schedule" && row.reviewStatus !== "REJECTED"
    && termOrder(row.term) < termOrder(query.targetTerm) && courseMatches(row, courseCode)
    && isSingleHistoricalInstructorName(row.instructorName) && normalizeHistoricalInstructorName(row.instructorName ?? "") === teacher
    && (!isHistorySpecialCourse(courseCode) || normalizeHistoryTopic(row.title) === normalizeHistoryTopic(query.topic)));
}
