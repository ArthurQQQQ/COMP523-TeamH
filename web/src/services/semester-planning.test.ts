import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({ rooms: vi.fn(), meetings: vi.fn(), reservations: vi.fn(), syncs: vi.fn(), profiles: vi.fn(), history: vi.fn(), courses: vi.fn(), evidence: vi.fn() }));
vi.mock("./historical-evidence", () => ({ findHistoricalRoomEvidence: deps.evidence }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  room: { findMany: deps.rooms }, meeting: { findMany: deps.meetings },
  roomReservation: { findMany: deps.reservations }, syncRun: { findMany: deps.syncs },
  instructorProfile: { findMany: deps.profiles }, assignmentHistory: { findMany: deps.history },
  course: { findMany: deps.courses },
} }));

import { previewSemesterPlan } from "./semester-planning";
import type { TeachingExperienceHistory } from "@/lib/teaching-experience";
import bundle from "../../fixtures/history/unc-cs-2026-11-26.json";
import { parseHistoricalEvidenceBundle } from "@/lib/historical-evidence";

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
  deps.evidence.mockResolvedValue([]);
});

describe("advisory time preferences preserve the fixed course schedule", () => {
  it("warns outside a linked instructor's preferred window without changing the course time or eligibility", async () => {
    deps.profiles.mockResolvedValue([{ id: "time-teacher", name: "Alex Exampleton", preferredRoomIds: [], preferredBuilding: null, requiredFeatures: [], preferredTimeWindows: [{ days: ["FRI"], startMinute: 780, endMinute: 900 }] }]);
    const request = { ...course, instructorId: "time-teacher" };
    const result = await previewSemesterPlan([request]);
    expect(result.plan.assignments).toHaveLength(1);
    expect(result.plan.assignments[0].request).toMatchObject({ days: request.days, startMinute: request.startMinute, endMinute: request.endMinute });
    expect(result.plan.warnings.join(" ")).toContain("outside Alex Exampleton's preferred meeting-time windows");
    expect(result.plan.warnings.join(" ")).toContain("recorded course days and times were preserved");
  });
});

describe("server-derived published teaching evidence", () => {
  const request = { ...course, term: "2027SP", courseCode: "COMP 541", instructorName: "Montek Singh" };
  const evidence = (changes: Record<string, unknown> = {}) => ({
    id: "published-history", term: "2025FA", courseCode: "COMP 541", courseAliases: [], section: "001", classNumber: "01234",
    title: "Digital Logic and Computer Design", instructorName: "Montek Singh", roomRaw: "SN014", roomName: "SN014", scheduleRaw: null, notes: null,
    evidenceKind: "published_course_schedule", reviewStatus: "PENDING", sourceName: "Department published schedule", sourceUrl: "https://cs.unc.edu/example", sourceHash: "a".repeat(64), sourceRow: 1, retrievedAt: "2026-11-26T12:00:00Z", ...changes,
  });
  beforeEach(() => {
    deps.rooms.mockResolvedValue([
      { id: "room-1", name: "FB009", capacity: 50, category: "Classroom" },
      { id: "prior-room", name: "SN014", capacity: 80, category: "Classroom" },
    ]);
    deps.evidence.mockResolvedValue([evidence()]);
  });

  it("looks up explicit code and full instructor identity on the server and retains pending sources", async () => {
    const result = await previewSemesterPlan([request], "historical-evidence");
    expect(deps.evidence).toHaveBeenCalledWith({ courseCode: "COMP 541", topic: null, instructorName: "Montek Singh", targetTerm: "2027SP" });
    expect(result.plan.assignments[0].room.id).toBe("prior-room");
    expect(result.plan.assignments[0].request.classNumber).toBeUndefined();
    expect(result.historicalEvidence).toEqual([{ requestId: request.id, records: [evidence()], confirmedRoomNames: [], pendingRoomNames: ["SN014"] }]);
    expect(result.plan.metrics).toMatchObject({ totalPreferenceMisses: 0, publishedTeachingRoomMisses: 0 });
    expect(result.plan.assignments[0].reasons.join(" ")).toContain("pending review");
  });

  it("leaves pending rooms advisory only for the explicit policy", async () => {
    const result = await previewSemesterPlan([request], "teaching-continuity");
    expect(result.plan.assignments[0].room.id).toBe("room-1");
    expect(result.historicalEvidence?.[0].pendingRoomNames).toEqual(["SN014"]);
    expect(result.plan.metrics).not.toHaveProperty("publishedTeachingRoomMisses");
  });

  it("adds CONFIRMED source rooms to verified continuity without fabricating a profile or debt", async () => {
    deps.evidence.mockResolvedValue([evidence({ reviewStatus: "CONFIRMED" })]);
    const result = await previewSemesterPlan([request], "teaching-continuity");
    expect(result.plan.assignments[0].room.id).toBe("prior-room");
    expect(result.historicalEvidence?.[0]).toMatchObject({ confirmedRoomNames: ["SN014"], pendingRoomNames: [] });
    expect(result.plan.instructorOutcomes).toEqual([]);
    expect(result.plan.assignments[0].reasons.join(" ")).toContain("CONFIRMED");
  });

  it("uses explicit combined and honors aliases only with the exact special topic", async () => {
    deps.evidence.mockResolvedValue([evidence({ courseCode: null, courseAliases: ["COMP 89", "COMP 89H"], title: "Special Topics: Natural Language Processing" })]);
    const result = await previewSemesterPlan([{ ...request, courseCode: "COMP89H", courseTopic: " natural  language processing " }], "historical-evidence");
    expect(result.plan.assignments[0].room.id).toBe("prior-room");
    const other = await previewSemesterPlan([{ ...request, courseCode: "COMP89H", courseTopic: "Computer Vision" }], "historical-evidence");
    expect(other.plan.assignments[0].room.id).toBe("room-1");
  });

  it("does not transfer the actual COMP 590H AI Engineering source room to a different topic", async () => {
    const record = parseHistoricalEvidenceBundle(bundle).find((record) => record.id === "44c4e0101a54422cdaea6b6b")!;
    expect(record).toMatchObject({ courseCode: "COMP 590H", title: "AI Engineering with Foundation Models", roomName: "SN115" });
    deps.rooms.mockResolvedValue([
      { id: "room-1", name: "FB009", capacity: 50, category: "Classroom" },
      { id: "prior-room", name: "SN115", capacity: 80, category: "Classroom" },
    ]);
    deps.evidence.mockResolvedValue([record]);
    const result = await previewSemesterPlan([{ ...request, courseCode: record.courseCode!, instructorName: record.instructorName!, courseTopic: "Computer Vision" }], "historical-evidence");
    expect(result.plan.assignments[0].room.id).toBe("room-1");
    expect(result.plan.metrics?.publishedTeachingRoomMisses).toBe(0);
    const matched = await previewSemesterPlan([{ ...request, courseCode: record.courseCode!, instructorName: record.instructorName!, courseTopic: record.title }], "historical-evidence");
    expect(matched.plan.assignments[0].room.id).toBe("prior-room");
  });

  it.each(["Kris Jordan; Ketan Mayer-Patel", "To Be Announced", "TBA", "Staff"])("withholds archive priority for teams or placeholders while preserving source text: %s", async (instructorName) => {
    deps.evidence.mockResolvedValue([evidence({ instructorName })]);
    const result = await previewSemesterPlan([{ ...request, instructorName }], "historical-evidence");
    expect(result.plan.assignments[0]).toMatchObject({ room: { id: "room-1" }, request: { instructorName } });
    expect(deps.evidence).not.toHaveBeenCalled();
    expect(result.plan.metrics?.publishedTeachingRoomMisses).toBe(0);
    expect(result.plan.warnings.join(" ")).toContain("does not identify one instructor");
  });

  it("matches verified ordinary-course history from explicit identity without a future Class Number", async () => {
    deps.profiles.mockResolvedValue([{ id: "teacher", name: "Montek Singh", preferredRoomIds: [], requiredFeatures: [] }]);
    deps.evidence.mockResolvedValue([]);
    deps.history.mockResolvedValue([{
      id: "confirmed", instructorId: "teacher", term: "2025FA", classNumber: "00001", courseCode: "COMP541", courseTopic: null, courseLabel: "Digital Logic", roomId: "prior-room", preferenceSatisfied: null,
      recordedAt: "2026-05-01T12:00:00Z", verified: true, evidenceSource: "Department confirmation", verifiedBy: "scheduler", verifiedAt: "2026-05-02T12:00:00Z",
    }]);
    const result = await previewSemesterPlan([request], "teaching-continuity");
    expect(result.plan.assignments[0].room.id).toBe("prior-room");
    expect(result.teachingEvidence?.[0]).toMatchObject({ courseCode: "COMP 541", priorRoomNames: ["SN014"] });
    expect(result.plan.assignments[0].request.classNumber).toBeUndefined();
  });

  it.each([
    { evidenceKind: "historical_planning_draft" }, { reviewStatus: "REJECTED" }, { term: "2027SP" }, { term: "2027FA" },
    { courseCode: "COMP 550" }, { instructorName: "M. Singh" }, { roomName: "SN 014" },
  ])("does not prioritize unsafe or inexact evidence: %j", async (changes) => {
    deps.evidence.mockResolvedValue([evidence(changes)]);
    const result = await previewSemesterPlan([request], "historical-evidence");
    expect(result.plan.assignments[0].room.id).toBe("room-1");
    expect(result.plan.metrics?.publishedTeachingRoomMisses).toBe(0);
  });

  it("requires explicit special topics and ignores caller supplied historical rooms", async () => {
    const spoofed = { ...request, courseCode: "COMP 89H", courseTopic: undefined, publishedTeachingRooms: { [request.id]: ["prior-room"] } };
    const result = await previewSemesterPlan([spoofed], "historical-evidence");
    expect(deps.evidence).not.toHaveBeenCalled();
    expect(result.plan.assignments[0].room.id).toBe("room-1");
    expect(result.plan.assignments[0].request).not.toHaveProperty("publishedTeachingRooms");
  });

  it("uses the stored teacher and course identity when callers supply another historical identity", async () => {
    deps.courses.mockResolvedValue([{
      id: "current-course", term: "2027SP", classNumber: "02222", code: "COMP 89H", title: "Natural Language Processing", instructorId: "linked", instructorName: "Actual Teacher", sourceIdentities: [],
    }]);
    deps.profiles.mockResolvedValue([{ id: "linked", name: "Actual Teacher", preferredRoomIds: [], requiredFeatures: [] }]);
    deps.evidence.mockResolvedValue([]);
    const result = await previewSemesterPlan([{ ...request, classNumber: "02222", courseTopic: "Computer Vision", instructorName: undefined }], "historical-evidence");
    expect(deps.evidence).toHaveBeenCalledWith({ courseCode: "COMP 89H", topic: "Natural Language Processing", instructorName: "Actual Teacher", targetTerm: "2027SP" });
    expect(result.plan.assignments[0].request).toMatchObject({ courseCode: "COMP 89H", courseTopic: "Natural Language Processing", instructorName: "Actual Teacher", instructorId: "linked" });
  });

  it("preserves an unresolved stored instructor name rather than accepting a different profile", async () => {
    deps.courses.mockResolvedValue([{
      id: "current-course", term: "2027SP", classNumber: "02222", code: "COMP 541", title: "Digital Logic", instructorId: null, instructorName: "Actual Teacher", sourceIdentities: [],
    }]);
    await expect(previewSemesterPlan([{ ...request, classNumber: "02222", instructorId: "unrelated" }], "historical-evidence")).rejects.toThrow(/stored instructor/);
  });

  it("does not release current occupancy by historical record id or Class Number", async () => {
    deps.meetings.mockResolvedValue([{
      id: "published-history", roomId: "prior-room", course: { id: "actual-course", code: "COMP 550", section: "001", term: "2027SP", classNumber: "01234", instructorId: "other" },
      days: course.days, startMinute: course.startMinute, endMinute: course.endMinute,
      startDate: new Date(`${course.startDate}T00:00:00Z`), endDate: new Date(`${course.endDate}T00:00:00Z`),
    }]);
    const result = await previewSemesterPlan([{ ...request, id: "published-history" }], "historical-evidence");
    expect(result.plan.assignments[0].room.id).toBe("room-1");
    expect(result.plan.metrics?.publishedTeachingRoomMisses).toBe(1);
  });

  it("resolves one exact reordered full-name profile and keeps the existing teacher's conflicts", async () => {
    deps.profiles.mockResolvedValue([{ id: "actual-teacher", name: "Singh, Montek", preferredRoomIds: [], requiredFeatures: [] }]);
    deps.meetings.mockResolvedValue([{
      id: "other-teaching", roomId: null, course: { id: "another-course", code: "COMP 550", section: "001", term: "2027SP", classNumber: "33333", instructorId: "actual-teacher", instructorName: "Singh, Montek" },
      days: course.days, startMinute: course.startMinute, endMinute: course.endMinute,
      startDate: new Date(`${course.startDate}T00:00:00Z`), endDate: new Date(`${course.endDate}T00:00:00Z`),
    }]);
    const result = await previewSemesterPlan([request], "historical-evidence");
    expect(result.plan.summary.proposed).toBe(0);
    expect(result.plan.unassigned[0].request.instructorId).toBe("actual-teacher");
  });

  it("blocks matching source names in current courses when no profile exists", async () => {
    deps.meetings.mockResolvedValue([{
      id: "other-teaching", roomId: null, course: { id: "another-course", code: "COMP 550", section: "001", term: "2027SP", classNumber: "33333", instructorId: null, instructorName: "Singh, Montek" },
      days: course.days, startMinute: course.startMinute, endMinute: course.endMinute,
      startDate: new Date(`${course.startDate}T00:00:00Z`), endDate: new Date(`${course.endDate}T00:00:00Z`),
    }]);
    expect((await previewSemesterPlan([request], "historical-evidence")).plan.summary.proposed).toBe(0);
  });

  it("rejects a provided name inconsistent with its linked profile", async () => {
    deps.profiles.mockResolvedValue([{ id: "different-teacher", name: "Other Teacher", preferredRoomIds: [], requiredFeatures: [] }]);
    await expect(previewSemesterPlan([{ ...request, instructorId: "different-teacher" }], "historical-evidence")).rejects.toThrow(/instructor name/);
  });

  it("keeps ambiguous profiles unresolved while conservatively checking their named obligations", async () => {
    deps.profiles.mockResolvedValue([
      { id: "same-name-a", name: "Montek Singh", preferredRoomIds: ["prior-room"], requiredFeatures: [] },
      { id: "same-name-b", name: "Singh, Montek", preferredRoomIds: ["room-1"], requiredFeatures: [] },
    ]);
    deps.meetings.mockResolvedValue([{
      id: "other-teaching", roomId: null, course: { id: "another-course", code: "COMP 550", section: "001", term: "2027SP", classNumber: "33333", instructorId: "same-name-a", instructorName: null },
      days: course.days, startMinute: course.startMinute, endMinute: course.endMinute,
      startDate: new Date(`${course.startDate}T00:00:00Z`), endDate: new Date(`${course.endDate}T00:00:00Z`),
    }]);
    const result = await previewSemesterPlan([request], "historical-evidence");
    expect(result.plan.summary.proposed).toBe(0);
    expect(result.plan.unassigned[0].request.instructorId).toBeUndefined();
    expect(result.plan.instructorOutcomes).toEqual([]);
    expect(result.plan.warnings.join(" ")).toContain("multiple instructor profiles");
  });

  it.each([
    { reviewStatus: "PENDING", policy: "historical-evidence" as const, linked: false },
    { reviewStatus: "CONFIRMED", policy: "teaching-continuity" as const, linked: false },
    { reviewStatus: "PENDING", policy: "historical-evidence" as const, linked: true },
    { reviewStatus: "CONFIRMED", policy: "teaching-continuity" as const, linked: true },
  ])("withholds archive priority for duplicate full names even with a linked ID: %j", async ({ reviewStatus, policy, linked }) => {
    const first = { id: "same-name-a", name: "Montek Singh", preferredRoomIds: [], requiredFeatures: [] };
    const second = { ...first, id: "same-name-b", name: "Singh, Montek" };
    // Model the database filter: an ID-only read hides the second real person.
    deps.profiles.mockImplementation(async (args?: { where?: { id?: { in: string[] } } }) => args?.where?.id ? [first] : [first, second]);
    deps.evidence.mockResolvedValue([evidence({ reviewStatus })]);
    const result = await previewSemesterPlan([{ ...request, ...(linked ? { instructorId: first.id } : {}) }], policy);
    expect(result.plan.assignments[0].room.id).toBe("room-1");
    expect(result.plan.metrics?.verifiedTeachingRoomMisses).toBe(0);
    if (policy === "historical-evidence") expect(result.plan.metrics?.publishedTeachingRoomMisses).toBe(0);
    expect(result.historicalEvidence).toBeUndefined();
    expect(deps.evidence).not.toHaveBeenCalled();
    expect(result.plan.warnings.join(" ")).toContain("Historical room priority was withheld");
    expect(result.plan.assignments[0].request.instructorId).toBe(linked ? first.id : undefined);
  });

  it("detects a duplicate full name for a current stored course whose caller supplied only its Class Number", async () => {
    const first = { id: "same-name-a", name: "Montek Singh", preferredRoomIds: [], requiredFeatures: [] };
    deps.courses.mockResolvedValue([{ id: "current-course", term: "2027SP", classNumber: "02222", code: "COMP541", title: "Digital Logic", instructorId: first.id, instructorName: null, sourceIdentities: [] }]);
    deps.profiles.mockImplementation(async (args?: { where?: { id?: { in: string[] } } }) => args?.where?.id ? [first] : [first, { ...first, id: "same-name-b", name: "Singh, Montek" }]);
    const result = await previewSemesterPlan([{ ...course, term: "2027SP", classNumber: "02222" }], "historical-evidence");
    expect(result.plan.assignments[0]).toMatchObject({ room: { id: "room-1" }, request: { instructorId: first.id } });
    expect(deps.evidence).not.toHaveBeenCalled();
    expect(result.plan.warnings.join(" ")).toContain("Historical room priority was withheld");
  });

  it("refuses an incomplete bounded profile read instead of treating a hidden duplicate as unique", async () => {
    deps.profiles.mockResolvedValue(Array.from({ length: 10_001 }, (_, index) => ({ id: `teacher-${index}`, name: `Teacher ${index}`, preferredRoomIds: [], requiredFeatures: [] })));
    await expect(previewSemesterPlan([request], "historical-evidence")).rejects.toThrow(/instructor identity read limit/);
    expect(deps.evidence).not.toHaveBeenCalled();
  });
});

afterEach(() => { vi.unstubAllEnvs(); });

const course = { id: "new-1", title: "Planning example", enrollment: 40, days: ["MON" as const], startMinute: 540, endMinute: 600, startDate: "2027-01-11", endDate: "2027-04-30" };

describe("previewSemesterPlan", () => {
  it("retains the department table import separately without certifying coverage", async () => {
    deps.syncs.mockResolvedValue([{ system: "DEPARTMENT_TABLE", finishedAt: new Date("2026-12-02T18:00:00.000Z") }]);
    const result = await previewSemesterPlan([course]);
    expect(result.sources).toMatchObject({ lastDepartmentTableImport: "2026-12-02T18:00:00.000Z", lastTwentyFiveLiveSync: null });
    expect(result.plan.warnings.join(" ")).toContain("not a live availability check");
    expect(result.coverage.every((item) => item.status === "unknown")).toBe(true);
  });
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

describe("server-derived teaching continuity", () => {
  const storedCourse = { id: "stored-course", term: "2027SP", classNumber: "01234", instructorId: "teacher", code: "COMP 211", title: "Systems fundamentals", sourceIdentities: [] };
  const identifiedRequest = { ...course, term: "2027SP", classNumber: "01234" };
  const fact = (changes: Partial<TeachingExperienceHistory> = {}): TeachingExperienceHistory & { courseLabel: string; preferenceSatisfied: null } => ({
    id: "verified-history", instructorId: "teacher", term: "2026SP", classNumber: "00111", courseCode: "COMP211", courseTopic: "Systems fundamentals",
    courseLabel: "Earlier systems course", roomId: "prior-room", preferenceSatisfied: null,
    recordedAt: "2026-05-15T12:00:00Z", verified: true, evidenceSource: "Approved department roster", verifiedBy: "scheduler@invalid.edu", verifiedAt: "2026-05-16T12:00:00Z", ...changes,
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-26T15:00:00Z"));
    deps.rooms.mockResolvedValue([
      { id: "room-1", name: "FB009", capacity: 50, category: "Classroom" },
      { id: "prior-room", name: "SN014", capacity: 80, category: "Classroom" },
    ]);
    deps.courses.mockResolvedValue([storedCourse]);
    deps.profiles.mockResolvedValue([{
      id: "teacher", name: "Linked instructor", preferredRoomIds: ["room-1"], requiredFeatures: [],
      uncStartDate: new Date("2020-07-01T00:00:00Z"), affiliationSource: "Department appointment record",
      affiliationConfirmedBy: "scheduler@invalid.edu", affiliationConfirmedAt: new Date("2026-06-01T12:00:00Z"),
    }]);
    deps.history.mockResolvedValue([fact()]);
  });
  afterEach(() => { vi.useRealTimers(); });

  it("derives prior rooms from the stored linked course and verified history, ignoring client evidence", async () => {
    deps.history.mockResolvedValue([
      fact(), fact({ id: "unrelated", classNumber: "01234", courseCode: "COMP 301", roomId: "room-1" }),
    ]);
    const spoofed = { ...identifiedRequest, title: "COMP 301", courseCode: "COMP301", verifiedTeachingRooms: { "new-1": ["room-1"] }, verified: true, firstSignedInAt: "1990-01-01" };
    const result = await previewSemesterPlan([spoofed], "teaching-continuity");
    expect(result.plan.assignments[0].room.id).toBe("prior-room");
    expect(result.plan.assignments[0].request).not.toHaveProperty("verifiedTeachingRooms");
    expect(result.plan.assignments[0].request).not.toHaveProperty("verified");
    expect(result.teachingEvidence).toEqual([expect.objectContaining({
      requestId: "new-1", instructorId: "teacher", courseCode: "COMP 211", courseTopic: "Systems fundamentals", priorRoomNames: ["SN014"],
      experience: expect.objectContaining({
        asOf: "2026-11-26", affiliation: { status: "recorded", startedOn: "2020-07-01", source: "Department appointment record" },
        courseExperience: expect.objectContaining({ status: "returning", priorTerms: ["2026SP"], priorRoomIds: ["prior-room"], evidenceCount: 1 }),
      }),
    })]);
    expect(deps.courses.mock.calls[0][0].select).toMatchObject({ code: true, title: true, instructorId: true });
    expect(deps.history).toHaveBeenCalledWith({ where: { instructorId: { in: ["teacher"] } }, orderBy: { recordedAt: "desc" } });
  });

  it("does not infer a verified target course from free-form CSV titles", async () => {
    const result = await previewSemesterPlan([{ ...course, title: "COMP 211 Systems fundamentals", term: "2027SP", instructorId: "teacher" }], "teaching-continuity");
    expect(deps.courses).not.toHaveBeenCalled();
    expect(result.teachingEvidence).toBeUndefined();
    expect(result.plan.assignments[0].room.id).toBe("room-1");
    expect(result.plan.warnings.join(" ")).toContain("criterion has no effect");
  });

  it.each([
    { verified: false }, { evidenceSource: null }, { verifiedBy: null }, { verifiedAt: "2026-11-27T12:00:00Z" },
  ])("excludes incomplete or not-yet-confirmed historical provenance: %j", async (change) => {
    deps.history.mockResolvedValue([fact(change)]);
    const result = await previewSemesterPlan([identifiedRequest], "teaching-continuity");
    expect(result.plan.assignments[0].room.id).toBe("room-1");
    expect(result.teachingEvidence?.[0].experience.courseExperience).toMatchObject({ status: "unknown", priorRoomIds: [], evidenceCount: 0 });
  });

  it("matches a special-topic course by its stored topic across terms, not reused Class Numbers", async () => {
    deps.courses.mockResolvedValue([{ ...storedCourse, code: "COMP 79", title: "Natural Language Processing" }]);
    deps.history.mockResolvedValue([
      fact({ courseCode: "COMP79", courseTopic: " natural  language processing " }),
      fact({ id: "vision-history", classNumber: "01234", courseCode: "COMP 79", courseTopic: "Computer Vision", roomId: "room-1" }),
    ]);
    const result = await previewSemesterPlan([{ ...identifiedRequest, title: "Computer Vision" }], "teaching-continuity");
    expect(result.plan.assignments[0].room.id).toBe("prior-room");
    expect(result.teachingEvidence?.[0]).toMatchObject({ courseTopic: "Natural Language Processing", priorRoomNames: ["SN014"], experience: { courseExperience: { evidenceCount: 1 } } });
  });

  it("keeps incomplete special-topic history unknown instead of merging the shared number", async () => {
    deps.courses.mockResolvedValue([{ ...storedCourse, code: "COMP 790", title: "Natural Language Processing" }]);
    deps.history.mockResolvedValue([fact({ courseCode: "COMP 790", courseTopic: null })]);
    const result = await previewSemesterPlan([identifiedRequest], "teaching-continuity");
    expect(result.plan.assignments[0].room.id).toBe("room-1");
    expect(result.teachingEvidence?.[0].experience.courseExperience).toMatchObject({ status: "unknown", priorRoomIds: [], evidenceCount: 0 });
  });

  it("does not resurrect an earlier verified room after an unconfirmed historical correction", async () => {
    deps.history.mockResolvedValue([
      fact(), fact({ id: "correction", roomId: "room-1", verified: false, recordedAt: "2026-05-20T12:00:00Z" }),
    ]);
    const result = await previewSemesterPlan([identifiedRequest], "teaching-continuity");
    expect(result.plan.assignments[0].room.id).toBe("room-1");
    expect(result.teachingEvidence?.[0].experience.courseExperience).toMatchObject({ status: "unknown", priorRoomIds: [], evidenceCount: 0 });
  });
});
