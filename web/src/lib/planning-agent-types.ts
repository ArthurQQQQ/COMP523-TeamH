import type { SemesterPreview } from "@/services/semester-planning";
import type { CourseSearchResult, RoomStatistics } from "./scheduling-records";
import type { ConflictReview } from "./conflict-evidence";

export interface PlanningAssistantInput {
  message: string;
  csv?: string;
  action?: "plan" | "search" | "conflicts" | "rooms";
  term?: string;
  policy?: "balanced" | "continuity";
}

/** Cards and explanations derive exclusively from server tool evidence, never raw model text. */
export interface PlanningAssistantResult {
  status: "DRAFT";
  mode: "tools" | "model";
  explanation: string;
  warnings: string[];
  preview: SemesterPreview | null;
  courses?: CourseSearchResult;
  conflicts?: ConflictReview;
  roomStats?: RoomStatistics;
  activity: { tool: string; status: "complete" | "failed" }[];
}
