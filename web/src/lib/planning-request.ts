import { ServiceError } from "@/services/errors";

const MAX_PLANNING_BODY_BYTES = 120_000;

/** Bound both planning APIs before JSON parsing, including chunked bodies without Content-Length. */
export async function readPlanningJson(request: Request): Promise<unknown> {
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new ServiceError("Invalid planning request JSON.", 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_PLANNING_BODY_BYTES) {
          await reader.cancel().catch(() => {});
          throw new ServiceError("Planning request exceeds the 120 KB limit.", 400);
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError("Invalid planning request JSON.", 400);
  }
}
