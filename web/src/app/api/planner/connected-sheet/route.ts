import { plannerAction } from "../action";
import { ConnectedPlanBody } from "../schema";
import { importConnectedPlan } from "@/services/connected-plan-sheet";

export async function POST(request: Request) {
  return plannerAction(request, ConnectedPlanBody, importConnectedPlan);
}
