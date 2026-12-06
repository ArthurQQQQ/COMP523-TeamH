import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ freebusy: vi.fn(), calendars: vi.fn(), events: vi.fn(), insert: vi.fn(), update: vi.fn(), move: vi.fn(), remove: vi.fn() }));
vi.mock("googleapis", () => ({ google: { calendar: () => ({ calendarList: { list: api.calendars }, freebusy: { query: api.freebusy }, events: { list: api.events, insert: api.insert, update: api.update, move: api.move, delete: api.remove } }) } }));
// The actual flag implementation is retained; no credential/token is read and no network is possible.
vi.mock("./oauth", async (importOriginal) => ({ ...await importOriginal<typeof import("./oauth")>(), authorizedClient: () => ({ fictionalAuth: true }) }));
import { liveCalendarClient } from "./live";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("GOOGLE_CALENDAR_WRITE", "false");
  api.calendars.mockResolvedValue({ data: { items: [] } });
  api.events.mockResolvedValue({ data: { items: [] } });
  for (const operation of [api.insert, api.update, api.move]) operation.mockResolvedValue({ data: { id: "fictional-event" } });
  api.remove.mockResolvedValue({});
});
afterEach(() => vi.unstubAllEnvs());

describe("Google live adapter write gate without any real credentials or network", () => {
  it.each(["insert", "update", "move", "delete"] as const)("blocks %s before invoking the Google SDK when the explicit write gate is off", async (operation) => {
    const client = liveCalendarClient();
    const run = { insert: () => client.insertEvent("fictional-secondary", { summary: "Fictional event" }),
      update: () => client.updateEvent("fictional-secondary", "fictional-event", { summary: "Fictional update" }),
      move: () => client.moveEvent("fictional-secondary", "fictional-event", "another-fictional-secondary"),
      delete: () => client.deleteEvent("fictional-secondary", "fictional-event") }[operation];
    expect(client).toMatchObject({ mode: "live", canWrite: false });
    await expect(run()).rejects.toThrow("Writing to Google Calendar is turned off");
    for (const writer of [api.insert, api.update, api.move, api.remove]) expect(writer).not.toHaveBeenCalled();
  });

  it("keeps read-only calendar/event listing available, including pagination, without invoking writers", async () => {
    api.calendars.mockResolvedValueOnce({ data: { items: [{ id: "fictional-secondary", summary: "Original", summaryOverride: "Fictional rehearsal" }], nextPageToken: "next-page" } })
      .mockResolvedValueOnce({ data: { items: [{ id: "another-fictional-secondary", summary: "Fictional second" }] } });
    api.events.mockResolvedValue({ data: { items: [{ id: "fictional-event", summary: "Fictional read event" }] } });
    const client = liveCalendarClient();
    expect(await client.listCalendars()).toEqual([{ id: "fictional-secondary", summary: "Fictional rehearsal" }, { id: "another-fictional-secondary", summary: "Fictional second" }]);
    expect(api.calendars).toHaveBeenNthCalledWith(2, expect.objectContaining({ pageToken: "next-page" }));
    expect(await client.listEvents("fictional-secondary", { expandRecurring: true })).toEqual([{ id: "fictional-event", summary: "Fictional read event" }]);
    expect(api.events).toHaveBeenCalledWith(expect.objectContaining({ calendarId: "fictional-secondary", singleEvents: true }));
    for (const writer of [api.insert, api.update, api.move, api.remove]) expect(writer).not.toHaveBeenCalled();
  });

  it("invokes only the explicitly supplied secondary targets when the gate is enabled (SDK still fictional)", async () => {
    vi.stubEnv("GOOGLE_CALENDAR_WRITE", "true");
    const client = liveCalendarClient();
    const event = { summary: "Fictional rehearsal event" };
    expect(client.canWrite).toBe(true);
    await client.insertEvent("fictional-secondary", event);
    await client.updateEvent("fictional-secondary", "fictional-event", event);
    await client.moveEvent("fictional-secondary", "fictional-event", "another-fictional-secondary");
    await client.deleteEvent("another-fictional-secondary", "fictional-event");
    expect(api.insert).toHaveBeenCalledWith({ calendarId: "fictional-secondary", requestBody: event });
    expect(api.update).toHaveBeenCalledWith({ calendarId: "fictional-secondary", eventId: "fictional-event", requestBody: event });
    expect(api.move).toHaveBeenCalledWith({ calendarId: "fictional-secondary", eventId: "fictional-event", destination: "another-fictional-secondary" });
    expect(api.remove).toHaveBeenCalledWith({ calendarId: "another-fictional-secondary", eventId: "fictional-event" });
  });
});

it("requires an explicit error-free free/busy response from the exact room calendar", async () => {
  const client = liveCalendarClient();
  const target = "fictional-secondary", start = "2050-01-10T18:30:00Z", end = "2050-01-10T19:00:00Z";
  for (const calendars of [{}, { [target]: {} }, { [target]: { errors: [{ reason: "notFound" }], busy: [] } }]) {
    api.freebusy.mockResolvedValueOnce({ data: { calendars } });
    await expect(client.isIntervalFree!(target, start, end)).rejects.toThrow("did not verify");
  }
  api.freebusy.mockResolvedValueOnce({ data: { calendars: { [target]: { busy: [{ start, end }] } } } });
  expect(await client.isIntervalFree!(target, start, end)).toBe(false);
  api.freebusy.mockResolvedValueOnce({ data: { calendars: { [target]: { busy: [] } } } });
  expect(await client.isIntervalFree!(target, start, end)).toBe(true);
  expect(api.freebusy).toHaveBeenCalledWith({ requestBody: { timeMin: start, timeMax: end, items: [{ id: target }] } });
});
