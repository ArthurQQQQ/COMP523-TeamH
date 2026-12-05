import { plannerAction as adminAction } from "@/app/api/planner/action";
import { syncTermCalendar } from "@/services/planner";
import { TermCalendarBody } from "../schema";

// POST /api/planner/calendar — put a term's sections (Confirmed or further along) on the room calendars
// ({ dryRun: true } only says what would change)
export async function POST(request: Request) {
  return adminAction(request, TermCalendarBody, ({ term, dryRun }) => syncTermCalendar(term, { dryRun }));
}
