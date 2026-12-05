import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  course: { findMany: vi.fn(), groupBy: vi.fn() },
  meeting: { findMany: vi.fn() }, room: { findMany: vi.fn() }, roomReservation: { findMany: vi.fn() },
  syncRun: { findMany: vi.fn() }, instructorProfile: { findMany: vi.fn() }, assignmentHistory: { findMany: vi.fn() },
  review: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("./conflict-review", () => ({ reviewScheduleConflicts: db.review }));
import { findPlanningInstructors, listPlanningTerms, previewStoredCourses, queryStoredCourses, reviewCourseConflicts } from "./agent-catalog";
import { previewSemesterPlan } from "./semester-planning";

const profile = { id: "teacher-1", name: "Recorded Teacher", preferredRoomIds: ["room-1"], preferredBuilding: null, requiredFeatures: [], history: [] };
const room = { id: "room-1", name: "FB009", capacity: 80, category: "Classroom", features: [], building: "FB", location: null };
function fixture() {
  const meeting = {
    id: "meeting-1", courseId: "course-1", roomId: room.id, room, days: ["MON" as const], startMinute: 540, endMinute: 600,
    startDate: new Date("2026-10-05T00:00:00Z"), endDate: new Date("2026-10-19T00:00:00Z"),
    meetingDates: ["2026-10-05", "2026-10-19"], excludedDates: [], source: "TWENTYFIVE_LIVE", externalId: "source-1",
  };
  const course = { id: "course-1", code: "COMP 790", section: "001", term: "2026FA", classNumber: null, title: "Recorded topic",
    expectedEnrollment: 30, instructorId: profile.id, instructorName: "Recorded Teacher", instructor: profile, sourceIdentities: [], meetings: [meeting] };
  return { course, meeting: { ...meeting, course } };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("GOOGLE_CALENDAR_MODE", "mock"); vi.stubEnv("TWENTYFIVE_LIVE_MODE", "mock");
  const f = fixture();
  db.course.findMany.mockResolvedValue([f.course]);
  db.meeting.findMany.mockResolvedValue([f.meeting]);
  db.room.findMany.mockResolvedValue([room]);
  db.roomReservation.findMany.mockResolvedValue([]); db.syncRun.findMany.mockResolvedValue([]);
  db.instructorProfile.findMany.mockResolvedValue([profile]); db.assignmentHistory.findMany.mockResolvedValue([]);
});
afterEach(() => vi.unstubAllEnvs());

describe("Agent catalogue tools", () => {
  it("reads the team's saved campus-room plan status and literal 25Live differences", async () => {
    const f = fixture();
    db.course.findMany.mockResolvedValue([{ ...f.course, term: "2027S1", meetings: [{ ...f.course.meetings[0], roomId: null, room: null, campusRoom: "Carroll 0111", planStatus: "DRAFT", live: {
      roomName: "FB009", days: ["MON"], startMinute: 540, endMinute: 600, startDate: "2026-10-05", endDate: "2026-10-19",
    } }] }]);
    const result = await queryStoredCourses({ query: "COMP790", term: "2027S1" });
    expect(result.courses[0].meetings[0]).toMatchObject({ room: "Carroll 0111", campusRoom: "Carroll 0111", planStatus: "DRAFT", liveComparison: "differs", liveDifferences: [{ field: "room", live: "FB009", planned: "Carroll 0111" }] });
    expect(db.course.findMany.mock.calls[0][0].where.term).toBe("2027S1");
  });
  it("retains department table identity and projects only its source envelope", async () => {
    const f = fixture();
    const sourceImport = { kind: "department_table", filename: "fictional-department.csv", digest: "a".repeat(64), sourceRowNumbers: [2, 3], importedAt: "2026-12-02T18:00:00.000Z" };
    db.course.findMany.mockResolvedValue([{ ...f.course, classNumber: "00123", meetings: [{ ...f.course.meetings[0], source: "DEPARTMENT_TABLE", sourceImport: { ...sourceImport, rawRows: ["not public"] } }] }]);
    const result = await queryStoredCourses({ query: "00123", term: "2026FA" });
    expect(result.courses[0]).toMatchObject({ classNumber: "00123", meetings: [{ source: "DEPARTMENT_TABLE", sourceImport }] });
    expect(JSON.stringify(result)).not.toContain("not public");
  });

  it("lists only recorded terms and counts", async () => {
    db.course.groupBy.mockResolvedValue([{ term: "2026FA", _count: { _all: 10 } }]);
    expect(await listPlanningTerms()).toEqual({ terms: [{ term: "2026FA", count: 10 }] });
  });
  it("lists a term without requiring a CSV or guessed query text", async () => {
    const result = await queryStoredCourses({ query: null, term: "2026FA" });
    expect(db.course.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { term: "2026FA" }, take: 101 }));
    expect(result.courses[0]).toMatchObject({ id: "course-1", instructorId: "teacher-1", classNumber: null });
  });
  it("searches exact Class Numbers with leading zeroes and a teacher filter", async () => {
    await queryStoredCourses({ query: "01234", term: "2026FA", instructorId: profile.id });
    const where = db.course.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ term: "2026FA", instructorId: profile.id });
    expect(JSON.stringify(where)).toContain('"classNumber":"01234"');
    expect(JSON.stringify(where)).not.toContain("contains");
  });
  it("normalizes a compact course code while keeping an explicit section", async () => {
    await queryStoredCourses({ query: "COMP790.002" });
    expect(db.course.findMany.mock.calls[0][0].where.OR).toContainEqual({ code: { equals: "COMP 790", mode: "insensitive" }, section: "002" });
  });
  it("rejects malformed query fields before reading", async () => {
    await expect(queryStoredCourses({ term: "Fall" })).rejects.toMatchObject({ status: 400 });
    expect(db.course.findMany).not.toHaveBeenCalled();
  });
  it("retains ambiguous instructor matches and deduplicates corrected historical facts", async () => {
    const prior = { term: "2025FA", classNumber: "00123", roomId: room.id, courseLabel: "Prior", preferenceSatisfied: false, recordedAt: new Date("2025-01-01") };
    db.instructorProfile.findMany.mockResolvedValue([
      { ...profile, history: [{ ...prior, preferenceSatisfied: true, recordedAt: new Date("2026-01-01") }, prior] },
      { ...profile, id: "another-teacher", history: [prior, prior] },
    ]);
    const result = await findPlanningInstructors("Recorded Teacher");
    expect(result.instructors).toHaveLength(2);
    expect(result.instructors.map((p) => p.historyMisses)).toEqual([0, 1]);
    expect(result.instructors[0].preferredRoomNames).toEqual(["FB009"]);
    expect(JSON.stringify(result)).not.toContain("email");
  });

  it("does not collapse different explicit topics under a generic instructor-history label", async () => {
    const prior = { term: "2025FA", classNumber: null, roomId: room.id, courseLabel: "COMP 79", courseCode: "COMP79", preferenceSatisfied: false, recordedAt: new Date("2026-01-01") };
    db.instructorProfile.findMany.mockResolvedValue([{ ...profile, history: [
      { ...prior, courseTopic: "Natural Language Processing" }, { ...prior, courseTopic: "Computer Vision" },
    ] }]);
    expect((await findPlanningInstructors("Recorded Teacher")).instructors[0].historyMisses).toBe(2);
  });
  it("replans a stored legacy course by verified meeting ID, preserving exact dates, teacher and continuity", async () => {
    db.roomReservation.findMany.mockResolvedValue([{ id: "holiday-booking", roomId: room.id, title: "Holiday event", days: ["MON"], startMinute: 540, endMinute: 600,
      startDate: new Date("2026-10-12T00:00:00Z"), endDate: new Date("2026-10-12T00:00:00Z") }]);
    const result = await previewStoredCourses(["course-1"]);
    expect(result.plan.summary.proposed).toBe(1);
    expect(result.plan.assignments[0]).toMatchObject({ datesChecked: 2, request: { id: "meeting-1", term: "2026FA", instructorId: "teacher-1", enrollment: 30, excludedDates: ["2026-10-12"] } });
    expect(result.plan.assignments[0].request.classNumber).toBeUndefined();
    expect(result.plan.metrics?.continuityChanges).toBe(0);
    expect(result.plan.assignments[0].reasons.join(" ")).toContain("Retains a room");
  });
  it("does not remove a real reservation when releasing its stored course", async () => {
    db.roomReservation.findMany.mockResolvedValue([{ id: "actual-booking", roomId: room.id, title: "Real overlap", days: ["MON"], startMinute: 540, endMinute: 600,
      startDate: new Date("2026-10-05T00:00:00Z"), endDate: new Date("2026-10-05T00:00:00Z") }]);
    const result = await previewStoredCourses(["course-1"]);
    expect(result.plan.summary.proposed).toBe(0);
    expect(result.plan.unassigned[0].reasons.join(" ")).toContain("Real overlap");
  });
  it("preserves source make-up occurrences outside the usual weekday pattern", async () => {
    const f = fixture();
    const dates = ["2026-10-05", "2026-10-06", "2026-10-19"];
    db.course.findMany.mockResolvedValue([{ ...f.course, meetings: [{ ...f.course.meetings[0], meetingDates: dates }] }]);
    db.meeting.findMany.mockResolvedValue([{ ...f.meeting, meetingDates: dates }]);
    const result = await previewStoredCourses(["course-1"]);
    expect(result.plan.assignments[0]).toMatchObject({ datesChecked: 3, request: { days: ["MON", "TUE"], excludedDates: ["2026-10-12", "2026-10-13"] } });
  });
  it("never grants the same legacy release authority to a matching CSV request ID", async () => {
    const m = fixture().meeting;
    const result = await previewSemesterPlan([{ id: m.id, title: "Plain request", enrollment: 30, days: m.days,
      startMinute: m.startMinute, endMinute: m.endMinute, startDate: "2026-10-05", endDate: "2026-10-19" }]);
    expect(result.plan.summary.proposed).toBe(0);
  });
  it("rejects unknown, repeated or empty selections", async () => {
    await expect(previewStoredCourses([])).rejects.toMatchObject({ status: 400 });
    await expect(previewStoredCourses(["course-1", "course-1"])).rejects.toMatchObject({ status: 400 });
    db.course.findMany.mockResolvedValue([]);
    await expect(previewStoredCourses(["missing"])).rejects.toMatchObject({ status: 400 });
  });
  it("asks for course data instead of inventing missing or multiple meeting patterns", async () => {
    const f = fixture().course;
    db.course.findMany.mockResolvedValue([{ ...f, meetings: [] }]);
    await expect(previewStoredCourses([f.id])).rejects.toMatchObject({ status: 400, catalogCode: "missing_meetings", courseLabel: "COMP 790.001", message: expect.stringContaining("no recorded meeting time") });
    db.course.findMany.mockResolvedValue([{ ...f, meetings: [...f.meetings, { ...f.meetings[0], id: "another" }] }]);
    await expect(previewStoredCourses([f.id])).rejects.toMatchObject({ status: 400, catalogCode: "multiple_meetings", courseLabel: "COMP 790.001", message: expect.stringContaining("multiple meeting patterns") });
  });
  it("rejects a mixed-term batch and ambiguous combined-section alias owners", async () => {
    const f = fixture().course;
    db.course.findMany.mockResolvedValue([f, { ...f, id: "other", term: "2027SP" }]);
    await expect(previewStoredCourses([f.id, "other"])).rejects.toThrow(/different terms/);
    db.course.findMany.mockResolvedValue([{ ...f, sourceIdentities: [{ term: f.term, classNumber: "01234" }] }, { ...f, id: "other", classNumber: "01234" }]);
    await expect(previewStoredCourses([f.id, "other"])).rejects.toThrow(/ambiguous combined-section identifier/);
  });
  it("detects schedule changes between catalogue selection and occupancy recheck", async () => {
    const m = fixture().meeting;
    db.meeting.findMany.mockResolvedValue([{ ...m, startMinute: m.startMinute + 10 }]);
    await expect(previewStoredCourses(["course-1"])).rejects.toThrow(/资料已改变/);
  });
  it("filters conflicts by selected stored meeting IDs and recomputes counts", async () => {
    db.course.findMany.mockResolvedValue([{ id: "course-1", meetings: [{ id: "meeting-1" }] }]);
    const selected = { id: "pair-1", classification: "overlap", sides: [{ id: "meeting-1" }, { id: "booking" }] };
    db.review.mockResolvedValue({ generatedAt: "2026-11-24T00:00:00Z", counts: { overlap: 1, possibleDuplicate: 1, sourceDisagreement: 0 }, omittedItems: 0,
      items: [selected, { id: "pair-2", classification: "possible_duplicate", sides: [{ id: "other" }, { id: "another" }] }] });
    expect(await reviewCourseConflicts(["course-1"])).toMatchObject({ items: [selected], counts: { overlap: 1, possibleDuplicate: 0, sourceDisagreement: 0 }, omittedItems: 0 });
  });
  it("does not claim filtered conflict coverage when global evidence was truncated", async () => {
    db.course.findMany.mockResolvedValue([{ id: "course-1", meetings: [{ id: "meeting-1" }] }]);
    db.review.mockResolvedValue({ items: [], omittedItems: 2 });
    await expect(reviewCourseConflicts(["course-1"])).rejects.toThrow(/may be incomplete/);
  });
});
