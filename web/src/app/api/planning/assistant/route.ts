import { requireAdmin } from "@/auth";
import { createOpenRouter, openRouterStatus } from "@/integrations/openrouter";
import { prisma } from "@/lib/prisma";
import { readPlanningJson } from "@/lib/planning-request";
import { runPlanningAssistant } from "@/services/planning-agent";
import { previewSemesterPlan } from "@/services/semester-planning";
import { ServiceError } from "@/services/errors";
import { searchCourses, roomStatistics } from "@/services/scheduling-records";
import { reviewScheduleConflicts } from "@/services/conflict-review";
import { findPlanningInstructors, listPlanningTerms, previewStoredCourses, queryStoredCourses, reviewCourseConflicts } from "@/services/agent-catalog";
import { lookupTeachingHistory } from "@/services/teaching-history";
import { searchHistoricalEvidence } from "@/services/historical-evidence";
import { previewHistoricalCourse } from "@/services/historical-preview";
import { queryRoomAvailability } from "@/services/room-availability";

const headers = { "Cache-Control": "no-store" };
const forbidden = () => Response.json({ error: "Sign in as an authorized administrator to use the planning assistant." }, { status: 403, headers });
const failed = (error: unknown) => Response.json({ error: error instanceof ServiceError ? error.message : "The planning assistant is unavailable. No rooms were reserved." }, { status: error instanceof ServiceError ? error.status : 500, headers });

export async function GET() {
  try {
    if (!(await requireAdmin())) return forbidden();
    return Response.json(openRouterStatus(), { headers });
  } catch (error) { return failed(error); }
}

export async function POST(request: Request) {
  try {
    if (!(await requireAdmin())) return forbidden();
    const input = await readPlanningJson(request);
    const result = await runPlanningAssistant(input as Parameters<typeof runPlanningAssistant>[0], {
      authorize: requireAdmin,
      listRooms: () => prisma.room.findMany({ select: { id: true, name: true, capacity: true, category: true }, orderBy: { name: "asc" } }),
      preview: previewSemesterPlan,
      model: createOpenRouter(),
      searchCourses,
      roomStatistics,
      reviewConflicts: reviewScheduleConflicts,
      listPlanningTerms,
      queryStoredCourses,
      findPlanningInstructors,
      previewStoredCourses,
      reviewCourseConflicts,
      lookupTeachingHistory,
      searchHistoricalEvidence,
      previewHistoricalCourse,
      queryRoomAvailability,
    });
    return Response.json(result, { headers });
  } catch (error) { return failed(error); }
}
