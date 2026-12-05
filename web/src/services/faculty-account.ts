import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { WorkspaceAccess } from "./workspace-access";
import { ServiceError } from "./errors";
import { PreferredTimeWindows } from "@/lib/instructor-time-preferences";

const text = z.string().trim().min(1).max(160);
const preferenceChange = z.object({
  preferredRoomIds: z.array(text).max(50).refine((ids) => new Set(ids).size === ids.length),
  preferredBuilding: z.string().trim().max(500).nullable(),
  preferredTimeWindows: PreferredTimeWindows.optional(),
  requiredFeatures: z.array(text).max(50), notes: z.string().trim().max(2000).nullable(),
}).strict();

/** Only the profile linked by an administrator to this verified account is available here. */
export async function facultyAccount(access: WorkspaceAccess) {
  const [instructor, rooms, history] = await Promise.all([
    access.instructorId ? prisma.instructorProfile.findUnique({ where: { id: access.instructorId } }) : Promise.resolve(null),
    prisma.room.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    access.instructorId ? prisma.assignmentHistory.findMany({ where: { instructorId: access.instructorId }, include: { room: { select: { name: true } } }, orderBy: { recordedAt: "desc" }, take: 200 }) : Promise.resolve([]),
  ]);
  return { email: access.email, role: access.role, unit: access.unit, instructor, rooms, history,
    note: "Your linked profile and recorded teaching history only. App sign-in dates do not establish when you joined UNC. No verified history is not proof of being new." };
}

export async function changeOwnPreferences(input: unknown, access: WorkspaceAccess) {
  if (!access.instructorId || !["FACULTY", "SCHEDULER", "ADMIN"].includes(access.role)) throw new ServiceError("A linked faculty account is required to update your preferences.", 403);
  const parsed = preferenceChange.safeParse(input);
  if (!parsed.success) throw new ServiceError("Check your preferred rooms, building, equipment and notes.", 400);
  const data = parsed.data;
  if (await prisma.room.count({ where: { id: { in: data.preferredRoomIds } } }) !== data.preferredRoomIds.length) throw new ServiceError("Choose recorded rooms for your preferences.", 400);
  return prisma.$transaction(async (tx) => {
    const current = await tx.instructorProfile.findUnique({ where: { id: access.instructorId! } });
    if (!current) throw new ServiceError("The linked instructor record no longer exists. Contact a scheduler.", 404);
    const result = await tx.instructorProfile.update({ where: { id: current.id }, data: { ...data, preferredBuilding: data.preferredBuilding || null, notes: data.notes || null } });
    await tx.accessAudit.create({ data: { actorEmail: access.email, action: "OWN_PREFERENCES_UPDATED", targetEmail: access.email, details: { instructorId: current.id, preferredRoomIds: data.preferredRoomIds, preferredBuilding: data.preferredBuilding, requiredFeatures: data.requiredFeatures, ...(data.preferredTimeWindows ? { preferredTimeWindows: data.preferredTimeWindows } : {}) } } });
    return result;
  });
}
