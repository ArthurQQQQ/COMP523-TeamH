import { plannerAction as adminAction } from "@/app/api/planner/action";
import { deleteTermPlan } from "@/services/planner";
import { DeleteTermBody } from "../schema";

// POST /api/planner/delete-term — delete a term's planned sections (25Live's are kept)
export async function POST(request: Request) {
  return adminAction(request, DeleteTermBody, ({ term }, actor) => deleteTermPlan(term, { actor }));
}
