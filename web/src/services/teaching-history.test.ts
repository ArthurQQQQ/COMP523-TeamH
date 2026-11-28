import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ instructors: vi.fn(), history: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { instructorProfile: { findMany: db.instructors }, assignmentHistory: { findMany: db.history } } }));
import { lookupTeachingHistory } from "./teaching-history";

const now = new Date("2026-11-26T03:00:00Z");
const profile = { id: "teacher-a", name: "Recorded Teacher", email: "recorded@example.invalid", uncStartDate: null, affiliationSource: null, affiliationConfirmedAt: null, affiliationConfirmedBy: null };
const fact = (change = {}) => ({ id: "history-a", instructorId: profile.id, term: "2026SP", classNumber: "00123", courseCode: "COMP 211", courseTopic: null, roomId: "room-a", room: { name: "FB009" }, recordedAt: new Date("2026-09-01T12:00:00Z"), verified: true, evidenceSource: "Approved roster", verifiedBy: "scheduler@example.invalid", verifiedAt: new Date("2026-09-02T12:00:00Z"), ...change });
beforeEach(() => { vi.clearAllMocks(); db.instructors.mockResolvedValue([profile]); db.history.mockResolvedValue([fact()]); });

describe("recorded teaching-history lookup", () => {
  it("normalizes code variants and returns verified earlier course evidence as of the New York date", async () => {
    const result = await lookupTeachingHistory({ courseCode: "comp211", term: "2027SP" }, now);
    expect(result).toMatchObject({ courseCode: "COMP 211", term: "2027SP", asOf: "2026-11-25", truncated: false });
    expect(result.instructors[0]).toMatchObject({ id: profile.id, priorRoomNames: ["FB009"], experience: { courseExperience: { status: "returning", evidenceCount: 1 } } });
    expect(db.instructors.mock.calls[0][0].where.history.some.OR).toEqual([{ courseCode: { equals: "COMP 211", mode: "insensitive" } }, { courseCode: { equals: "COMP211", mode: "insensitive" } }]);
    expect(db.history.mock.calls[0][0].where).toEqual({ instructorId: { in: [profile.id] } });
  });

  it("does not resurrect a matched course after its section identity was corrected", async () => {
    db.history.mockResolvedValue([fact(), fact({ id: "correction", courseCode: "COMP 301", recordedAt: new Date("2026-10-01T12:00:00Z") })]);
    const result = await lookupTeachingHistory({ courseCode: "COMP211", term: "2027SP" }, now);
    expect(result.instructors).toEqual([]);
    expect(result.note).toContain("No verified match in recorded data");
    expect(result.note).toContain("does not prove a first-time instructor");
  });

  it("requires an exact special topic before reading and keeps unrelated topics separate", async () => {
    await expect(lookupTeachingHistory({ courseCode: "COMP 790", term: "2027SP" }, now)).rejects.toMatchObject({ status: 400 });
    expect(db.instructors).not.toHaveBeenCalled();
    db.history.mockResolvedValue([fact({ courseCode: "COMP790", courseTopic: "Natural Language Processing" }), fact({ id: "other-topic", classNumber: "00999", courseCode: "COMP790", courseTopic: "Vision", roomId: "other-room", room: { name: "SN011" } })]);
    const result = await lookupTeachingHistory({ courseCode: "COMP790", term: "2027SP", topic: " natural  language processing " }, now);
    expect(result.instructors[0]).toMatchObject({ priorRoomNames: ["FB009"], experience: { courseExperience: { evidenceCount: 1 } } });
  });

  it.each(["COMP89", "COMP89H", "COMP590H", "COMP79H", "COMP790H"])("requires an exact topic for the shared special/honors code %s", async (courseCode) => {
    await expect(lookupTeachingHistory({ courseCode, term: "2027SP" }, now)).rejects.toMatchObject({ status: 400 });
    expect(db.instructors).not.toHaveBeenCalled();
  });

  it.each(["COMP89", "COMP89H", "COMP590H"])("keeps unrelated verified special topics separate for %s", async (courseCode) => {
    db.history.mockResolvedValue([
      fact({ courseCode, courseTopic: "AI Engineering with Foundation Models" }),
      fact({ id: "different-topic", classNumber: "00999", courseCode, courseTopic: "Computer Vision", roomId: "other-room", room: { name: "SN011" } }),
    ]);
    const result = await lookupTeachingHistory({ courseCode, term: "2027SP", topic: "AI Engineering with Foundation Models" }, now);
    expect(result.instructors[0]).toMatchObject({ priorRoomNames: ["FB009"], experience: { courseExperience: { evidenceCount: 1 } } });
  });

  it("keeps unverified matching history unknown rather than labeling an instructor new", async () => {
    db.history.mockResolvedValue([fact({ verified: false })]);
    const result = await lookupTeachingHistory({ courseCode: "COMP211", term: "2027SP" }, now);
    expect(result.instructors[0]).toMatchObject({ priorRoomNames: [], experience: { courseExperience: { status: "unknown", evidenceCount: 0 } } });
    expect(result.note).toContain("No verified match");
  });

  it("excludes same-term and future teaching records", async () => {
    db.history.mockResolvedValue([fact({ term: "2027SP" }), fact({ id: "future", term: "2027FA" })]);
    expect((await lookupTeachingHistory({ courseCode: "COMP211", term: "2027SP" }, now)).instructors).toEqual([]);
  });

  it("reports candidate limits without claiming the list is complete", async () => {
    db.instructors.mockResolvedValue(Array.from({ length: 501 }, (_, index) => ({ ...profile, id: `teacher-${index}` })));
    db.history.mockResolvedValue([]);
    const result = await lookupTeachingHistory({ courseCode: "COMP211", term: "2027SP" }, now);
    expect(result.truncated).toBe(true);
    expect(db.history.mock.calls[0][0].where.instructorId.in).toHaveLength(500);
    expect(result.note).toContain("incomplete");
  });

  it("withholds room and returning-course claims if the complete correction history exceeds its limit", async () => {
    db.history.mockResolvedValue(Array.from({ length: 5001 }, (_, index) => fact({ id: `fact-${index}` })));
    const result = await lookupTeachingHistory({ courseCode: "COMP211", term: "2027SP" }, now);
    expect(result).toMatchObject({ truncated: true, instructors: [{ priorRoomNames: [], experience: { courseExperience: { status: "unknown", evidenceCount: 0, priorRoomIds: [] } } }] });
    expect(result.note).toContain("before using it for room priority");
  });

  it("rejects Class Numbers, invalid terms and forged query fields before reading", async () => {
    for (const query of [{ courseCode: "00123", term: "2027SP" }, { courseCode: "COMP211", term: "Spring" }, { courseCode: "COMP211", term: "2027SP", instructorId: "forged" }]) {
      await expect(lookupTeachingHistory(query, now)).rejects.toMatchObject({ status: 400 });
    }
    expect(db.instructors).not.toHaveBeenCalled();
  });

  it("does not scan unrelated historical data when no candidate instructor is recorded", async () => {
    db.instructors.mockResolvedValue([]);
    const result = await lookupTeachingHistory({ courseCode: "COMP211", term: "2027SP" }, now);
    expect(db.history).not.toHaveBeenCalled();
    expect(result).toMatchObject({ truncated: false, instructors: [] });
    expect(result.note).toContain("No verified match in recorded data");
  });
});
