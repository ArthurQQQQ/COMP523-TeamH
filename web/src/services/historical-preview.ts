import { z } from "zod";
import { normalizeHistoryCourseCode } from "@/lib/course-history-identity";
import { isSingleHistoricalInstructorName } from "@/lib/historical-evidence";
import { validateSemesterRequests, type SemesterRequest } from "@/lib/semester-planner";
import { WEEKDAYS } from "@/lib/scheduling";
import { getHistoricalEvidence } from "./historical-evidence";
import { previewSemesterPlan, type SemesterPreview } from "./semester-planning";
import { ServiceError } from "./errors";

const Input = z.object({
  recordId: z.string().trim().min(1).max(128),
  targetTerm: z.string().regex(/^\d{4}(SP|SU|FA)$/u),
  courseCode: z.string().trim().min(1).max(40).nullish(),
  enrollment: z.number().int().min(1).max(10_000),
  days: z.array(z.enum(WEEKDAYS)).min(1).max(7).refine((days) => new Set(days).size === days.length),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(1).max(1440),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
  usePendingHistory: z.boolean(),
}).strict();

function termOrder(term: string): number {
  const match = /^(\d{4})(SP|SU|FA)$/u.exec(term);
  if (!match) throw new ServiceError("The historical source needs a supported, recorded term.", 400);
  return Number(match[1]) * 3 + ["SP", "SU", "FA"].indexOf(match[2]);
}

/** A source selects a subject and teacher; only the caller supplies the new schedule. */
export async function previewHistoricalCourse(input: unknown, now = new Date()): Promise<SemesterPreview> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) throw new ServiceError("Choose a historical record and explicitly provide a future term, dates, weekdays, times, enrollment and history policy.", 400);
  const body = parsed.data;
  if (body.startDate.slice(0, 4) !== body.targetTerm.slice(0, 4) || body.endDate.slice(0, 4) !== body.targetTerm.slice(0, 4)) {
    throw new ServiceError("The new meeting dates must be in the target term's calendar year.", 400);
  }
  // Broad season checks catch obvious contradictions; they are not an official
  // term calendar and do not establish which dates are actual teaching days.
  const seasonMonths: Record<string, readonly [number, number]> = { SP: [1, 5], SU: [5, 8], FA: [8, 12] };
  const [firstMonth, lastMonth] = seasonMonths[body.targetTerm.slice(4)];
  if ([body.startDate, body.endDate].some((date) => Number(date.slice(5, 7)) < firstMonth || Number(date.slice(5, 7)) > lastMonth)) {
    throw new ServiceError("Choose dates consistent with the term season: spring January–May, summer May–August, or fall August–December. Confirm the actual university teaching calendar separately.", 400);
  }
  if (!Number.isFinite(now.getTime())) throw new ServiceError("The current planning reference date is unavailable.", 500);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  if (body.startDate < today) throw new ServiceError("Choose a new meeting schedule starting today or later. Historical backtesting is not a new-term room proposal.", 400);
  const record = await getHistoricalEvidence(body.recordId);
  if (record.reviewStatus === "REJECTED" || record.evidenceKind !== "published_course_schedule") {
    throw new ServiceError("Choose a published course record. Rejected evidence and tentative planning artifacts are available for inspection only.", 400);
  }
  if (termOrder(body.targetTerm) <= termOrder(record.term)) throw new ServiceError("Choose a target term later than the historical source term.", 400);
  if (!isSingleHistoricalInstructorName(record.instructorName)) throw new ServiceError("Confirm one named instructor before previewing this source. Placeholder names and co-taught records require individual teacher identities and conflict checks.", 400);
  const aliases = [...new Set([record.courseCode, ...(record.courseAliases ?? [])].flatMap((value) => {
    const code = normalizeHistoryCourseCode(value);
    return code ? [code] : [];
  }))];
  const selectedCode = body.courseCode ? normalizeHistoryCourseCode(body.courseCode) : aliases.length === 1 ? aliases[0] : null;
  if (!selectedCode || !aliases.includes(selectedCode)) throw new ServiceError("Choose one exact course code or recorded combined-section alias from this historical source.", 400);
  const request: SemesterRequest = {
    id: `history-draft:${record.id}:${body.targetTerm}`,
    title: record.title,
    courseCode: selectedCode,
    courseTopic: record.title,
    instructorName: record.instructorName!,
    term: body.targetTerm,
    enrollment: body.enrollment,
    days: body.days,
    startMinute: body.startMinute,
    endMinute: body.endMinute,
    startDate: body.startDate,
    endDate: body.endDate,
  };
  try { validateSemesterRequests([request]); }
  catch (error) { throw new ServiceError(error instanceof Error ? error.message : "Invalid new meeting schedule.", 400); }
  // Do not pass the old Class Number, source room preference, or occupancy-release authority.
  return previewSemesterPlan([request], body.usePendingHistory ? "historical-evidence" : "teaching-continuity");
}
