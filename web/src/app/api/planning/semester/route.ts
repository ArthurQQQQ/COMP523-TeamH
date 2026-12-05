import { z } from "zod";
import { requireAdmin } from "@/auth";
import { readPlanningJson } from "@/lib/planning-request";
import { ServiceError } from "@/services/errors";
import { parseSemesterCsv } from "@/lib/semester-csv";
import type { SemesterRequest } from "@/lib/semester-planner";
import { SEMESTER_PLANNING_TOOL } from "@/lib/semester-planning-tool";
import { previewSemesterPlan } from "@/services/semester-planning";

const PreviewBody = z.object({ csv: z.string().min(1).max(100_000), policy: z.enum(["balanced", "continuity", "teaching-continuity", "historical-evidence"]).optional() }).strict();

/** The public description contains no schedule data or credentials. */
export async function GET() {
  return Response.json({ tool: SEMESTER_PLANNING_TOOL });
}

/** Admin-only, read-only planning tool. No calendar/Sheets write or reservation code is called. */
export async function POST(request: Request) {
  let input: unknown;
  try {
    if (!(await requireAdmin())) {
      return Response.json({ error: "Sign in as an authorized administrator to preview a semester plan." }, { status: 403 });
    }
    input = await readPlanningJson(request);
  } catch (error) {
    return Response.json({ error: error instanceof ServiceError ? error.message : "The semester preview is unavailable. No rooms were reserved." }, { status: error instanceof ServiceError ? error.status : 500 });
  }
  const body = PreviewBody.safeParse(input);
  if (!body.success || new TextEncoder().encode(body.data.csv).length > 100_000) {
    return Response.json({ error: "Provide a CSV draft of at most 100 KB." }, { status: 400 });
  }

  let requests: SemesterRequest[];
  try {
    requests = parseSemesterCsv(body.data.csv);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Invalid semester CSV." }, { status: 400 });
  }

  try {
    return Response.json(body.data.policy ? await previewSemesterPlan(requests, body.data.policy) : await previewSemesterPlan(requests), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof ServiceError ? error.message : "The stored schedule could not be checked. No rooms were reserved; refresh the schedule and try again." }, { status: error instanceof ServiceError ? error.status : 500, headers: { "Cache-Control": "no-store" } });
  }
}
