import { requireAdmin } from "@/auth";
import { lookupTeachingHistory } from "@/services/teaching-history";
import { ServiceError } from "@/services/errors";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    if (!(await requireAdmin())) return Response.json({ error: "Sign in with administrator or scheduling access to review teaching history." }, { status: 403, headers });
    const parameters = new URL(request.url).searchParams;
    const allowed = new Set(["courseCode", "term", "topic"]);
    for (const key of parameters.keys()) {
      if (!allowed.has(key) || parameters.getAll(key).length !== 1) throw new ServiceError("Use one courseCode, term and optional topic. Other lookup parameters are not supported.", 400);
    }
    const input = { courseCode: parameters.get("courseCode"), term: parameters.get("term"), ...(parameters.has("topic") ? { topic: parameters.get("topic") } : {}) };
    return Response.json(await lookupTeachingHistory(input), { headers });
  } catch (cause) {
    return Response.json({ error: cause instanceof ServiceError ? cause.message : "Teaching history could not be loaded." }, { status: cause instanceof ServiceError ? cause.status : 500, headers });
  }
}
