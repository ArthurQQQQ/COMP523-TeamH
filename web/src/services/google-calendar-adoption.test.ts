import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarEvent } from "@/lib/calendar-events";
import type { CalendarClient } from "@/integrations/google-calendar";
import { MANAGED_BY } from "@/lib/calendar-events";
import { meetingDatesFor } from "@/lib/scheduling";

const mocks = vi.hoisted(() => ({
  client: vi.fn(), room: { findMany: vi.fn() }, meeting: { findMany: vi.fn(), update: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: { room: mocks.room, meeting: mocks.meeting } }));
vi.mock("@/integrations/google-calendar", () => ({ getCalendarClient: mocks.client }));
import { pushMeetingsToCalendar, type PreviousSlot } from "./google-calendar-sync";

const oldRoom = { id: "old-room", name: "FB007", googleCalendarId: "fb007@mock.calendar" };
const newRoom = { id: "new-room", name: "SN014", googleCalendarId: "sn014@mock.calendar" };
const original = {
  id: "meeting-1", externalId: "25live:2026FA:01234", googleEventId: null, roomId: oldRoom.id, room: oldRoom,
  planStatus: "CONFIRMED", source: "LOCAL", days: ["TUE", "THU"], startMinute: 570, endMinute: 645,
  startDate: new Date("2026-08-18"), endDate: new Date("2026-12-08"), meetingDates: [], excludedDates: [],
  course: { code: "COMP 455", section: "001", term: "2026FA", classNumber: "01234", title: "Algorithms", instructorName: "Fictional faculty" },
};
const sourceEvent: CalendarEvent = {
  id: "department-event", summary: "COMP 455.001 - FB007 (Fictional faculty)", description: "Department-maintained notes",
  start: { dateTime: "2026-08-18T09:30:00", timeZone: "America/New_York" },
  end: { dateTime: "2026-08-18T10:45:00", timeZone: "America/New_York" },
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261208T235959Z"],
};
let events: CalendarEvent[], managed: CalendarEvent[], client: CalendarClient;
const writes = () => [client.insertEvent, client.updateEvent, client.deleteEvent, client.moveEvent];
function noWrites() { for (const method of writes()) expect(method).not.toHaveBeenCalled(); expect(mocks.meeting.update).not.toHaveBeenCalled(); }
const previous: PreviousSlot = { ...original, days: ["TUE", "THU"] };

beforeEach(() => {
  vi.clearAllMocks();
  events = [structuredClone(sourceEvent)]; managed = [];
  mocks.room.findMany.mockResolvedValue([oldRoom, newRoom]);
  mocks.meeting.findMany.mockResolvedValue([structuredClone(original)]);
  client = {
    mode: "mock", canWrite: true, listCalendars: vi.fn(),
    listEvents: vi.fn(async (calendarId: string, options?: import("@/integrations/google-calendar/types").ListEventsOptions) => calendarId === oldRoom.googleCalendarId ? options?.managedOnly ? managed : events : []),
    insertEvent: vi.fn(async () => ({ id: "new-event" })), updateEvent: vi.fn(async () => ({ id: "department-event" })),
    deleteEvent: vi.fn(), moveEvent: vi.fn(async () => ({ id: "department-event" })),
  };
  mocks.client.mockReturnValue(client);
});

describe("department course calendar adoption", () => {
  it("moves one explicit course at the exact previous slot and preserves department content", async () => {
    mocks.meeting.findMany.mockResolvedValue([{ ...original, roomId: newRoom.id, room: newRoom, startMinute: 600, endMinute: 675 }]);
    const result = await pushMeetingsToCalendar([original.id], { previous: new Map([[original.id, previous]]) });
    expect(result.failures).toEqual([]); expect(result.adopted).toHaveLength(1); expect(result.moved).toEqual(["COMP 455-001"]);
    expect(client.moveEvent).toHaveBeenCalledWith(oldRoom.googleCalendarId, "department-event", newRoom.googleCalendarId);
    expect(client.updateEvent).toHaveBeenCalledWith(newRoom.googleCalendarId, "department-event", expect.objectContaining({
      summary: "COMP 455.001 - SN014 (Fictional faculty)", description: sourceEvent.description,
      extendedProperties: { private: { managedBy: MANAGED_BY, scheduleKey: original.externalId, adopted: "true" } },
    }));
    expect(client.insertEvent).not.toHaveBeenCalled(); expect(client.deleteEvent).not.toHaveBeenCalled();
  });

  it("leaves a matching department event unchanged until a change is actually required", async () => {
    const result = await pushMeetingsToCalendar();
    expect(result.unchanged).toBe(1); expect(result.adopted).toEqual([]);
    for (const method of writes()) expect(method).not.toHaveBeenCalled();
  });

  it.each([
    ["bare course code", "COMP 455"],
    ["different Class Number", "COMP 455 001 54321 2269"],
    ["different title term", "COMP 455 001 01234 2272"],
    ["different room label", "COMP 455.001 - SN014"],
  ])("rejects %s without inserting, moving or changing a source event", async (_case, summary) => {
    events = [{ ...sourceEvent, summary }];
    const result = await pushMeetingsToCalendar();
    expect(result.failures).toHaveLength(1); noWrites();
  });

  it("requires Class Number evidence before adopting a special-topics event", async () => {
    mocks.meeting.findMany.mockResolvedValue([{ ...original, course: { ...original.course, code: "COMP 790" } }]);
    events = [{ ...sourceEvent, summary: "COMP 790.001 - FB007" }];
    const result = await pushMeetingsToCalendar();
    expect(result.failures).toHaveLength(1); noWrites();
  });

  it("accepts an explicitly identified special topic at the known slot", async () => {
    mocks.meeting.findMany.mockResolvedValue([{ ...original, course: { ...original.course, code: "COMP 790" } }]);
    events = [{ ...sourceEvent, summary: "COMP 790 001 01234 2269 - FB007" }];
    const result = await pushMeetingsToCalendar();
    expect(result.failures).toEqual([]); expect(result.unchanged).toBe(1);
    for (const method of writes()) expect(method).not.toHaveBeenCalled();
  });

  it("does not choose a nearest start time or one of several matching copies", async () => {
    events = [{ ...sourceEvent, id: "copy-one" }, { ...sourceEvent, id: "copy-two" }];
    const result = await pushMeetingsToCalendar();
    expect(result.failures).toHaveLength(1); noWrites();
  });

  it.each(["time", "dates", "exceptions", "timezone"])("does not overwrite uncertain source %s", async variation => {
    if (variation === "time") events = [{ ...sourceEvent, end: { ...sourceEvent.end, dateTime: "2026-08-18T10:30:00" } }];
    if (variation === "dates") events = [{ ...sourceEvent, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20260901T235959Z"] }];
    if (variation === "exceptions") events = [{ ...sourceEvent, recurrence: [...sourceEvent.recurrence!, "EXDATE;TZID=America/New_York:20260901T093000"] }];
    if (variation === "timezone") events = [{ ...sourceEvent, start: { ...sourceEvent.start, timeZone: "America/Los_Angeles" } }];
    const result = await pushMeetingsToCalendar();
    expect(result.failures).toHaveLength(1); noWrites();
  });

  it("does not adopt a weekly source over an exact exported date list", async () => {
    mocks.meeting.findMany.mockResolvedValue([{ ...original, meetingDates: ["2026-08-18", "2026-08-20"] }]);
    const result = await pushMeetingsToCalendar();
    expect(result.failures).toHaveLength(1); noWrites();
  });

  it("allows an exact date list when it represents the complete weekly pattern", async () => {
    mocks.meeting.findMany.mockResolvedValue([{ ...original, meetingDates: meetingDatesFor(previous) }]);
    const result = await pushMeetingsToCalendar();
    expect(result.failures).toEqual([]); expect(result.unchanged).toBe(1);
    for (const method of writes()) expect(method).not.toHaveBeenCalled();
  });

  it("fails closed before creating events that would reintroduce an excluded holiday", async () => {
    events = [];
    mocks.meeting.findMany.mockResolvedValue([{ ...original, excludedDates: ["2026-09-01"] }]);
    const result = await pushMeetingsToCalendar();
    expect(result.failures).toEqual([expect.stringContaining("cannot represent this meeting's exact dates or exclusions")]); noWrites();
  });

  it("does not erase exceptions later added to a previously adopted department event", async () => {
    managed = [{ ...sourceEvent, recurrence: [...sourceEvent.recurrence!, "EXDATE;TZID=America/New_York:20260901T093000"],
      extendedProperties: { private: { managedBy: MANAGED_BY, scheduleKey: original.externalId, adopted: "true" } } }];
    const result = await pushMeetingsToCalendar();
    expect(result.failures).toEqual([expect.stringContaining("recurrence exceptions")]); noWrites();
  });

  it("does not trust an event ID assigned to another managed meeting", async () => {
    mocks.meeting.findMany.mockResolvedValue([{ ...original, googleEventId: "foreign-event" }]);
    managed = [{ ...sourceEvent, id: "foreign-event", extendedProperties: { private: { managedBy: MANAGED_BY, scheduleKey: "another-course" } } }];
    const result = await pushMeetingsToCalendar();
    expect(result.failures).toHaveLength(1); noWrites();
  });

  it("does not pick one of several events with this meeting's managed key", async () => {
    managed = ["one", "two"].map(id => ({ ...sourceEvent, id, extendedProperties: { private: { managedBy: MANAGED_BY, scheduleKey: original.externalId } } }));
    const result = await pushMeetingsToCalendar();
    expect(result.failures).toHaveLength(1); noWrites();
  });

  it("keeps drafts and disabled write clients away from calendar mutations", async () => {
    mocks.meeting.findMany.mockResolvedValue([{ ...original, planStatus: "DRAFT" }]);
    const result = await pushMeetingsToCalendar();
    expect(result.skipped).toEqual(["COMP 455-001: Drafts are not written to room calendars."]); noWrites();
    client.canWrite = false;
    await expect(pushMeetingsToCalendar()).rejects.toThrow(/turned off/u); noWrites();
  });

  it("previews the exact adoption without performing writes", async () => {
    mocks.meeting.findMany.mockResolvedValue([{ ...original, roomId: newRoom.id, room: newRoom }]);
    const result = await pushMeetingsToCalendar([original.id], { dryRun: true, previous: new Map([[original.id, previous]]) });
    expect(result.failures).toEqual([]); expect(result.moved).toHaveLength(1); noWrites();
  });
});
