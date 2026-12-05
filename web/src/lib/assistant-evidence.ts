import { departmentTableProvenance } from "./source-provenance";

const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));
const string = (v: unknown): v is string => typeof v === "string";
const count = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
const nullable = (v: unknown) => v === null || string(v);
const strings = (v: unknown) => Array.isArray(v) && v.every(string);
const sourceImport = (v: unknown) => v === undefined || v === null || departmentTableProvenance(v) !== null;
const planEvidence = (m: Record<string, unknown>) =>
  (m.campusRoom === undefined || nullable(m.campusRoom)) &&
  (m.planStatus === undefined || ["DRAFT", "CONFIRMED", "CHANGE_REQUESTED", "IN_25LIVE"].includes(m.planStatus as string)) &&
  (m.liveComparison === undefined || ["unrecorded", "matches", "differs"].includes(m.liveComparison as string)) &&
  (m.liveDifferences === undefined || (Array.isArray(m.liveDifferences) && m.liveDifferences.length <= 3 && m.liveDifferences.every((difference) =>
    object(difference) && ["room", "days", "time"].includes(difference.field as string) && string(difference.live) && string(difference.planned))));

export function validAssistantEvidence(value: Record<string, unknown>): boolean {
  if (value.courses !== undefined) {
    const r = value.courses;
    if (!object(r) || !string(r.query) || !nullable(r.term) || !count(r.total) || typeof r.truncated !== "boolean" || !Array.isArray(r.courses) || !r.courses.every((course) =>
      object(course) && string(course.id) && string(course.code) && string(course.section) && string(course.term) && nullable(course.classNumber) && string(course.title) && nullable(course.instructorId) && nullable(course.instructor) && count(course.enrollment) &&
      Array.isArray(course.aliases) && course.aliases.every((a) => object(a) && string(a.term) && nullable(a.classNumber) && string(a.code) && string(a.section) && string(a.source)) &&
      Array.isArray(course.meetings) && course.meetings.every((m) => object(m) && nullable(m.room) && strings(m.days) && count(m.startMinute) && count(m.endMinute) && string(m.from) && string(m.to) && string(m.source) && count(m.exactDates) && sourceImport(m.sourceImport) && planEvidence(m)))) return false;
  }
  if (value.conflicts !== undefined) {
    const r = value.conflicts;
    if (!object(r) || !string(r.generatedAt) || !count(r.omittedItems) || (r.scopeNote !== undefined && !string(r.scopeNote)) || !object(r.counts) || !count(r.counts.overlap) || !count(r.counts.possibleDuplicate) || !count(r.counts.sourceDisagreement) || !Array.isArray(r.items) || !r.items.every((item) =>
      object(item) && string(item.id) && ["overlap", "possible_duplicate", "source_disagreement"].includes(item.classification as string) && strings(item.overlappingDates) && count(item.overlappingDateCount) && item.requiresReview === true && string(item.explanation) && Array.isArray(item.sides) && item.sides.length === 2 && item.sides.every((side) => object(side) && string(side.id) && string(side.label) && ["course", "reservation"].includes(side.kind as string) && string(side.source) && nullable(side.externalId) && nullable(side.roomId) && nullable(side.roomName) && nullable(side.term) && nullable(side.classNumber) && count(side.startMinute) && count(side.endMinute) &&
        (side.recordedDates === undefined || strings(side.recordedDates)) && (side.recordedDateCount === undefined || count(side.recordedDateCount)) && sourceImport(side.sourceImport)))) return false;
  }
  if (value.roomStats !== undefined) {
    const r = value.roomStats;
    if (!object(r) || !string(r.generatedAt) || !count(r.totalRooms) || !string(r.note) || !Array.isArray(r.buildings) || !r.buildings.every((b) => object(b) && string(b.building) && count(b.rooms) && count(b.classrooms) && count(b.recordedSeats) && count(b.minSeats) && count(b.maxSeats) && count(b.missingFeatures) && count(b.missingLocation)) ||
      !Array.isArray(r.rooms) || !r.rooms.every((room) => object(room) && string(room.id) && string(room.name) && nullable(room.building) && nullable(room.category) && count(room.capacity) && strings(room.features) && nullable(room.location))) return false;
  }
  return true;
}
