import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({ rooms: vi.fn(), meetings: vi.fn(), reservations: vi.fn(), syncs: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  room: { findMany: deps.rooms }, meeting: { findMany: deps.meetings },
  roomReservation: { findMany: deps.reservations }, syncRun: { findMany: deps.syncs },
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
});
