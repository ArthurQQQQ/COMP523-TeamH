import { createHash } from "node:crypto";
import { readConnectedPlanInput } from "@/integrations/google-sheets";
import { importPlanSheet } from "./planner";
import { ServiceError } from "./errors";

interface ConnectedPlanRequest {
  term: string;
  startDate?: string;
  endDate?: string;
  previewToken?: string;
}

/** Review source and planner together, and reject a changed preview before applying. */
export async function importConnectedPlan(input: ConnectedPlanRequest, actor: string) {
  const text = await readConnectedPlanInput();
  const scope = { term: input.term, startDate: input.startDate, endDate: input.endDate, text, connectedSource: true as const };
  const preview = await importPlanSheet(scope, { actor, dryRun: true });
  const previewToken = createHash("sha256").update(JSON.stringify({ actor, scope, preview })).digest("hex");
  if (!input.previewToken) return { ...preview, previewToken };
  if (input.previewToken !== previewToken) throw new ServiceError("The sheet or the plan changed. Check rows again before importing.", 409);
  if (preview.errors.length || preview.lines.some(line => line.action === "error")) {
    throw new ServiceError("Fix the highlighted input rows before importing.", 409);
  }
  if (!preview.added && !preview.updated) return preview;
  return importPlanSheet(scope, { actor });
}
