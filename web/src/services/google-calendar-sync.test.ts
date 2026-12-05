import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarClient } from "@/integrations/google-calendar";

const mocks = vi.hoisted(() => ({
  room: { findUnique: vi.fn(), upsert: vi.fn() }, transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { room: mocks.room, $transaction: mocks.transaction } }));
vi.mock("@/integrations/google-calendar", () => ({ getCalendarClient: vi.fn() }));

import { syncRoomsFromCalendars } from "./google-calendar-sync";

function calendar(summary: string): CalendarClient {
  return {
    mode: "mock", canWrite: false, listCalendars: async () => [{ id: "room-calendar", summary }],
    listEvents: vi.fn(), insertEvent: vi.fn(), updateEvent: vi.fn(), deleteEvent: vi.fn(), moveEvent: vi.fn(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.room.findUnique.mockResolvedValue(null);
  mocks.room.upsert.mockResolvedValue({ capacity: 80 });
  mocks.transaction.mockImplementation(async (work: (db: { room: typeof mocks.room }) => Promise<unknown>) => work({ room: mocks.room }));
});

describe("room calendar metadata authority", () => {
  it("keeps configured capacity authoritative for a room without manual overrides", async () => {
    const result = await syncRoomsFromCalendars(calendar("FB009 seats 70"));
    expect(mocks.room.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ capacity: 80 }), update: expect.objectContaining({ capacity: 80, googleCalendarId: "room-calendar" }),
    }));
    expect(result.capacityMismatches).toEqual([{ name: "FB009", config: 80, calendar: 70 }]);
    expect(result.rooms[0].capacity).toBe(80);
  });

  it("preserves confirmed capacity while continuing to link its source calendar", async () => {
    mocks.room.findUnique.mockResolvedValue({ metadataOverrides: ["capacity", "building"] });
    mocks.room.upsert.mockResolvedValue({ capacity: 95 });
    const result = await syncRoomsFromCalendars(calendar("FB009 seats 70"));
    const update = mocks.room.upsert.mock.calls[0][0].update;
    expect(update).not.toHaveProperty("capacity");
    expect(update).toMatchObject({ googleCalendarId: "room-calendar", category: "Classroom" });
    expect(result.rooms[0].capacity).toBe(95);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  it("does not treat an unrelated metadata override as a capacity override", async () => {
    mocks.room.findUnique.mockResolvedValue({ metadataOverrides: ["building"] });
    await syncRoomsFromCalendars(calendar("FB009 seats 70"));
    expect(mocks.room.upsert.mock.calls[0][0].update.capacity).toBe(80);
  });

  it("uses the calendar capacity when a room has no configured value", async () => {
    mocks.room.upsert.mockResolvedValue({ capacity: 42 });
    await syncRoomsFromCalendars(calendar("ZZ012 seats 42"));
    expect(mocks.room.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ capacity: 42 }), update: expect.objectContaining({ capacity: 42 }),
    }));
  });
});
