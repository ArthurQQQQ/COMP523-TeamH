import { createHash } from "node:crypto";
import { google } from "googleapis";
import { z } from "zod";
import { demoAccountsEnabled } from "@/lib/demo-accounts";
import type { CalendarEvent } from "@/lib/calendar-events";
import { ServiceError } from "@/services/errors";
import { calendarEventById, calendarIntervalIsFree } from "./live";

const name = "ScheduleSync — COMP523 Sandbox";
export const PILOT_ROOM = "FB007";
export const PILOT_TITLE = "ScheduleSync student booking test";
const secondaryId = /^[a-z0-9_+-]+@group\.calendar\.google\.com$/u;
const dedicatedEmail = /^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/u;

export const pilotEventId = (id: string) => createHash("sha256").update("booking-pilot:" + id).digest("hex");

export function selectedBookingPilot(id: string) {
  return demoAccountsEnabled() && process.env.BOOKING_REQUEST_PILOT_ENABLED === "true" &&
    Boolean(id) && id === process.env.BOOKING_REQUEST_PILOT_REQUEST_ID;
}

export function pilotTarget(request: { id: string; title: string; requestedBy: string; room: { name: string } }, loopback: boolean) {
  if (!selectedBookingPilot(request.id)) return null;
  const target = process.env.BOOKING_REQUEST_PILOT_CALENDAR_ID ?? "";
  if (!loopback || request.room.name !== PILOT_ROOM || request.title !== PILOT_TITLE ||
    request.requestedBy !== "student@localhost.invalid" || !secondaryId.test(target)) {
    throw new ServiceError("The selected test request does not match the local calendar pilot configuration.", 403);
  }
  return target;
}

/** Construct a client for one calendar and event. No user OAuth, default credentials, calendar discovery or deletion. */
export async function openBookingPilot(id: string, target: string, eventId: string) {
  if (!selectedBookingPilot(id) || !secondaryId.test(target) || target !== process.env.BOOKING_REQUEST_PILOT_CALENDAR_ID ||
    eventId !== pilotEventId(id)) throw new Error("Calendar pilot scope is unavailable.");
  const identity = z.object({ type: z.literal("service_account"), client_email: z.string(), private_key: z.string().min(1) })
    .safeParse(JSON.parse(process.env.BOOKING_REQUEST_PILOT_SERVICE_ACCOUNT_JSON ?? "null"));
  if (!identity.success || !dedicatedEmail.test(identity.data.client_email) ||
    identity.data.client_email !== process.env.BOOKING_REQUEST_PILOT_SERVICE_EMAIL) throw new Error("Calendar pilot identity is unavailable.");
  const auth = new google.auth.JWT({ email: identity.data.client_email, key: identity.data.private_key, scopes: [
    "https://www.googleapis.com/auth/calendar.calendars.readonly",
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/calendar.events.freebusy",
  ] });
  const api = google.calendar({ version: "v3", auth });
  const info = (await api.calendars.get({ calendarId: target, fields: "id,summary,timeZone" })).data;
  if (info.id !== target || info.summary !== name || info.timeZone !== "America/New_York") throw new Error("Calendar pilot target was not verified.");
  const assertTarget = (calendarId: string) => {
    if (calendarId !== target) throw new Error("Calendar pilot target mismatch.");
  };
  return {
    canWrite: true,
    async getEvent(calendarId: string, providerId: string) {
      assertTarget(calendarId);
      if (providerId !== eventId) throw new Error("Calendar pilot event mismatch.");
      return calendarEventById(api, target, eventId);
    },
    async isIntervalFree(calendarId: string, timeMin: string, timeMax: string) {
      assertTarget(calendarId);
      return calendarIntervalIsFree(api, target, timeMin, timeMax);
    },
    async insertEvent(calendarId: string, event: CalendarEvent) {
      assertTarget(calendarId);
      if (event.id !== eventId || event.summary !== PILOT_TITLE || event.location !== PILOT_ROOM ||
        event.recurrence?.length || event.attendees?.length) throw new Error("Calendar pilot event mismatch.");
      return (await api.events.insert({ calendarId: target, requestBody: {
        id: eventId, summary: PILOT_TITLE, location: PILOT_ROOM, start: event.start, end: event.end,
        // Inherit the private sandbox calendar's ACL so the restricted writer can read its own event.
        extendedProperties: event.extendedProperties, visibility: "default",
      }, sendUpdates: "none" })).data;
    },
  };
}
