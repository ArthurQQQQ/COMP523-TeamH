import { describe, expect, it } from "vitest";
import { findConflictEvidence, type ConflictSourceRecord } from "./conflict-evidence";

function record(overrides: Partial<ConflictSourceRecord> = {}): ConflictSourceRecord {
  return {
    id: "a", label: "COMP 790.001", kind: "course", source: "TWENTYFIVE_LIVE", externalId: "native-a",
    roomId: "fb007", roomName: "FB007", days: ["MON"], startMinute: 540, endMinute: 590,
    startDate: "2026-08-17", endDate: "2026-08-31", term: "2026FA", classNumber: "01234",
    code: "COMP 790", section: "001", ...overrides,
  };
}

describe("source conflict evidence", () => {
  it("retains both source IDs for a possible duplicate and does not modify records", () => {
    const records = [record(), record({ id: "b", kind: "reservation", source: "GOOGLE_CALENDAR", externalId: "google-b" })];
    const copy = structuredClone(records);
    const result = findConflictEvidence(records);
    expect(result.counts).toEqual({ overlap: 0, possibleDuplicate: 1, sourceDisagreement: 0 });
    expect(result.items[0]).toMatchObject({ classification: "possible_duplicate", overlappingDates: ["2026-08-17", "2026-08-24", "2026-08-31"], requiresReview: true });
    expect(result.items[0].sides.map((item) => item.externalId)).toEqual(["native-a", "google-b"]);
    expect(records).toEqual(copy);
  });

  it("reports linked sources with different room assignments even without a room clash", () => {
    const result = findConflictEvidence([record({ canonicalMeetingId: "event-1" }), record({ id: "b", source: "GOOGLE_CALENDAR", roomId: "sn011", roomName: "SN011", canonicalMeetingId: "event-1" })]);
    expect(result.items[0].classification).toBe("source_disagreement");
    expect(result.items[0].sides.map((item) => item.classNumber)).toEqual(["01234", "01234"]);
  });

  it("shows a single calendar occurrence as a possible mirror of a recurring course", () => {
    const result = findConflictEvidence([record(), record({ id: "b", source: "GOOGLE_CALENDAR", kind: "reservation", startDate: "2026-08-24", endDate: "2026-08-24" })]);
    expect(result.items[0]).toMatchObject({ classification: "possible_duplicate", overlappingDateCount: 1, overlappingDates: ["2026-08-24"] });
  });

  it("uses an explicit synchronization link for time disagreement", () => {
    const result = findConflictEvidence([
      record({ canonicalMeetingId: "google:event-1" }),
      record({ id: "b", source: "GOOGLE_CALENDAR", canonicalMeetingId: "google:event-1", startMinute: 600, endMinute: 650 }),
    ]);
    expect(result.items[0].classification).toBe("source_disagreement");
  });

  it("reports changed dates on an explicitly linked event even with no common date", () => {
    const result = findConflictEvidence([
      record({ canonicalMeetingId: "event-1", meetingDates: ["2026-08-17"] }),
      record({ id: "b", source: "GOOGLE_CALENDAR", canonicalMeetingId: "event-1", meetingDates: ["2026-08-24"], startMinute: 600, endMinute: 650 }),
    ]);
    expect(result.items[0]).toMatchObject({ classification: "source_disagreement", overlappingDates: [], overlappingDateCount: 0 });
    expect(result.items[0].sides.map((side) => side.recordedDates)).toEqual([["2026-08-17"], ["2026-08-24"]]);
  });

  it("keeps different courses with the same catalog number as independent occupancies", () => {
    const result = findConflictEvidence([record(), record({ id: "b", label: "COMP 790.002", section: "002", classNumber: "56789" })]);
    expect(result.items[0].classification).toBe("overlap");
  });

  it("requires real overlapping dates, respects exclusions and accepts adjacent times", () => {
    expect(findConflictEvidence([
      record({ meetingDates: ["2026-08-17"] }), record({ id: "b", meetingDates: ["2026-08-24"] }),
      record({ id: "c", meetingDates: ["2026-08-17"], excludedDates: ["2026-08-17"] }),
      record({ id: "d", startMinute: 590, endMinute: 640 }),
    ]).items).toEqual([]);
  });

  it("does not infer a source disagreement from the same topic title or unknown class identity", () => {
    const result = findConflictEvidence([record({ classNumber: null }), record({ id: "b", classNumber: null, roomId: "sn011", source: "GOOGLE_CALENDAR" })]);
    expect(result.items).toEqual([]);
  });

  it("bounds returned date evidence without losing its full occurrence count", () => {
    const result = findConflictEvidence([
      record({ days: ["MON", "TUE", "WED", "THU", "FRI"], startDate: "2026-01-01", endDate: "2026-12-31" }),
      record({ id: "b", days: ["MON", "TUE", "WED", "THU", "FRI"], startDate: "2026-01-01", endDate: "2026-12-31" }),
    ]);
    expect(result.items[0].overlappingDates).toHaveLength(60);
    expect(result.items[0].overlappingDateCount).toBe(261);
  });
});
