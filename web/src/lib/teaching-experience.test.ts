import { describe, expect, it } from "vitest";
import { deriveTeachingExperience, type TeachingExperienceHistory, type TeachingExperienceProfile } from "./teaching-experience";

const profile: TeachingExperienceProfile = { id: "faculty-a", uncStartDate: null };
const target = { term: "2027SP", courseCode: "COMP 211" };
const asOf = "2027-01-11";
const fact = (change: Partial<TeachingExperienceHistory> = {}): TeachingExperienceHistory => ({
  id: "history-1", instructorId: profile.id, term: "2026FA", classNumber: "00123", courseCode: "COMP211", courseTopic: null,
  roomId: "room-a", recordedAt: "2026-12-15T12:00:00Z", verified: true, evidenceSource: "Approved department roster", verifiedBy: "scheduler@example.invalid", verifiedAt: "2026-12-16T12:00:00Z", ...change,
});

describe("verified teaching experience", () => {
  it.each([
    { asOf: "2026-11-26", enteredAt: "2026-11-27T03:00:00Z", nextDay: "2026-11-27T05:00:00Z" },
    { asOf: "2026-03-08", enteredAt: "2026-03-09T02:30:00Z", nextDay: "2026-03-09T04:00:00Z" },
    { asOf: "2026-11-01", enteredAt: "2026-11-02T03:00:00Z", nextDay: "2026-11-02T05:00:00Z" },
  ])("includes evening confirmations on the New York as-of day across DST: $asOf", ({ asOf, enteredAt, nextDay }) => {
    const confirmedProfile = { ...profile, uncStartDate: "2020-07-01", affiliationSource: "Appointment record", affiliationConfirmedAt: enteredAt, affiliationConfirmedBy: "scheduler@unc.edu" };
    const rows = [fact({ term: "2025FA", recordedAt: enteredAt, verifiedAt: enteredAt })];
    const result = deriveTeachingExperience(confirmedProfile, rows, target, asOf);
    expect(result.affiliation).toMatchObject({ status: "recorded", startedOn: "2020-07-01" });
    expect(result.courseExperience).toMatchObject({ status: "returning", evidenceCount: 1, priorRoomIds: ["room-a"] });
    const future = deriveTeachingExperience({ ...confirmedProfile, affiliationConfirmedAt: nextDay }, [fact({ term: "2025FA", recordedAt: nextDay, verifiedAt: nextDay })], target, asOf);
    expect(future.affiliation.status).toBe("unknown");
    expect(future.courseExperience).toMatchObject({ status: "no_verified_history", evidenceCount: 0 });
  });

  it("keeps date-only affiliation and confirmation dates literal at the New York midnight boundary", () => {
    const established = { ...profile, uncStartDate: new Date("2026-11-27T00:00:00Z"), affiliationSource: "Appointment record", affiliationConfirmedAt: "2026-11-27T03:00:00Z", affiliationConfirmedBy: "scheduler@unc.edu" };
    expect(deriveTeachingExperience(established, [], target, "2026-11-26").affiliation.status).toBe("unknown");
    expect(deriveTeachingExperience({ ...established, uncStartDate: "2020-07-01", affiliationConfirmedAt: "2026-11-27" }, [], target, "2026-11-26").affiliation.status).toBe("unknown");
  });

  it("uses confirmed affiliation evidence, never first app sign-in or email tenure", () => {
    const observed = { ...profile, email: "longtime@unc.edu", firstSignedInAt: "2000-01-01" };
    expect(deriveTeachingExperience(observed, [], target, asOf).affiliation.status).toBe("unknown");
    expect(deriveTeachingExperience({ ...profile, uncStartDate: "2020-07-01", affiliationSource: "Department appointment record", affiliationConfirmedAt: "2026-12-20", affiliationConfirmedBy: "admin@example.invalid" }, [], target, asOf).affiliation).toEqual({ status: "recorded", startedOn: "2020-07-01", source: "Department appointment record" });
  });

  it("requires confirmation and rejects future affiliation facts", () => {
    const established = { ...profile, uncStartDate: "2020-07-01", affiliationSource: "Department roster", affiliationConfirmedAt: "2026-12-20", affiliationConfirmedBy: "admin@example.invalid" };
    for (const change of [{ affiliationConfirmedBy: null }, { affiliationSource: " " }, { affiliationConfirmedAt: "2027-02-01" }, { uncStartDate: "2027-02-01" }, { uncStartDate: "2020-02-31" }]) {
      expect(deriveTeachingExperience({ ...established, ...change }, [], target, asOf).affiliation.status).toBe("unknown");
    }
  });

  it("matches course codes across terms instead of reusing a Class Number", () => {
    const result = deriveTeachingExperience(profile, [fact({ term: "2025FA", classNumber: "00777" }), fact({ id: "other-course", courseCode: "COMP 301", classNumber: "00123", roomId: "unrelated-room" })], target, asOf);
    expect(result.courseExperience).toMatchObject({ status: "returning", priorTerms: ["2025FA"], priorRoomIds: ["room-a"], evidenceCount: 1 });
  });

  it("only uses the linked instructor's earlier terms, not same-term or future assignments", () => {
    const result = deriveTeachingExperience(profile, [fact({ instructorId: "other-faculty" }), fact({ term: "2027SP" }), fact({ term: "2027FA" })], target, asOf);
    expect(result.courseExperience).toMatchObject({ status: "no_verified_history", evidenceCount: 0, priorRoomIds: [] });
  });

  it("requires verified provenance and rejects verification after the as-of date", () => {
    for (const change of [{ verified: false }, { evidenceSource: "" }, { verifiedBy: null }, { verifiedAt: null }, { verifiedAt: "2027-02-01" }]) {
      expect(deriveTeachingExperience(profile, [fact(change)], target, asOf).courseExperience).toMatchObject({ status: "unknown", evidenceCount: 0, priorRoomIds: [] });
    }
  });

  it("excludes records first entered after the as-of date", () => {
    expect(deriveTeachingExperience(profile, [fact({ recordedAt: "2027-02-01" })], target, asOf).courseExperience).toMatchObject({ status: "no_verified_history", evidenceCount: 0 });
  });

  it("requires an explicit topic for special topics and does not merge different topics", () => {
    const rows = [fact({ courseCode: "COMP 790", courseTopic: "Natural Language Processing" }), fact({ id: "vision", classNumber: "00888", courseCode: "COMP 790", courseTopic: "Computer Vision", roomId: "vision-room" })];
    expect(deriveTeachingExperience(profile, rows, { term: "2027SP", courseCode: "COMP790", isSpecialTopic: true }, asOf).courseExperience.status).toBe("unknown");
    expect(deriveTeachingExperience(profile, rows, { term: "2027SP", courseCode: "COMP790", courseTopic: " natural  language processing ", isSpecialTopic: true }, asOf).courseExperience).toMatchObject({ status: "returning", priorRoomIds: ["room-a"], evidenceCount: 1 });
  });

  it("matches literal Special Topics prefixes through the shared identity rules", () => {
    const rows = [fact({ courseCode: "COMP 89H", courseTopic: "Special Topics: Natural Language Processing" })];
    expect(deriveTeachingExperience(profile, rows, { term: "2027SP", courseCode: "comp89h", courseTopic: "natural language processing", isSpecialTopic: true }, asOf).courseExperience).toMatchObject({ status: "returning", priorRoomIds: ["room-a"], evidenceCount: 1 });
  });

  it("does not infer special topics from a title or a course-number heuristic", () => {
    expect(deriveTeachingExperience(profile, [fact({ courseCode: "COMP 790", courseTopic: null })], { term: "2027SP", courseCode: "COMP790" }, asOf).courseExperience.status).toBe("returning");
    expect(deriveTeachingExperience(profile, [fact({ courseCode: "COMP 790", courseTopic: null })], { term: "2027SP", courseCode: "COMP790", courseTopic: "Specific topic", isSpecialTopic: true }, asOf).courseExperience.status).toBe("unknown");
  });

  it("keeps unknown legacy course identity separate from evidence of inexperience", () => {
    const unknown = deriveTeachingExperience(profile, [fact({ courseCode: null })], target, asOf);
    expect(unknown.courseExperience.status).toBe("unknown");
    expect(unknown.courseExperience.notes.join(" ")).toContain("does not prove");
    expect(deriveTeachingExperience(profile, [], target, asOf).courseExperience.status).toBe("no_verified_history");
  });

  it("deduplicates the same term/section and selects the latest correction", () => {
    const result = deriveTeachingExperience(profile, [fact(), fact({ id: "corrected", roomId: "correct-room", recordedAt: "2026-12-20T12:00:00Z", verifiedAt: "2026-12-21T12:00:00Z" }), fact({ id: "older-term", term: "2025FA", classNumber: "00123", roomId: "past-room" })], target, asOf);
    expect(result.courseExperience).toMatchObject({ status: "returning", priorTerms: ["2026FA", "2025FA"], priorRoomIds: ["correct-room", "past-room"], evidenceCount: 2 });
  });

  it("does not restore an older verified room when a newer correction is unconfirmed", () => {
    expect(deriveTeachingExperience(profile, [fact(), fact({ id: "unconfirmed-correction", roomId: "other-room", verified: false, recordedAt: "2026-12-20T12:00:00Z" })], target, asOf).courseExperience).toMatchObject({ status: "unknown", priorRoomIds: [], evidenceCount: 0 });
  });

  it("applies a section's latest course-identity correction before matching the target course", () => {
    expect(deriveTeachingExperience(profile, [fact(), fact({ id: "corrected-course", courseCode: "COMP 301", recordedAt: "2026-12-20T12:00:00Z" })], target, asOf).courseExperience).toMatchObject({ status: "no_verified_history", priorRoomIds: [], evidenceCount: 0 });
    expect(deriveTeachingExperience(profile, [fact(), fact({ id: "conflicting-course", courseCode: "COMP 301" })], target, asOf).courseExperience).toMatchObject({ status: "unknown", priorRoomIds: [], evidenceCount: 0 });
  });

  it("excludes ambiguous ties and unorderable corrections without choosing a preferred room", () => {
    expect(deriveTeachingExperience(profile, [fact(), fact({ id: "tied", roomId: "other-room" })], target, asOf).courseExperience).toMatchObject({ status: "unknown", priorRoomIds: [], evidenceCount: 0 });
    expect(deriveTeachingExperience(profile, [fact(), fact({ id: "unorderable", recordedAt: "invalid date" })], target, asOf).courseExperience.status).toBe("unknown");
  });

  it("counts identical ties once and deduplicates room evidence across earlier terms", () => {
    const result = deriveTeachingExperience(profile, [fact(), fact({ id: "identical" }), fact({ id: "past", term: "2025SP", classNumber: null })], target, asOf);
    expect(result.courseExperience).toMatchObject({ priorTerms: ["2026FA", "2025SP"], priorRoomIds: ["room-a"], evidenceCount: 2 });
  });

  it("returns unknown for invalid target identities and refuses invalid as-of dates", () => {
    expect(deriveTeachingExperience(profile, [fact()], { ...target, term: "Fall 2027" }, asOf).courseExperience.status).toBe("unknown");
    expect(deriveTeachingExperience(profile, [fact()], { ...target, courseCode: "" }, asOf).courseExperience.status).toBe("unknown");
    expect(() => deriveTeachingExperience(profile, [fact()], target, "2027-02-31")).toThrow("valid as-of date");
  });
});
