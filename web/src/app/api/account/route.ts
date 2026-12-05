import { requireWorkspaceAccess } from "@/auth";
import { readPlanningJson } from "@/lib/planning-request";
import { facultyAccount, changeOwnPreferences } from "@/services/faculty-account";
import { ServiceError } from "@/services/errors";

const headers = { "Cache-Control": "no-store" };
const failure = (error: unknown) => Response.json({ error: error instanceof ServiceError ? error.message : "Your teaching profile could not be loaded or saved." }, { status: error instanceof ServiceError ? error.status : 500, headers });
export async function GET() {
  try {
    const access = await requireWorkspaceAccess();
    if (!access) return Response.json({ error: "Sign in with an approved university account." }, { status: 403, headers });
    return Response.json(await facultyAccount(access), { headers });
  } catch (error) { return failure(error); }
}
export async function PUT(request: Request) {
  try {
    const access = await requireWorkspaceAccess();
    if (!access) return Response.json({ error: "Sign in with an approved university account." }, { status: 403, headers });
    return Response.json(await changeOwnPreferences(await readPlanningJson(request), access), { headers });
  } catch (error) { return failure(error); }
}
