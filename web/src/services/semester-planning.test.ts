import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({ rooms: vi.fn(), meetings: vi.fn(), reservations: vi.fn(), syncs: vi.fn(), profiles: vi.fn(), history: vi.fn(), courses: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  room: { findMany: deps.rooms }, meeting: { findMany: deps.meetings },
  roomReservation: { findMany: deps.reservations }, syncRun: { findMany: deps.syncs },
  instructorProfile: { findMany: deps.profiles }, assignmentHistory: { findMany: deps.history },
  course: { findMany: deps.courses },
} }));

import { previewSemesterPlan } from "./semester-planning";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("GOOGLE_CALENDAR_MODE", "mock");
  vi.stubEnv("TWENTYFIVE_LIVE_MODE", "mock");
  deps.rooms.mockResolvedValue([{ id: "room-1", name: "FB009", capacity: 80, category: "Classroom" }]);
  deps.meetings.mockResolvedValue([]);
  deps.reservations.mockResolvedValue([]);
  deps.syncs.mockResolvedValue([]);
  deps.profiles.mockResolvedValue([]);
  deps.history.mockResolvedValue([]);
  deps.courses.mockResolvedValue([]);
});

afterEach(() => { vi.unstubAllEnvs(); });

const course = { id: "new-1", title: "Planning example", enrollment: 40, days: ["MON" as const], startMinute: 540, endMinute: 600, startDate: "2027-01-11", endDate: "2027-04-30" };

describe("previewSemesterPlan", () => {
  it("preserves the ITS export snapshot as file mode", async () => {
    vi.stubEnv("TWENTYFIVE_LIVE_MODE", "file");
    const result = await previewSemesterPlan([course]);
    expect(result.sources.twentyFiveLiveMode).toBe("file");
    expect(result.plan.warnings.join(" ")).toContain("ITS export snapshot");
  });

  it("keeps future-semester coverage unknown for every room even after a successful sync", async () => {
    deps.rooms.mockResolvedValue([
      { id: "room-1", name: "FB009", capacity: 80, category: "Classroom" },
      { id: "room-2", name: "SN014", capacity: 60, category: "Classroom" },
    ]);
    deps.syncs.mockResolvedValue([{ system: "GOOGLE_CALENDAR", finishedAt: new Date("2026-11-09T12:00:00Z") }]);
    const result = await previewSemesterPlan([course]);
    expect(result.coverage).toEqual([
      expect.objectContaining({ requestId: "new-1", roomId: "room-1", from: "2027-01-11", to: "2027-04-30", status: "unknown" }),
      expect.objectContaining({ requestId: "new-1", roomId: "room-2", from: "2027-01-11", to: "2027-04-30", status: "unknown" }),
    ]);
    expect(result.plan.requiresLiveRecheck).toBe(true);
  });

  it("marks mock-backed proposals as drafts requiring live checks", async () => {
    const result = await previewSemesterPlan([course]);
    expect(result.plan).toMatchObject({ status: "DRAFT", requiresLiveRecheck: true, checkedAgainst: "loaded-schedule" });
    expect(result.plan.assignments).toHaveLength(1);
    expect(result.sources).toMatchObject({ googleCalendarMode: "mock", twentyFiveLiveMode: "mock", lastGoogleSync: null });
    expect(result.plan.warnings.join(" ")).toContain("not verified against live room calendars");
  });

  it("checks stored one-time reservations late in the semester", async () => {
    deps.reservations.mockResolvedValue([{
      id: "booking-1", roomId: "room-1", label: "Guest lecture", days: ["MON"], startMinute: 550, endMinute: 580,
      title: "Guest lecture",
      startDate: new Date("2027-04-26T00:00:00Z"), endDate: new Date("2027-04-26T00:00:00Z"),
    }]);
    const result = await previewSemesterPlan([course]);
    expect(result.plan.assignments).toHaveLength(0);
    expect(result.plan.unassigned).toHaveLength(1);
  });

  it("does not hide a later-semester calendar booking matching an earlier course's title and time", async () => {
    deps.meetings.mockResolvedValue([{
      id: "fall-course", roomId: "room-1", course: { code: "COMP101", section: "001" },
      days: ["MON"], startMinute: 540, endMinute: 600,
      startDate: new Date("2026-08-17T00:00:00Z"), endDate: new Date("2026-12-04T00:00:00Z"),
    }]);
    deps.reservations.mockResolvedValue([{
      id: "spring-booking", roomId: "room-1", title: "COMP101-001", days: ["MON"], startMinute: 540, endMinute: 600,
      startDate: new Date("2027-04-26T00:00:00Z"), endDate: new Date("2027-04-26T00:00:00Z"),
    }]);
    const result = await previewSemesterPlan([course]);
    expect(result.plan.assignments).toHaveLength(0);
    expect(result.plan.unassigned[0].reasons.join(" ")).toContain("COMP101-001");
  });

  it("does not treat a live configuration flag as a successful live check", async () => {
    vi.stubEnv("GOOGLE_CALENDAR_MODE", "live");
    vi.stubEnv("TWENTYFIVE_LIVE_MODE", "live");
    deps.syncs.mockResolvedValue([{ system: "GOOGLE_CALENDAR", finishedAt: new Date("2026-10-21T04:00:00Z") }]);
    const result = await previewSemesterPlan([course]);
    expect(result.sources.lastGoogleSync).toBe("2026-10-21T04:00:00.000Z");
    expect(result.plan.requiresLiveRecheck).toBe(true);
    expect(result.plan.warnings.join(" ")).toContain("does not establish coverage");
    expect(result.plan.warnings.join(" ")).toContain("25Live live access is not implemented");
  });

  it("replans a unique combined-section alias while preserving its requested Class Number", async () => {
    deps.courses.mockResolvedValue([{
      id: "combined", term: "2027SP", classNumber: "01234",
      sourceIdentities: [{ term: "2027SP", classNumber: "01234" }, { term: "2027SP", classNumber: "01235" }],
    }]);
    deps.meetings.mockResolvedValue([{
      id: "current", roomId: "room-1",
      course: { id: "combined", term: "2027SP", classNumber: "01234", code: "COMP 79", section: "001", instructorId: "teacher" },
      days: course.days, startMinute: course.startMinute, endMinute: course.endMinute,
      startDate: new Date(`${course.startDate}T00:00:00Z`), endDate: new Date(`${course.endDate}T00:00:00Z`),
      meetingDates: [], excludedDates: [],
    }]);
    const result = await previewSemesterPlan([{ ...course, term: "2027SP", classNumber: "01235", instructorId: "teacher" }]);
    expect(result.plan.assignments).toHaveLength(1);
    expect(result.plan.assignments[0].request.classNumber).toBe("01235");
  });

  it("rejects two requests that refer to the same combined activity", async () => {
    deps.courses.mockResolvedValue([{
      id: "combined", term: "2027SP", classNumber: "01234",
      sourceIdentities: [{ term: "2027SP", classNumber: "01235" }],
    }]);
    await expect(previewSemesterPlan([
      { ...course, id: "A", term: "2027SP", classNumber: "01234" },
      { ...course, id: "B", term: "2027SP", classNumber: "01235" },
    ])).rejects.toThrow(/combined sections of the same stored course/);
  });

  it("keeps distinct special-topic sections separate despite the shared course code", async () => {
    deps.rooms.mockResolvedValue([
      { id: "room-1", name: "FB009", capacity: 80, category: "Classroom" },
      { id: "room-2", name: "SN014", capacity: 60, category: "Classroom" },
    ]);
    deps.courses.mockResolvedValue([
      { id: "section-a", term: "2027SP", classNumber: "01234", sourceIdentities: [] },
      { id: "section-b", term: "2027SP", classNumber: "01235", sourceIdentities: [] },
    ]);
    const result = await previewSemesterPlan([
      { ...course, id: "A", title: "COMP 79", term: "2027SP", classNumber: "01234" },
      { ...course, id: "B", title: "COMP 79", term: "2027SP", classNumber: "01235" },
    ]);
    expect(result.plan.summary.proposed).toBe(2);
  });

  it("rejects an alias linked to multiple stored courses rather than releasing either occupancy", async () => {
    deps.courses.mockResolvedValue([
      { id: "section-a", term: "2027SP", classNumber: "01234", sourceIdentities: [{ term: "2027SP", classNumber: "01235" }] },
      { id: "section-b", term: "2027SP", classNumber: "01235", sourceIdentities: [] },
    ]);
    await expect(previewSemesterPlan([{ ...course, term: "2027SP", classNumber: "01235" }])).rejects.toThrow(/ambiguous stored/);
  });

  it("does not accept an alias whose stored course belongs to a different term", async () => {
    deps.courses.mockResolvedValue([{
      id: "wrong-term", term: "2026FA", classNumber: "01235", sourceIdentities: [{ term: "2027SP", classNumber: "01235" }],
    }]);
    await expect(previewSemesterPlan([{ ...course, term: "2027SP", classNumber: "01235" }])).rejects.toThrow(/ambiguous stored/);
  });

  it("rejects replanning one row of a course with multiple stored meeting patterns", async () => {
    const stored = { id: "multi-pattern", term: "2027SP", classNumber: "01234", code: "COMP 79", section: "001" };
    deps.courses.mockResolvedValue([{ ...stored, instructorId: null, sourceIdentities: [{ term: "2027SP", classNumber: "01235" }] }]);
    const meeting = {
      roomId: "room-1", course: stored, days: course.days, startMinute: course.startMinute, endMinute: course.endMinute,
      startDate: new Date(`${course.startDate}T00:00:00Z`), endDate: new Date(`${course.endDate}T00:00:00Z`),
    };
    deps.meetings.mockResolvedValue([
      { ...meeting, id: "lecture" },
      { ...meeting, id: "lab", days: ["TUE"], startMinute: 800, endMinute: 860 },
    ]);
    await expect(previewSemesterPlan([{ ...course, term: "2027SP", classNumber: "01235" }])).rejects.toThrow(/multiple meeting patterns/);
  });

  it("preserves the linked teacher when CSV omits it, including teacher clashes, profile and history", async () => {
    const stored = { id: "current-course", term: "2027SP", classNumber: "01234", code: "COMP 79", section: "001", instructorId: "teacher" };
    deps.courses.mockResolvedValue([{ ...stored, sourceIdentities: [] }]);
    const meeting = {
      days: course.days, startMinute: course.startMinute, endMinute: course.endMinute,
      startDate: new Date(`${course.startDate}T00:00:00Z`), endDate: new Date(`${course.endDate}T00:00:00Z`),
    };
    deps.meetings.mockResolvedValue([
      { ...meeting, id: "current", roomId: "room-1", course: stored },
      { ...meeting, id: "other", roomId: null, course: { ...stored, id: "other-course", classNumber: "99999", code: "COMP 999" } },
    ]);
    deps.profiles.mockResolvedValue([{ id: "teacher", name: "Demo Teacher", preferredRoomIds: ["room-1"], requiredFeatures: [] }]);
    deps.history.mockResolvedValue([{ instructorId: "teacher", term: "2026FA", courseLabel: "Prior class", roomId: "room-1", preferenceSatisfied: false }]);
    const result = await previewSemesterPlan([{ ...course, term: "2027SP", classNumber: "01234" }]);
    expect(deps.profiles).toHaveBeenCalledWith({ where: { id: { in: ["teacher"] } } });
    expect(deps.history).toHaveBeenCalledWith({ where: { instructorId: { in: ["teacher"] } }, orderBy: { recordedAt: "desc" } });
    expect(result.plan.summary.proposed).toBe(0);
    expect(result.plan.unassigned[0].request.instructorId).toBe("teacher");
    expect(result.plan.unassigned[0].reasons.join(" ")).toContain("Instructor: COMP 999");
    expect(result.plan.instructorOutcomes?.[0]).toMatchObject({ instructorId: "teacher", hasPreferences: true, historyMisses: 1 });
  });

  it("rejects a CSV teacher change instead of bypassing the stored teacher's hard constraint", async () => {
    deps.courses.mockResolvedValue([{
      id: "current-course", term: "2027SP", classNumber: "01234", instructorId: "linked-teacher", sourceIdentities: [],
    }]);
    await expect(previewSemesterPlan([{ ...course, term: "2027SP", classNumber: "01234", instructorId: "different-teacher" }])).rejects.toThrow(/preserves the linked teacher/);
  });
});
