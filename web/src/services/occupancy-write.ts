import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Serialize local occupancy decisions across processes. The callback must read
 * occupancy again using this transaction and save before it returns. Never run
 * Calendar/Sheets/network work here. External imports are separate ingestion.
 */
export async function withRoomOccupancyWrite<T>(
  roomIds: readonly (string | null | undefined)[],
  run: (database: Prisma.TransactionClient) => Promise<T>,
  entity?: { kind: "meeting" | "reservation"; id: string },
): Promise<T> {
  const keys = [...new Set(roomIds.filter((id): id is string => Boolean(id)))].sort();
  return prisma.$transaction(async (database) => {
    // Unassigned course edits have no room in common with a concurrent assignment.
    // Always acquire this entity lock before room locks, in every call site.
    if (entity) await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`comp523:${entity.kind}:${entity.id}`}, 0))`;
    for (const roomId of keys) {
      // executeRaw avoids decoding PostgreSQL's void advisory-lock return type.
      // Hash collisions merely serialize two unrelated rooms; they cannot admit a conflict.
      await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`comp523:room:${roomId}`}, 0))`;
    }
    return run(database);
  }, { isolationLevel: "ReadCommitted", maxWait: 5_000, timeout: 15_000 });
}
