import type { HistoricalEvidenceRecord, HistoricalEvidenceResult } from "./historical-evidence";
import { RoomAvailabilityEvidenceSchema } from "./room-availability";
import { RoomAvailabilitySearchEvidenceSchema } from "./room-availability-search";
import { validAssistantEvidence } from "./assistant-evidence";
import type { SemesterPreview } from "@/services/semester-planning";
import type { PlanningAssistantResult } from "@/lib/planning-agent-types";

type RecordValue = Record<string, unknown>;
const weekdays = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];

function record(value: unknown): value is RecordValue {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function date(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function timestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}

function sourceUrl(value: unknown): value is string {
  if (!text(value)) return false;
  try { return ["http:", "https:"].includes(new URL(value).protocol); } catch { return false; }
}

export function isHistoricalEvidenceRecord(value: unknown): value is HistoricalEvidenceRecord {
  if (!record(value)) return false;
  return text(value.id) && text(value.term) && /^\d{4}(SP|SU|FA)$/u.test(value.term) &&
    (value.courseCode === null || text(value.courseCode)) && strings(value.courseAliases) && typeof value.section === "string" &&
    (value.classNumber === null || text(value.classNumber)) && text(value.title) &&
    ["instructorName", "roomRaw", "roomName", "scheduleRaw", "notes"].every((key) => value[key] === null || typeof value[key] === "string") &&
    ["published_course_schedule", "historical_planning_draft"].includes(value.evidenceKind as string) &&
    ["PENDING", "CONFIRMED", "REJECTED"].includes(value.reviewStatus as string) &&
    text(value.sourceName) && sourceUrl(value.sourceUrl) && text(value.sourceHash) && count(value.sourceRow) && timestamp(value.retrievedAt);
}

export function isHistoricalEvidenceResult(value: unknown): value is HistoricalEvidenceResult {
  return record(value) && count(value.total) && count(value.matchedTotal) && value.matchedTotal <= value.total &&
    record(value.counts) && ["pending", "confirmed", "rejected", "planningDrafts"].every((key) => count((value.counts as RecordValue)[key])) &&
    count(value.offset) && count(value.limit) && value.limit > 0 && value.limit <= 100 && typeof value.hasMore === "boolean" && text(value.note) &&
    Array.isArray(value.records) && value.records.length <= value.limit && value.records.every(isHistoricalEvidenceRecord);
}

function teachingHistory(value: unknown): boolean {
  if (!record(value) || !text(value.courseCode) || !text(value.term) || !/^\d{4}(SP|SU|FA)$/u.test(value.term) ||
    !(value.topic === null || text(value.topic)) || !date(value.asOf) || typeof value.truncated !== "boolean" || !text(value.note) ||
    !Array.isArray(value.instructors) || value.instructors.length > 500) return false;
  return value.instructors.every((instructor) => {
    if (!record(instructor) || !text(instructor.id) || !text(instructor.name) || !(instructor.email === null || text(instructor.email)) ||
      !strings(instructor.priorRoomNames) || !record(instructor.experience)) return false;
    const experience = instructor.experience;
    if (!record(experience.affiliation) || !record(experience.courseExperience) || experience.method !== "verified_prior_course_history" || !date(experience.asOf) || !strings(experience.notes)) return false;
    const { affiliation, courseExperience } = experience;
    return ["recorded", "unknown"].includes(affiliation.status as string) &&
      (affiliation.status !== "recorded" || (date(affiliation.startedOn) && text(affiliation.source))) &&
      ["returning", "no_verified_history", "unknown"].includes(courseExperience.status as string) &&
      strings(courseExperience.priorTerms) && strings(courseExperience.priorRoomIds) && count(courseExperience.evidenceCount) && strings(courseExperience.notes);
  });
}

function request(value: unknown): boolean {
  return record(value) && text(value.id) && text(value.title) && count(value.enrollment) && value.enrollment > 0 &&
    strings(value.days) && value.days.length > 0 && value.days.every((day) => weekdays.includes(day)) &&
    count(value.startMinute) && count(value.endMinute) && value.startMinute < value.endMinute && value.endMinute <= 1440 &&
    date(value.startDate) && date(value.endDate) && value.startDate <= value.endDate &&
    (value.preferredBuilding === undefined || typeof value.preferredBuilding === "string") &&
    (value.excludedDates === undefined || (strings(value.excludedDates) && value.excludedDates.every(date))) &&
    ["term", "classNumber", "instructorId", "courseCode", "courseTopic", "instructorName"].every((key) => value[key] === undefined || text(value[key])) &&
    ["preferredRoomIds", "requiredFeatures"].every((key) => value[key] === undefined || strings(value[key]));
}

function assignment(value: unknown): boolean {
  if (!record(value) || !record(value.room)) return false;
  return request(value.request) && text(value.room.id) && text(value.room.name) && count(value.room.capacity) &&
    (value.room.category === undefined || value.room.category === null || typeof value.room.category === "string") &&
    count(value.datesChecked) && value.datesChecked > 0 && strings(value.reasons) && strings(value.alternativeRoomIds);
}

function allocationEvidence(value: RecordValue): boolean {
  if (value.policy !== undefined && value.policy !== "balanced" && value.policy !== "continuity" && value.policy !== "teaching-continuity" && value.policy !== "historical-evidence") return false;
  if (value.metrics !== undefined && (!record(value.metrics) || !["assigned", "worstInstructorMisses", "totalPreferenceMisses", "continuityChanges", "wastedSeats"].every((key) => count((value.metrics as RecordValue)[key])))) return false;
  if (record(value.metrics) && value.metrics.publishedTeachingRoomMisses !== undefined && !count(value.metrics.publishedTeachingRoomMisses)) return false;
  if (record(value.metrics) && value.metrics.verifiedTeachingRoomMisses !== undefined && !count(value.metrics.verifiedTeachingRoomMisses)) return false;
  if (value.search !== undefined && (!record(value.search) || !count(value.search.explored) || typeof value.search.limitReached !== "boolean" || typeof value.search.optimal !== "boolean" || value.search.limitReached === value.search.optimal)) return false;
  return value.instructorOutcomes === undefined || (Array.isArray(value.instructorOutcomes) && value.instructorOutcomes.every((item) => record(item) && text(item.instructorId) && text(item.name) && typeof item.hasPreferences === "boolean" && ["requested", "assigned", "preferencesMet", "preferenceMisses", "historyMisses"].every((key) => count(item[key]))));
}

function plan(value: unknown): boolean {
  if (!record(value) || !record(value.summary)) return false;
  return value.status === "DRAFT" && value.checkedAgainst === "loaded-schedule" && value.requiresLiveRecheck === true &&
    Array.isArray(value.assignments) && value.assignments.every(assignment) &&
    Array.isArray(value.unassigned) && value.unassigned.every((item) => record(item) && request(item.request) && strings(item.reasons)) &&
    strings(value.warnings) && count(value.summary.requested) && count(value.summary.proposed) && count(value.summary.unassigned) &&
    value.summary.proposed === value.assignments.length && value.summary.unassigned === value.unassigned.length &&
    value.summary.requested === value.assignments.length + value.unassigned.length && allocationEvidence(value);
}

export function isSemesterPreview(value: unknown): value is SemesterPreview {
  if (!record(value) || !record(value.sources)) return false;
  const sources = value.sources;
  return plan(value.plan) && timestamp(value.generatedAt) &&
    (value.historicalEvidence === undefined || (Array.isArray(value.historicalEvidence) && value.historicalEvidence.every((item) => record(item) && text(item.requestId) && Array.isArray(item.records) && item.records.every(isHistoricalEvidenceRecord) && strings(item.confirmedRoomNames) && strings(item.pendingRoomNames)))) &&
    (value.teachingEvidence === undefined || (Array.isArray(value.teachingEvidence) && value.teachingEvidence.every((item) => record(item) && text(item.requestId) && text(item.instructorId) && text(item.instructorName) && text(item.courseCode) && text(item.courseTopic) && strings(item.priorRoomNames) && record(item.experience) && record(item.experience.affiliation) && ["recorded", "unknown"].includes(item.experience.affiliation.status as string) && record(item.experience.courseExperience) && ["returning", "no_verified_history", "unknown"].includes(item.experience.courseExperience.status as string) && strings(item.experience.courseExperience.priorRoomIds) && strings(item.experience.courseExperience.priorTerms) && count(item.experience.courseExperience.evidenceCount)))) &&
    ["mock", "live", "off"].includes(sources.googleCalendarMode as string) &&
    ["mock", "live", "off", "file"].includes(sources.twentyFiveLiveMode as string) &&
    (sources.lastGoogleSync === null || timestamp(sources.lastGoogleSync)) &&
    (sources.lastTwentyFiveLiveSync === null || timestamp(sources.lastTwentyFiveLiveSync)) &&
    (sources.lastDepartmentTableImport === undefined || timestamp(sources.lastDepartmentTableImport)) &&
    Array.isArray(value.coverage) && value.coverage.every((item) =>
      record(item) && text(item.requestId) && text(item.roomId) && text(item.roomName) &&
      date(item.from) && date(item.to) && item.from <= item.to && item.status === "unknown" && text(item.reason));
}

function conflictOptions(value: unknown): boolean {
  if (!record(value) || !record(value.course) || !record(value.original) || !Array.isArray(value.alternatives)) return false;
  const { course, original, alternatives, overlapDates, checkedDates } = value;
  if (!text(course.code) || typeof course.section !== "string" || !text(course.term) ||
    !(course.classNumber === null || text(course.classNumber)) || !count(course.enrollment) || course.enrollment === 0 ||
    !text(original.roomName) || !count(original.startMinute) || !count(original.endMinute) ||
    original.startMinute >= original.endMinute || original.endMinute > 1440 ||
    !Array.isArray(checkedDates) || checkedDates.length > 366 || checkedDates.length !== value.checkedDateCount ||
    !checkedDates.every(date) || !Array.isArray(overlapDates) || !overlapDates.length ||
    !overlapDates.every((day) => date(day) && checkedDates.includes(day)) ||
    !count(value.checkedRoomCount) || !count(value.omittedAlternativeCount) ||
    value.coverage !== "loaded_records_only" || value.requiresLiveRecheck !== true || value.readOnly !== true) return false;
  return alternatives.length <= 3 && alternatives.every((room) => record(room) &&
    text(room.roomId) && text(room.roomName) && count(room.capacity) && room.capacity >= (course.enrollment as number) &&
    (room.building === null || text(room.building)) && typeof room.sameBuilding === "boolean");
}

export function isPlanningAssistantResult(value: unknown): value is PlanningAssistantResult {
  return record(value) && validAssistantEvidence(value) && value.status === "DRAFT" && (value.mode === "tools" || value.mode === "model") &&
    (value.historicalEvidence === undefined || isHistoricalEvidenceResult(value.historicalEvidence)) &&
    (value.teachingHistory === undefined || teachingHistory(value.teachingHistory)) &&
    (value.availabilitySearch === undefined || RoomAvailabilitySearchEvidenceSchema.safeParse(value.availabilitySearch).success) &&
    (value.availability === undefined || RoomAvailabilityEvidenceSchema.safeParse(value.availability).success) &&
    (value.conflictOptions === undefined || conflictOptions(value.conflictOptions)) &&
    (value.clarification === undefined || (record(value.clarification) && ["term", "course_selection", "instructor_selection", "missing_schedule", "room_schedule"].includes(value.clarification.reason as string) && text(value.clarification.question) && Array.isArray(value.clarification.choices) && value.clarification.choices.every((choice) => record(choice) && text(choice.label) && text(choice.value)))) &&
    (value.terms === undefined || (record(value.terms) && Array.isArray(value.terms.terms) && value.terms.terms.every((term) => record(term) && text(term.term) && count(term.count)))) &&
    (value.instructors === undefined || (record(value.instructors) && Array.isArray(value.instructors.instructors) && value.instructors.instructors.every((instructor) => record(instructor) && text(instructor.id) && text(instructor.name) && strings(instructor.preferredRoomIds) && (instructor.preferredRoomNames === undefined || strings(instructor.preferredRoomNames)) && (instructor.preferredBuilding === null || text(instructor.preferredBuilding)) && strings(instructor.requiredFeatures) && count(instructor.historyMisses)))) &&
    typeof value.explanation === "string" && strings(value.warnings) &&
    (value.preview === null || isSemesterPreview(value.preview)) &&
    Array.isArray(value.activity) && value.activity.every((item) =>
      record(item) && text(item.tool) && (item.status === "complete" || item.status === "failed"));
}
