import { prisma } from "@/lib/prisma";
import { ServiceError } from "./errors";

/** Complete recorded facts, including unconfirmed entries; never a claim of complete UNC history. */
export async function teachingHistoryExport() {
  const history = await prisma.assignmentHistory.findMany({
    include: { instructor: { select: { name: true, email: true, uncStartDate: true, affiliationSource: true, affiliationConfirmedAt: true, affiliationConfirmedBy: true } }, room: { select: { name: true } } },
    orderBy: [{ recordedAt: "desc" }, { id: "asc" }], take: 50_001,
  });
  if (history.length > 50_000) throw new ServiceError("The history exceeds the export limit. Ask the workspace administrator for a complete database export; no partial download was generated.", 400);
  return { generatedAt: new Date().toISOString(), history, note: "All recorded teaching assignments in this workspace. Verification and affiliation sources are retained; an absent or unconfirmed record is not proof that an instructor is new. Class Numbers identify sections within a term only." };
}

export function teachingHistoryCsv(data: Awaited<ReturnType<typeof teachingHistoryExport>>): string {
  const cell = (value: unknown): string => {
    let text = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : String(value);
    if (/^\s*[=+@-]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const fields = ["id", "instructor_id", "instructor", "email", "term", "class_number", "course_code", "course_topic", "course_label", "room_id", "room", "preference_satisfied", "source", "verified", "verified_by", "verified_at", "recorded_at", "unc_start_date", "affiliation_source", "affiliation_confirmed_by", "affiliation_confirmed_at", "exported_at"];
  const rows = data.history.map((row) => [row.id, row.instructorId, row.instructor.name, row.instructor.email, row.term, row.classNumber, row.courseCode, row.courseTopic, row.courseLabel, row.roomId, row.room.name, row.preferenceSatisfied, row.evidenceSource, row.verified, row.verifiedBy, row.verifiedAt, row.recordedAt, row.instructor.uncStartDate, row.instructor.affiliationSource, row.instructor.affiliationConfirmedBy, row.instructor.affiliationConfirmedAt, data.generatedAt]);
  return [fields, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
