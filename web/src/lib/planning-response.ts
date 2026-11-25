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

function request(value: unknown): boolean {
  return record(value) && text(value.id) && text(value.title) && count(value.enrollment) && value.enrollment > 0 &&
    strings(value.days) && value.days.length > 0 && value.days.every((day) => weekdays.includes(day)) &&
    count(value.startMinute) && count(value.endMinute) && value.startMinute < value.endMinute && value.endMinute <= 1440 &&
    date(value.startDate) && date(value.endDate) && value.startDate <= value.endDate &&
    (value.preferredBuilding === undefined || typeof value.preferredBuilding === "string") &&
    (value.excludedDates === undefined || (strings(value.excludedDates) && value.excludedDates.every(date))) &&
    ["term", "classNumber", "instructorId"].every((key) => value[key] === undefined || text(value[key])) &&
    ["preferredRoomIds", "requiredFeatures"].every((key) => value[key] === undefined || strings(value[key]));
}

function assignment(value: unknown): boolean {
  if (!record(value) || !record(value.room)) return false;
  return request(value.request) && text(value.room.id) && text(value.room.name) && count(value.room.capacity) &&
    (value.room.category === undefined || value.room.category === null || typeof value.room.category === "string") &&
    count(value.datesChecked) && value.datesChecked > 0 && strings(value.reasons) && strings(value.alternativeRoomIds);
}

function allocationEvidence(value: RecordValue): boolean {
  if (value.policy !== undefined && value.policy !== "balanced" && value.policy !== "continuity") return false;
  if (value.metrics !== undefined && (!record(value.metrics) || !["assigned", "worstInstructorMisses", "totalPreferenceMisses", "continuityChanges", "wastedSeats"].every((key) => count((value.metrics as RecordValue)[key])))) return false;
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
    ["mock", "live", "off"].includes(sources.googleCalendarMode as string) &&
    ["mock", "live", "off", "file"].includes(sources.twentyFiveLiveMode as string) &&
    (sources.lastGoogleSync === null || timestamp(sources.lastGoogleSync)) &&
    (sources.lastTwentyFiveLiveSync === null || timestamp(sources.lastTwentyFiveLiveSync)) &&
    Array.isArray(value.coverage) && value.coverage.every((item) =>
      record(item) && text(item.requestId) && text(item.roomId) && text(item.roomName) &&
      date(item.from) && date(item.to) && item.from <= item.to && item.status === "unknown" && text(item.reason));
}

export function isPlanningAssistantResult(value: unknown): value is PlanningAssistantResult {
  return record(value) && validAssistantEvidence(value) && value.status === "DRAFT" && (value.mode === "tools" || value.mode === "model") &&
    (value.clarification === undefined || (record(value.clarification) && ["term", "course_selection", "instructor_selection", "missing_schedule"].includes(value.clarification.reason as string) && text(value.clarification.question) && Array.isArray(value.clarification.choices) && value.clarification.choices.every((choice) => record(choice) && text(choice.label) && text(choice.value)))) &&
    (value.terms === undefined || (record(value.terms) && Array.isArray(value.terms.terms) && value.terms.terms.every((term) => record(term) && text(term.term) && count(term.count)))) &&
    (value.instructors === undefined || (record(value.instructors) && Array.isArray(value.instructors.instructors) && value.instructors.instructors.every((instructor) => record(instructor) && text(instructor.id) && text(instructor.name) && strings(instructor.preferredRoomIds) && (instructor.preferredRoomNames === undefined || strings(instructor.preferredRoomNames)) && (instructor.preferredBuilding === null || text(instructor.preferredBuilding)) && strings(instructor.requiredFeatures) && count(instructor.historyMisses)))) &&
    typeof value.explanation === "string" && strings(value.warnings) &&
    (value.preview === null || isSemesterPreview(value.preview)) &&
    Array.isArray(value.activity) && value.activity.every((item) =>
      record(item) && text(item.tool) && (item.status === "complete" || item.status === "failed"));
}
