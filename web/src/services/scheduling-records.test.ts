import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  room: { count: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  instructorProfile: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  assignmentHistory: { findMany: vi.fn(), upsert: vi.fn(), update: vi.fn() },
  course: { findMany: vi.fn(), update: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { changeSchedulingRecord, searchCourses, summarizeRooms } from "./scheduling-records";

beforeEach(() => { vi.clearAllMocks(); });

describe("scheduling records", () => {
  it("rejects unrecorded preference rooms before persisting a profile", async () => {
    db.room.count.mockResolvedValue(0);
    await expect(changeSchedulingRecord({ kind: "instructor", name: "Fictional instructor", preferredRoomIds: ["missing"], requiredFeatures: [] })).rejects.toMatchObject({ status: 400 });
    expect(db.instructorProfile.create).not.toHaveBeenCalled();
  });
  it("stores explicit preferences without inferring seniority", async () => {
    db.room.count.mockResolvedValue(1);
    await changeSchedulingRecord({ kind: "instructor", name: "Fictional instructor", email: "EXAMPLE@INVALID.EDU", preferredRoomIds: ["room-1"], preferredBuilding: "SN", requiredFeatures: ["Projector"] });
    expect(db.instructorProfile.create).toHaveBeenCalledWith({ data: expect.objectContaining({ email: "example@invalid.edu", preferredRoomIds: ["room-1"], requiredFeatures: ["Projector"] }) });
    await expect(changeSchedulingRecord({ kind: "instructor", name: "Fictional", preferredRoomIds: [], requiredFeatures: [], seniority: 99 })).rejects.toMatchObject({ status: 400 });
  });
  it("requires recorded instructor and room for history and preserves zero-prefixed Class Numbers", async () => {
    db.instructorProfile.findUnique.mockResolvedValue({ id: "teacher" });
    db.room.findUnique.mockResolvedValue({ id: "room-1" });
    const fact = { kind: "history", instructorId: "teacher", roomId: "room-1", term: "2026FA", classNumber: "00123", courseLabel: "COMP 790 topic", preferenceSatisfied: false };
    await changeSchedulingRecord(fact);
    expect(db.assignmentHistory.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { instructorId_term_identityKey: { instructorId: "teacher", term: "2026FA", identityKey: "class:00123" } }, create: expect.objectContaining({ classNumber: "00123", preferenceSatisfied: false }) }));
    await changeSchedulingRecord({ ...fact, preferenceSatisfied: true });
    expect(db.assignmentHistory.upsert.mock.calls[1][0].where).toEqual(db.assignmentHistory.upsert.mock.calls[0][0].where);
    db.instructorProfile.findUnique.mockResolvedValue(null);
    await expect(changeSchedulingRecord(fact)).rejects.toMatchObject({ status: 400 });
    expect(db.assignmentHistory.upsert).toHaveBeenCalledTimes(2);
  });
  it("separates missing inventory observations from measured room performance", () => {
    const stats = summarizeRooms([
      { id: "a", name: "SN011", building: "SN", capacity: 40, category: "Classroom", features: [], location: null },
      { id: "b", name: "SN012", building: "SN", capacity: 60, category: "Classroom", features: ["Projector"], location: "First floor" },
    ]);
    expect(stats.buildings).toEqual([{ building: "Sitterson Hall", rooms: 2, classrooms: 2, recordedSeats: 100, minSeats: 40, maxSeats: 60, missingFeatures: 1, missingLocation: 1 }]);
    expect(summarizeRooms([]).buildings).toEqual([]);
    expect(stats.note).toContain("verified observations");
    expect(summarizeRooms([{ ...stats.rooms[0], building: "SN" }, { ...stats.rooms[1], building: "Sitterson Hall" }]).buildings).toHaveLength(1);
  });
  it("searches aliases by Class Number with a term boundary", async () => {
    db.course.findMany.mockResolvedValue([]);
    const result = await searchCourses("00123", "2026FA");
    const filter = db.course.findMany.mock.calls[0][0];
    expect(filter.where.term).toBe("2026FA");
    expect(filter.where.OR).toContainEqual({ classNumber: "00123" });
    expect(JSON.stringify(filter.where)).not.toContain("contains");
    expect(filter.where.OR).toContainEqual(expect.objectContaining({ sourceIdentities: expect.any(Object) }));
    expect(result).toMatchObject({ query: "00123", term: "2026FA", courses: [], total: 0 });
  });
  it("recognizes compact course code and explicit section without merging sections", async () => {
    db.course.findMany.mockResolvedValue([]);
    await searchCourses("COMP790.002");
    expect(db.course.findMany.mock.calls[0][0].where.OR).toContainEqual({ code: { equals: "COMP 790", mode: "insensitive" }, section: "002" });
  });
  it("validates search length and term before database access", async () => {
    await expect(searchCourses(" ")).rejects.toMatchObject({ status: 400 });
    await expect(searchCourses("COMP", "fall")).rejects.toMatchObject({ status: 400 });
    expect(db.course.findMany).not.toHaveBeenCalled();
  });
});
