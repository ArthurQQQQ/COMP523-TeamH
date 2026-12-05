import { plannerAction as adminAction } from "@/app/api/planner/action";
import { copyTerm } from "@/services/planner";
import { CopyBody } from "../schema";

// POST /api/planner/copy — start a term's plan from an earlier term
export async function POST(request: Request) {
  return adminAction(request, CopyBody, (input, actor) => copyTerm(input, { actor }));
}
