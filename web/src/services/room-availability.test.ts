import { createHash } from "node:crypto";
import { mkdtemp, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoomAvailabilityEvidenceSchema, type AvailabilitySnapshot, type RoomAvailabilityQuery } from "@/lib/room-availability";
import { queryRoomAvailability } from "./room-availability";

const now = new Date("2046-08-20T13:32:00Z");
const query: RoomAvailabilityQuery = { room: "DX273", date: "2046-08-22", startMinute: 824, endMinute: 848, requireLive: false };
const snapshot: AvailabilitySnapshot = {
  version: 1,
  name: "Fictional ITS export",
  method: "its_csv",
  sourceUrl: null,
  capturedAt: "2046-08-20T11:14:00Z",
  timezone: "America/New_York",
  scope: { from: "2046-08-21", to: "2046-08-27", startMinute: 0, endMinute: 1440, includesRequested: true, complete: false },
  rooms: [{ name: "DX273", sourceName: "DX-DX273", sourceSpaceId: null, capacity: 31 }],
  occurrences: [{
    id: "private-id", room: "DX273", date: "2046-08-22", startMinute: 824, endMinute: 848,
    eventStartMinute: 824, eventEndMinute: 848, label: "private-event", visibility: "private",
    status: "Requested", reference: "private-reference",
  }],
};

describe("queryRoomAvailability", () => {
  let privateDirectory: string;
  let snapshotPath: string;

  beforeEach(async () => {
    privateDirectory = await mkdtemp(join(tmpdir(), "comp523-private-availability-"));
    snapshotPath = join(privateDirectory, "snapshot.json");
    vi.stubEnv("TWENTYFIVE_LIVE_AVAILABILITY_FILE", snapshotPath);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(privateDirectory, { recursive: true, force: true });
  });

  it("digests the actual private bytes and returns only authorized evidence", async () => {
    const contents = `${JSON.stringify(snapshot, null, 2)}\n`;
    await writeFile(snapshotPath, contents, { mode: 0o600 });

    const result = await queryRoomAvailability(query, { now });
    expect(RoomAvailabilityEvidenceSchema.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({
      status: "busy",
      source: { name: "Fictional ITS export", method: "its_csv", sha256: createHash("sha256").update(contents).digest("hex") },
      room: { sourceSpaceId: null, sourceCapacity: 31, configuredCapacity: null },
      conflicts: [{ label: "Private reservation", visibility: "private", reference: null, status: null }],
    });
    expect(JSON.stringify(result)).not.toContain(privateDirectory);
    expect(JSON.stringify(result)).not.toMatch(/private-id|private-event|private-reference/);
  });

  it("returns unconfigured evidence when there is no configured file path", async () => {
    vi.stubEnv("TWENTYFIVE_LIVE_AVAILABILITY_FILE", undefined);

    const result = await queryRoomAvailability(query, { now });

    expect(result).toMatchObject({
      status: "unknown", reason: "source_unconfigured", requiresLiveRecheck: true, conflicts: [],
      source: { kind: "unavailable", method: "none", capturedAt: null, sha256: null, url: null },
    });
  });

  it("returns unreadable evidence without disclosing the configured file path", async () => {
    const result = await queryRoomAvailability(query, { now });

    expect(result).toMatchObject({ status: "unknown", reason: "source_unreadable", conflicts: [] });
    expect(JSON.stringify(result)).not.toContain(snapshotPath);
  });

  it("rejects a configured directory as an unavailable source", async () => {
    vi.stubEnv("TWENTYFIVE_LIVE_AVAILABILITY_FILE", privateDirectory);

    const result = await queryRoomAvailability(query, { now });

    expect(result).toMatchObject({ status: "unknown", reason: "source_unreadable", conflicts: [] });
    expect(JSON.stringify(result)).not.toContain(privateDirectory);
  });

  it.each(["{PRIVATE_BAD_JSON", JSON.stringify({ ...snapshot, scope: { ...snapshot.scope, complete: true } })])(
    "rejects malformed private content",
    async (contents) => {
      await writeFile(snapshotPath, contents);

      const result = await queryRoomAvailability(query, { now });

      expect(result).toMatchObject({ status: "unknown", reason: "source_invalid", conflicts: [] });
      expect(JSON.stringify(result)).not.toMatch(/PRIVATE_BAD_JSON|private-event/);
    },
  );

  it("rejects an oversized file before decoding its contents", async () => {
    await writeFile(snapshotPath, "{}");
    await truncate(snapshotPath, 2 * 1024 * 1024 + 1);

    const result = await queryRoomAvailability(query, { now });

    expect(result).toMatchObject({ status: "unknown", reason: "source_too_large", conflicts: [] });
  });

  it("returns live unavailable even when traceable snapshot evidence exists", async () => {
    await writeFile(snapshotPath, JSON.stringify(snapshot));

    const result = await queryRoomAvailability({ ...query, requireLive: true }, { now });

    expect(result).toMatchObject({
      status: "unknown", reason: "live_unavailable", requiresLiveRecheck: true, conflicts: [],
      source: { kind: "unavailable", capturedAt: null, sha256: null },
    });
  });
});

describe("configured room iCalendar fallback", () => {
  let folder: string;
  let primary: string;
  let fallback: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "room-ical-fallback-"));
    primary = join(folder, "primary.json");
    fallback = join(folder, "ical.json");
    vi.stubEnv("TWENTYFIVE_LIVE_AVAILABILITY_FILE", primary);
    vi.stubEnv("TWENTYFIVE_LIVE_ICAL_SNAPSHOT_FILE", fallback);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
  });

  const icalSnapshot = { ...snapshot, method: "ical_export", scope: { ...snapshot.scope, includesRequested: null } };

  it("preserves a primary source overlap when both sources have an overlap", async () => {
    await writeFile(primary, JSON.stringify(snapshot));
    await writeFile(fallback, JSON.stringify(icalSnapshot));
    expect(await queryRoomAvailability(query, { now })).toMatchObject({ status: "busy", source: { method: "its_csv" } });
  });

  it("surfaces a corroboratable feed overlap when the primary has no recorded conflict", async () => {
    await writeFile(primary, JSON.stringify({ ...snapshot, occurrences: [] }));
    await writeFile(fallback, JSON.stringify(icalSnapshot));
    expect(await queryRoomAvailability(query, { now })).toMatchObject({
      status: "busy", source: { method: "ical_export", url: null },
    });
  });

  it("does not substitute stale feed rows or downgrade an explicitly live request", async () => {
    await writeFile(fallback, JSON.stringify({ ...icalSnapshot, capturedAt: "2046-08-10T12:00:00Z" }));
    expect(await queryRoomAvailability(query, { now })).toMatchObject({ status: "unknown", reason: "snapshot_stale" });
    expect(await queryRoomAvailability({ ...query, requireLive: true }, { now })).toMatchObject({ status: "unknown", reason: "live_unavailable", source: { method: "none" } });
  });
});
