import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireWorkspaceAccess } from "@/auth";
import CampusBookingLinks from "@/components/CampusBookingLinks";
import { selectedBookingPilot } from "@/integrations/google-calendar/request-pilot";
import { prisma } from "@/lib/prisma";
import { formatTimeRange, toDateString } from "@/lib/scheduling";
import { approvedRequestRooms, requestCalendarMode } from "@/services/booking-request-calendar";
import { listBookingRequests, reviewsBookingRequests } from "@/services/booking-requests";
import { decideRequest, submitRequest } from "./actions";

const notices: Record<string, string> = {
  submitted: "Request received. Scheduling staff will review it.",
  reviewed: "Review complete. See the request status below.",
  invalid: "Check the room, date, title and time range, then submit again.",
  denied: "Your account does not have permission for that action.",
  conflict: "The room now has a scheduling conflict or another reviewer has already decided this request.",
};
const publication: Record<string, string> = {
  PILOT: "Published to the Google test calendar.", PILOT_CANCELLED: "The Google test calendar was unchanged by local cancellation.",
  GOOGLE: "Published to the room’s Google Calendar.", MOCK: "Published to the simulated room calendar.",
  LOCAL: "Approved locally. Calendar publication is disabled or no approved target is configured.",
  FAILED: "Calendar publication could not be verified. Staff can retry.", BUSY: "The room calendar is busy. Staff reconciliation is required.",
  REMOVED: "Calendar removal confirmed.",
};

const timeInput = /^([01]\d|2[0-3]):[0-5]\d$/u;

export default async function BookingRequests({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await requireWorkspaceAccess();
  if (!access) redirect("/");
  const staff = reviewsBookingRequests(access);
  const canPublish = staff && requestCalendarMode() !== null;
  if (!staff && access.role !== "VIEWER") redirect("/");
  const [requests, rooms, params] = await Promise.all([
    listBookingRequests(access),
    staff ? [] : prisma.room.findMany({ where: { name: { in: approvedRequestRooms() } }, orderBy: { name: "asc" }, select: { id: true, name: true, capacity: true } }),
    searchParams,
  ]);
  const notice = typeof params.notice === "string" && Object.hasOwn(notices, params.notice) ? notices[params.notice] : null;
  const selected = rooms.find(room => room.name === params.room);
  const date = z.iso.date().safeParse(params.date).data;
  const start = typeof params.start === "string" && timeInput.test(params.start) ? params.start : undefined;
  const end = typeof params.end === "string" && timeInput.test(params.end) ? params.end : undefined;
  const hasSlot = date && start && end && end > start;
  return <main className="view-panel mx-auto my-6 w-full max-w-3xl space-y-6 p-6 sm:p-9">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Link href="/" className="ui-button">Back to calendar</Link>
      {!staff && <a href="#my-requests" className="ui-button ui-button-subtle">My requests</a>}
    </div>
    <h1 className="text-3xl font-semibold tracking-tight">{staff ? "Review room requests" : "Request a room"}</h1>
    {notice && <p role="status" className="rounded-lg bg-[var(--pale-blue)] p-3">{notice}</p>}
    {!staff && (rooms.length ? <form action={submitRequest} className="grid gap-4">
      <p>Scheduling staff will review your request. All times are in New York.</p>
      <input type="hidden" name="submissionKey" value={randomUUID()}/>
      <label>Room <select className="ui-field mt-1" name="roomId" required defaultValue={selected?.id ?? ""}><option value="" disabled>Choose a room</option>{rooms.map(room => <option key={room.id} value={room.id}>{room.name} ({room.capacity} seats)</option>)}</select></label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label>Date <input className="ui-field mt-1" type="date" name="date" required defaultValue={date}/></label>
        <label>Start time <input className="ui-field mt-1" type="time" name="startTime" required defaultValue={hasSlot ? start : undefined}/></label>
        <label>End time <input className="ui-field mt-1" type="time" name="endTime" required defaultValue={hasSlot ? end : undefined}/></label>
      </div>
      <label>Event title <input className="ui-field mt-1" name="title" required maxLength={200}/></label>
      <button className="ui-button ui-button-primary justify-self-start">Submit room request</button>
    </form> : <p>No department rooms accept student requests here yet.</p>)}
    {!staff && <CampusBookingLinks />}
    <section id={staff ? undefined : "my-requests"} className="space-y-3"><h2 className="text-lg font-semibold">{staff ? "Request queue" : "My requests"}</h2>
      {!requests.length && <p>No requests yet.</p>}
      {requests.map(request => <article key={request.id} className="space-y-2 border-t border-[var(--rule)] py-3">
        <h3 className="font-semibold">{request.title}</h3>
        <p>{request.room.name} · {toDateString(request.date)} · {formatTimeRange(request.startMinute, request.endMinute)} (New York)</p>
        {staff && <p>Requested by {request.requestedBy}</p>}
        <p>{request.status === "PENDING" ? "Pending staff review" : request.status === "DECLINED" ? "Declined" : "Approved"}</p>
        {request.status === "APPROVED" && <p>{request.reservation?.status === "CANCELLED" && "Reservation cancelled locally. "}{publication[request.calendarResult ?? ""] ?? "Calendar publication has not been confirmed."}</p>}
        {staff && request.status === "APPROVED" && request.publishCalendar && !["GOOGLE", "MOCK", "PILOT", "PILOT_CANCELLED", "REMOVED"].includes(request.calendarResult ?? "") && <form action={decideRequest}>
          <input type="hidden" name="id" value={request.id}/>
          <button name="decision" value="RETRY" className="ui-button">Retry calendar sync</button>
        </form>}
        {staff && request.status === "PENDING" && <form action={decideRequest} className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={request.id}/>
          {canPublish && <button name="decision" value="APPROVE_PUBLISH" className="ui-button ui-button-primary">{selectedBookingPilot(request.id) ? "Approve and publish to Google test calendar" : "Approve and sync calendar"}</button>}
          <button name="decision" value="APPROVE_LOCAL" className="ui-button">Approve locally</button>
          <button name="decision" value="DECLINED" className="ui-button">Decline</button>
        </form>}
      </article>)}
    </section>
  </main>;
}
