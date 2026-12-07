import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvailabilitySnapshot } from "@/lib/room-availability";
import { isPlanningAssistantResult } from "@/lib/planning-response";
import { groundRoomAvailabilitySearch } from "./availability-agent-tools";
import { runPlanningAssistant } from "./planning-agent";
import { searchRoomAvailability } from "./room-availability";

const now = new Date("2026-12-07T14:01:12Z");
const occurrence = (room: string, date: string, startMinute: number, endMinute: number): AvailabilitySnapshot["occurrences"][number] => ({
  room, date, startMinute, endMinute, eventStartMinute: startMinute, eventEndMinute: endMinute,
  id: "secret-event-id", label: "secret-event-label", visibility: "private", status: null, reference: null,
});
const snapshot: AvailabilitySnapshot = {
  version: 1,
  name: "Example observation",
  method: "browser_observation",
  sourceUrl: null,
  capturedAt: "2026-12-07T13:30:00Z",
  timezone: "America/New_York",
  scope: { from: "2026-12-07", to: "2027-11-04", startMinute: 540, endMinute: 1020, includesRequested: true, complete: false },
  rooms: [
    { name: "SN011", sourceName: "SN011", sourceSpaceId: null, capacity: 66 },
    { name: "SN284", sourceName: "SN284", sourceSpaceId: null, capacity: 42 },
    { name: "FB007", sourceName: "FB007", sourceSpaceId: null, capacity: 52 },
    { name: "FB008", sourceName: "FB008", sourceSpaceId: null, capacity: 21 },
  ],
  occurrences: [
    occurrence("SN011", "2026-12-07", 540, 580),
    occurrence("SN011", "2026-12-07", 565, 600),
    occurrence("SN284", "2027-11-01", 540, 565),
  ],
};
const nextPrompt = "When is SN011 next free for 30 minutes?";
const sizedPrompt = "Find a room for 35 people in November 2027.";

describe("grounded room search", () => {
  it("reads a named room and duration, searching seven calendar days in New York", () => {
    expect(groundRoomAvailabilitySearch(nextPrompt, now)).toEqual({
      recognized: true,
      query: { room: "SN011", minCapacity: null, from: "2026-12-07", to: "2026-12-13", startMinute: 540, endMinute: 1020, durationMinutes: 30, requireLive: false },
    });
    expect(groundRoomAvailabilitySearch("When is SN011 free?", now).query?.durationMinutes).toBe(30);
    expect(groundRoomAvailabilitySearch("SN011 最近什么时候有空？", now).query?.room).toBe("SN011");
  });

  it("grounds sizes and monthly or exact date ranges without needing a room code", () => {
    expect(groundRoomAvailabilitySearch(sizedPrompt, now).query).toMatchObject({
      room: null, minCapacity: 35, from: "2027-11-01", to: "2027-11-30",
    });
    expect(groundRoomAvailabilitySearch("Find a room for 35 people in November.", now).query?.from).toBe("2027-11-01");
    expect(groundRoomAvailabilitySearch("2027年11月找一个35人的教室", now).query?.minCapacity).toBe(35);
    expect(groundRoomAvailabilitySearch("Find a room for 35 people from 2027-11-03 to 2027-11-04, 13:00–15:00 for an hour.", now).query).toMatchObject({
      from: "2027-11-03", to: "2027-11-04", startMinute: 780, endMinute: 900, durationMinutes: 60,
    });
  });

  it("keeps precise single checks and recurring course plans on their own path", () => {
    expect(groundRoomAvailabilitySearch("Is SN011 available on 2027-11-03 from 13:00 to 14:00?", now).recognized).toBe(false);
    expect(groundRoomAvailabilitySearch("Draft a classroom for 40 people for COMP 541 during November 2027.", now).recognized).toBe(false);
    expect(groundRoomAvailabilitySearch("Find the best classroom for COMP 541 in November 2027.", now).recognized).toBe(false);
  });

  it("looks for any room when the user does not know a room or seat count", () => {
    expect(groundRoomAvailabilitySearch("Is any room available tomorrow from 10:00 to 11:00?", now).query).toMatchObject({
      from: "2026-12-08", to: "2026-12-08", room: null, minCapacity: null, startMinute: 600, endMinute: 660, durationMinutes: 60,
    });
  });

  it("clarifies contradictory and unsupported bounds before reading a file", () => {
    expect(groundRoomAvailabilitySearch("When is SN011 or SN014 next free?", now)).toEqual({ recognized: true, query: null });
    expect(groundRoomAvailabilitySearch("Find a room for 35 people in November 2027 or in December 2027.", now).query).toBeNull();
    expect(groundRoomAvailabilitySearch("Find a room for 35 people from 2027-10-03 to 2027-11-04.", now).query).toBeNull();
    expect(groundRoomAvailabilitySearch("When is SN011 next free from 10:00–11:00 UTC?", now).query).toBeNull();
  });
});

describe("snapshot-backed room search", () => {
  let folder: string;
  let primary: string;
  let ical: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "comp523-window-search-"));
    primary = join(folder, "primary.json");
    ical = join(folder, "ical.json");
    vi.stubEnv("TWENTYFIVE_LIVE_AVAILABILITY_FILE", primary);
    vi.stubEnv("TWENTYFIVE_LIVE_ICAL_SNAPSHOT_FILE", ical);
    await writeFile(primary, JSON.stringify(snapshot));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
  });

  it("finds the first full gap after overlapping holds and returns no private event details", async () => {
    const response = await searchRoomAvailability(groundRoomAvailabilitySearch(nextPrompt, now).query!, { now });
    expect(response.reason).toBe("candidates");
    expect(response.matches[0]).toEqual({ room: "SN011", capacity: 60, date: "2026-12-07", startMinute: 600, endMinute: 630 });
    expect(response.requiresLiveRecheck).toBe(true);
    expect(JSON.stringify(response)).not.toMatch(/secret-event|primary\.json/u);
  });

  it("shows each matching room before extra dates and preserves the snapshot coverage boundary", async () => {
    const response = await searchRoomAvailability(groundRoomAvailabilitySearch(sizedPrompt, now).query!, { now });
    expect(response.matches).toMatchObject([
      { room: "FB007", capacity: 50, date: "2027-11-01", startMinute: 540 },
      { room: "SN011", capacity: 60, date: "2027-11-01", startMinute: 540 },
      { room: "SN284", capacity: 40, date: "2027-11-01", startMinute: 565 },
      { room: "SN284", capacity: 40, date: "2027-11-02", startMinute: 540 },
      { room: "FB007", capacity: 50, date: "2027-11-02", startMinute: 540 },
    ]);
    expect(response.source?.to).toBe("2027-11-04");
  });

  it("clips current-day slots to the next minute and checks a fresh iCalendar blocker", async () => {
    const query = { ...groundRoomAvailabilitySearch(nextPrompt, now).query!, room: "SN284" };
    const before = await searchRoomAvailability(query, { now });
    expect(before.matches[0].startMinute).toBe(542);
    const hold = occurrence("SN284", "2026-12-07", 545, 630);
    await writeFile(ical, JSON.stringify({ ...snapshot, method: "ical_export", occurrences: [hold] }));
    const after = await searchRoomAvailability(query, { now });
    expect(after.matches[0].startMinute).toBe(630);
  });

  it("avoids candidates from stale data, explicit live requests and iCalendar alone", async () => {
    const query = groundRoomAvailabilitySearch(nextPrompt, now).query!;
    expect(await searchRoomAvailability({ ...query, requireLive: true }, { now })).toMatchObject({ reason: "live_unavailable", matches: [] });
    await writeFile(primary, JSON.stringify({ ...snapshot, capturedAt: "2026-12-01T13:30:00Z" }));
    expect(await searchRoomAvailability(query, { now })).toMatchObject({ reason: "source_unavailable", matches: [] });
    await writeFile(primary, JSON.stringify({ ...snapshot, method: "ical_export" }));
    expect(await searchRoomAvailability(query, { now })).toMatchObject({ reason: "source_unavailable", matches: [] });
  });

  it("helps a faculty account in Tools mode without invoking the model or creating a reservation", async () => {
    const complete = vi.fn();
    const preview = vi.fn();
    const result = await runPlanningAssistant({ action: "chat", message: sizedPrompt }, {
      capability: "faculty-read",
      authorize: async () => true,
      preview,
      listRooms: async () => [],
      model: { complete },
      searchRoomAvailability: (query) => searchRoomAvailability(query, { now }),
    });
    expect(result).toMatchObject({ status: "DRAFT", mode: "tools", preview: null, availabilitySearch: { reason: "candidates" } });
    expect(isPlanningAssistantResult(result)).toBe(true);
    expect(complete).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
  });
});
