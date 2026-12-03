import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { importRoomICalendar } from "./ical-source";

const room = { name: "DX273", sourceName: "Fictional room", sourceSpaceId: null, capacity: null };
const scope = { name: "Fictional room subscription", room, from: "2046-08-21", to: "2046-08-23" };
const feed = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Fixture//Calendar//EN\r\nEND:VCALENDAR\r\n";
const now = new Date("2046-08-20T13:00:00Z");
const authorizedUrl = "https://25live.collegenet.com/test-only?token=fictional-internal-token";

describe("private room iCalendar source retrieval", () => {
  it("reads a local download using its declared capture time without contacting a server", async () => {
    const folder = await mkdtemp(join(tmpdir(), "room-ical-download-"));
    try {
      const file = join(folder, "fictional.ics");
      await writeFile(file, feed);
      const fetchFeed = vi.fn<typeof fetch>();
      const result = await importRoomICalendar({
        ...scope, source: { kind: "file", path: file, capturedAt: "2046-08-20T11:00:00Z" },
      }, { now, fetchFeed });
      expect(result.snapshot).toMatchObject({ capturedAt: "2046-08-20T11:00:00Z", sourceUrl: null });
      expect(result.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(fetchFeed).not.toHaveBeenCalled();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("uses one exact allowlisted HTTPS read without cookies, redirects, or disclosing the link", async () => {
    const fetchFeed = vi.fn<typeof fetch>().mockResolvedValue(new Response(feed, { headers: { Age: "120" } }));
    const result = await importRoomICalendar({ ...scope, source: { kind: "url", url: authorizedUrl } }, { now, fetchFeed });
    expect(fetchFeed).toHaveBeenCalledTimes(1);
    expect(fetchFeed).toHaveBeenCalledWith(expect.objectContaining({ href: authorizedUrl }), expect.objectContaining({
      method: "GET", redirect: "error", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
    }));
    expect(result.snapshot).toMatchObject({ capturedAt: "2046-08-20T12:58:00.000Z", sourceUrl: null });
    expect(JSON.stringify(result)).not.toContain("fictional-internal-token");
  });

  it.each([
    "http://25live.collegenet.com/calendar.ics",
    "https://25live.collegenet.com.untrusted.example/calendar.ics",
    "https://25live.collegenet.com@untrusted.example/calendar.ics",
    "https://user:secret@25live.collegenet.com/calendar.ics",
    "https://25live.collegenet.com:8443/calendar.ics",
    "https://25live.collegenet.com/calendar.ics#token",
  ])("refuses URLs outside the supported 25Live feed boundary before making a request (%s)", async (url) => {
    const fetchFeed = vi.fn<typeof fetch>();
    await expect(importRoomICalendar({ ...scope, source: { kind: "url", url } }, { now, fetchFeed })).rejects.toThrow();
    expect(fetchFeed).not.toHaveBeenCalled();
  });

  it.each([
    new Response(null, { status: 302, headers: { Location: "https://example.invalid" } }),
    new Response("<html>Fictional login page</html>"),
    new Response(feed, { headers: { "Content-Length": "2097153" } }),
  ])("rejects an unsupported or oversized remote response without returning provenance (%#)", async (response) => {
    const fetchFeed = vi.fn<typeof fetch>().mockResolvedValue(response);
    await expect(importRoomICalendar({ ...scope, source: { kind: "url", url: authorizedUrl } }, { now, fetchFeed })).rejects.toThrow();
  });
});

describe("iCalendar response encoding", () => {
  const fixture = feed.replace("END:VCALENDAR", [
    "BEGIN:VEVENT", "UID:latin1-fictional", "DTSTART:20460822T174200Z", "DTEND:20460822T180300Z",
    "SUMMARY:Fictional Café", "CLASS:PUBLIC", "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n"));
  const bytes = Uint8Array.from(Buffer.from(fixture, "latin1"));

  it("decodes an explicitly declared ISO-8859-1 server calendar", async () => {
    const fetchFeed = vi.fn<typeof fetch>().mockResolvedValue(new Response(bytes, {
      headers: { "Content-Type": "text/calendar;charset=ISO-8859-1" },
    }));
    const result = await importRoomICalendar({ ...scope, source: { kind: "url", url: authorizedUrl } }, { now, fetchFeed });
    expect(result.snapshot.occurrences[0].label).toBe("Fictional Café");
  });

  it("uses an operator-declared charset on an authorized local copy", async () => {
    const folder = await mkdtemp(join(tmpdir(), "room-ical-latin1-"));
    try {
      const file = join(folder, "fictional.ics");
      await writeFile(file, bytes);
      const result = await importRoomICalendar({
        ...scope, source: { kind: "file", path: file, capturedAt: "2046-08-20T11:00:00Z", encoding: "iso-8859-1" },
      }, { now });
      expect(result.snapshot.occurrences[0].label).toBe("Fictional Café");
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
