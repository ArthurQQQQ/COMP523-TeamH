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
