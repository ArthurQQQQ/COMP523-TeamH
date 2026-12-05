import { plannerAction as adminAction } from "@/app/api/planner/action";
import { saveSection } from "@/services/planner";
import { SectionBody } from "../schema";

// POST /api/planner/sections — add a section to the plan ({ dryRun: true } only checks it)
export async function POST(request: Request) {
  return adminAction(request, SectionBody, ({ dryRun, ...input }, actor) => saveSection(null, input, { actor, dryRun }));
}
