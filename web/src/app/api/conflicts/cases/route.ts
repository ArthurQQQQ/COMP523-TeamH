import { requireWorkspaceAccess } from "@/auth";
import { ConflictCaseMeetingFilter, ConflictCaseResolutionSchema, ConflictCaseSubmissionSchema } from "@/lib/conflict-cases";
import { readPlanningJson } from "@/lib/planning-request";
import { listConflictCases, previewConflictCase, resolveConflictCase, submitConflictCase } from "@/services/conflict-cases";
import { ServiceError } from "@/services/errors";

const headers = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
const denied = () => json({ error: "Sign in with faculty or scheduling staff access." }, 403);
const badRequest = () => json({ error: "Invalid scheduling request." }, 400);
const failed = (error: unknown) => error instanceof ServiceError
  ? json({ error: error.message }, error.status)
  : json({ error: "Scheduling requests are temporarily unavailable." }, 500);

async function caseAccess() {
  const access = await requireWorkspaceAccess();
  if (!access || (access.role !== "FACULTY" && access.role !== "ADMIN" && access.role !== "SCHEDULER")) return null;
  return { actor: access.email.trim().toLowerCase(), staff: access.role === "ADMIN" || access.role === "SCHEDULER" };
}

async function readCaseJson(request: Request) {
  // Browsers require a successful CORS preflight before posting cross-origin JSON.
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new ServiceError("Scheduling requests require a JSON body.", 415);
  }
  return readPlanningJson(request);
}

export async function GET(request: Request) {
  try {
    const access = await caseAccess();
    if (!access) return denied();
    const filters = [...new URL(request.url).searchParams.entries()];
    if (!filters.length) return json({ cases: await listConflictCases(access.actor, access.staff) });
    if (!access.staff) return denied();
    const [[key, value]] = filters;
    const meetingId = ConflictCaseMeetingFilter.safeParse(value);
    if (filters.length !== 1 || key !== "meetingId" || !meetingId.success) return badRequest();
    return json({ cases: await listConflictCases(access.actor, true, meetingId.data) });
  } catch (error) { return failed(error); }
}

export async function POST(request: Request) {
  try {
    const access = await caseAccess();
    if (!access) return denied();
    const parsed = ConflictCaseSubmissionSchema.safeParse(await readCaseJson(request));
    if (!parsed.success) return badRequest();
    if (parsed.data.mode === "preview") return json(await previewConflictCase(parsed.data, access.actor));
    const receipt = await submitConflictCase(parsed.data, access.actor);
    return json(receipt, receipt.reused ? 200 : 201);
  } catch (error) { return failed(error); }
}

export async function PATCH(request: Request) {
  try {
    const access = await caseAccess();
    if (!access?.staff) return denied();
    const parsed = ConflictCaseResolutionSchema.safeParse(await readCaseJson(request));
    if (!parsed.success) return badRequest();
    return json(await resolveConflictCase(parsed.data.id, access.actor, parsed.data.resolutionNote));
  } catch (error) { return failed(error); }
}
