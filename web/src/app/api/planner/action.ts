import type { z } from "zod";
import { requireAdmin } from "@/auth";
import { ServiceError } from "@/services/errors";

const MAX_PLANNER_BODY_BYTES = 600_000;

/** Browser mutations must come from this app. Nonbrowser clients may omit Origin. */
export function plannerRequestError(request: Request, jsonBody = true): Response | null {
  const origin = request.headers.get("Origin");
  if (origin !== null) {
    // Next can normalize a loopback URL to localhost while preserving the browser's Host.
    // Compare against that incoming authority; never trust a client-supplied forwarded host.
    const url = new URL(request.url);
    let incomingOrigin: string;
    try { incomingOrigin = new URL(`${url.protocol}//${request.headers.get("Host") ?? url.host}`).origin; }
    catch { return Response.json({ error: "Use this workspace to change its term plan." }, { status: 403 }); }
    if (origin !== incomingOrigin) {
      return Response.json({ error: "Use this workspace to change its term plan." }, { status: 403 });
    }
  }
  if (jsonBody && request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return Response.json({ error: "A JSON request is required." }, { status: 415 });
  }
  return null;
}

async function readPlannerJson(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new ServiceError("Invalid planner request JSON.", 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PLANNER_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw new ServiceError("Planner request exceeds the 600 KB limit.", 413);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError("Invalid planner request JSON.", 400);
  } finally { reader.releaseLock(); }
}

/** Planner-only guard; existing unrelated API behavior is unchanged. */
export async function plannerAction<T extends z.ZodType>(request: Request, schema: T, run: (body: z.infer<T>, actor: string) => Promise<unknown>) {
  const failure = plannerRequestError(request);
  if (failure) return failure;
  const actor = await requireAdmin();
  if (!actor) return Response.json({ error: "Only authorized scheduling staff can change the plan." }, { status: 403 });
  try {
    const parsed = schema.safeParse(await readPlannerJson(request));
    if (!parsed.success) return Response.json({ error: "Invalid request", details: parsed.error.issues }, { status: 400 });
    return Response.json(await run(parsed.data, actor));
  } catch (error) {
    if (error instanceof ServiceError) return Response.json({ error: error.message, details: error.details }, { status: error.status });
    throw error;
  }
}
