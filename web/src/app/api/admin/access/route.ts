import { requireWorkspaceAdministrator } from "@/auth";
import { readPlanningJson } from "@/lib/planning-request";
import { changeWorkspaceAccess, listWorkspaceAccess } from "@/services/workspace-access";
import { ServiceError } from "@/services/errors";

const headers = { "Cache-Control": "no-store" };
const forbidden = () => Response.json({ error: "Workspace administrator access is required." }, { status: 403, headers });
const failed = (error: unknown) => Response.json({ error: error instanceof ServiceError ? error.message : "Account permissions could not be processed. Reload the records and try again." }, { status: error instanceof ServiceError ? error.status : 500, headers });

export async function GET() {
  try {
    if (!(await requireWorkspaceAdministrator())) return forbidden();
    return Response.json(await listWorkspaceAccess(), { headers });
  } catch (error) { return failed(error); }
}

export async function PUT(request: Request) {
  try {
    const actorEmail = await requireWorkspaceAdministrator();
    if (!actorEmail) return forbidden();
    return Response.json(await changeWorkspaceAccess(await readPlanningJson(request), actorEmail), { headers });
  } catch (error) { return failed(error); }
}
