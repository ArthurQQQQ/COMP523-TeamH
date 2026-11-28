import { getSchedule } from "@/lib/schedule-data";
import { requireWorkspaceAccess } from "@/auth";

// GET /api/schedule?term=2026FA — FR-1, FR-3, FR-5, FR-6
export async function GET(request: Request) {
  if (!(await requireWorkspaceAccess())) return Response.json({ error: "Sign in with an approved university account." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  const term = new URL(request.url).searchParams.get("term") ?? undefined;
  return Response.json(await getSchedule(term), { headers: { "Cache-Control": "no-store" } });
}
