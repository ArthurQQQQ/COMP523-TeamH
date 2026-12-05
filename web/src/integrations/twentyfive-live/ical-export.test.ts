import { describe, expect, it } from "vitest";
import { evaluateAvailabilitySnapshot } from "@/lib/room-availability";
import { normalizeRoomICalendar } from "./ical-export";

const metadata = {
  name: "Fictional room export",
  room: { name: "DX273", sourceName: "Fictional DX-DX273", sourceSpaceId: "fictional-72", capacity: null },
  capturedAt: "2046-08-20T12:00:00Z",
  from: "2046-08-21",
  to: "2046-08-23",
};
const now = new Date("2046-08-20T13:00:00Z");
const query = { room: "DX273", date: "2046-08-22", startMinute: 824, endMinute: 848, requireLive: false };
const calendar = (...events: string[][]) => [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Fixture//Calendar//EN",
  ...events.flatMap((event) => ["BEGIN:VEVENT", ...event, "END:VEVENT"]),
  "END:VCALENDAR", "",
].join("\r\n");

describe("room iCalendar snapshot normalization", () => {
  it("uses the explicit room and date scope, converts UTC, and protects undisclosed event data", () => {
    const feed = calendar([
      "UID:fictional-sensitive-uid",
      "DTSTART:20460822T174200Z",
      "DTEND:20460822T180300Z",
      "SUMMARY:Fictional Sensitive",
      "  Subject",
      "CLASS:PRIVATE",
      "URL:https://example.invalid/token-sensitive",
    ]);
    const { snapshot, counts } = normalizeRoomICalendar(feed, metadata);
    expect(counts).toMatchObject({ eventRecords: 1, occupiedEventRecords: 1, datedBlocks: 1 });
    expect(snapshot).toMatchObject({
      method: "ical_export", sourceUrl: null,
      scope: { from: "2046-08-21", to: "2046-08-23", includesRequested: null, complete: false },
      occurrences: [{ room: "DX273", date: "2046-08-22", startMinute: 822, endMinute: 843, visibility: "private" }],
    });
    expect(JSON.stringify(snapshot)).not.toMatch(/fictional-sensitive-uid|Fictional Sensitive|token-sensitive/);
    expect(evaluateAvailabilitySnapshot(query, snapshot, { now })).toMatchObject({
      status: "busy", source: { method: "ical_export", url: null },
      conflicts: [{ label: "Private reservation", status: null, reference: null }],
    });
  });

  it("never infers conflict-free scope from an empty or non-overlapping export", () => {
    const { snapshot } = normalizeRoomICalendar(calendar(), metadata);
    expect(evaluateAvailabilitySnapshot(query, snapshot, { now })).toMatchObject({
      status: "unknown", reason: "snapshot_scope_unverified", conflicts: [],
      source: { method: "ical_export" },
    });
  });

  it("splits positive overnight spans and handles an exclusive all-day end", () => {
    const { snapshot } = normalizeRoomICalendar(calendar(
      ["UID:overnight", "DTSTART;TZID=America/New_York:20460821T232000", "DTEND;TZID=America/New_York:20460822T003000", "SUMMARY:Demo\\, bench", "CLASS:PUBLIC"],
      ["UID:all-day", "DTSTART;VALUE=DATE:20460823", "DTEND;VALUE=DATE:20460824"],
    ), metadata);
    expect(snapshot.occurrences.map(({ date, startMinute, endMinute, label }) => [date, startMinute, endMinute, label])).toEqual([
      ["2046-08-21", 1400, 1440, "Demo, bench"],
      ["2046-08-22", 0, 30, "Demo, bench"],
      ["2046-08-23", 0, 1440, "Undisclosed reservation"],
    ]);
  });

  it("skips cancellation, transparent time and recurrence without inventing blockers", () => {
    const { snapshot, counts } = normalizeRoomICalendar(calendar(
      ["UID:cancelled", "STATUS:CANCELLED", "DTSTART:20460822T174200Z", "DTEND:20460822T180300Z"],
      ["UID:transparent", "TRANSP:TRANSPARENT", "DTSTART:20460822T174200Z", "DTEND:20460822T180300Z"],
      ["UID:repeats", "DTSTART:20460822T174200Z", "DTEND:20460822T180300Z", "RRULE:FREQ=DAILY"],
      ["UID:repeats", "RECURRENCE-ID:20460823T174200Z", "DTSTART:20460823T170000Z", "DTEND:20460823T180000Z"],
      ["UID:outside", "DTSTART:20460824T174200Z", "DTEND:20460824T180300Z"],
      ["UID:ambiguous-zone", "DTSTART:20460822T174200", "DTEND:20460822T180300"],
    ), metadata);
    expect(snapshot.occurrences).toEqual([]);
    expect(counts).toMatchObject({ eventRecords: 6, cancelled: 1, transparent: 1, unsupported: 3, outsideScope: 1 });
  });

  it("does not map repeated New York wall times to a single ambiguous interval", () => {
    const { snapshot, counts } = normalizeRoomICalendar(calendar([
      "UID:unstable-wall-clock",
      "DTSTART:20461104T051500Z",
      "DTEND:20461104T054500Z",
    ]), { ...metadata, from: "2046-11-04", to: "2046-11-04" });
    expect(snapshot.occurrences).toEqual([]);
    expect(counts.unsupported).toBe(1);
  });

  it("does not deduce a room from titles or silently import an explicitly conflicting LOCATION", () => {
    const { snapshot, counts } = normalizeRoomICalendar(calendar([
      "UID:different-room", "DTSTART:20460822T174200Z", "DTEND:20460822T180300Z",
      "SUMMARY:DX273 room assignment", "LOCATION:FB007",
    ]), metadata);
    expect(snapshot.occurrences).toEqual([]);
    expect(counts.outsideRoom).toBe(1);
  });

  it.each(["<feed xmlns=\"http://www.w3.org/2005/Atom\"/>", "<html>Sign in</html>", "BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nEND:VCALENDAR"])("rejects non-calendar or malformed bytes (%#)", (contents) => {
    expect(() => normalizeRoomICalendar(contents, metadata)).toThrow();
  });
});
