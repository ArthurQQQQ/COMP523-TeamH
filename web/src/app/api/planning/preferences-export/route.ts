import { requireAdmin } from "@/auth";
import { instructorPreferencesCsv, instructorPreferencesExport } from "@/services/instructor-preferences-export";
import { ServiceError } from "@/services/errors";

const headers = { "Cache-Control": "no-store" };
export async function GET(request: Request) {
  try {
    if (!(await requireAdmin())) return Response.json({ error: "Scheduling staff sign-in is required." }, { status: 403, headers });
    const params = new URL(request.url).searchParams;
    if ([...params.keys()].some((key) => key !== "format") || params.getAll("format").length !== 1 || !["csv", "json"].includes(params.get("format")!)) throw new ServiceError("Choose one CSV or JSON preference export format.", 400);
    const format = params.get("format")!;
    const data = await instructorPreferencesExport();
    return new Response(format === "csv" ? instructorPreferencesCsv(data) : JSON.stringify(data, null, 2), { headers: { ...headers, "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="instructor-preferences-${data.generatedAt.slice(0, 10)}.${format}"` } });
  } catch (cause) {
    return Response.json({ error: cause instanceof ServiceError ? cause.message : "Instructor preferences could not be exported." }, { status: cause instanceof ServiceError ? cause.status : 500, headers });
  }
}
