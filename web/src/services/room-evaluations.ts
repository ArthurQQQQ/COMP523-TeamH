import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { summarizeRoomEvaluations, type RoomEvaluationHistory, type RoomEvaluationRecord } from "@/lib/room-evaluations";
import { ServiceError } from "./errors";

const id = z.string().trim().min(1).max(160);
const rating = z.number().int().min(1).max(5);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "Use a real observation date.");

export const RoomEvaluationInput = z.object({
  roomId: id,
  instructorId: id.nullable().optional(),
  term: z.string().regex(/^\d{4}(SP|SU|FA)$/).nullable().optional(),
  observedOn: date,
  overall: rating,
  equipment: rating.nullable().optional(),
  acoustics: rating.nullable().optional(),
  layout: rating.nullable().optional(),
  accessibility: rating.nullable().optional(),
  comment: z.string().trim().max(2000).nullable().optional(),
  source: z.string().trim().min(1).max(200),
  confirmed: z.boolean().default(false),
  supersedesId: id.nullable().optional(),
}).strict();

export async function roomEvaluationHistory(roomId?: string, instructorId?: string): Promise<RoomEvaluationHistory> {
  if (roomId && !id.safeParse(roomId).success) throw new ServiceError("Choose a valid room.", 400);
  const [rooms, instructors, raw] = await Promise.all([
    prisma.room.findMany({ where: roomId ? { id: roomId } : {}, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.instructorProfile.findMany({ where: instructorId ? { id: instructorId } : {}, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.roomEvaluation.findMany({ where: { ...(roomId ? { roomId } : {}), ...(instructorId ? { instructorId } : {}) }, include: { room: { select: { name: true } }, instructor: { select: { name: true } }, supersededBy: { select: { id: true } } }, orderBy: [{ observedOn: "desc" }, { createdAt: "desc" }], take: 50_001 }),
  ]);
  if (roomId && !rooms.length) throw new ServiceError("The room no longer exists.", 404);
  if (raw.length > 50_000) throw new ServiceError("The history is too large for one export. Select an individual room; no partial history was exported.", 400);
  const evaluations: RoomEvaluationRecord[] = raw.map((evaluation) => ({
    id: evaluation.id, roomId: evaluation.roomId, roomName: evaluation.room.name,
    instructorId: evaluation.instructorId, instructorName: evaluation.instructor?.name ?? null,
    term: evaluation.term, observedOn: evaluation.observedOn.toISOString().slice(0, 10), overall: evaluation.overall,
    equipment: evaluation.equipment, acoustics: evaluation.acoustics, layout: evaluation.layout,
    accessibility: evaluation.accessibility, comment: evaluation.comment, source: evaluation.source,
    confirmed: evaluation.confirmed, recordedBy: evaluation.recordedBy, createdAt: evaluation.createdAt.toISOString(), supersedesId: evaluation.supersedesId, isCurrent: !evaluation.supersededBy,
  }));
  return {
    generatedAt: new Date().toISOString(), scope: instructorId ? "own" : "workspace", rooms, instructors, evaluations, summaries: summarizeRoomEvaluations(rooms, evaluations),
    note: `${instructorId ? "Only your linked instructor observations are included. " : ""}Scores are dated observations, not booking-derived performance. Averages use only current confirmed observations; missing dimensions stay unrecorded. Corrections and unconfirmed records remain in the export. Scores do not override capacity, equipment or availability rules.`,
  };
}

export async function recordRoomEvaluation(input: unknown, actorEmail: string, facultyInstructorId?: string) {
  const actor = z.string().email().safeParse(actorEmail.trim().toLowerCase());
  if (!actor.success) throw new ServiceError("A verified workspace identity is required.", 403);
  const parsed = RoomEvaluationInput.safeParse(input);
  if (!parsed.success) throw new ServiceError(parsed.error.issues.map((issue) => issue.message).join(" "), 400);
  const data = parsed.data;
  if (facultyInstructorId) {
    if (data.confirmed || (data.instructorId && data.instructorId !== facultyInstructorId)) throw new ServiceError("Faculty may submit only their own unconfirmed observations.", 403);
    data.instructorId = facultyInstructorId;
    data.confirmed = false;
  }
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  if (data.observedOn > today) throw new ServiceError("The observation date cannot be in the future.", 400);
  try {
    return await prisma.$transaction(async (tx) => {
      if (!(await tx.room.findUnique({ where: { id: data.roomId }, select: { id: true } }))) throw new ServiceError("Choose a recorded room.", 400);
      if (data.instructorId && !(await tx.instructorProfile.findUnique({ where: { id: data.instructorId }, select: { id: true } }))) throw new ServiceError("Choose a recorded instructor.", 400);
      if (data.supersedesId) {
        const previous = await tx.roomEvaluation.findUnique({ where: { id: data.supersedesId }, select: { id: true, roomId: true, instructorId: true, recordedBy: true, confirmed: true } });
        if (!previous || previous.roomId !== data.roomId) throw new ServiceError("A correction must refer to an existing observation for the same room.", 400);
        if (facultyInstructorId && (previous.instructorId !== facultyInstructorId || previous.recordedBy !== actor.data || previous.confirmed)) throw new ServiceError("Only your own unconfirmed observations can be corrected. Ask a scheduler to correct a confirmed record.", 403);
        const corrected = await tx.roomEvaluation.findUnique({ where: { supersedesId: data.supersedesId }, select: { id: true } });
        if (corrected) throw new ServiceError("This observation was already corrected. Reload and select its latest version.", 409);
      }
      return tx.roomEvaluation.create({ data: {
        roomId: data.roomId, instructorId: data.instructorId ?? null, term: data.term ?? null,
        observedOn: new Date(`${data.observedOn}T00:00:00Z`), overall: data.overall, equipment: data.equipment ?? null,
        acoustics: data.acoustics ?? null, layout: data.layout ?? null, accessibility: data.accessibility ?? null,
        comment: data.comment || null, source: data.source, confirmed: data.confirmed,
        recordedBy: actor.data, supersedesId: data.supersedesId ?? null,
      } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && ["P2002", "P2034"].includes(String(error.code))) {
      throw new ServiceError("Another administrator updated this observation. Reload before saving a correction.", 409);
    }
    throw error;
  }
}
