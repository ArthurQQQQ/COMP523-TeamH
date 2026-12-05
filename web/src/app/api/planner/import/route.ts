import { plannerAction as adminAction } from "@/app/api/planner/action";
import { importPlanSheet } from "@/services/planner";
import { ImportBody } from "../schema";

// POST /api/planner/import — bring rows pasted from the department's planning sheet into a term's plan
export async function POST(request: Request) {
  return adminAction(request, ImportBody, ({ dryRun, ...input }, actor) => importPlanSheet(input, { actor, dryRun }));
}
