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
