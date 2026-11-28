import { describe, expect, it, vi } from "vitest";
import {
  AvailabilitySnapshotSchema,
  compactRoomAvailability,
  evaluateAvailabilitySnapshot,
  RoomAvailabilityEvidenceSchema,
  RoomAvailabilityQuerySchema,
  type AvailabilitySnapshot,
  type RoomAvailabilityQuery,
} from "./room-availability";
import * as rooms from "./rooms";

const query: RoomAvailabilityQuery = {
  room: "FQ321",
  date: "2042-04-11",
  startMinute: 637,
  endMinute: 695,
  requireLive: false,
};
const now = new Date("2042-04-08T17:23:00Z");
const snapshot: AvailabilitySnapshot = {
  version: 1,
  name: "Fictional facilities capture",
  method: "browser_observation",
  sourceUrl: "https://25live.example.edu/portal/",
  capturedAt: "2042-04-08T15:11:00Z",
  timezone: "America/New_York",
  scope: { from: "2042-04-10", to: "2042-04-16", startMinute: 401, endMinute: 1217, includesRequested: false, complete: false },
  rooms: [{ name: "FQ321", sourceName: "FQ-FQ321", sourceSpaceId: "demo-space-r9", capacity: 57 }],
  occurrences: [
    {
      id: "visible-id", room: "FQ321", date: "2042-04-11",
      startMinute: 644, endMinute: 676, eventStartMinute: 644, eventEndMinute: 676,
      label: "Fictional teaching demonstration", visibility: "visible", status: "Confirmed", reference: "DEMO-REFERENCE",
    },
    {
      id: "private-source-id", room: "FQ321", date: "2042-04-13",
      startMinute: 412, endMinute: 461, eventStartMinute: 412, eventEndMinute: 461,
      label: "Private identifying title", visibility: "private", status: "Private identifying status", reference: "private-reference",
    },
    {
      id: "unknown-source-id", room: "FQ321", date: "2042-04-13",
      startMinute: 416, endMinute: 447, eventStartMinute: 416, eventEndMinute: 447,
      label: "Unknown identifying title", visibility: "unknown", status: "Unknown identifying status", reference: "unknown-reference",
    },
    {
      id: "hold-id", room: "FQ321", date: "2042-04-14",
      startMinute: 776, endMinute: 881, eventStartMinute: 789, eventEndMinute: 868,
      label: "Fictional event workshop", visibility: "visible", status: null, reference: null,
    },
  ],
};

describe("RoomAvailabilityQuerySchema", () => {
  it.each(["FQ-FQ321", "fq 321", "FQ-321"])("canonicalizes %s", (room) => {
    expect(RoomAvailabilityQuerySchema.parse({ ...query, room }).room).toBe("FQ321");
  });

  it.each(["SN-SN083", "SN83", "Sitterson Hall 083"])("canonicalizes the Sitterson alias %s", (room) => {
    expect(RoomAvailabilityQuerySchema.parse({ ...query, room }).room).toBe("SN083");
  });

  it.each([
    { date: "2042-02-29" },
    { date: "2042-04-11T00:00:00Z" },
    { startMinute: -1 },
    { startMinute: 695 },
    { endMinute: 1441 },
    { endMinute: 694.5 },
    { room: "https://example.com/FQ321" },
    { path: "/tmp/ignored.json" },
    { url: "https://example.com" },
  ])("rejects invalid or extra query fields %j", (overrides) => {
    expect(RoomAvailabilityQuerySchema.safeParse({ ...query, ...overrides }).success).toBe(false);
  });

  it("allows an interval ending at midnight on a valid leap day", () => {
    expect(RoomAvailabilityQuerySchema.safeParse({ ...query, date: "2028-02-29", startMinute: 1439, endMinute: 1440 }).success).toBe(true);
  });
});

describe("AvailabilitySnapshotSchema", () => {
  it("preserves exact dated blocks and separate event times", () => {
    expect(AvailabilitySnapshotSchema.parse(snapshot)).toEqual(snapshot);
  });

  it.each([
    { timezone: "UTC" },
    { capturedAt: "2042-04-08T15:11:00" },
    { scope: { ...snapshot.scope, complete: true } },
    { scope: { ...snapshot.scope, from: "2042-04-17" } },
    { scope: { ...snapshot.scope, startMinute: 1217 } },
    { rooms: [...snapshot.rooms, { ...snapshot.rooms[0], name: "FQ-FQ321" }] },
    { occurrences: [{ ...snapshot.occurrences[0], room: "ZX908" }] },
    { occurrences: [{ ...snapshot.occurrences[0], endMinute: 1 }] },
    { occurrences: [{ ...snapshot.occurrences[0], eventEndMinute: 677 }] },
    { occurrences: [{ ...snapshot.occurrences[0], eventEndMinute: 644 }] },
    { occurrences: [{ ...snapshot.occurrences[0], startMinute: 0, endMinute: 0, eventStartMinute: 0, eventEndMinute: 0 }] },
    { occurrences: [{ ...snapshot.occurrences[0], label: "X".repeat(2000) }] },
  ])("rejects malformed snapshot metadata %s", (overrides) => {
    expect(AvailabilitySnapshotSchema.safeParse({ ...snapshot, ...overrides }).success).toBe(false);
  });
});

describe("evaluateAvailabilitySnapshot", () => {
  it("reports the exact date and blocking interval of a recorded conflict", () => {
    const result = evaluateAvailabilitySnapshot(query, snapshot, { now, sha256: "f".repeat(64) });

    expect(RoomAvailabilityEvidenceSchema.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({
      query,
      generatedAt: "2042-04-08T17:23:00.000Z",
      status: "busy",
      reason: "snapshot_overlap",
      requiresLiveRecheck: true,
      source: { kind: "snapshot", name: "Fictional facilities capture", method: "browser_observation", capturedAt: "2042-04-08T15:11:00Z", sha256: "f".repeat(64), url: "https://25live.example.edu/portal/" },
      coverage: { status: "unknown", from: "2042-04-10", to: "2042-04-16", startMinute: 401, endMinute: 1217, requestedIncluded: false },
      conflicts: [{ id: "visible-id", date: "2042-04-11", startMinute: 644, endMinute: 676, label: "Fictional teaching demonstration" }],
      omittedConflicts: 0,
    });
  });

  it("treats adjacent times as no recorded conflict", () => {
    const result = evaluateAvailabilitySnapshot({ ...query, startMinute: 676 }, snapshot, { now });

    expect(result).toMatchObject({
      status: "no_conflict_in_snapshot", reason: "no_recorded_conflict", requiresLiveRecheck: true,
      coverage: { status: "unknown", reason: "partial_snapshot" }, conflicts: [],
    });
  });

  it("does not repeat an observed interval on an uncovered later week", () => {
    const result = evaluateAvailabilitySnapshot({ ...query, date: "2042-04-18" }, snapshot, { now });

    expect(result).toMatchObject({ status: "unknown", reason: "outside_snapshot_scope", conflicts: [] });
  });

  it("does not infer a schedule for a different covered date", () => {
    const result = evaluateAvailabilitySnapshot({ ...query, date: "2042-04-12" }, snapshot, { now });

    expect(result).toMatchObject({ status: "no_conflict_in_snapshot", conflicts: [] });
  });

  it.each([
    { startMinute: 776, endMinute: 789 },
    { startMinute: 868, endMinute: 881 },
  ])("treats setup and takedown holds as blocking intervals %j", (minutes) => {
    const result = evaluateAvailabilitySnapshot({ ...query, ...minutes, date: "2042-04-14" }, snapshot, { now });

    expect(result).toMatchObject({
      status: "busy",
      conflicts: [{ startMinute: 776, endMinute: 881, eventStartMinute: 789, eventEndMinute: 868 }],
    });
  });

  it.each([
    { name: "setup before midnight", date: "2042-04-12", startMinute: 1422, endMinute: 1440, clampMinute: 1440 },
    { name: "takedown after midnight", date: "2042-04-15", startMinute: 0, endMinute: 13, clampMinute: 0 },
  ])("reports a hold-only slice for $name", ({ date, startMinute, endMinute, clampMinute }) => {
    const block = { date, startMinute, endMinute, eventStartMinute: clampMinute, eventEndMinute: clampMinute };
    const parsed = AvailabilitySnapshotSchema.parse({
      ...snapshot,
      scope: { ...snapshot.scope, startMinute: 0, endMinute: 1440 },
      occurrences: [{ ...snapshot.occurrences[3], ...block }],
    });
    const result = evaluateAvailabilitySnapshot({ ...query, date, startMinute, endMinute }, parsed, { now });

    expect(RoomAvailabilityEvidenceSchema.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({ status: "busy", conflicts: [block] });
  });

  it("requires the observed scope to cover the full queried interval", () => {
    const result = evaluateAvailabilitySnapshot({ ...query, startMinute: 400 }, snapshot, { now });

    expect(result).toMatchObject({ status: "unknown", reason: "outside_snapshot_scope", conflicts: [] });
  });

  it("requires snapshot coverage for the queried room", () => {
    const result = evaluateAvailabilitySnapshot({ ...query, room: "ZX908" }, snapshot, { now });

    expect(result).toMatchObject({
      status: "unknown", reason: "room_not_in_snapshot", conflicts: [],
      room: { name: "ZX908", sourceName: null, sourceCapacity: null, configuredCapacity: null },
    });
  });

  it("returns unknown from a capture that declares no observed rooms", () => {
    const result = evaluateAvailabilitySnapshot(query, { ...snapshot, rooms: [], occurrences: [] }, { now });

    expect(result).toMatchObject({ status: "unknown", reason: "snapshot_scope_unverified", conflicts: [] });
  });

  it("reports no recorded conflict in a declared window with no observed rows", () => {
    const result = evaluateAvailabilitySnapshot(query, { ...snapshot, occurrences: [] }, { now });

    expect(result).toMatchObject({
      status: "no_conflict_in_snapshot", requiresLiveRecheck: true, coverage: { status: "unknown" }, conflicts: [],
    });
  });

  it("returns unknown after the capture is older than 24 hours", () => {
    const result = evaluateAvailabilitySnapshot(query, snapshot, { now: new Date("2042-04-09T15:11:00.001Z") });

    expect(result).toMatchObject({
      status: "unknown", reason: "snapshot_stale", requiresLiveRecheck: true,
      source: { capturedAt: "2042-04-08T15:11:00Z" },
    });
  });

  it("returns unknown for a capture timestamp ahead of the clock", () => {
    const result = evaluateAvailabilitySnapshot(query, snapshot, { now: new Date("2042-04-08T15:10:59Z") });

    expect(result).toMatchObject({ status: "unknown", reason: "source_invalid", conflicts: [] });
  });

  it("redacts source IDs, labels, references and statuses for private and unknown-visibility blocking intervals", () => {
    const result = evaluateAvailabilitySnapshot({ ...query, date: "2042-04-13", startMinute: 401 }, snapshot, { now });

    expect(RoomAvailabilityEvidenceSchema.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({
      status: "busy", conflicts: [
        { id: "redacted-1", visibility: "private", label: "Private reservation", reference: null, status: null, startMinute: 412, endMinute: 461 },
        { id: "redacted-2", visibility: "unknown", label: "Undisclosed reservation", reference: null, status: null, startMinute: 416, endMinute: 447 },
      ],
    });
    expect(JSON.stringify(result)).not.toMatch(/identifying|private-source-id|unknown-source-id|private-reference|unknown-reference/);
    expect(RoomAvailabilityEvidenceSchema.safeParse({
      ...result,
      conflicts: [{ ...result.conflicts[0], id: "private-source-id" }],
    }).success).toBe(false);
  });

  it("preserves configured and observed source capacity independently", () => {
    const config = vi.spyOn(rooms, "configuredRooms").mockReturnValue(new Map([
      ["FQ321", { name: "FQ321", capacity: 41, category: null }],
    ]));
    const result = evaluateAvailabilitySnapshot(query, snapshot, { now });
    config.mockRestore();

    expect(result.room).toEqual({ name: "FQ321", sourceName: "FQ-FQ321", sourceSpaceId: "demo-space-r9", sourceCapacity: 57, configuredCapacity: 41 });
    expect(result.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/57.*41/)]));
  });

  it("bounds detailed overlaps and accounts for omitted evidence", () => {
    const occurrences = Array.from({ length: 19 }, (_, index) => ({ ...snapshot.occurrences[0], id: `visible-${index}` }));
    const result = evaluateAvailabilitySnapshot(query, { ...snapshot, occurrences }, { now });

    expect(result.conflicts).toHaveLength(12);
    expect(result.omittedConflicts).toBe(7);
  });

  it.each([
    "file:///tmp/25live.json",
    "javascript:alert(1)",
    "https://user:password@25live.example.edu/portal/",
    "https://25live.example.edu/portal/?secret=value",
    "https:25live.example.edu/portal/",
    "https:///25live.example.edu/portal/",
  ])("omits unsafe source URL %s from the evidence", (sourceUrl) => {
    const parsed = AvailabilitySnapshotSchema.parse({ ...snapshot, sourceUrl });
    expect(evaluateAvailabilitySnapshot(query, parsed, { now }).source.url).toBeNull();
  });
});

describe("compactRoomAvailability", () => {
  it("projects only the schedule evidence needed for model context", () => {
    const result = evaluateAvailabilitySnapshot(query, snapshot, { now, sha256: "f".repeat(64) });

    expect(compactRoomAvailability(result)).toEqual({
      status: "busy", room: "FQ321", date: "2042-04-11", startMinute: 637, endMinute: 695,
      capturedAt: "2042-04-08T15:11:00Z", recordedConflicts: 1, omittedConflicts: 0,
    });
  });
});
