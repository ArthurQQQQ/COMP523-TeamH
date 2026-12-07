import { plannerAction as adminAction } from "@/app/api/planner/action";
import { syncTermCalendar } from "@/services/planner";
import { TermCalendarBody } from "../schema";

// Optional imported 25Live holds use the dates covered by the selected term.
export async function POST(request: Request) {
  return adminAction(request, TermCalendarBody, ({ term, dryRun, includeRoomHolds }) => syncTermCalendar(term, { dryRun, includeRoomHolds }));
}
