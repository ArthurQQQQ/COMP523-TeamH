import { requireWorkspaceAccess } from "@/auth";
import type { AgentCapability } from "@/lib/agent-capabilities";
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
import { searchAgentHistoricalEvidence, searchPublishedHistoricalEvidence } from "@/services/historical-evidence";
import { previewHistoricalCourse } from "@/services/historical-preview";
import { queryRoomAvailability, searchRoomAvailability } from "@/services/room-availability";
import { getCourseConflictOptions } from "@/services/course-conflict-options";

const headers = { "Cache-Control": "no-store" };
const forbidden = () => Response.json({ error: "Sign in with an authorized Faculty or scheduling staff account to use the assistant." }, { status: 403, headers });
const failed = (error: unknown) => Response.json({ error: error instanceof ServiceError ? error.message : "The planning assistant is unavailable. No rooms were reserved." }, { status: error instanceof ServiceError ? error.status : 500, headers });

function assistantCapability(access: Awaited<ReturnType<typeof requireWorkspaceAccess>>): AgentCapability | null {
  if (access?.role === "ADMIN" || access?.role === "SCHEDULER") return "staff";
  return access?.role === "FACULTY" ? "faculty-read" : null;
}

export async function GET() {
  try {
    if (!assistantCapability(await requireWorkspaceAccess())) return forbidden();
    return Response.json(openRouterStatus(), { headers });
  } catch (error) { return failed(error); }
}

export async function POST(request: Request) {
  try {
    const access = await requireWorkspaceAccess();
    const capability = assistantCapability(access);
    if (!access || !capability) return forbidden();
    const staff = capability === "staff";
    const authorize = async () => {
      const current = await requireWorkspaceAccess();
      return current && current.email.toLowerCase() === access.email.toLowerCase() && assistantCapability(current) === capability ? current.email : null;
    };
    const input = await readPlanningJson(request);
    const result = await runPlanningAssistant(input as Parameters<typeof runPlanningAssistant>[0], {
      authorize,
      capability,
      listRooms: () => prisma.room.findMany({ select: { id: true, name: true, capacity: true, category: true }, orderBy: { name: "asc" } }),
      preview: staff ? previewSemesterPlan : async () => { throw new ServiceError("Semester planning requires scheduling staff permission.", 403); },
      model: createOpenRouter(),
      searchCourses,
      roomStatistics,
      reviewConflicts: reviewScheduleConflicts,
      listPlanningTerms,
      queryStoredCourses,
      findPlanningInstructors: staff ? findPlanningInstructors : undefined,
      previewStoredCourses: staff ? previewStoredCourses : undefined,
      reviewCourseConflicts,
      getCourseConflictOptions,
      lookupTeachingHistory: staff ? lookupTeachingHistory : undefined,
      searchHistoricalEvidence: staff ? searchAgentHistoricalEvidence : searchPublishedHistoricalEvidence,
      previewHistoricalCourse: staff ? previewHistoricalCourse : undefined,
      queryRoomAvailability,
      searchRoomAvailability,
    });
    return Response.json(result, { headers });
  } catch (error) { return failed(error); }
}
