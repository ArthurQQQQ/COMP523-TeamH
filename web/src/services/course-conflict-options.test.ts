import { beforeEach, describe, expect, it, vi } from "vitest";
import { findConflictEvidence, type ConflictReview } from "@/lib/conflict-evidence";
import type { Weekday } from "@/lib/scheduling";
import type { Occupant } from "./occupancy";

const mocks = vi.hoisted(() => ({ course: vi.fn(), rooms: vi.fn(), occupants: vi.fn(), transaction: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("./occupancy", () => ({ loadOccupants: mocks.occupants }));
import { getCourseConflictOptions } from "./course-conflict-options";

const date = (value: string) => new Date(`${value}T00:00:00Z`);
const room = (id: string, name: string, capacity = 30, building: string | null = "SN", features = ["projector"], category: string | null = "Classroom") => ({ id, name, capacity, building, features, category });
function makeCourse() {
  return { id: "selected", term: "2026FA", code: "COMP 301", section: "001", classNumber: "01234", title: "Fictional selected course", expectedEnrollment: 30,
    instructorId: "private-profile", instructor: { requiredFeatures: ["  PrOjEcToR  "], notes: "PRIVATE_PROFILE_NOTES", preferredRoomIds: ["PRIVATE_PREFERENCE"] },
    meetings: [{ id: "meeting", roomId: "current", room: { id: "current", name: "SN011", building: "Sitterson Hall" }, campusRoom: null as string | null,
      days: ["MON"] as Weekday[], startMinute: 600, endMinute: 660, startDate: date("2026-11-02"), endDate: date("2026-11-09"), meetingDates: [] as string[], excludedDates: [] as string[] }],
  };
}
function occupant(roomId = "current", id = "blocker", day = "2026-11-02", startMinute = 630, endMinute = 675): Occupant {
  return { id, roomId, label: "PRIVATE_OTHER_EVENT", kind: "reservation", seriesKey: id, days: ["MON"], startMinute, endMinute,
    startDate: date(day), endDate: date(day), meetingDates: [day], excludedDates: [] };
}
function evidence(course = selected, blocker = occupant()): ConflictReview {
  const meeting = course.meetings[0];
  return findConflictEvidence([
    { ...meeting, label: "COMP 301-001", kind: "course", source: "TWENTYFIVE_LIVE", externalId: null, roomName: meeting.room.name, term: course.term, classNumber: course.classNumber },
    { ...blocker, source: "LOCAL", externalId: null, roomName: "SN011" },
  ]);
}
let selected: ReturnType<typeof makeCourse>;
let rooms: ReturnType<typeof room>[];
let occupied: Occupant[];
const database = { course: { findUnique: mocks.course }, room: { findMany: mocks.rooms } };
beforeEach(() => {
  vi.resetAllMocks();
  selected = makeCourse();
  rooms = [room("current", "SN011"), room("a", "SN012"), room("b", "SN002"), room("c", "SN014", 60), room("d", "FB009", 35, "FB"),
    room("small", "SN020", 29), room("featureless", "SN030", 50, "SN", []), room("conference", "SN040", 100, "SN", ["projector"], "Conference Room")];
  occupied = [occupant()];
  mocks.course.mockImplementation(async () => selected);
  mocks.rooms.mockImplementation(async () => rooms);
  mocks.occupants.mockImplementation(async () => occupied);
  mocks.transaction.mockImplementation(async (work) => work(database));
});

describe("single-course conflict room options", () => {
  it("ranks a top three deterministically by same building, spare seats and name without exposing private records", async () => {
    const before = structuredClone({ selected, rooms, occupied });
    const result = await getCourseConflictOptions("selected", evidence());
    expect(result).toMatchObject({ course: { id: "selected", enrollment: 30, classNumber: "01234" },
      original: { meetingId: "meeting", roomId: "current", roomName: "SN011", startMinute: 600, endMinute: 660, startDate: "2026-11-02", endDate: "2026-11-09" },
      overlapDates: ["2026-11-02"], checkedDates: ["2026-11-02", "2026-11-09"], checkedDateCount: 2, checkedRoomCount: 6, eligibleRoomCount: 4,
      omittedAlternativeCount: 1, coverage: "loaded_records_only", requiresLiveRecheck: true, readOnly: true });
    expect(result?.alternatives.map((value) => value.roomId)).toEqual(["b", "a", "c"]);
    expect(result?.alternatives[0]).toMatchObject({ capacity: 30, spareSeats: 0, sameBuilding: true, building: "Sitterson Hall" });
    expect(JSON.stringify(result)).not.toMatch(/PRIVATE_|private-profile|requiredFeatures|preferredRoomIds|blocker/);
    expect({ selected, rooms, occupied }).toEqual(before);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "RepeatableRead" });
    expect(mocks.occupants).toHaveBeenCalledWith({ excludeMeetingId: "meeting" }, database);
    expect(mocks.course).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "selected" }, select: expect.objectContaining({ instructor: { select: { requiredFeatures: true } } }) }));
  });

  it("checks every effective class date, including weeks with no original-room overlap, and allows adjacent slots", async () => {
    occupied.push(occupant("a", "busy-later", "2026-11-09", 600, 660), occupant("b", "adjacent", "2026-11-09", 660, 720));
    const result = await getCourseConflictOptions("selected", evidence());
    expect(result?.alternatives.map((value) => value.roomId)).toEqual(["b", "c", "d"]);
    expect(result?.checkedDateCount).toBe(2);
  });

  it("preserves sparse exact dates and exclusions rather than inventing weekly occupancy", async () => {
    selected.meetings[0].days = ["MON", "WED"];
    selected.meetings[0].meetingDates = ["2026-11-02", "2026-11-04", "2026-11-09"];
    selected.meetings[0].excludedDates = ["2026-11-04"];
    occupied.push(occupant("a", "excluded-day", "2026-11-04", 600, 660));
    const result = await getCourseConflictOptions("selected", evidence());
    expect(result?.checkedDates).toEqual(["2026-11-02", "2026-11-09"]);
    expect(result?.alternatives.map((value) => value.roomId)).toContain("a");
  });

  it("returns an honest empty shortlist with counts when every eligible room is occupied", async () => {
    for (const id of ["a", "b", "c", "d"]) occupied.push(occupant(id, `busy-${id}`, "2026-11-09", 600, 660));
    const result = await getCourseConflictOptions("selected", evidence());
    expect(result).toMatchObject({ alternatives: [], checkedDateCount: 2, checkedRoomCount: 6, eligibleRoomCount: 4, omittedAlternativeCount: 0, requiresLiveRecheck: true });
  });

  it("enforces a positive classroom capacity and recorded features, with no invented requirements for an unlinked course", async () => {
    rooms = [room("too-small", "SN020", 29), room("no-features", "SN030", 50, "SN", []), room("unknown-category", "SN031", 50, "SN", ["projector"], null), room("unknown-capacity", "SN032", 0)];
    expect(await getCourseConflictOptions("selected", evidence())).toMatchObject({ alternatives: [], checkedRoomCount: 3, eligibleRoomCount: 0 });
    selected.instructorId = "";
    selected.instructor = null as unknown as typeof selected.instructor;
    expect((await getCourseConflictOptions("selected", evidence()))?.alternatives.map((value) => value.roomId)).toEqual(["no-features"]);
  });

  it("clips a long standing reservation to the course dates while retaining its occupancy", async () => {
    occupied.push({ ...occupant("a", "long-running"), startDate: date("2020-01-01"), endDate: date("2030-12-31"), meetingDates: [] });
    expect((await getCourseConflictOptions("selected", evidence()))?.alternatives.map((value) => value.roomId)).not.toContain("a");
  });

  it.each(["truncated-overlap", "truncated-side", "invalid-date", "wrong-date", "stale-time", "stale-room"])("fails closed for %s evidence", async (problem) => {
    const review = evidence(), item = review.items[0];
    if (problem === "truncated-overlap") item.overlappingDateCount++;
    if (problem === "truncated-side") item.sides[0].recordedDateCount!++;
    if (problem === "invalid-date") item.overlappingDates = ["2026-02-30"];
    if (problem === "wrong-date") item.overlappingDates = ["2026-11-09"];
    if (problem === "stale-time") item.sides[0].startMinute++;
    if (problem === "stale-room") item.sides[0].roomId = "another-room";
    expect(await getCourseConflictOptions("selected", review)).toBeUndefined();
  });

  it("fails closed when current occupancy adds or removes an affected date after the review", async () => {
    const review = evidence();
    occupied.push(occupant("current", "new-conflict", "2026-11-09"));
    expect(await getCourseConflictOptions("selected", review)).toBeUndefined();
    occupied = [];
    expect(await getCourseConflictOptions("selected", review)).toBeUndefined();
  });

  it("does not offer room moves for only duplicate/source disagreements or incomplete conflict scopes", async () => {
    const review = evidence();
    review.omittedItems = 1;
    expect(await getCourseConflictOptions("selected", review)).toBeUndefined();
    review.omittedItems = 0;
    review.counts.overlap = 0;
    review.items[0].classification = "source_disagreement";
    expect(await getCourseConflictOptions("selected", review)).toBeUndefined();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("requires a single known course, configured room and unambiguous bounded meeting", async () => {
    const review = evidence();
    mocks.course.mockResolvedValueOnce(null);
    expect(await getCourseConflictOptions("selected", review)).toBeUndefined();
    selected.meetings.push({ ...selected.meetings[0], id: "second-meeting" });
    expect(await getCourseConflictOptions("selected", review)).toBeUndefined();
    selected.meetings.pop();
    selected.meetings[0].campusRoom = "External campus room";
    expect(await getCourseConflictOptions("selected", review)).toBeUndefined();
    selected.meetings[0].campusRoom = null;
    selected.meetings[0].endDate = date("2028-01-01");
    expect(await getCourseConflictOptions("selected", review)).toBeUndefined();
  });

  it("does not describe invalid candidate occupancy as free", async () => {
    occupied.push({ ...occupant("a", "malformed"), meetingDates: ["2026-02-30"] });
    expect(await getCourseConflictOptions("selected", evidence())).toBeUndefined();
  });

  it.each([0, -1, 1.5])("requires a positive recorded enrollment instead of treating %s as a capacity requirement", async (enrollment) => {
    selected.expectedEnrollment = enrollment;
    expect(await getCourseConflictOptions("selected", evidence())).toBeUndefined();
    expect(mocks.rooms).not.toHaveBeenCalled();
    expect(mocks.occupants).not.toHaveBeenCalled();
  });
});
