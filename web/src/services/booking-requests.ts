import { pilotTarget } from "@/integrations/google-calendar/request-pilot";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { toDateString } from "@/lib/scheduling";
import { approvedRequestRooms, requestCalendarMode, syncRequestCalendar } from "./booking-request-calendar";
import { createLockedBooking } from "./bookings";
import { ServiceError } from "./errors";
import { withRoomOccupancyWrite } from "./occupancy-write";
import type { WorkspaceAccess } from "./workspace-access";

const submission = z.object({
  submissionKey: z.uuid(), roomId: z.string().min(1).max(160), title: z.string().trim().min(1).max(200),
  date: z.iso.date(), startMinute: z.number().int().min(0).max(1439), endMinute: z.number().int().min(1).max(1439),
}).strict().refine(value => value.endMinute > value.startMinute);

export function reviewsBookingRequests(access: WorkspaceAccess) {
  return access.role === "ADMIN" || access.role === "SCHEDULER";
}

export async function submitBookingRequest(access: WorkspaceAccess | null, input: unknown) {
  if (access?.role !== "VIEWER") throw new ServiceError("An approved viewer account is required to submit a student request.", 403);
  const parsed = submission.safeParse(input);
  if (!parsed.success) throw new ServiceError("Choose one room, a title, a valid date and a time range ending later that day.");
  const { submissionKey, date, ...fields } = parsed.data;
  if (!await prisma.room.findFirst({ where: { id: fields.roomId, name: { in: approvedRequestRooms() } }, select: { id: true } })) throw new ServiceError("This room does not accept student booking requests.", 400);
  const request = await prisma.bookingRequest.upsert({
    where: { requestedBy_submissionKey: { requestedBy: access.email, submissionKey } },
    update: { submissionKey }, create: { ...fields, date: new Date(date), submissionKey, requestedBy: access.email },
  });
  if (request.roomId !== fields.roomId || request.title !== fields.title || toDateString(request.date) !== date ||
    request.startMinute !== fields.startMinute || request.endMinute !== fields.endMinute) {
    throw new ServiceError("This form was already submitted with different details. Reload before submitting another request.", 409);
  }
  return request.id;
}

export async function listBookingRequests(access: WorkspaceAccess) {
  const staff = reviewsBookingRequests(access);
  return prisma.bookingRequest.findMany({
    where: staff ? {} : { requestedBy: access.email },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    include: { room: { select: { name: true } }, reservation: { select: { status: true } } },
  });
}

export async function decideBookingRequest(access: WorkspaceAccess | null, id: string, decision: "APPROVED" | "DECLINED", publishCalendar = false, loopbackPilot = false) {
  if (!access || !reviewsBookingRequests(access)) throw new ServiceError("Scheduling staff approval is required.", 403);
  if (decision !== "APPROVED" && decision !== "DECLINED") throw new ServiceError("Choose approve or decline.");
  const target = await prisma.bookingRequest.findUnique({ where: { id }, select: { roomId: true } });
  if (!target) throw new ServiceError("Request not found.", 404);
  const publish = await withRoomOccupancyWrite([target.roomId], async database => {
    const request = await database.bookingRequest.findUniqueOrThrow({ where: { id }, include: { room: true } });
    if (request.status === decision) return false;
    if (request.status !== "PENDING") throw new ServiceError("This request has already been decided.", 409);
    if (decision === "APPROVED" && !approvedRequestRooms().includes(request.room.name)) throw new ServiceError("The department no longer accepts requests for this room.", 403);
    const booking = decision === "APPROVED" ? await createLockedBooking(database, {
      roomId: request.roomId, title: request.title, startDate: toDateString(request.date),
      startMinute: request.startMinute, endMinute: request.endMinute,
    }, { actor: access.email }) : null;
    const pilot = booking && publishCalendar ? pilotTarget(request, loopbackPilot && access.source === "development" && access.email === "demo@localhost.invalid") : null;
    const publicationMode = pilot ? "pilot" : booking && publishCalendar ? requestCalendarMode() : null;
    await database.bookingRequest.update({ where: { id }, data: {
      publishCalendar: Boolean(publicationMode),
      targetCalendarId: pilot ?? (publicationMode ? request.room.googleCalendarId : null),
      targetMode: publicationMode,
      calendarResult: booking && !publicationMode ? "LOCAL" : null,
      status: decision, decidedAt: new Date(), decidedBy: access.email, reservationId: booking?.id,
    } });
    return Boolean(publicationMode);
  });
  if (publish) await syncRequestCalendar(id, loopbackPilot);
}

export async function retryRequestCalendar(access: WorkspaceAccess | null, id: string, loopbackPilot = false) {
  if (!access || !reviewsBookingRequests(access)) throw new ServiceError("Scheduling staff approval is required.", 403);
  return syncRequestCalendar(id, loopbackPilot && access.source === "development" && access.email === "demo@localhost.invalid");
}
