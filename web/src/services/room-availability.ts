import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import {
  AvailabilitySnapshotSchema,
  evaluateAvailabilitySnapshot,
  RoomAvailabilityQuerySchema,
  type RoomAvailabilityEvidence,
  type RoomAvailabilityQuery,
} from "@/lib/room-availability";

const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;

async function readSnapshot(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile()) return { error: "source_unreadable" } as const;
    if (info.size > MAX_SNAPSHOT_BYTES) return { error: "source_too_large" } as const;

    // The byte limit also applies if the file grows after stat().
    const buffer = Buffer.allocUnsafe(MAX_SNAPSHOT_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size);
      if (bytesRead === 0) break;
      size += bytesRead;
    }
    if (size > MAX_SNAPSHOT_BYTES) return { error: "source_too_large" } as const;

    return { bytes: buffer.subarray(0, size) } as const;
  } finally {
    await file.close();
  }
}

export async function queryRoomAvailability(
  input: RoomAvailabilityQuery,
  { now = new Date() }: { now?: Date } = {},
): Promise<RoomAvailabilityEvidence> {
  const query = RoomAvailabilityQuerySchema.parse(input);
  const path = process.env.TWENTYFIVE_LIVE_AVAILABILITY_FILE?.trim();
  if (query.requireLive || !path) return evaluateAvailabilitySnapshot(query, null, { now });

  let read: Awaited<ReturnType<typeof readSnapshot>>;
  try {
    read = await readSnapshot(path);
  } catch {
    return evaluateAvailabilitySnapshot(query, null, { now, unavailableReason: "source_unreadable" });
  }
  if (read.error) {
    return evaluateAvailabilitySnapshot(query, null, { now, unavailableReason: read.error });
  }

  let content: unknown;
  try {
    content = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read.bytes));
  } catch {
    return evaluateAvailabilitySnapshot(query, null, { now, unavailableReason: "source_invalid" });
  }
  const snapshot = AvailabilitySnapshotSchema.safeParse(content);
  if (!snapshot.success) return evaluateAvailabilitySnapshot(query, null, { now, unavailableReason: "source_invalid" });

  const sha256 = createHash("sha256").update(read.bytes).digest("hex");
  return evaluateAvailabilitySnapshot(query, snapshot.data, { now, sha256 });
}
