import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { parseHistoricalEvidenceBundle } from "@/lib/historical-evidence";
import { ServiceError } from "./errors";

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  return JSON.stringify(value);
}

/** Atomically adds observations only. Reimport never overwrites source facts or review decisions. */
export async function importHistoricalEvidence(input: unknown, actor: string): Promise<{ total: number; created: number; unchanged: number }> {
  const identity = z.email().safeParse(actor.trim().toLowerCase());
  if (!identity.success) throw new ServiceError("A verified scheduler identity is required for the evidence import.", 403);
  let records: ReturnType<typeof parseHistoricalEvidenceBundle>;
  try { records = parseHistoricalEvidenceBundle(input); }
  catch { throw new ServiceError("The historical evidence bundle is invalid. Check its source metadata, pending status and unique rows.", 400); }
  try {
    return await prisma.$transaction(async (tx) => {
      const prior = await tx.historicalCourseEvidence.findMany({ where: { OR: [
        { id: { in: records.map((row) => row.id) } },
        ...records.map((row) => ({ sourceUrl: row.sourceUrl, sourceHash: row.sourceHash, sourceRow: row.sourceRow })),
      ] } });
      const existing = new Map(prior.map((row) => [row.id, row]));
      for (const row of records) {
        const sameSource = prior.find((old) => old.sourceUrl === row.sourceUrl && old.sourceHash === row.sourceHash && old.sourceRow === row.sourceRow);
        const old = existing.get(row.id);
        if ((sameSource && sameSource.id !== row.id) || (old && (old.sourceUrl !== row.sourceUrl || old.sourceHash !== row.sourceHash || old.sourceRow !== row.sourceRow || stableJson(old.rawEvidence) !== stableJson(row.rawEvidence)))) {
          throw new ServiceError("An imported record conflicts with immutable historical evidence. Review the source instead of overwriting it.", 409);
        }
      }
      const additions = records.filter((row) => !existing.has(row.id)).map((row) => ({ ...row, retrievedAt: new Date(row.retrievedAt), importedBy: identity.data }));
      if (additions.length) await tx.historicalCourseEvidence.createMany({ data: additions });
      const result = { total: records.length, created: additions.length, unchanged: records.length - additions.length };
      await tx.accessAudit.create({ data: { actorEmail: identity.data, action: "HISTORICAL_EVIDENCE_IMPORTED", details: result } });
      return result;
    }, { isolationLevel: "Serializable", timeout: 30_000 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && ["P2002", "P2034"].includes(String(error.code))) throw new ServiceError("Another import updated the evidence archive. Reload and retry the unchanged bundle.", 409);
    throw error;
  }
}
