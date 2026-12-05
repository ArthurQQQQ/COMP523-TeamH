import { plannerAction as adminAction } from "@/app/api/planner/action";
import { prepareChangeRequest } from "@/services/planner";
import { RequestBody } from "../schema";

// POST /api/planner/request — the text of a change request for the Registrar; { markRequested: true }
// also marks those sections "25Live change requested"
export async function POST(request: Request) {
  return adminAction(request, RequestBody, ({ ids, markRequested }, actor) => prepareChangeRequest(ids, { actor, markRequested }));
}
