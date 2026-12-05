import { describe, expect, it } from "vitest";
import { isPlanningAssistantResult, isSemesterPreview } from "./planning-response";

function preview() {
  const request = {
    id: "COMP-101", title: "Fictional course", enrollment: 24, days: ["MON", "WED"],
    startMinute: 540, endMinute: 590, startDate: "2027-01-11", endDate: "2027-04-30",
  };
  return {
    generatedAt: "2026-11-09T18:00:00.000Z",
    sources: { googleCalendarMode: "mock", twentyFiveLiveMode: "file", lastGoogleSync: null, lastTwentyFiveLiveSync: "2026-11-08T12:00:00Z" },
    plan: {
      status: "DRAFT", checkedAgainst: "loaded-schedule", requiresLiveRecheck: true,
      assignments: [{ request, room: { id: "fb007", name: "FB007", capacity: 30, category: null }, datesChecked: 32, reasons: ["Fits the loaded schedule."], alternativeRoomIds: [] }],
      unassigned: [], warnings: ["Coverage is unknown."], summary: { requested: 1, proposed: 1, unassigned: 0 },
    },
    coverage: [{ requestId: "COMP-101", roomId: "fb007", roomName: "FB007", from: "2027-01-11", to: "2027-04-30", status: "unknown", reason: "No trustworthy coverage record." }],
  };
}

function result() {
  return { status: "DRAFT", mode: "tools", explanation: "Review the room proposal.", warnings: [], preview: preview(), activity: [{ tool: "preview_semester_plan", status: "complete" }] };
}

describe("isSemesterPreview", () => {
  it("accepts a separate department upload timestamp and rejects a malformed one", () => {
    const value = preview();
    expect(isSemesterPreview({ ...value, sources: { ...value.sources, lastDepartmentTableImport: "2026-12-02T18:00:00.000Z" } })).toBe(true);
    expect(isSemesterPreview({ ...value, sources: { ...value.sources, lastDepartmentTableImport: "not-a-date" } })).toBe(false);
  });
  it("accepts an ITS file snapshot without treating it as a Google mode", () => {
    expect(isSemesterPreview(preview())).toBe(true);
    const invalid = preview();
    invalid.sources.googleCalendarMode = "file";
    expect(isSemesterPreview(invalid)).toBe(false);
  });

  it("accepts an empty draft and an explained unassigned request", () => {
    const empty = preview();
    empty.plan.assignments = [];
    empty.plan.summary = { requested: 0, proposed: 0, unassigned: 0 };
    empty.coverage = [];
    expect(isSemesterPreview(empty)).toBe(true);
    const unassigned = { ...empty, plan: { ...empty.plan, unassigned: [{ request: preview().plan.assignments[0].request, reasons: ["No room fits."] }], summary: { requested: 1, proposed: 0, unassigned: 1 } } };
    expect(isSemesterPreview(unassigned)).toBe(true);
    expect(isSemesterPreview({ ...unassigned, plan: { ...unassigned.plan, unassigned: [{ request: null, reasons: [] }] } })).toBe(false);
  });

  it.each([
    ["missing coverage", (p: ReturnType<typeof preview>) => ({ ...p, coverage: undefined })],
    ["non-draft plan", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, status: "BOOKED" } })],
    ["missing recheck requirement", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, requiresLiveRecheck: false } })],
    ["missing loaded schedule provenance", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, checkedAgainst: "live" } })],
    ["malformed assignment", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, assignments: [null] } })],
    ["malformed room", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, assignments: [{ ...p.plan.assignments[0], room: { name: "FB007" } }] } })],
    ["malformed request days", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, assignments: [{ ...p.plan.assignments[0], request: { ...p.plan.assignments[0].request, days: ["XYZ"] } }] } })],
    ["invalid calendar date", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, assignments: [{ ...p.plan.assignments[0], request: { ...p.plan.assignments[0].request, startDate: "2027-02-30" } }] } })],
    ["reversed meeting time", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, assignments: [{ ...p.plan.assignments[0], request: { ...p.plan.assignments[0].request, endMinute: 500 } }] } })],
    ["non-string reason", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, assignments: [{ ...p.plan.assignments[0], reasons: [null] }] } })],
    ["non-string alternative", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, assignments: [{ ...p.plan.assignments[0], alternativeRoomIds: [42] }] } })],
    ["non-string warning", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, warnings: [{}] } })],
    ["inconsistent counts", (p: ReturnType<typeof preview>) => ({ ...p, plan: { ...p.plan, summary: { requested: 1, proposed: 2, unassigned: 0 } } })],
    ["unverified coverage marked free", (p: ReturnType<typeof preview>) => ({ ...p, coverage: [{ ...p.coverage[0], status: "free" }] })],
    ["coverage missing reason", (p: ReturnType<typeof preview>) => ({ ...p, coverage: [{ ...p.coverage[0], reason: null }] })],
    ["reversed coverage dates", (p: ReturnType<typeof preview>) => ({ ...p, coverage: [{ ...p.coverage[0], to: "2027-01-01" }] })],
    ["bad generation time", (p: ReturnType<typeof preview>) => ({ ...p, generatedAt: "yesterday" })],
    ["bad source timestamp", (p: ReturnType<typeof preview>) => ({ ...p, sources: { ...p.sources, lastGoogleSync: 123 } })],
  ])("rejects %s without throwing", (_name, mutate) => {
    expect(isSemesterPreview(mutate(preview()))).toBe(false);
  });

  it.each([null, undefined, [], 4, "draft", { plan: null }])("rejects a non-preview boundary value %j", (value) => {
    expect(isSemesterPreview(value)).toBe(false);
  });
});

describe("isPlanningAssistantResult", () => {
  it("validates teaching-history evidence before rendering dates, status and room records", () => {
    const instructor = { id: "teacher-a", name: "Recorded Teacher", email: null, priorRoomNames: ["FB009"], experience: {
      affiliation: { status: "recorded", startedOn: "2022-08-01", source: "Approved roster" },
      courseExperience: { status: "returning", priorTerms: ["2026SP"], priorRoomIds: ["room-a"], evidenceCount: 1, notes: [] },
      method: "verified_prior_course_history", asOf: "2026-11-26", notes: [],
    } };
    const teachingHistory = { courseCode: "COMP 79", term: "2027SP", topic: "Robotics", asOf: "2026-11-26", truncated: false, instructors: [instructor], note: "Only verified earlier terms count." };
    const answer = { ...result(), preview: null, teachingHistory };
    expect(isPlanningAssistantResult(answer)).toBe(true);
    expect(isPlanningAssistantResult({ ...answer, teachingHistory: null })).toBe(false);
    expect(isPlanningAssistantResult({ ...answer, teachingHistory: { ...teachingHistory, truncated: "false" } })).toBe(false);
    expect(isPlanningAssistantResult({ ...answer, teachingHistory: { ...teachingHistory, asOf: "2026-02-30" } })).toBe(false);
    expect(isPlanningAssistantResult({ ...answer, teachingHistory: { ...teachingHistory, instructors: [{ ...instructor, priorRoomNames: [null] }] } })).toBe(false);
    expect(isPlanningAssistantResult({ ...answer, teachingHistory: { ...teachingHistory, instructors: [{ ...instructor, experience: { ...instructor.experience, courseExperience: { ...instructor.experience.courseExperience, status: "new" } } }] } })).toBe(false);
    expect(isPlanningAssistantResult({ ...answer, teachingHistory: { ...teachingHistory, instructors: [{ ...instructor, experience: { ...instructor.experience, affiliation: { status: "recorded" } } }] } })).toBe(false);
    expect(isPlanningAssistantResult({ ...answer, teachingHistory: { ...teachingHistory, instructors: [{ ...instructor, experience: { ...instructor.experience, courseExperience: { ...instructor.experience.courseExperience, evidenceCount: -1 } } }] } })).toBe(false);
  });

  it("accepts structured tool and model results, including a no-preview response", () => {
    expect(isPlanningAssistantResult(result())).toBe(true);
    expect(isPlanningAssistantResult({ ...result(), mode: "model", preview: null, activity: [] })).toBe(true);
  });
  it("validates clarification choices and instructor evidence before chat rendering", () => {
    const chat = { ...result(), mode: "model", preview: null, clarification: { reason: "term", question: "请选择学期", choices: [{ label: "2027SP", value: "选择学期：2027SP" }] }, terms: { terms: [{ term: "2027SP", count: 2 }] }, instructors: { instructors: [{ id: "teacher", name: "Recorded instructor", preferredRoomIds: ["room"], preferredRoomNames: ["FB009"], preferredBuilding: null, requiredFeatures: [], historyMisses: 1 }] } };
    expect(isPlanningAssistantResult(chat)).toBe(true);
    expect(isPlanningAssistantResult({ ...chat, clarification: { ...chat.clarification, choices: [{ label: "2027SP", value: 42 }] } })).toBe(false);
    expect(isPlanningAssistantResult({ ...chat, terms: { terms: [{ term: "2027SP", count: -1 }] } })).toBe(false);
    expect(isPlanningAssistantResult({ ...chat, instructors: { instructors: [{ ...chat.instructors.instructors[0], preferredRoomNames: [null] }] } })).toBe(false);
  });

  it.each([
    { ...result(), status: "CONFIRMED" },
    { ...result(), mode: "unknown" },
    { ...result(), explanation: null },
    { ...result(), warnings: [1] },
    { ...result(), preview: {} },
    { ...result(), preview: undefined },
    { ...result(), activity: [null] },
    { ...result(), activity: [{ tool: 123, status: "complete" }] },
    { ...result(), activity: [{ tool: "preview_semester_plan", status: "booked" }] },
    null,
  ])("rejects a malformed assistant result %#", (value) => {
    expect(isPlanningAssistantResult(value)).toBe(false);
  });
});


describe("historical evidence response boundary", () => {
  const record = { id: "history-1", term: "2026SP", courseCode: "COMP 541", courseAliases: [], section: "001", classNumber: "123", title: "Digital Logic", instructorName: "Recorded Teacher", roomRaw: "SN 011", roomName: "SN011", scheduleRaw: "MWF 9:00", notes: null, evidenceKind: "published_course_schedule", reviewStatus: "PENDING", sourceName: "UNC CS schedule", sourceUrl: "https://cs.unc.edu/academics/courses/", sourceHash: "abc", sourceRow: 4, retrievedAt: "2026-11-26T00:00:00Z" };
  const evidence = { total: 336, matchedTotal: 1, counts: { pending: 330, confirmed: 0, rejected: 0, planningDrafts: 6 }, records: [record], offset: 0, limit: 25, hasMore: false, note: "Pending published evidence." };
  it("validates status, provenance and pagination before rendering", () => {
    const answer = { ...result(), historicalEvidence: evidence };
    expect(isPlanningAssistantResult(answer)).toBe(true);
    for (const malformed of [{ ...evidence, records: [{ ...record, reviewStatus: "VERIFIED" }] }, { ...evidence, records: [{ ...record, sourceUrl: "javascript:alert(1)" }] }, { ...evidence, records: [{ ...record, retrievedAt: "yesterday" }] }, { ...evidence, counts: { pending: -1 } }, { ...evidence, records: [null] }, { ...evidence, hasMore: "false" }]) expect(isPlanningAssistantResult({ ...answer, historicalEvidence: malformed })).toBe(false);
  });
  it("accepts historical-evidence policy and validates its new metric and preview evidence", () => {
    const plan = { ...preview().plan, policy: "historical-evidence", metrics: { assigned: 1, worstInstructorMisses: 0, totalPreferenceMisses: 0, continuityChanges: 0, wastedSeats: 6, publishedTeachingRoomMisses: 0 } };
    const historicalEvidence = [{ requestId: "COMP-101", records: [record], confirmedRoomNames: [], pendingRoomNames: ["SN011"] }];
    expect(isSemesterPreview({ ...preview(), plan, historicalEvidence })).toBe(true);
    expect(isSemesterPreview({ ...preview(), plan: { ...plan, metrics: { ...plan.metrics, publishedTeachingRoomMisses: -1 } }, historicalEvidence })).toBe(false);
    expect(isSemesterPreview({ ...preview(), plan, historicalEvidence: [{ ...historicalEvidence[0], records: [null] }] })).toBe(false);
  });
});

describe("room availability response boundary", () => {
  const availability = {
    query: { room: "SN011", date: "2028-04-20", startMinute: 780, endMinute: 840, requireLive: false },
    generatedAt: "2028-04-18T19:00:00Z", status: "no_conflict_in_snapshot", requiresLiveRecheck: true,
    source: { kind: "snapshot", name: "Fictional 25Live fixture", method: "browser_observation", capturedAt: "2028-04-18T18:00:00Z", sha256: "a".repeat(64), url: null },
    room: { name: "SN011", sourceName: "Fixture room SN011", sourceSpaceId: "fixture-space-19", sourceCapacity: 72, configuredCapacity: 60 },
    coverage: { status: "unknown", from: "2028-04-20", to: "2028-04-20", startMinute: 0, endMinute: 1440, requestedIncluded: true, reason: "partial_snapshot" },
    conflicts: [], omittedConflicts: 0, reason: "no_recorded_conflict", warnings: [],
  };
  const answer = { ...result(), preview: null, explanation: "No recorded conflict in the snapshot." };

  it("accepts qualified room availability evidence", () => {
    expect(isPlanningAssistantResult({ ...answer, availability })).toBe(true);
  });

  it.each([
    { ...availability, status: "free" },
    { ...availability, requiresLiveRecheck: false },
    { ...availability, coverage: { ...availability.coverage, status: "complete" } },
    { ...availability, query: { ...availability.query, date: "2026-02-30" } },
  ])("rejects malformed or unqualified availability evidence (%#)", (invalid) => {
    expect(isPlanningAssistantResult({ ...answer, availability: invalid })).toBe(false);
  });

  it("accepts a room schedule clarification without a term", () => {
    expect(isPlanningAssistantResult({ ...answer, clarification: { reason: "room_schedule", question: "Which room, date and time?", choices: [] } })).toBe(true);
  });
});
