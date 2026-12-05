import { requireAdmin } from "@/auth";
import { reviewScheduleConflicts } from "@/services/conflict-review";

const headers = { "Cache-Control": "no-store" };
export async function GET(request: Request) {
  try {
    if (!(await requireAdmin())) return Response.json({ error: "Scheduling staff sign-in is required." }, { status: 403, headers });
    if (new URL(request.url).search) return Response.json({ error: "Conflict alerts review the complete loaded schedule; no query fields are accepted." }, { status: 400, headers });
    return Response.json(await reviewScheduleConflicts(), { headers });
  } catch {
    return Response.json({ error: "Conflict alerts could not be refreshed. Your previous result may be out of date." }, { status: 500, headers });
  }
}
