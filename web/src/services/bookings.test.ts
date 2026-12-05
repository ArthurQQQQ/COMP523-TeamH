import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ find: vi.fn(), list: vi.fn(), create: vi.fn(), update: vi.fn(), room: vi.fn(), transaction: vi.fn(), lock: vi.fn(), occupants: vi.fn(), calendar: vi.fn(), sheet: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { roomReservation: { findUnique: m.find, findMany: m.list, create: m.create, update: m.update }, room: { findUnique: m.room }, $transaction: m.transaction, $executeRaw: m.lock } }));
vi.mock("./occupancy", () => ({ loadOccupants: m.occupants }));
vi.mock("@/integrations/google-calendar", () => ({ getCalendarClient: m.calendar }));
vi.mock("./sheet-sync", () => ({ syncSheet: m.sheet }));
import { cancelBookings, createBooking, updateBooking } from "./bookings";
import { prisma } from "@/lib/prisma";
const actor = "faculty@unc.edu";
const room = { id: "room", name: "SN011", googleCalendarId: null };
const input = { roomId: room.id, title: "Own seminar", startDate: "2027-01-11", startMinute: 540, endMinute: 600 };
const own = { id: "own", ...input, description: null, organizer: actor, createdBy: actor, source: "LOCAL", status: "ACTIVE", startDate: new Date("2027-01-11"), endDate: new Date("2027-01-11"), days: ["MON"], googleEventId: null, externalId: "local-own", room };
const ownerOptions = { actor, ownerOnly: true, syncSheet: false };
beforeEach(() => {
  vi.resetAllMocks();
  m.room.mockResolvedValue(room); m.occupants.mockResolvedValue([]); m.find.mockResolvedValue(own); m.list.mockResolvedValue([own]);
  m.create.mockImplementation(({ data }) => Promise.resolve({ ...own, ...data }));
  m.update.mockImplementation(({ data }) => Promise.resolve({ ...own, ...data }));
  m.transaction.mockImplementation((operations) => typeof operations === "function" ? operations(prisma) : Promise.all(operations));
  m.lock.mockResolvedValue(1); m.calendar.mockReturnValue({ canWrite: false });
});

describe("atomic local occupancy decisions", () => {
  it("locks, rechecks and creates before committing, then syncs outside the transaction", async () => {
    const events: string[] = [];
    m.transaction.mockImplementation(async (run) => { events.push("begin"); const result = await run(prisma); events.push("commit"); return result; });
    m.lock.mockImplementation(async () => { events.push("lock"); return 1; });
    m.occupants.mockImplementation(async () => { events.push("read occupancy"); return []; });
    m.create.mockImplementation(async ({ data }) => { events.push("create"); return { ...own, ...data }; });
    m.calendar.mockImplementation(() => { events.push("external calendar"); return { canWrite: false }; });
    await createBooking(input, ownerOptions);
    expect(events).toEqual(["begin", "lock", "read occupancy", "create", "commit", "external calendar"]);
    expect(m.occupants).toHaveBeenCalledWith(expect.objectContaining({ roomId: room.id }), prisma);
  });
  it("a conflict found after locking never writes or invokes external integrations", async () => {
    m.occupants.mockResolvedValue([{ id: "other", label: "Concurrent booking", roomId: room.id, days: ["MON"], startMinute: 540, endMinute: 600, startDate: own.startDate, endDate: own.endDate }]);
    await expect(createBooking(input, ownerOptions)).rejects.toMatchObject({ status: 409 });
    expect(m.lock).toHaveBeenCalledTimes(1); expect(m.create).not.toHaveBeenCalled(); expect(m.calendar).not.toHaveBeenCalled();
  });
  it("re-reads booking ownership and cancellation state after obtaining the room locks", async () => {
    m.find.mockResolvedValueOnce(own).mockResolvedValueOnce({ ...own, status: "CANCELLED" });
    await expect(updateBooking(own.id, input, ownerOptions)).rejects.toThrow("This booking is cancelled.");
    expect(m.lock).toHaveBeenCalled(); expect(m.occupants).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
  });
  it("rejects an intervening move outside the rooms it locked instead of using a stale snapshot", async () => {
    m.find.mockResolvedValueOnce(own).mockResolvedValueOnce({ ...own, roomId: "unexpected-room" });
    await expect(updateBooking(own.id, input, ownerOptions)).rejects.toMatchObject({ status: 409 });
    expect(m.occupants).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
  });
  it("a create dry run does not lock or persist and the subsequent write must check again", async () => {
    expect(await createBooking(input, { ...ownerOptions, dryRun: true })).toEqual({ booking: null, conflicts: [] });
    expect(m.transaction).not.toHaveBeenCalled(); expect(m.lock).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled();
  });
});
describe("faculty booking ownership", () => {
  it("creates a local reservation owned and audited by the authenticated actor", async () => {
    expect((await createBooking(input, ownerOptions)).booking).toMatchObject({ source: "LOCAL", createdBy: actor, organizer: actor });
    expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({ createdBy: actor, organizer: actor, changes: { create: expect.objectContaining({ changedBy: actor }) } }) });
  });
  it("allows editing an owned local booking and records the server actor", async () => {
    expect((await updateBooking("own", { ...input, title: "Revised own seminar" }, ownerOptions)).booking).toMatchObject({ title: "Revised own seminar" });
    expect(m.update).toHaveBeenCalledWith({ where: { id: "own" }, data: expect.objectContaining({ title: "Revised own seminar", changes: { create: expect.objectContaining({ changedBy: actor }) } }) });
  });
  it.each([{ createdBy: "other@unc.edu" }, { createdBy: null }, { source: "GOOGLE_CALENDAR" }, { source: "TWENTYFIVE_LIVE" }, { source: "DEPARTMENT_TABLE" }])("rejects foreign or imported edits even for a dry run (%j)", async (change) => {
    m.find.mockResolvedValue({ ...own, ...change });
    await expect(updateBooking("own", input, { ...ownerOptions, dryRun: true })).rejects.toMatchObject({ status: 403 });
    expect(m.occupants).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled(); expect(m.calendar).not.toHaveBeenCalled(); expect(m.sheet).not.toHaveBeenCalled();
  });
  it("checks conflicts for an owned dry run without persisting or syncing", async () => {
    expect(await updateBooking("own", input, { ...ownerOptions, dryRun: true })).toEqual({ booking: null, conflicts: [] });
    expect(m.occupants).toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled(); expect(m.calendar).not.toHaveBeenCalled();
  });
  it("cancels owned local reservations with an audit actor", async () => {
    expect(await cancelBookings(["own"], ownerOptions)).toMatchObject({ cancelled: 1 });
    expect(m.update).toHaveBeenCalledWith({ where: { id: "own" }, data: { status: "CANCELLED", changes: { create: expect.objectContaining({ changedBy: actor }) } } });
  });
  it.each([{ id: "foreign", createdBy: "other@unc.edu" }, { id: "imported", source: "GOOGLE_CALENDAR" }, { id: "cancelled-foreign", createdBy: "other@unc.edu", status: "CANCELLED" }])("rejects an entire mixed cancellation before any mutation (%j)", async (change) => {
    m.list.mockResolvedValue([own, { ...own, ...change }]);
    await expect(cancelBookings(["own", change.id], ownerOptions)).rejects.toMatchObject({ status: 403 });
    expect(m.transaction).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled(); expect(m.calendar).not.toHaveBeenCalled(); expect(m.sheet).not.toHaveBeenCalled();
  });
  it("does not silently partially cancel when one requested ID is absent", async () => {
    await expect(cancelBookings(["own", "missing"], ownerOptions)).rejects.toMatchObject({ status: 404 });
    expect(m.update).not.toHaveBeenCalled(); expect(m.transaction).not.toHaveBeenCalled();
  });
  it("deduplicates requested IDs without rejecting an owned booking", async () => {
    expect(await cancelBookings(["own", "own"], ownerOptions)).toMatchObject({ cancelled: 1 }); expect(m.update).toHaveBeenCalledTimes(1);
  });
  it("preserves staff editing of other users' local reservations", async () => {
    m.find.mockResolvedValue({ ...own, createdBy: "other@unc.edu" }); await updateBooking("own", input, { actor: "scheduler@unc.edu", syncSheet: false }); expect(m.update).toHaveBeenCalled();
  });
  it("preserves staff app-only cancellation of Google reservations without touching Google", async () => {
    m.list.mockResolvedValue([{ ...own, source: "GOOGLE_CALENDAR", createdBy: "other@unc.edu" }]);
    expect(await cancelBookings(["own"], { actor: "scheduler@unc.edu", syncSheet: false })).toMatchObject({ cancelled: 1, calendarSync: { ok: false, message: expect.stringContaining("cancelled in this app only") } });
    expect(m.update).toHaveBeenCalled(); expect(m.calendar).not.toHaveBeenCalled();
  });
  it("describes department-table cancellation without calling it a Google event or writing its source", async () => {
    m.list.mockResolvedValue([{ ...own, source: "DEPARTMENT_TABLE", createdBy: null }]);
    const result = await cancelBookings(["own"], { actor: "scheduler@unc.edu", syncSheet: false });
    expect(result.calendarSync?.message).toContain("department table booking(s) cancelled in this app only");
    expect(result.calendarSync?.message).not.toContain("Google Calendar booking");
    expect(m.calendar).not.toHaveBeenCalled();
  });
});
