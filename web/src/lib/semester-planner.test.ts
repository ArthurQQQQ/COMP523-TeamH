import { describe, expect, it } from "vitest";
import { planSemester, type PlannerBusySlot, type PlannerRoom, type SemesterPlanInput, type SemesterRequest } from "./semester-planner";

function request(overrides: Partial<SemesterRequest> = {}): SemesterRequest {
  return { id: "COMP-1", title: "Example course", enrollment: 20, days: ["MON"], startMinute: 600, endMinute: 660, startDate: "2026-10-05", endDate: "2026-10-19", ...overrides };
}
const small: PlannerRoom = { id: "small", name: "FB007", capacity: 30, category: "Classroom" };
const large: PlannerRoom = { id: "large", name: "SN011", capacity: 60, category: "Classroom" };

function input(requests: SemesterRequest[], rooms: PlannerRoom[] = [small, large]): SemesterPlanInput {
  return { requests, rooms, busyByRoom: Object.fromEntries(rooms.map((room) => [room.id, []])) };
}

describe("planSemester", () => {
  it("checks the whole term, including a one-off occupancy on the last matching date", () => {
    const data = input([request()]);
    const later: PlannerBusySlot = { label: "Department meeting", days: ["MON"], startMinute: 600, endMinute: 660, startDate: "2026-10-19", endDate: "2026-10-19" };
    data.busyByRoom.small = [later];
    const plan = planSemester(data);
    expect(plan.assignments[0]).toMatchObject({ room: { id: "large" }, datesChecked: 3 });
    expect(plan.assignments[0].alternativeRoomIds).not.toContain("small");
    expect(plan).toMatchObject({ status: "DRAFT", checkedAgainst: "loaded-schedule", requiresLiveRecheck: true });
  });

  it("uses a capacity-fitting room and explains a request that is too large", () => {
    const plan = planSemester(input([request({ id: "A", enrollment: 40 }), request({ id: "B", enrollment: 80 })]));
    expect(plan.assignments[0].room.id).toBe("large");
    expect(plan.unassigned[0]).toMatchObject({ request: { id: "B" } });
    expect(plan.unassigned[0].reasons.join(" ")).toContain("capacity for 80");
    expect(plan.summary).toEqual({ requested: 2, proposed: 1, unassigned: 1 });
  });

  it("checks only meeting dates retained after explicit exclusions", () => {
    const data = input([request({ excludedDates: ["2026-10-19"] })]);
    data.busyByRoom.small = [{
      label: "Department meeting", days: ["MON"], startMinute: 600, endMinute: 660,
      startDate: "2026-10-19", endDate: "2026-10-19",
    }];
    expect(planSemester(data).assignments[0]).toMatchObject({ room: { id: "small" }, datesChecked: 2 });
  });

  it("leaves an excluded date open for another request in the same room", () => {
    const plan = planSemester(input([
      request({ id: "A", excludedDates: ["2026-10-19"] }),
      request({ id: "B", startDate: "2026-10-19" }),
    ], [small]));
    expect(plan.assignments.map((assignment) => [assignment.request.id, assignment.room.id]))
      .toEqual([["A", "small"], ["B", "small"]]);
  });

  it("offers an alternative when the only other draft skips the requested date", () => {
    const plan = planSemester(input([
      request({ id: "A", excludedDates: ["2026-10-19"] }),
      request({ id: "B", startDate: "2026-10-19", preferredBuilding: "SN" }),
    ]));
    expect(plan.assignments[1]).toMatchObject({ room: { id: "large" }, alternativeRoomIds: ["small"] });
  });

  it("places the most constrained request first instead of consuming its only room", () => {
    const plan = planSemester(input([request({ id: "A-flexible" }), request({ id: "B-large", enrollment: 50 })]));
    expect(plan.assignments.map((a) => [a.request.id, a.room.id])).toEqual([["A-flexible", "small"], ["B-large", "large"]]);
  });

  it("reserves proposals in memory so two imported courses cannot double-book one room", () => {
    const plan = planSemester(input([request({ id: "A" }), request({ id: "B" })], [small]));
    expect(plan.summary).toEqual({ requested: 2, proposed: 1, unassigned: 1 });
    expect(plan.unassigned[0].reasons.join(" ")).toContain("Draft A");
  });

  it("allows back-to-back courses and does not invent time overlap", () => {
    const plan = planSemester(input([request({ id: "A" }), request({ id: "B", startMinute: 660, endMinute: 720 })], [small]));
    expect(plan.summary.proposed).toBe(2);
  });

  it("ranks building preference before room size and remains deterministic when inventory order changes", () => {
    const rooms: PlannerRoom[] = [{ id: "fb", name: "FB009", capacity: 80 }, { id: "sn2", name: "SN014", capacity: 60 }, { id: "sn1", name: "SN011", capacity: 60 }];
    const preferred = request({ preferredBuilding: "Brooks Building" });
    expect(planSemester(input([preferred], rooms)).assignments[0].room.id).toBe("fb");
    expect(planSemester(input([request()], rooms)).assignments[0].room.id).toBe("sn1");
    expect(planSemester(input([preferred], [...rooms].reverse()))).toEqual(planSemester(input([preferred], rooms)));
  });

  it("does not offer an alternative occupied by another course in the completed draft", () => {
    const rooms = [1, 2, 3].map((n) => ({ id: `r${n}`, name: `Room ${n}`, capacity: 30 }));
    const plan = planSemester(input([request({ id: "A" }), request({ id: "B" })], rooms));
    expect(plan.assignments.map((a) => a.alternativeRoomIds)).toEqual([["r3"], ["r3"]]);
  });

  it("supports the full day and a one-day inclusive range", () => {
    const plan = planSemester(input([request({ startDate: "2026-10-05", endDate: "2026-10-05", startMinute: 1380, endMinute: 1440 })]));
    expect(plan.assignments[0].datesChecked).toBe(1);
  });

  const invalidRequests: { changes: Partial<SemesterRequest>; message: RegExp }[] = [
    { changes: { startDate: "2026-02-30" }, message: /valid calendar date/ },
    { changes: { endDate: "2026-10-04" }, message: /precede/ },
    { changes: { startDate: "2026-10-06", endDate: "2026-10-06" }, message: /no matching meeting dates/ },
    { changes: { enrollment: 0 }, message: /positive integer/ },
    { changes: { days: ["XYZ"] as unknown as SemesterRequest["days"] }, message: /valid weekday/ },
    { changes: { startMinute: 600.5 }, message: /integer minutes/ },
    { changes: { endMinute: 1441 }, message: /integer minutes/ },
  ];
  it.each(invalidRequests)("rejects invalid requests: $changes", ({ changes, message }) => {
    expect(() => planSemester(input([request(changes)]))).toThrow(message);
  });

  it("accepts a leap-year 366-day range but rejects 367 days", () => {
    expect(planSemester(input([request({ startDate: "2024-01-01", endDate: "2024-12-31" })])).assignments[0].datesChecked).toBe(53);
    expect(() => planSemester(input([request({ startDate: "2024-01-01", endDate: "2025-01-01" })]))).toThrow(/at most 366/);
  });

  it("rejects duplicate request IDs and batches larger than 100", () => {
    expect(() => planSemester(input([request(), request()]))).toThrow(/Duplicate request id/);
    expect(() => planSemester(input(Array.from({ length: 101 }, (_, i) => request({ id: String(i) }))))).toThrow(/at most 100/);
  });

  it("rejects malformed loaded occupancies rather than calling that room free", () => {
    const data = input([request()]);
    data.busyByRoom.small = [{ label: "Bad data", days: ["MON"], startMinute: 660, endMinute: 600, startDate: "2026-10-05", endDate: "2026-10-19" }];
    expect(() => planSemester(data)).toThrow(/Loaded occupancy/);
  });

  it("does not mutate requests, rooms or loaded occupancies", () => {
    const data = input([request()]);
    const before = JSON.stringify(data);
    Object.freeze(data.requests[0].days);
    Object.freeze(data.requests[0]);
    Object.freeze(data.requests);
    data.rooms.forEach(Object.freeze);
    Object.freeze(data.rooms);
    Object.values(data.busyByRoom).forEach(Object.freeze);
    Object.freeze(data.busyByRoom);
    planSemester(data);
    expect(JSON.stringify(data)).toBe(before);
  });
});

describe("policy allocation", () => {
  it("keeps distinct explicit special topics separate under the same generic history label", () => {
    const data = input([request({ instructorId: "teacher", term: "2027SP" })]);
    data.history = [
      { instructorId: "teacher", term: "2026FA", courseCode: "COMP 79", courseTopic: "Natural Language Processing", identityKey: "course:nlp", courseLabel: "COMP 79", roomId: "large", preferenceSatisfied: false, recordedAt: "2026-11-01T12:00:00Z" },
      { instructorId: "teacher", term: "2026FA", courseCode: "COMP79", courseTopic: "Computer Vision", identityKey: "course:vision", courseLabel: "COMP 79", roomId: "small", preferenceSatisfied: false, recordedAt: "2026-11-02T12:00:00Z" },
    ];
    const plan = planSemester(data);
    expect(plan.instructorOutcomes?.[0].historyMisses).toBe(2);
    expect(plan.warnings.join(" ")).not.toContain("Duplicate assignment-history facts");
    data.history[0].recordedAt = data.history[1].recordedAt;
    expect(planSemester(data).instructorOutcomes?.[0].historyMisses).toBe(2);
  });

  it("uses pending published rooms only in the explicit historical-evidence policy without preference debt", () => {
    const data = { ...input([request({ instructorId: "teacher" })]), publishedTeachingRooms: { "COMP-1": ["large"] } };
    expect(planSemester(data).assignments[0].room.id).toBe("small");
    expect(planSemester({ ...data, policy: "teaching-continuity" }).assignments[0].room.id).toBe("small");
    const plan = planSemester({ ...data, policy: "historical-evidence" });
    expect(plan.assignments[0].room.id).toBe("large");
    expect(plan.metrics).toMatchObject({ publishedTeachingRoomMisses: 0, verifiedTeachingRoomMisses: 0, totalPreferenceMisses: 0 });
    expect(plan.instructorOutcomes?.[0]).toMatchObject({ historyMisses: 0, hasPreferences: false, preferenceMisses: 0 });
    expect(plan.assignments[0].reasons.join(" ")).toContain("PENDING published schedule");
  });

  it("ranks confirmed rooms, current preferences and feasible assignment count before pending rooms", () => {
    const base = input([request({ instructorId: "teacher", preferredRoomIds: ["small"] })]);
    const pending = { "COMP-1": ["large"] };
    expect(planSemester({ ...base, policy: "historical-evidence", publishedTeachingRooms: pending }).assignments[0].room.id).toBe("small");
    expect(planSemester({ ...base, policy: "historical-evidence", publishedTeachingRooms: pending, verifiedTeachingRooms: { "COMP-1": ["large"] } }).assignments[0].room.id).toBe("large");
    const constrained = input([request({ id: "flexible" }), request({ id: "large-class", enrollment: 50 })]);
    const plan = planSemester({ ...constrained, policy: "historical-evidence", publishedTeachingRooms: { flexible: ["large"] } });
    expect(plan.summary.proposed).toBe(2);
    expect(plan.assignments.find((item) => item.request.id === "flexible")?.room.id).toBe("small");
    expect(plan.metrics?.publishedTeachingRoomMisses).toBe(1);
  });

  it("assigns more courses before preserving a verified prior teaching room", () => {
    const data = input([request({ id: "flexible" }), request({ id: "large-class", enrollment: 50 })]);
    const plan = planSemester({ ...data, policy: "teaching-continuity", verifiedTeachingRooms: { flexible: ["large"] } });
    expect(plan.summary).toEqual({ requested: 2, proposed: 2, unassigned: 0 });
    expect(plan.assignments.map((item) => [item.request.id, item.room.id])).toEqual([["flexible", "small"], ["large-class", "large"]]);
    expect(plan.metrics?.verifiedTeachingRoomMisses).toBe(1);
    expect(plan.assignments[0].reasons.join(" ")).toContain("verified teaching-continuity request could not be retained");
  });

  it("puts verified same-course continuity before preferences only for the selected policy", () => {
    const data = input([request({ instructorId: "teacher", preferredRoomIds: ["small"] })]);
    data.verifiedTeachingRooms = { "COMP-1": ["large"] };
    const before = JSON.stringify(data);
    const balanced = planSemester(data);
    expect(balanced).toEqual(planSemester({ ...data, policy: "balanced" }));
    expect(balanced.assignments[0].room.id).toBe("small");
    const continuity = planSemester({ ...data, policy: "teaching-continuity" });
    expect(continuity.assignments[0].room.id).toBe("large");
    expect(continuity.metrics).toMatchObject({ assigned: 1, verifiedTeachingRoomMisses: 0, totalPreferenceMisses: 1 });
    expect(continuity.assignments[0].reasons.join(" ")).toContain("Preserves a verified prior room");
    expect(JSON.stringify(data)).toBe(before);
  });

  it("keeps equipment requirements hard when a verified prior room no longer qualifies", () => {
    const data = input([request({ requiredFeatures: ["projector"] })], [
      { ...small, features: ["projector"] }, { ...large, features: [] },
    ]);
    const plan = planSemester({ ...data, policy: "teaching-continuity", verifiedTeachingRooms: { "COMP-1": ["large"] } });
    expect(plan.assignments[0]).toMatchObject({ room: { id: "small" }, alternativeRoomIds: [] });
    expect(plan.metrics?.verifiedTeachingRoomMisses).toBe(1);
  });

  it("retains balanced outcomes when no verified prior room is known", () => {
    const data = input([request({ id: "A", preferredRoomIds: ["large"] }), request({ id: "B" })]);
    const balanced = planSemester(data);
    const continuity = planSemester({ ...data, policy: "teaching-continuity" });
    const allocations = (plan: ReturnType<typeof planSemester>) => plan.assignments.map(({ request, room, alternativeRoomIds, datesChecked }) => ({ request, room, alternativeRoomIds, datesChecked }));
    expect(allocations(continuity)).toEqual(allocations(balanced));
    expect(continuity.unassigned).toEqual(balanced.unassigned);
    expect(continuity.instructorOutcomes).toEqual(balanced.instructorOutcomes);
    expect(continuity.metrics).toEqual({ ...balanced.metrics, verifiedTeachingRoomMisses: 0 });
    expect(continuity.warnings.join(" ")).toContain("criterion has no effect");
    expect(continuity.warnings.join(" ")).toContain("Missing history is unknown");
  });

  it("recovers a complete solution that a first-choice greedy assignment would miss", () => {
    // C has only the large room, so greedy places C first. It then puts A in the
    // small room, leaving B blocked by A and C. The complete plan puts A and C
    // back-to-back in the large room and B in the small room.
    const data = input([
      request({ id: "A", startMinute: 600, endMinute: 660 }),
      request({ id: "B", startMinute: 630, endMinute: 690 }),
      request({ id: "C", enrollment: 50, startMinute: 660, endMinute: 720 }),
    ]);
    const plan = planSemester(data);
    expect(plan.summary.proposed).toBe(3);
    expect(plan.assignments.map((item) => [item.request.id, item.room.id])).toEqual([["A", "large"], ["B", "small"], ["C", "large"]]);
    expect(plan.search?.optimal).toBe(true);
  });

  it("rejects conference rooms and unknown equipment for teaching requests", () => {
    const plan = planSemester(input([request({ requiredFeatures: ["projector"] })], [
      { ...small, features: [], category: "Classroom" },
      { ...large, features: ["projector"], category: "Conference Room" },
    ]));
    expect(plan.summary.proposed).toBe(0);
    expect(plan.unassigned[0].reasons.join(" ")).toContain("required features");
  });

  it("matches room equipment after trimming and case folding without relaxing missing requirements", () => {
    const data = input([request({ instructorId: "teacher", requiredFeatures: [" projector "] })], [
      { ...small, features: ["PROJECTOR", " WhiteBoard "] },
      { ...large, features: ["projector"] },
    ]);
    data.instructors = [{ id: "teacher", name: "Teacher", preferredRoomIds: [], requiredFeatures: [" whiteboard "] }];
    const before = JSON.stringify(data);
    const plan = planSemester(data);
    expect(plan.assignments[0].room.id).toBe("small");
    expect(plan.assignments[0].alternativeRoomIds).not.toContain("large");
    expect(JSON.stringify(data)).toBe(before);
  });

  it("prevents a teacher from teaching simultaneous courses in different rooms", () => {
    const plan = planSemester(input([request({ id: "A", instructorId: "teacher" }), request({ id: "B", instructorId: "teacher" })]));
    expect(plan.summary.proposed).toBe(1);
    expect(plan.unassigned[0].reasons.join(" ")).toContain("Draft A");
  });

  it("prevents clashes with the teacher's existing course even if its room differs", () => {
    const data = input([request({ instructorId: "teacher" })]);
    data.instructorBusy = [{ ...request(), label: "Existing teaching", instructorId: "teacher" }];
    expect(planSemester(data).summary.proposed).toBe(0);
  });

  it("blocks exact full-name teacher clashes without requiring a fabricated profile", () => {
    const data = input([request({ instructorName: "Jan Prins" })]);
    data.instructorBusy = [{ ...request(), label: "Named current teaching", instructorName: "Prins, Jan" }];
    expect(planSemester(data).summary.proposed).toBe(0);
    data.instructorBusy[0].instructorName = "J. Prins";
    expect(planSemester(data).summary.proposed).toBe(1);
    data.instructorBusy = [];
    data.requests.push(request({ id: "another", instructorName: "Prins, Jan" }));
    expect(planSemester(data).summary.proposed).toBe(1);
  });

  it("respects exact source meeting dates rather than inventing weekly occurrences", () => {
    const data = input([request({ startDate: "2026-10-12", endDate: "2026-10-12" })], [small]);
    data.busyByRoom.small = [{ ...request(), label: "Exported", meetingDates: ["2026-10-05", "2026-10-19"] }];
    expect(planSemester(data).summary.proposed).toBe(1);
  });

  it("uses explicit historical unmet preferences to balance one contested room", () => {
    const data = input([request({ id: "A", instructorId: "new", term: "2027SP" }), request({ id: "B", instructorId: "prior", term: "2027SP" })]);
    data.instructors = [
      { id: "new", name: "New", preferredRoomIds: ["small"], requiredFeatures: [] },
      { id: "prior", name: "Prior", preferredRoomIds: ["small"], requiredFeatures: [] },
    ];
    data.history = [{ instructorId: "prior", term: "2026FA", courseLabel: "Prior course", roomId: "large", preferenceSatisfied: false }];
    const balanced = planSemester(data);
    expect(balanced.assignments.find((item) => item.request.id === "B")?.room.id).toBe("small");
    const continuity = planSemester({ ...data, policy: "continuity" });
    expect(continuity.assignments.find((item) => item.request.id === "B")?.room.id).toBe("large");
    expect(continuity.metrics?.continuityChanges).toBe(0);
  });

  it("does not infer a new teacher's preferences and does not use future history", () => {
    const data = input([request({ instructorId: "new", term: "2027SP" })]);
    data.instructors = [{ id: "new", name: "New", preferredRoomIds: [], requiredFeatures: [] }];
    data.history = [{ instructorId: "new", term: "2028FA", courseLabel: "Future", roomId: "large", preferenceSatisfied: false }];
    const plan = planSemester(data);
    expect(plan.assignments[0].room.id).toBe("small");
    expect(plan.instructorOutcomes?.[0]).toMatchObject({ hasPreferences: false, preferenceMisses: 0, historyMisses: 0 });
  });

  it("counts an unassigned course once even when it has an unmet room preference", () => {
    const data = input([
      request({ id: "A", enrollment: 10, instructorId: "preferences", preferredRoomIds: ["unavailable"] }),
      request({ id: "B", instructorId: "neutral" }),
    ], [small]);
    const plan = planSemester(data);
    // Either allocation leaves one instructor dissatisfied. A's unavailable
    // preference stays unmet in both, so capacity fit can select B fairly.
    expect(plan.assignments.map((item) => item.request.id)).toEqual(["B"]);
    expect(plan.metrics).toMatchObject({ assigned: 1, worstInstructorMisses: 1, totalPreferenceMisses: 1, wastedSeats: 10 });
    expect(plan.instructorOutcomes?.find((item) => item.instructorId === "preferences")).toMatchObject({ assigned: 0, preferenceMisses: 1 });
  });

  it("uses only explicitly missed preferences in verifiably earlier academic terms", () => {
    const data = input([request({ instructorId: "teacher", term: "2027FA" })]);
    data.history = [
      { instructorId: "teacher", term: "2026FA", courseLabel: "Earlier year", roomId: "small", preferenceSatisfied: false },
      { instructorId: "teacher", term: "2027SP", courseLabel: "Spring", roomId: "small", preferenceSatisfied: false },
      { instructorId: "teacher", term: "2027SU", courseLabel: "Summer", roomId: "small", preferenceSatisfied: false },
      { instructorId: "teacher", term: "2027SP", courseLabel: "Satisfied", roomId: "small", preferenceSatisfied: true },
      { instructorId: "teacher", term: "2027SP", courseLabel: "Unknown", roomId: "small", preferenceSatisfied: null },
      { instructorId: "teacher", term: "2027FA", courseLabel: "Current", roomId: "large", preferenceSatisfied: false },
      { instructorId: "teacher", term: "2028SP", courseLabel: "Future", roomId: "large", preferenceSatisfied: false },
      { instructorId: "teacher", term: "Spring 2026", courseLabel: "Unordered", roomId: "large", preferenceSatisfied: false },
      { instructorId: "other", term: "2027SP", courseLabel: "Other instructor", roomId: "large", preferenceSatisfied: false },
    ];
    expect(planSemester(data).instructorOutcomes?.[0]).toMatchObject({ historyMisses: 3, preferenceMisses: 0, hasPreferences: false });
    data.requests[0] = request({ instructorId: "teacher", term: "unrecognized" });
    expect(planSemester(data).instructorOutcomes?.[0].historyMisses).toBe(0);
  });

  it("deduplicates historical course facts and uses their latest recorded correction", () => {
    const data = input([request({ instructorId: "teacher", term: "2027FA" })]);
    data.history = [
      { instructorId: "teacher", term: "2027SP", classNumber: "00079", courseLabel: "Old label", roomId: "large", preferenceSatisfied: false, recordedAt: "2027-05-01T12:00:00Z" },
      { instructorId: "teacher", term: "2027SP", classNumber: "00079", courseLabel: "Corrected label", roomId: "small", preferenceSatisfied: false, recordedAt: "2027-05-02T12:00:00Z" },
      { instructorId: "teacher", term: "2027SP", classNumber: "00080", courseLabel: "Another class", roomId: "large", preferenceSatisfied: false, recordedAt: "2027-05-01T12:00:00Z" },
      { instructorId: "teacher", term: "2027SP", classNumber: "00080", courseLabel: "Another class", roomId: "small", preferenceSatisfied: true, recordedAt: "2027-05-02T12:00:00Z" },
      { instructorId: "teacher", term: "2027SP", courseLabel: " comp 79  section 3 ", roomId: "small", preferenceSatisfied: false },
      { instructorId: "teacher", term: "2027SP", courseLabel: "COMP 79 SECTION 3", roomId: "small", preferenceSatisfied: false },
    ];
    const plan = planSemester(data);
    expect(plan.instructorOutcomes?.[0].historyMisses).toBe(2);
    expect(plan.assignments[0].room.id).toBe("small");
    expect(plan.warnings.join(" ")).toContain("only the latest verifiable record");
  });

  it("excludes contradictory historical facts whose latest correction cannot be established", () => {
    const data = input([request({ instructorId: "teacher", term: "2027FA" })]);
    data.history = [
      { instructorId: "teacher", term: "2027SP", classNumber: "00079", courseLabel: "No timestamp", roomId: "large", preferenceSatisfied: false },
      { instructorId: "teacher", term: "2027SP", classNumber: "00079", courseLabel: "No timestamp", roomId: "small", preferenceSatisfied: true, recordedAt: "2027-05-02T12:00:00Z" },
      { instructorId: "teacher", term: "2027SP", classNumber: "00080", courseLabel: "Tied timestamps", roomId: "large", preferenceSatisfied: false, recordedAt: "2027-05-02T12:00:00Z" },
      { instructorId: "teacher", term: "2027SP", classNumber: "00080", courseLabel: "Tied timestamps", roomId: "small", preferenceSatisfied: true, recordedAt: "2027-05-02T12:00:00Z" },
    ];
    const plan = planSemester(data);
    expect(plan.instructorOutcomes?.[0].historyMisses).toBe(0);
    expect(plan.metrics?.continuityChanges).toBe(0);
    expect(plan.warnings.join(" ")).toContain("excluded from preference and continuity scoring");
  });

  it("replans only a matching term and Class Number, never a matching request ID", () => {
    const data = input([request({ id: "same", term: "2026FA", classNumber: "00079" })], [small]);
    data.busyByRoom.small = [{ ...request(), id: "same", label: "Current class", term: "2026FA", classNumber: "00079" }];
    expect(planSemester(data).summary.proposed).toBe(1);
    data.requests[0] = request({ id: "same", term: "2027SP", classNumber: "00079" });
    expect(planSemester(data).summary.proposed).toBe(0);
  });

  it("discloses a bounded search without losing its valid incumbent", () => {
    const plan = planSemester({ ...input([request({ id: "A" }), request({ id: "B" })]), maxSearchNodes: 1 });
    expect(plan.summary.proposed).toBe(2);
    expect(plan.search).toEqual({ explored: 1, limitReached: true, optimal: false });
    expect(plan.warnings.join(" ")).toContain("optimality is unproven");
  });
});
