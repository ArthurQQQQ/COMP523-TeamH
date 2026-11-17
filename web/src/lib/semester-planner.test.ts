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
