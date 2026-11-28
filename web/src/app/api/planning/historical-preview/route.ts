import { requireAdmin } from "@/auth";
import { readPlanningJson } from "@/lib/planning-request";
import { previewHistoricalCourse } from "@/services/historical-preview";
import { ServiceError } from "@/services/errors";

const headers = { "Cache-Control": "no-store" };

/** A source-backed draft only. This route cannot reserve, apply or sync a room. */
export async function POST(request: Request) {
  try {
    if (!(await requireAdmin())) return Response.json({ error: "Sign in with scheduling access to preview historical teaching evidence." }, { status: 403, headers });
    const input = await readPlanningJson(request);
    return Response.json(await previewHistoricalCourse(input), { headers });
  } catch (error) {
    return Response.json({ error: error instanceof ServiceError ? error.message : "The historical room draft is unavailable. No rooms were reserved." }, { status: error instanceof ServiceError ? error.status : 500, headers });
  }
}
