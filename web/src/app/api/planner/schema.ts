import { z } from "zod";
import { parseTerm } from "@/lib/plan";
import { isISODate } from "@/lib/planner-validation";
import { Weekday } from "../bookings/schema";

const date = z.string().refine(isISODate, "Use a valid calendar date (YYYY-MM-DD).");
const term = z.string().transform((s, ctx) => parseTerm(s) ?? (ctx.addIssue({ code: "custom", message: 'Term must look like "2027SP" or "Spring 2027".' }), z.NEVER));

export const SectionBody = z.object({
  term,
  code: z.string().trim().toUpperCase().transform((s) => s.replace(/^([A-Z]+)\s*(\d)/, "$1 $2")),
  section: z.string().trim().min(1).max(10),
  title: z.string().trim().min(1).max(200),
  instructorName: z.string().max(200).nullable().optional().transform((v) => v ?? null),
  expectedEnrollment: z.number().int().min(0).max(2000),
  roomId: z.string().nullable(),
  campusRoom: z.string().trim().max(60).nullable().optional().transform((v) => v || null),
  days: z.array(Weekday).min(1),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(1).max(1440),
  startDate: date,
  endDate: date,
  planStatus: z.enum(["DRAFT", "CONFIRMED", "CHANGE_REQUESTED", "IN_25LIVE"]),
  planNote: z.string().max(2000).nullable().optional().transform((v) => v ?? null),
  /** Only check: conflicts, capacity, and differences from 25Live. */
  dryRun: z.boolean().optional(),
}).refine((value) => value.startDate <= value.endDate, { message: "The last class day is before the first.", path: ["endDate"] });

export const CopyBody = z.object({ from: term, to: term, startDate: date, endDate: date, keepRooms: z.boolean() })
  .refine((value) => value.startDate < value.endDate, { message: "The last class day must be after the first.", path: ["endDate"] });

export const ImportBody = z.object({
  term,
  text: z.string().min(1).max(500_000),
  startDate: date.optional(),
  endDate: date.optional(),
  dryRun: z.boolean().optional(),
}).refine((value) => !value.startDate || !value.endDate || value.startDate <= value.endDate, { message: "The last class day is before the first.", path: ["endDate"] });

export const ConnectedPlanBody = z.strictObject({
  term, startDate: date.optional(), endDate: date.optional(),
  previewToken: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
}).refine(value => !value.startDate || !value.endDate || value.startDate <= value.endDate, { message: "The last class day is before the first.", path: ["endDate"] });

export const RequestBody = z.object({ ids: z.array(z.string()).min(1).max(500), markRequested: z.boolean().optional() });

export const DeleteTermBody = z.object({ term });

export const TermCalendarBody = z.strictObject({ term, dryRun: z.boolean().optional(), includeRoomHolds: z.boolean().optional() });
