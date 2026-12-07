import { createHash } from "node:crypto";
import type { RoomConflictCase } from "@prisma/client";
import type { ConflictCasePreview, ConflictCaseReceipt, ConflictCaseReport, ConflictCaseSubject, ConflictCaseSubmission, ConflictCaseSummary } from "@/lib/conflict-cases";
import { prisma } from "@/lib/prisma";
import { formatTimeRange, toDateString } from "@/lib/scheduling";
import { reviewCourseConflicts } from "./agent-catalog";
import { getCourseConflictOptions } from "./course-conflict-options";
import { ServiceError } from "./errors";
import { queryRoomAvailability } from "./room-availability";

interface ReportDraft {
  report: Omit<ConflictCaseReport, "note">;
  room: string;
  date: string;
  term: string | null;
  meetingId: string | null;
  preferredRoomId: string | null;
  canSuggestAlternatives: boolean;
}

async function roomReport(subject: Extract<ConflictCaseSubject, { kind: "room" }>): Promise<ReportDraft> {
  const { room, date, startMinute, endMinute, requireLive, requestedOutcome } = subject;
  const evidence = await queryRoomAvailability({ room, date, startMinute, endMinute, requireLive });
  const first = evidence.conflicts[0];
  let issue = "Current availability could not be verified from the available source.";
  if (evidence.status === "busy" && first) {
    const overlap = formatTimeRange(Math.max(startMinute, first.startMinute), Math.min(endMinute, first.endMinute));
    issue = `25Live records an occupied interval overlapping ${overlap} in the loaded snapshot.`;
  } else if (evidence.status === "no_conflict_in_snapshot") {
    issue = "The snapshot shows no recorded overlap. Current availability still needs verification.";
  }
  const requestedAction = requestedOutcome === "ALTERNATIVES" && evidence.status === "busy"
    ? "Keep the requested time and check another room."
    : "Verify current room availability for the requested time.";
  return { room, date, term: null, meetingId: null, preferredRoomId: null, canSuggestAlternatives: evidence.status === "busy", report: {
    subject: `${room} · ${date} · ${formatTimeRange(startMinute, endMinute)} ET`, issue, requestedAction,
  } };
}

async function courseReport(subject: Extract<ConflictCaseSubject, { kind: "course" }>): Promise<ReportDraft> {
  const conflicts = await reviewCourseConflicts([subject.courseId]);
  const options = await getCourseConflictOptions(subject.courseId, conflicts);
  if (!options) throw new ServiceError("The recorded conflict has changed or could not be verified. Check the course again before submitting.", 409);

  const { original, course, overlapDates, alternatives } = options;
  const preferredRoom = alternatives.find((room) => room.roomId === subject.preferredRoomId);
  if (subject.preferredRoomId && !preferredRoom) {
    throw new ServiceError("The selected room is no longer on the verified shortlist. Check the options again before submitting.", 409);
  }
  const affected = overlapDates.length === 1 ? "1 meeting date" : `${overlapDates.length} meeting dates`;
  return {
    room: original.roomName, date: overlapDates[0], term: course.term, meetingId: original.meetingId, preferredRoomId: preferredRoom?.roomId ?? null, canSuggestAlternatives: false,
    report: {
      subject: `${course.code}-${course.section} · ${course.term} · ${original.roomName} · ${formatTimeRange(original.startMinute, original.endMinute)} ET`,
      issue: `Recorded room overlap on ${affected}.`,
      requestedAction: preferredRoom
        ? `Keep class times and verify ${preferredRoom.roomName} as a replacement.`
        : "Keep class times and review room options for the affected dates.",
    },
  };
}

const buildDraft = (subject: ConflictCaseSubject) => subject.kind === "room" ? roomReport(subject) : courseReport(subject);
const digest = (value: object) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const tokenFor = (actor: string, subject: ConflictCaseSubject, draft: ReportDraft) => digest({ actor, subject, draft });

export async function previewConflictCase(input: Extract<ConflictCaseSubmission, { mode: "preview" }>, actor: string): Promise<ConflictCasePreview> {
  const draft = await buildDraft(input.subject);
  return { report: { ...draft.report, ...(input.note ? { note: input.note } : {}) }, previewToken: tokenFor(actor, input.subject, draft), canSuggestAlternatives: draft.canSuggestAlternatives };
}

function reportFor(row: RoomConflictCase): ConflictCaseReport {
  return { subject: row.reportSubject, issue: row.reportIssue, requestedAction: row.requestedAction, ...(row.note ? { note: row.note } : {}) };
}

function summaryFor(row: RoomConflictCase, staff: boolean): ConflictCaseSummary {
  return {
    id: row.id, status: row.status, createdAt: row.createdAt.toISOString(), resolvedAt: row.resolvedAt?.toISOString() ?? null,
    report: reportFor(row), room: row.room, date: toDateString(row.date), term: row.term, meetingId: row.meetingId, preferredRoomId: row.preferredRoomId,
    ...(staff ? { requestedBy: row.requestedBy, resolutionNote: row.resolutionNote } : {}),
  };
}

function receiptFor(row: RoomConflictCase, reused: boolean): ConflictCaseReceipt {
  return { id: row.id, status: row.status, createdAt: row.createdAt.toISOString(), report: reportFor(row), reused };
}

export async function submitConflictCase(input: Extract<ConflictCaseSubmission, { mode: "submit" }>, actor: string): Promise<ConflictCaseReceipt> {
  const { submissionKey, subject, note, previewToken } = input;
  const submissionDigest = digest({ subject, note });
  const where = { requestedBy_submissionKey: { requestedBy: actor, submissionKey } };
  const existing = await prisma.roomConflictCase.findUnique({ where });
  if (existing) return matchingReceipt(existing, submissionDigest);

  const draft = await buildDraft(subject);
  if (previewToken !== tokenFor(actor, subject, draft)) {
    throw new ServiceError("The recorded details have changed. Preview the report again before sending it.", 409);
  }
  const { report, date, room, term, meetingId, preferredRoomId } = draft;
  const { count } = await prisma.roomConflictCase.createMany({
    skipDuplicates: true,
    data: [{
      room, term, meetingId, preferredRoomId, date: new Date(`${date}T00:00:00Z`), requestedBy: actor, submissionKey, submissionDigest,
      reportSubject: report.subject, reportIssue: report.issue, requestedAction: report.requestedAction, note,
    }],
  });
  const saved = await prisma.roomConflictCase.findUniqueOrThrow({ where });
  return count === 1 ? receiptFor(saved, false) : matchingReceipt(saved, submissionDigest);
}

function matchingReceipt(row: RoomConflictCase, submissionDigest: string) {
  if (row.submissionDigest !== submissionDigest) throw new ServiceError("This request key is already used for a different report.", 409);
  return receiptFor(row, true);
}

export async function listConflictCases(actor: string, staff: boolean, meetingId?: string): Promise<ConflictCaseSummary[]> {
  const rows = await prisma.roomConflictCase.findMany({
    where: staff ? (meetingId ? { meetingId, status: "OPEN" } : {}) : { requestedBy: actor },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }, { id: "desc" }],
  });
  return rows.map((row) => summaryFor(row, staff));
}

export async function resolveConflictCase(id: string, actor: string, resolutionNote?: string): Promise<ConflictCaseReceipt> {
  const result = await prisma.roomConflictCase.updateMany({
    where: { id, status: "OPEN" }, data: { status: "RESOLVED", resolvedAt: new Date(), resolvedBy: actor, resolutionNote },
  });
  const row = await prisma.roomConflictCase.findUnique({ where: { id } });
  if (!row) throw new ServiceError("Scheduling request not found.", 404);
  if (result.count === 0 && row.resolutionNote !== (resolutionNote ?? null)) {
    throw new ServiceError("Another staff member already resolved this request. Refresh to see their decision.", 409);
  }
  return receiptFor(row, result.count === 0);
}
