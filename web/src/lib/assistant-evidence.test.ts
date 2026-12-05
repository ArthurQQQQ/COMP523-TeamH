import { describe, expect, it } from "vitest";
import { validAssistantEvidence } from "./assistant-evidence";
import { findConflictEvidence, type ConflictSourceRecord } from "./conflict-evidence";

function shiftedEvent() {
  const original: ConflictSourceRecord = {
    id: "course-1", label: "COMP 790.001", kind: "course", source: "TWENTYFIVE_LIVE", externalId: "25live-id",
    roomId: "r1", roomName: "FB007", days: ["MON"], startMinute: 540, endMinute: 590,
    startDate: "2026-08-17", endDate: "2026-08-31", meetingDates: ["2026-08-17"],
    term: "2026FA", classNumber: "01234", canonicalMeetingId: "google:event-1",
  };
  return findConflictEvidence([original, { ...original, id: "reservation-1", kind: "reservation", source: "GOOGLE_CALENDAR", externalId: "event-1", meetingDates: ["2026-08-24"] }]);
}

describe("assistant conflict evidence validation", () => {
  it("validates campus-room plan and source-comparison fields before displaying a course card", () => {
    const meeting = { room: "Carroll 0111", days: ["MON"], startMinute: 540, endMinute: 600, from: "2027-01-11", to: "2027-05-03", source: "LOCAL", exactDates: 0,
      campusRoom: "Carroll 0111", planStatus: "DRAFT", liveComparison: "differs", liveDifferences: [{ field: "room", live: "FB009", planned: "Carroll 0111" }] };
    const courses = { query: "COMP211", term: "2027SP", total: 1, truncated: false, courses: [{ id: "course-1", term: "2027SP", code: "COMP 211", section: "001", classNumber: null, title: "Fictional course", instructor: null, instructorId: null, enrollment: 20, aliases: [], meetings: [meeting] }] };
    expect(validAssistantEvidence({ courses })).toBe(true);
    expect(validAssistantEvidence({ courses: { ...courses, courses: [{ ...courses.courses[0], meetings: [{ ...meeting, planStatus: "UNKNOWN" }] }] } })).toBe(false);
    expect(validAssistantEvidence({ courses: { ...courses, courses: [{ ...courses.courses[0], meetings: [{ ...meeting, liveDifferences: [{ field: "room", live: 123, planned: "Carroll" }] }] }] } })).toBe(false);
  });
  it("accepts bounded department snapshot provenance and rejects malformed rows", () => {
    const conflicts = shiftedEvent();
    const sourceImport = { kind: "department_table", filename: "fictional-department.csv", digest: "a".repeat(64), sourceRowNumbers: [2], importedAt: "2026-12-02T18:00:00.000Z" };
    Object.assign(conflicts.items[0].sides[0], { source: "DEPARTMENT_TABLE", sourceImport });
    expect(validAssistantEvidence({ conflicts })).toBe(true);
    Object.assign(conflicts.items[0].sides[0], { sourceImport: { ...sourceImport, sourceRowNumbers: [-1] } });
    expect(validAssistantEvidence({ conflicts })).toBe(false);
  });
  it("accepts a linked source date change with zero overlapping dates and both source date lists", () => {
    const conflicts = shiftedEvent();
    expect(conflicts.items[0].overlappingDateCount).toBe(0);
    expect(validAssistantEvidence({ conflicts })).toBe(true);
  });

  it.each(["recordedDates", "recordedDateCount", "term", "classNumber", "externalId"])("rejects malformed %s source evidence", (field) => {
    const conflicts = shiftedEvent();
    Object.assign(conflicts.items[0].sides[0], { [field]: field === "recordedDates" ? [123] : field === "recordedDateCount" ? -1 : {} });
    expect(validAssistantEvidence({ conflicts })).toBe(false);
  });

  it("requires the review marker for flagged conflicts", () => {
    const conflicts = shiftedEvent();
    Object.assign(conflicts.items[0], { requiresReview: false });
    expect(validAssistantEvidence({ conflicts })).toBe(false);
  });
});
