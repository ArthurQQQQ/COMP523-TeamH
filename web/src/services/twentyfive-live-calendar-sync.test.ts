import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CalendarEvent, managedKey, TWENTYFIVE_LIVE_HOLD_KEY_PREFIX } from "@/lib/calendar-events";
import type { CalendarClient } from "@/integrations/google-calendar";

const mocks = vi.hoisted(() => ({ getCalendarClient: vi.fn(), findMany: vi.fn() }));
vi.mock("@/integrations/google-calendar", () => ({ getCalendarClient: mocks.getCalendarClient }));
vi.mock("@/lib/prisma", () => ({ prisma: { roomReservation: { findMany: mocks.findMany } } }));
import { syncTwentyFiveLiveReservationsToCalendar } from "./twentyfive-live-calendar-sync";

const room = { name: "SN011", googleCalendarId: "room-1@mock.invalid" };
const date = new Date("2026-09-03T00:00:00Z");
const source = {
  room, startDate: date, endDate: date, startMinute: 540, endMinute: 600,
  title: "PRIVATE_TITLE_DO_NOT_COPY", description: "PRIVATE_NOTE_DO_NOT_COPY", organizer: "PRIVATE_ORGANIZER_DO_NOT_COPY",
  externalId: "PRIVATE_REFERENCE_DO_NOT_COPY",
};
const span = { from: "2026-08-01", to: "2026-12-15" };

let client: CalendarClient;
let roomEvents: CalendarEvent[];
function noWrites() {
  for (const write of [client.insertEvent, client.updateEvent, client.moveEvent, client.deleteEvent]) expect(write).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("GOOGLE_CALENDAR_MODE", "mock");
  vi.stubEnv("CALENDAR_TIMEZONE", "America/New_York");
  mocks.findMany.mockResolvedValue([source]);
  roomEvents = [];
  client = {
    mode: "mock", canWrite: true, listCalendars: vi.fn(), listEvents: vi.fn(async () => [...roomEvents]),
    insertEvent: vi.fn(async (_target, event) => { roomEvents.push(event); return event; }),
    updateEvent: vi.fn(async (_target, id, event) => { roomEvents = roomEvents.map(item => item.id === id ? event : item); return event; }),
    deleteEvent: vi.fn(), moveEvent: vi.fn(),
  };
  mocks.getCalendarClient.mockReturnValue(client);
});
afterEach(() => vi.unstubAllEnvs());

describe("25Live non-course room calendar publication", () => {
  it("queries only active 25Live rows in the requested date range and previews without writing", async () => {
    client.canWrite = false;
    const result = await syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: true });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { source: "TWENTYFIVE_LIVE", status: "ACTIVE", startDate: { gte: new Date(span.from), lte: new Date(span.to) } } }));
    expect(result).toMatchObject({ checked: 1, created: ["SN011 · 2026-09-03 · 9:00 AM–10:00 AM"], failures: [] });
    expect(JSON.stringify(result)).not.toContain("DO_NOT_COPY");
    noWrites();
  });

  it("writes a neutral one-day hold to the exact mapped calendar and reuses the same stable identity", async () => {
    expect((await syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: false })).created).toHaveLength(1);
    const [event] = roomEvents;
    expect(client.insertEvent).toHaveBeenCalledExactlyOnceWith(room.googleCalendarId, expect.objectContaining({
      id: expect.stringMatching(/^[0-9a-v]{5,1024}$/u), location: room.name, summary: "25Live room hold", transparency: "opaque",
      start: { dateTime: "2026-09-03T09:00:00", timeZone: "America/New_York" }, end: { dateTime: "2026-09-03T10:00:00", timeZone: "America/New_York" },
    }));
    expect(event.recurrence).toBeUndefined();
    expect(event.attendees).toBeUndefined();
    expect(JSON.stringify(event)).not.toContain("DO_NOT_COPY");
    expect(managedKey(event)).toMatch(new RegExp(`^${TWENTYFIVE_LIVE_HOLD_KEY_PREFIX}[0-9a-f]{64}$`, "u"));
    expect(await syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: false })).toMatchObject({ checked: 1, created: [], updated: [], unchanged: 1 });
    expect(client.insertEvent).toHaveBeenCalledTimes(1);
    expect(client.updateEvent).not.toHaveBeenCalled();
  });

  it("updates only its own precisely identified event when the source end time changes", async () => {
    await syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: false });
    const [old] = roomEvents;
    mocks.findMany.mockResolvedValue([{ ...source, endMinute: 630 }]);
    expect((await syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: true })).updated).toHaveLength(1);
    expect(client.updateEvent).not.toHaveBeenCalled();
    expect((await syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: false })).updated).toHaveLength(1);
    expect(client.updateEvent).toHaveBeenCalledExactlyOnceWith(room.googleCalendarId, old.id, expect.objectContaining({ end: { dateTime: "2026-09-03T10:30:00", timeZone: "America/New_York" } }));
    expect(client.moveEvent).not.toHaveBeenCalled();
    expect(client.deleteEvent).not.toHaveBeenCalled();
    mocks.findMany.mockResolvedValue([]);
    await syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: false });
    expect(roomEvents).toHaveLength(1);
    expect(client.deleteEvent).not.toHaveBeenCalled();
  });

  it("keeps an existing department copy unchanged and does not create a duplicate based on the title", async () => {
    roomEvents = [{ id: "external-copy", summary: source.title, start: { dateTime: "2026-09-03T09:00:00-04:00" }, end: { dateTime: "2026-09-03T10:00:00-04:00" } }];
    const result = await syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: false });
    expect(result.skipped[0]).toContain("another event already records this interval");
    expect(JSON.stringify(result)).not.toContain(source.title);
    noWrites();
  });

  it("declines ambiguous marker matches, unpublished rooms, invalid intervals, and unreadable targets", async () => {
    await syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: false });
    const [existing] = roomEvents;
    roomEvents = [existing, { ...existing, id: "manual-copy" }];
    vi.clearAllMocks();
    mocks.findMany.mockResolvedValue([
      source,
      { ...source, room: { name: "FB009", googleCalendarId: null } },
      { ...source, externalId: "invalid", endMinute: 530 },
      { ...source, room: { name: "FB007", googleCalendarId: "denied@mock.invalid" } },
    ]);
    vi.mocked(client.listEvents).mockImplementation(async id => { if (id !== room.googleCalendarId) throw new Error("DO_NOT_COPY"); return roomEvents; });
    const result = await syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: false });
    expect(result.failures).toEqual([expect.stringContaining("reference is ambiguous"), expect.stringContaining("could not be read")]);
    expect(result.skipped).toEqual([expect.stringContaining("no room calendar is mapped"), expect.stringContaining("review the source date and time")]);
    expect(JSON.stringify(result)).not.toContain("DO_NOT_COPY");
    noWrites();
  });

  it("stays off in off mode, rejects invalid dates and requires write permission for apply", async () => {
    vi.stubEnv("GOOGLE_CALENDAR_MODE", "off");
    expect((await syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: false })).mode).toBe("off");
    expect(mocks.getCalendarClient).not.toHaveBeenCalled();
    await expect(syncTwentyFiveLiveReservationsToCalendar({ from: "2026-02-30", to: span.to, dryRun: true })).rejects.toThrow(/valid date range/u);
    vi.stubEnv("GOOGLE_CALENDAR_MODE", "live");
    client.canWrite = false;
    await expect(syncTwentyFiveLiveReservationsToCalendar({ ...span, dryRun: false })).rejects.toThrow(/writes are off/u);
    expect(mocks.findMany).not.toHaveBeenCalled();
    noWrites();
  });
});
