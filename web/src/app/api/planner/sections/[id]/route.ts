import { requireAdmin } from "@/auth";
import { plannerAction as adminAction, plannerRequestError } from "@/app/api/planner/action";
import { ServiceError } from "@/services/errors";
import { deleteSection, saveSection } from "@/services/planner";
import { SectionBody } from "../../schema";

// PATCH /api/planner/sections/:id — change a planned section ({ dryRun: true } only checks it)
export async function PATCH(request: Request, ctx: RouteContext<"/api/planner/sections/[id]">) {
  const { id } = await ctx.params;
  return adminAction(request, SectionBody, ({ dryRun, ...input }, actor) => saveSection(id, input, { actor, dryRun }));
}

// DELETE /api/planner/sections/:id — remove a section that only exists in the plan
export async function DELETE(request: Request, ctx: RouteContext<"/api/planner/sections/[id]">) {
  const failure = plannerRequestError(request, false);
  if (failure) return failure;
  const { id } = await ctx.params;
  const actor = await requireAdmin();
  if (!actor) return Response.json({ error: "Only authorized administrators can change the plan." }, { status: 403 });
  try {
    return Response.json(await deleteSection(id, { actor }));
  } catch (err) {
    if (err instanceof ServiceError) return Response.json({ error: err.message, details: err.details }, { status: err.status });
    throw err;
  }
}
