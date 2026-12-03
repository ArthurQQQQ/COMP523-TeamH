import { z } from "zod";
import { configuredRooms } from "./rooms";
import { normalizeRoomName } from "./scheduling";

export const ROOM_AVAILABILITY_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_CONFLICTS = 12;

const date = z.iso.date();
const timestamp = z.iso.datetime({ offset: true });
const minute = z.number().int().min(0).max(1440);
const capacity = z.number().int().nonnegative();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const sourceMethod = z.enum(["browser_observation", "its_csv", "ical_export"]);
const availabilityStatus = z.enum(["busy", "no_conflict_in_snapshot", "unknown"]);

function text(max: number) {
  return z.string().trim().min(1).max(max).refine((value) => !/[\u0000-\u001f\u007f]/u.test(value));
}

function canonicalizeRoom(value: string) {
  const alias = value
    .replace(/^sitterson(?:\s+hall)?\s*/i, "SN")
    .replace(/^(?:fred\s+)?brooks(?:\s+building)?\s*/i, "FB")
    .replace(/^([a-z]{2,8})\s*-\s*\1(?=[\s-]*\d)/i, "$1");
  return normalizeRoomName(alias)
    .replace(/^(SN|FB)\1(?=\d)/, "$1")
    .replace(/^(SN|FB)(\d{2})([A-Z]?)$/, (_match, building, number, suffix) => `${building}0${number}${suffix}`);
}

const roomName = text(64)
  .transform(canonicalizeRoom)
  .pipe(z.string().regex(/^[A-Z]{2,8}\d{2,4}[A-Z]?$/));

function isOrderedInterval({ startMinute, endMinute }: { startMinute: number; endMinute: number }) {
  return startMinute < endMinute;
}

export const RoomAvailabilityQuerySchema = z.strictObject({
  room: roomName,
  date,
  startMinute: minute,
  endMinute: minute,
  requireLive: z.boolean(),
}).refine(isOrderedInterval, { path: ["endMinute"], message: "End time must follow start time" });

export type RoomAvailabilityQuery = z.infer<typeof RoomAvailabilityQuerySchema>;

const conflictCommon = z.strictObject({
  id: text(128),
  date,
  startMinute: minute,
  endMinute: minute,
  eventStartMinute: minute,
  eventEndMinute: minute,
  label: text(240),
  visibility: z.enum(["visible", "private", "unknown"]),
  status: text(80).nullable(),
  reference: text(500).nullable(),
});

function hasValidBlock(block: Pick<z.infer<typeof conflictCommon>, "startMinute" | "endMinute" | "eventStartMinute" | "eventEndMinute">) {
  const { startMinute, endMinute, eventStartMinute, eventEndMinute } = block;
  if (!isOrderedInterval(block) || eventStartMinute < startMinute || eventEndMinute > endMinute) return false;

  // A dated slice containing only a hold clamps the empty event intersection to midnight.
  const isHoldOnlySlice = eventStartMinute === eventEndMinute && (eventStartMinute === 0 || eventStartMinute === 1440);
  return eventStartMinute < eventEndMinute || isHoldOnlySlice;
}

const snapshotScope = z.strictObject({
  from: date,
  to: date,
  startMinute: minute,
  endMinute: minute,
  includesRequested: z.boolean().nullable(),
  complete: z.literal(false),
}).refine((scope) => scope.from <= scope.to && isOrderedInterval(scope), {
  message: "Invalid snapshot scope",
});

const snapshotRoom = z.strictObject({
  name: roomName,
  sourceName: text(120),
  sourceSpaceId: text(100).nullable(),
  capacity: capacity.nullable(),
});

export const AvailabilitySnapshotSchema = z.strictObject({
  version: z.literal(1),
  name: text(160),
  method: sourceMethod,
  sourceUrl: text(500).nullable(),
  capturedAt: timestamp,
  timezone: z.literal("America/New_York"),
  scope: snapshotScope,
  rooms: z.array(snapshotRoom).max(128),
  occurrences: z.array(conflictCommon.extend({ room: roomName })
    .refine(hasValidBlock, { message: "Invalid occurrence interval" })).max(10_000),
}).refine(({ rooms, occurrences, scope }) => {
  const names = new Set(rooms.map((room) => room.name));
  return names.size === rooms.length && occurrences.every((item) =>
    names.has(item.room) && scope.from <= item.date && item.date <= scope.to
  );
}, { message: "Occurrence room or date is outside the snapshot scope, or a room appears twice" });

export type AvailabilitySnapshot = z.infer<typeof AvailabilitySnapshotSchema>;

const unavailableReason = z.enum([
  "source_unconfigured",
  "source_unreadable",
  "source_invalid",
  "source_too_large",
  "live_unavailable",
]);
const unknownReason = unavailableReason.or(z.enum([
  "snapshot_stale",
  "room_not_in_snapshot",
  "outside_snapshot_scope",
  "snapshot_scope_unverified",
]));
const evidenceReason = unknownReason.or(z.enum(["snapshot_overlap", "no_recorded_conflict"]));
type UnavailableReason = z.infer<typeof unavailableReason>;
type EvidenceReason = z.infer<typeof evidenceReason>;

const neutralLabels = {
  private: "Private reservation",
  unknown: "Undisclosed reservation",
} as const;

const conflictSchema = conflictCommon
  .refine(hasValidBlock, { message: "Invalid conflict interval" })
  .refine((conflict) => conflict.visibility === "visible" || (
    /^redacted-[1-9]\d*$/.test(conflict.id) &&
    conflict.label === neutralLabels[conflict.visibility] &&
    conflict.status === null &&
    conflict.reference === null
  ), { message: "Undisclosed conflict contains identifying details" });

function isSafeSourceUrl(value: string) {
  if (!/^https?:\/\/[^/?#]/i.test(value) || /[\\\s]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username && !url.password && !url.search &&
      (!url.hash || /^#!?\/[\w/-]+$/.test(url.hash));
  } catch {
    return false;
  }
}

const availabilitySource = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("snapshot"),
    name: text(160),
    method: sourceMethod,
    capturedAt: timestamp,
    sha256: digest.nullable(),
    url: text(500).refine(isSafeSourceUrl).nullable(),
  }),
  z.strictObject({
    kind: z.literal("unavailable"),
    name: text(160),
    method: z.literal("none"),
    capturedAt: z.null(),
    sha256: z.null(),
    url: z.null(),
  }),
]);

export const RoomAvailabilityEvidenceSchema = z.strictObject({
  query: RoomAvailabilityQuerySchema,
  generatedAt: timestamp,
  status: availabilityStatus,
  requiresLiveRecheck: z.literal(true),
  source: availabilitySource,
  room: z.strictObject({
    name: roomName,
    sourceName: text(120).nullable(),
    sourceSpaceId: text(100).nullable(),
    sourceCapacity: capacity.nullable(),
    configuredCapacity: capacity.nullable(),
  }),
  coverage: z.strictObject({
    status: z.literal("unknown"),
    from: date.nullable(),
    to: date.nullable(),
    startMinute: minute.nullable(),
    endMinute: minute.nullable(),
    requestedIncluded: z.boolean().nullable(),
    reason: unknownReason.or(z.literal("partial_snapshot")),
  }),
  conflicts: z.array(conflictSchema).max(MAX_CONFLICTS),
  omittedConflicts: z.number().int().nonnegative(),
  reason: evidenceReason,
  warnings: z.array(text(240)).max(8),
});

export type RoomAvailabilityEvidence = z.infer<typeof RoomAvailabilityEvidenceSchema>;
type Conflict = RoomAvailabilityEvidence["conflicts"][number];
type Occurrence = AvailabilitySnapshot["occurrences"][number];

function projectConflict(occurrence: Occurrence, index: number): Conflict {
  const { id, date, startMinute, endMinute, eventStartMinute, eventEndMinute, label, visibility, status, reference } = occurrence;
  const interval = { date, startMinute, endMinute, eventStartMinute, eventEndMinute, visibility };
  if (visibility === "visible") return { ...interval, id, label, status, reference };
  return { ...interval, id: `redacted-${index + 1}`, label: neutralLabels[visibility], status: null, reference: null };
}

interface EvaluationOptions {
  now: Date;
  sha256?: string;
  unavailableReason?: UnavailableReason;
}

export function evaluateAvailabilitySnapshot(
  query: RoomAvailabilityQuery,
  snapshot: AvailabilitySnapshot | null,
  { now, sha256, unavailableReason }: EvaluationOptions,
): RoomAvailabilityEvidence {
  const age = snapshot ? now.getTime() - Date.parse(snapshot.capturedAt) : null;
  const invalidCapture = age !== null && (!Number.isFinite(age) || age < 0);
  const observed = query.requireLive || invalidCapture ? null : snapshot;
  const matchedRoom = observed?.rooms.find((room) => room.name === query.room);
  const sourceCapacity = matchedRoom?.capacity ?? null;
  const configuredCapacity = configuredRooms().get(query.room)?.capacity ?? null;
  const scope = observed?.scope;
  const url = observed?.sourceUrl;
  const source: RoomAvailabilityEvidence["source"] = observed ? {
    kind: "snapshot",
    name: observed.name,
    method: observed.method,
    capturedAt: observed.capturedAt,
    sha256: sha256 ?? null,
    url: observed.method !== "ical_export" && url && isSafeSourceUrl(url) ? url : null,
  } : { kind: "unavailable", name: "UNC 25Live", method: "none", capturedAt: null, sha256: null, url: null };

  function result(reason: EvidenceReason, conflicts: Conflict[] = [], omittedConflicts = 0): RoomAvailabilityEvidence {
    const status = reason === "snapshot_overlap" ? "busy" :
      reason === "no_recorded_conflict" ? "no_conflict_in_snapshot" : "unknown";
    return {
      query,
      generatedAt: now.toISOString(),
      status,
      requiresLiveRecheck: true,
      source,
      room: {
        name: query.room,
        sourceName: matchedRoom?.sourceName ?? null,
        sourceSpaceId: matchedRoom?.sourceSpaceId ?? null,
        sourceCapacity,
        configuredCapacity,
      },
      coverage: {
        status: "unknown",
        from: scope?.from ?? null,
        to: scope?.to ?? null,
        startMinute: scope?.startMinute ?? null,
        endMinute: scope?.endMinute ?? null,
        requestedIncluded: observed?.method === "ical_export" ? null : scope?.includesRequested ?? null,
        reason: reason === "snapshot_overlap" || reason === "no_recorded_conflict" ? "partial_snapshot" : reason,
      },
      reason,
      conflicts,
      omittedConflicts,
      warnings: [
        ...(observed?.method === "ical_export"
          ? ["iCalendar event times may omit pending requests, setup and takedown, related-space blocks and closures."]
          : []),
        ...(sourceCapacity !== null && configuredCapacity !== null && sourceCapacity !== configuredCapacity
          ? [`25Live source capacity (${sourceCapacity}) differs from configured capacity (${configuredCapacity}).`]
          : []),
      ],
    };
  }

  if (query.requireLive) return result("live_unavailable");
  if (invalidCapture) return result("source_invalid");
  if (!observed || !scope || age === null) return result(unavailableReason ?? "source_unconfigured");
  if (age > ROOM_AVAILABILITY_MAX_AGE_MS) return result("snapshot_stale");
  if (observed.rooms.length === 0) return result("snapshot_scope_unverified");
  if (!matchedRoom) return result("room_not_in_snapshot");
  if (query.date < scope.from || query.date > scope.to ||
      query.startMinute < scope.startMinute || query.endMinute > scope.endMinute) {
    return result("outside_snapshot_scope");
  }

  const overlaps = observed.occurrences.filter((item) =>
    item.room === query.room && item.date === query.date &&
    item.startMinute < query.endMinute && query.startMinute < item.endMinute
  ).sort((a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute);
  if (overlaps.length === 0) return result(observed.method === "ical_export" ? "snapshot_scope_unverified" : "no_recorded_conflict");

  return result(
    "snapshot_overlap",
    overlaps.slice(0, MAX_CONFLICTS).map(projectConflict),
    Math.max(0, overlaps.length - MAX_CONFLICTS),
  );
}

export function compactRoomAvailability({ status, query, source, conflicts, omittedConflicts }: RoomAvailabilityEvidence) {
  return {
    status,
    room: query.room,
    date: query.date,
    startMinute: query.startMinute,
    endMinute: query.endMinute,
    capturedAt: source.capturedAt,
    recordedConflicts: conflicts.length + omittedConflicts,
    omittedConflicts,
  };
}
