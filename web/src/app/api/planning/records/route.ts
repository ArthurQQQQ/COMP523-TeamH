import { requireAdmin } from "@/auth";
import { readPlanningJson } from "@/lib/planning-request";
import { changeSchedulingRecord, schedulingRecords } from "@/services/scheduling-records";
import { ServiceError } from "@/services/errors";

const headers = { "Cache-Control": "no-store" };
async function authorized() {
  try { return await requireAdmin(); }
  catch { throw new ServiceError("Scheduling authorization could not be checked. Try signing in again.", 500); }
}
export async function GET() {
  try {
    if (!(await authorized())) return Response.json({ error: "Administrator sign-in is required." }, { status: 403, headers });
    return Response.json(await schedulingRecords(), { headers });
  }
  catch { return Response.json({ error: "Scheduling records could not be loaded." }, { status: 500, headers }); }
}
export async function PUT(request: Request) {
  try {
    const actor = await authorized();
    if (!actor) return Response.json({ error: "Administrator sign-in is required." }, { status: 403, headers });
    return Response.json(await changeSchedulingRecord(await readPlanningJson(request), actor), { headers });
  }
  catch (error) { return Response.json({ error: error instanceof ServiceError ? error.message : "The record could not be saved. Check its ID and any duplicate email." }, { status: error instanceof ServiceError ? error.status : 400, headers }); }
}
