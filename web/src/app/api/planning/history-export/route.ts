import { requireAdmin } from "@/auth";
import { teachingHistoryCsv, teachingHistoryExport } from "@/services/teaching-history-export";
import { ServiceError } from "@/services/errors";
const headers = { "Cache-Control": "no-store" };
export async function GET(request: Request) {
  try {
    if (!(await requireAdmin())) return Response.json({ error: "Scheduling staff sign-in is required." }, { status: 403, headers });
    const params = new URL(request.url).searchParams;
    if ([...params.keys()].some((key) => key !== "format") || params.getAll("format").length !== 1 || !["csv", "json"].includes(params.get("format")!)) throw new ServiceError("Choose CSV or JSON export.", 400);
    const format = params.get("format")!;
    const data = await teachingHistoryExport();
    return new Response(format === "csv" ? teachingHistoryCsv(data) : JSON.stringify(data, null, 2), { headers: { ...headers, "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="teaching-history-${data.generatedAt.slice(0, 10)}.${format}"` } });
  } catch (error) { return Response.json({ error: error instanceof ServiceError ? error.message : "Teaching history could not be exported." }, { status: error instanceof ServiceError ? error.status : 500, headers }); }
}
