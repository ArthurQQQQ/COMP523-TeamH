import { z } from "zod";
import { RoomAvailabilityQuerySchema } from "./room-availability";

export const CONFLICT_CASE_NOTE_LIMIT = 240;

const id = z.string().trim().min(1).max(160).regex(/^[\w-]+$/u);
const note = z.string().trim().max(CONFLICT_CASE_NOTE_LIMIT)
  .refine((value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))
  .transform((value) => value.replace(/\s+/gu, " ") || undefined)
  .optional();

const subject = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("course"), courseId: id, preferredRoomId: id.optional() }),
  RoomAvailabilityQuerySchema.safeExtend({
    kind: z.literal("room"), requestedOutcome: z.enum(["ALTERNATIVES", "VERIFY"]).optional(),
  }),
]);

export const ConflictCaseSubmissionSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("preview"), subject, note }),
  z.strictObject({ mode: z.literal("submit"), subject, note, submissionKey: z.uuid(), previewToken: z.string().regex(/^[a-f0-9]{64}$/u) }),
]);

export const ConflictCaseResolutionSchema = z.strictObject({
  id, status: z.literal("RESOLVED"), resolutionNote: note,
});

export const ConflictCaseMeetingFilter = id;
export type ConflictCaseSubject = z.infer<typeof subject>;
export type ConflictCaseSubmission = z.infer<typeof ConflictCaseSubmissionSchema>;

export interface ConflictCaseReport {
  subject: string;
  issue: string;
  requestedAction: string;
  note?: string;
}

export interface ConflictCasePreview {
  report: ConflictCaseReport;
  previewToken: string;
  canSuggestAlternatives: boolean;
}

export interface ConflictCaseReceipt {
  id: string;
  status: "OPEN" | "RESOLVED";
  createdAt: string;
  report: ConflictCaseReport;
  reused: boolean;
}

export interface ConflictCaseSummary extends Omit<ConflictCaseReceipt, "reused"> {
  resolvedAt: string | null;
  room: string;
  date: string;
  term: string | null;
  meetingId: string | null;
  preferredRoomId: string | null;
  requestedBy?: string;
  resolutionNote?: string | null;
}
