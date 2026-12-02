import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "./errors";

const status = z.enum(["PENDING", "CONFIRMED", "REJECTED"]);
const Input = z.object({
  id: z.string().trim().min(1).max(160),
  reviewStatus: status,
  reviewNote: z.string().trim().max(2_000),
  expectedStatus: status,
  expectedReviewedAt: z.iso.datetime({ offset: true }).nullable(),
}).strict().refine((body) => body.reviewStatus === "PENDING" || body.reviewNote.length > 0, "Record the evidence or reason for confirming or rejecting a source.");

export type HistoricalReviewInput = z.infer<typeof Input>;
export interface HistoricalReviewResult {
  id: string;
  reviewStatus: HistoricalReviewInput["reviewStatus"];
  reviewedBy: string;
  reviewedAt: string;
  reviewNote: string | null;
}

const stale = () => new ServiceError("This source was reviewed by someone else. Reload history and review the current version before saving.", 409);

/** Review metadata only. Source identity, raw observations, and planning-draft kind stay intact. */
export async function reviewHistoricalEvidence(input: unknown, actor: string, now = new Date()): Promise<HistoricalReviewResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) throw new ServiceError("Choose one source, a valid review decision, a note up to 2,000 characters, and its current review version. Confirming or rejecting requires a note.", 400);
  if (!actor.trim() || actor.length > 320) throw new ServiceError("An authenticated scheduling reviewer is required.", 403);
  if (!Number.isFinite(now.getTime())) throw new ServiceError("The review timestamp is unavailable.", 500);
  const body = parsed.data;
  const expectedReviewedAt = body.expectedReviewedAt ? new Date(body.expectedReviewedAt) : null;
  return prisma.$transaction(async (database) => {
    const current = await database.historicalCourseEvidence.findUnique({ where: { id: body.id } });
    if (!current) throw new ServiceError("The historical source record was not found.", 404);
    if (current.reviewStatus !== body.expectedStatus || (current.reviewedAt?.getTime() ?? null) !== (expectedReviewedAt?.getTime() ?? null)) throw stale();
    // A repeated decision within one millisecond must still invalidate older clients.
    const reviewedAt = new Date(Math.max(now.getTime(), (current.reviewedAt?.getTime() ?? -1) + 1));
    const reviewNote = body.reviewNote || null;
    const changed = await database.historicalCourseEvidence.updateMany({
      where: { id: body.id, reviewStatus: body.expectedStatus, reviewedAt: expectedReviewedAt },
      data: { reviewStatus: body.reviewStatus, reviewedBy: actor, reviewedAt, reviewNote },
    });
    if (changed.count !== 1) throw stale();
    await database.accessAudit.create({ data: {
      actorEmail: actor, action: "HISTORICAL_EVIDENCE_REVIEWED",
      details: {
        recordId: current.id,
        source: { name: current.sourceName, url: current.sourceUrl, hash: current.sourceHash, row: current.sourceRow, term: current.term, kind: current.evidenceKind },
        before: { reviewStatus: current.reviewStatus, reviewedBy: current.reviewedBy, reviewedAt: current.reviewedAt?.toISOString() ?? null, reviewNote: current.reviewNote },
        after: { reviewStatus: body.reviewStatus, reviewedBy: actor, reviewedAt: reviewedAt.toISOString(), reviewNote },
      },
    } });
    return { id: current.id, reviewStatus: body.reviewStatus, reviewedBy: actor, reviewedAt: reviewedAt.toISOString(), reviewNote };
  });
}
