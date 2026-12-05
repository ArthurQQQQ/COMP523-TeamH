import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { deriveTeachingExperience, type TeachingExperience } from "@/lib/teaching-experience";
import { ServiceError } from "./errors";
import { isHistorySpecialCourse, normalizeHistoryCourseCode } from "@/lib/course-history-identity";

const Query = z.object({
  courseCode: z.string().trim().min(1).max(40),
  term: z.string().regex(/^\d{4}(SP|SU|FA)$/u),
  topic: z.string().trim().max(200).nullish(),
}).strict();
const INSTRUCTOR_LIMIT = 500;
const HISTORY_LIMIT = 5_000;

export interface TeachingHistoryResult {
  courseCode: string;
  term: string;
  topic: string | null;
  asOf: string;
  truncated: boolean;
  instructors: { id: string; name: string; email: string | null; experience: TeachingExperience; priorRoomNames: string[] }[];
  note: string;
}

function newYorkDate(now: Date): string {
  if (!Number.isFinite(now.getTime())) throw new ServiceError("The teaching-history reference date is unavailable.", 500);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (name: Intl.DateTimeFormatPartTypes) => parts.find((value) => value.type === name)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Approved scheduling staff can inspect recorded teaching evidence, never infer tenure from sign-in. */
export async function lookupTeachingHistory(input: unknown, now = new Date()): Promise<TeachingHistoryResult> {
  const parsed = Query.safeParse(input);
  if (!parsed.success) throw new ServiceError("Provide a course code, target term such as 2027SP, and an optional exact topic.", 400);
  const compact = parsed.data.courseCode.normalize("NFKC").replace(/\s+/gu, "").toUpperCase();
  const courseCode = normalizeHistoryCourseCode(parsed.data.courseCode);
  if (!courseCode) throw new ServiceError("Use a course code such as COMP 211. Class Numbers are term-specific and cannot identify a course across terms.", 400);
  const topic = parsed.data.topic?.normalize("NFKC").replace(/\s+/gu, " ").trim() || null;
  const isSpecialTopic = isHistorySpecialCourse(courseCode);
  if (isSpecialTopic && !topic) throw new ServiceError(`Provide the exact topic for ${courseCode}; its course number alone does not identify the same subject across terms.`, 400);
  const asOf = newYorkDate(now);
  const target = { term: parsed.data.term, courseCode, courseTopic: topic, isSpecialTopic };
  const candidateRows = await prisma.instructorProfile.findMany({
    where: { history: { some: { OR: [courseCode, compact].map((value) => ({ courseCode: { equals: value, mode: "insensitive" as const } })) } } },
    select: { id: true, name: true, email: true, uncStartDate: true, affiliationSource: true, affiliationConfirmedAt: true, affiliationConfirmedBy: true },
    orderBy: [{ name: "asc" }, { id: "asc" }], take: INSTRUCTOR_LIMIT + 1,
  });
  const candidates = candidateRows.slice(0, INSTRUCTOR_LIMIT);
  const history = candidates.length ? await prisma.assignmentHistory.findMany({
    // Do not filter this read by code/topic: a later correction may have changed that identity.
    where: { instructorId: { in: candidates.map((profile) => profile.id) } },
    include: { room: { select: { name: true } } },
    orderBy: [{ recordedAt: "desc" }, { id: "asc" }], take: HISTORY_LIMIT + 1,
  }) : [];
  const historyTruncated = history.length > HISTORY_LIMIT;
  const truncated = candidateRows.length > INSTRUCTOR_LIMIT || historyTruncated;
  const instructors = candidates.map((profile) => {
    const rows = history.filter((fact) => fact.instructorId === profile.id);
    const experience = deriveTeachingExperience(profile, historyTruncated ? [] : rows, target, asOf);
    if (historyTruncated) experience.courseExperience = {
      status: "unknown", priorTerms: [], priorRoomIds: [], evidenceCount: 0,
      notes: ["The historical record limit was reached. Prior room or returning-course claims are withheld until the complete correction history is reviewed."],
    };
    const roomNames = new Map(rows.map((fact) => [fact.roomId, fact.room.name]));
    return { id: profile.id, name: profile.name, email: profile.email, experience, priorRoomNames: experience.courseExperience.priorRoomIds.flatMap((id) => roomNames.has(id) ? [roomNames.get(id)!] : []) };
  }).filter((profile) => profile.experience.courseExperience.status !== "no_verified_history");
  const note = [
    truncated ? "This lookup is incomplete because a record limit was reached." : instructors.some((profile) => profile.experience.courseExperience.status === "returning") ? "Verified prior-course matches were found in recorded data." : "No verified match in recorded data.",
    historyTruncated ? "Narrow or review the historical data before using it for room priority." : "Only earlier terms and verified source records count; ambiguous or unconfirmed records are labeled unknown.",
    "Absence of a verified record does not prove a first-time instructor or establish when someone joined UNC. This is one UNC workspace; department labels do not provide separate university datasets.",
  ].join(" ");
  return { courseCode, term: target.term, topic, asOf, truncated, instructors, note };
}
