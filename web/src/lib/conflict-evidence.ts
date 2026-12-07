import { meetingDatesFor, type MeetingDatePattern } from "./scheduling";
import { parseCourseTitle } from "./course-match";
import { departmentTableProvenance, type DepartmentTableProvenance } from "./source-provenance";

export type ConflictClassification = "overlap" | "possible_duplicate" | "source_disagreement";

export interface ConflictSourceRecord extends MeetingDatePattern {
  id: string;
  label: string;
  kind: "course" | "reservation";
  source: string;
  externalId: string | null;
  roomId: string | null;
  roomName: string | null;
  startMinute: number;
  endMinute: number;
  term?: string | null;
  classNumber?: string | null;
  code?: string;
  section?: string;
  /** A verified cross-source event mapping, when recorded by synchronization. */
  canonicalMeetingId?: string | null;
  /** Import envelope is projected only after validation; no raw source rows are exposed. */
  sourceImport?: unknown;
}

export interface ConflictEvidenceSide {
  id: string;
  label: string;
  kind: "course" | "reservation";
  source: string;
  externalId: string | null;
  roomId: string | null;
  roomName: string | null;
  startMinute: number;
  endMinute: number;
  term: string | null;
  classNumber: string | null;
  recordedDates?: string[];
  recordedDateCount?: number;
  sourceImport?: DepartmentTableProvenance | null;
}

export interface ConflictEvidence {
  id: string;
  classification: ConflictClassification;
  overlappingDates: string[];
  overlappingDateCount: number;
  sides: [ConflictEvidenceSide, ConflictEvidenceSide];
  explanation: string;
  requiresReview: true;
}

export interface ConflictReview {
  generatedAt: string;
  detailScope?: "public";
  counts: { overlap: number; possibleDuplicate: number; sourceDisagreement: number };
  items: ConflictEvidence[];
  omittedItems: number;
  /** Scope limitation for locally compared campus classrooms outside the configured inventory. */
  scopeNote?: string;
}

const normalizeTitle = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

function courseIdentity(record: ConflictSourceRecord) {
  if (record.code && record.section) return { code: record.code, section: record.section };
  const parsed = parseCourseTitle(record.label);
  return parsed?.section ? { code: parsed.code, section: parsed.section } : null;
}

function sameCourseLabel(a: ConflictSourceRecord, b: ConflictSourceRecord): boolean {
  const first = courseIdentity(a);
  const second = courseIdentity(b);
  return Boolean(first && second && first.code === second.code && first.section === second.section &&
    (!a.term || !b.term || a.term === b.term));
}

function side(record: ConflictSourceRecord): ConflictEvidenceSide {
  const dates = meetingDatesFor(record);
  return {
    id: record.id, label: record.label, kind: record.kind, source: record.source,
    externalId: record.externalId, roomId: record.roomId, roomName: record.roomName,
    startMinute: record.startMinute, endMinute: record.endMinute,
    term: record.term ?? null, classNumber: record.classNumber ?? null,
    recordedDates: dates.slice(0, 60), recordedDateCount: dates.length,
    ...(record.sourceImport ? { sourceImport: departmentTableProvenance(record.sourceImport) } : {}),
  };
}

/** Inspect every source record before mirror filtering. Classifications never remove an occupancy. */
export function findConflictEvidence(records: ConflictSourceRecord[], generatedAt = new Date().toISOString()): ConflictReview {
  const prepared = records.map((record) => ({ record, dates: meetingDatesFor(record) }));
  const result: ConflictReview = {
    generatedAt, counts: { overlap: 0, possibleDuplicate: 0, sourceDisagreement: 0 }, items: [], omittedItems: 0,
  };
  for (let i = 0; i < prepared.length; i++) {
    const a = prepared[i];
    const firstDates = new Set(a.dates);
    for (let j = i + 1; j < prepared.length; j++) {
      const b = prepared[j];
      const differentSources = a.record.source !== b.record.source;
      const sameRoom = Boolean(a.record.roomId && a.record.roomId === b.record.roomId);
      const overlapTime = a.record.startMinute < b.record.endMinute && b.record.startMinute < a.record.endMinute;
      const mappedSession = Boolean(a.record.canonicalMeetingId && a.record.canonicalMeetingId === b.record.canonicalMeetingId);
      const stableClass = Boolean(a.record.term && a.record.term === b.record.term && a.record.classNumber &&
        a.record.classNumber === b.record.classNumber);
      if (!(sameRoom && overlapTime) && !(differentSources && (mappedSession || stableClass))) continue;
      const dates = b.dates.filter((date) => firstDates.has(date));
      const fullDatesMatch = a.dates.length === b.dates.length && dates.length === a.dates.length;
      const sameTime = a.record.startMinute === b.record.startMinute && a.record.endMinute === b.record.endMinute;
      if (!dates.length && !mappedSession) continue;
      let classification: ConflictClassification;
      let explanation: string;
      if (differentSources && mappedSession && (!sameRoom || !sameTime || !fullDatesMatch)) {
        classification = "source_disagreement";
        explanation = "An explicit event mapping links records whose room, time or meeting dates differ. Confirm the authoritative record before making changes.";
      } else if (differentSources && sameRoom && sameTime &&
        (mappedSession || stableClass || sameCourseLabel(a.record, b.record) || normalizeTitle(a.record.label) === normalizeTitle(b.record.label))) {
        classification = "possible_duplicate";
        explanation = "Different sources describe the same room and time on the listed dates. Review whether these records represent one event.";
      } else if (sameRoom && overlapTime) {
        classification = "overlap";
        explanation = "Two records occupy the same room at overlapping times on the listed dates. Review a move or cancellation with the room administrator.";
      } else continue;
      const key = classification === "overlap" ? "overlap" : classification === "possible_duplicate" ? "possibleDuplicate" : "sourceDisagreement";
      result.counts[key]++;
      if (result.items.length >= 500) { result.omittedItems++; continue; }
      result.items.push({
        id: `${a.record.kind}:${a.record.id}|${b.record.kind}:${b.record.id}`,
        classification, overlappingDates: dates.slice(0, 60), overlappingDateCount: dates.length,
        sides: [side(a.record), side(b.record)], explanation, requiresReview: true,
      });
    }
  }
  return result;
}
