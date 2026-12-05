import { requireAdmin } from "@/auth";
import { searchHistoricalEvidence } from "@/services/historical-evidence";
import type { HistoricalEvidenceQuery } from "@/lib/historical-evidence";
import { ServiceError } from "@/services/errors";
import { reviewHistoricalEvidence } from "@/services/historical-review";

const headers = { "Cache-Control": "no-store" };
export async function GET(request: Request) {
  try {
    if (!(await requireAdmin())) return Response.json({ error: "Sign in with administrator or scheduling access to review historical evidence." }, { status: 403, headers });
    const parameters = new URL(request.url).searchParams;
    const allowed = new Set(["query", "courseCode", "topic", "instructorName", "beforeTerm", "term", "reviewStatus", "offset", "limit"]);
    const input: Record<string, string | number> = {};
    for (const [key, value] of parameters) {
      if (!allowed.has(key) || parameters.getAll(key).length !== 1) throw new ServiceError("Use one value for each supported historical lookup parameter.", 400);
      if (key === "offset" || key === "limit") {
        if (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value)) || (key === "limit" && Number(value) < 1)) throw new ServiceError("Use nonnegative integer paging values and a positive limit.", 400);
        input[key] = Number(value);
      } else input[key] = value;
    }
    return Response.json(await searchHistoricalEvidence(input as HistoricalEvidenceQuery), { headers });
  } catch (cause) {
    return Response.json({ error: cause instanceof ServiceError ? cause.message : "Historical evidence could not be loaded." }, { status: cause instanceof ServiceError ? cause.status : 500, headers });
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await requireAdmin();
    if (!actor) return Response.json({ error: "Sign in with administrator or scheduling access to review historical evidence." }, { status: 403, headers });
    const body: unknown = await request.json().catch(() => null);
    return Response.json(await reviewHistoricalEvidence(body, actor), { headers });
  } catch (cause) {
    return Response.json({ error: cause instanceof ServiceError ? cause.message : "The historical review could not be saved. Reload history before trying again." }, { status: cause instanceof ServiceError ? cause.status : 500, headers });
  }
}
