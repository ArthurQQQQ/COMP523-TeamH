import { requireWorkspaceAccess } from "@/auth";
import { readPlanningJson } from "@/lib/planning-request";
import { exportRoomEvaluationCsv } from "@/lib/room-evaluations";
import { recordRoomEvaluation, roomEvaluationHistory } from "@/services/room-evaluations";
import { ServiceError } from "@/services/errors";

const headers = { "Cache-Control": "no-store" };
const forbidden = () => Response.json({ error: "Sign in with scheduling access or a linked faculty account." }, { status: 403, headers });
const failed = (error: unknown) => Response.json({ error: error instanceof ServiceError ? error.message : "Room evaluation history could not be read or saved." }, { status: error instanceof ServiceError ? error.status : 500, headers });

export async function GET(request: Request) {
  try {
    const access = await requireWorkspaceAccess();
    if (!access || access.role === "VIEWER" || (access.role === "FACULTY" && !access.instructorId)) return forbidden();
    const url = new URL(request.url);
    const format = url.searchParams.get("format");
    if (format !== null && format !== "csv" && format !== "json") throw new ServiceError("Choose CSV or JSON export.", 400);
    const history = await roomEvaluationHistory(url.searchParams.get("roomId") ?? undefined, access.role === "FACULTY" ? access.instructorId! : undefined);
    if (!format) return Response.json(history, { headers });
    return new Response(format === "csv" ? exportRoomEvaluationCsv(history) : JSON.stringify(history, null, 2), {
      headers: { ...headers, "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${history.scope === "own" ? "my-room-feedback" : "room-evaluation"}-history-${history.generatedAt.slice(0, 10)}.${format}"` },
    });
  } catch (error) { return failed(error); }
}

export async function POST(request: Request) {
  try {
    const access = await requireWorkspaceAccess();
    if (!access || access.role === "VIEWER" || (access.role === "FACULTY" && !access.instructorId)) return forbidden();
    return Response.json(await recordRoomEvaluation(await readPlanningJson(request), access.email, access.role === "FACULTY" ? access.instructorId! : undefined), { status: 201, headers });
  } catch (error) { return failed(error); }
}
