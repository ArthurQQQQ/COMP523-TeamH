"use server";

import { headers } from "next/headers";
import { demoSessionRequestAllowed } from "@/lib/demo-accounts";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceAccess } from "@/auth";
import { parseTime } from "@/lib/scheduling";
import { decideBookingRequest, retryRequestCalendar, submitBookingRequest } from "@/services/booking-requests";
import { ServiceError } from "@/services/errors";

function formMinute(value: FormDataEntryValue | null) {
  try { return typeof value === "string" ? parseTime(value) : NaN; } catch { return NaN; }
}

export async function submitRequest(form: FormData) {
  const access = await requireWorkspaceAccess();
  let notice = "submitted";
  try {
    await submitBookingRequest(access, {
      submissionKey: form.get("submissionKey"), roomId: form.get("roomId"), title: form.get("title"),
      date: form.get("date"), startMinute: formMinute(form.get("startTime")), endMinute: formMinute(form.get("endTime")),
    });
  } catch (error) {
    if (!(error instanceof ServiceError)) throw error;
    notice = error.status === 403 ? "denied" : "invalid";
  }
  revalidatePath("/booking-requests");
  redirect("/booking-requests?notice=" + notice);
}

export async function decideRequest(form: FormData) {
  const access = await requireWorkspaceAccess();
  const decision = form.get("decision");
  let loopbackPilot = false;
  if (process.env.BOOKING_REQUEST_PILOT_ENABLED === "true") {
    const incoming = await headers();
    try {
      loopbackPilot = demoSessionRequestAllowed(new Request("http://" + incoming.get("host"), { headers: incoming }));
    } catch { /* A malformed or missing host is not a pilot request. */ }
  }
  let notice = "reviewed";
  try {
    const id = String(form.get("id"));
    if (decision === "RETRY") await retryRequestCalendar(access, id, loopbackPilot);
    else if (decision === "APPROVE_LOCAL" || decision === "APPROVE_PUBLISH") await decideBookingRequest(access, id, "APPROVED", decision === "APPROVE_PUBLISH", loopbackPilot);
    else if (decision === "DECLINED") await decideBookingRequest(access, id, "DECLINED");
    else throw new ServiceError("Invalid decision.");
  } catch (error) {
    if (!(error instanceof ServiceError)) throw error;
    notice = error.status === 403 ? "denied" : error.status === 409 ? "conflict" : "invalid";
  }
  revalidatePath("/");
  revalidatePath("/booking-requests");
  redirect("/booking-requests?notice=" + notice);
}
