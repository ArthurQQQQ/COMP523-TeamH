import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { z } from "zod";
import { MAX_ICAL_BYTES, normalizeRoomICalendar, RoomICalendarMetadataSchema } from "./ical-export";

const FEED_HOSTS = new Set(["25live.collegenet.com", "25livepub.collegenet.com"]);
const FETCH_TIMEOUT_MS = 15_000;

function approvedFeedUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && FEED_HOSTS.has(url.hostname) && !url.port &&
        !url.username && !url.password && !url.hash && !/[\\\s]/u.test(value)) return url;
  } catch {
    // An invalid URL is handled like an unapproved URL.
  }
  return null;
}

const encodingSchema = z.enum(["utf-8", "iso-8859-1"]);
const sourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("file"),
    path: z.string().max(4096).refine(isAbsolute),
    capturedAt: z.iso.datetime({ offset: true }),
    encoding: encodingSchema.optional(),
  }),
  z.strictObject({ kind: z.literal("url"), url: z.string().max(4096) }),
]);
const configSchema = RoomICalendarMetadataSchema.omit({ capturedAt: true }).extend({ source: sourceSchema });

export async function readBoundedRegularFile(path: string, limit: number) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > limit) throw new Error("Expected a regular input file within the size limit.");
    const bytes = Buffer.allocUnsafe(limit + 1);
    let size = 0;
    while (size < bytes.length) {
      const { bytesRead } = await file.read(bytes, size, bytes.length - size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > limit) throw new Error("The input file exceeds its size limit.");
    return bytes.subarray(0, size);
  } finally {
    await file.close();
  }
}

async function fetchApprovedFeed(value: string, fetchFeed: typeof fetch) {
  const url = approvedFeedUrl(value);
  if (!url) throw new Error("The subscription URL must use HTTPS and an approved 25Live host.");
  let response: Response;
  try {
    response = await fetchFeed(url, {
      method: "GET",
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      headers: { Accept: "text/calendar" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new Error("The configured 25Live subscription could not be read.");
  }
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > MAX_ICAL_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw new Error("The subscription returned an HTTP error or exceeded the size limit.");
  }
  const charset = response.headers.get("content-type")?.match(/;\s*charset\s*=\s*(?:"([^"]+)"|([^;\s]+))/iu);
  const encoding = encodingSchema.safeParse((charset?.[1] ?? charset?.[2] ?? "utf-8").toLowerCase());
  if (!encoding.success) {
    await response.body.cancel().catch(() => {});
    throw new Error("The subscription declared an unsupported character encoding.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_ICAL_BYTES) throw new Error("The subscription exceeded the size limit.");
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
    throw new Error("The subscription response could not be read within the size and time limits.");
  } finally {
    reader.releaseLock();
  }
  const cacheAge = response.headers.get("age");
  if (cacheAge !== null && (!/^\d{1,9}$/u.test(cacheAge) || Number(cacheAge) > 86_400)) {
    throw new Error("The subscription returned an invalid or stale HTTP cache age.");
  }
  return { bytes: Buffer.concat(chunks, size), ageMs: Number(cacheAge) * 1000, encoding: encoding.data };
}

export async function importRoomICalendar(
  config: unknown,
  { now, fetchFeed = fetch }: { now?: Date; fetchFeed?: typeof fetch } = {},
) {
  const validated = configSchema.safeParse(config);
  if (!validated.success) throw new Error("The private iCalendar import configuration is invalid.");
  const { source, ...metadata } = validated.data;
  const loaded = source.kind === "file"
    ? { bytes: await readBoundedRegularFile(source.path, MAX_ICAL_BYTES), ageMs: 0, encoding: source.encoding ?? "utf-8" }
    : await fetchApprovedFeed(source.url, fetchFeed);
  const importedAt = now ?? new Date();
  const capturedAt = source.kind === "file" ? source.capturedAt : new Date(importedAt.getTime() - loaded.ageMs).toISOString();
  if (Date.parse(capturedAt) > importedAt.getTime()) throw new Error("The capture timestamp is in the future.");

  const decoded = loaded.encoding === "iso-8859-1"
    ? loaded.bytes.toString("latin1")
    : new TextDecoder("utf-8", { fatal: true }).decode(loaded.bytes);
  const result = normalizeRoomICalendar(decoded, { ...metadata, capturedAt });
  return { ...result, sha256: createHash("sha256").update(loaded.bytes).digest("hex") };
}
