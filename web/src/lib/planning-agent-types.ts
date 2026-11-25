import type { SemesterPreview } from "@/services/semester-planning";
import type { CourseSearchResult, RoomStatistics } from "./scheduling-records";
import type { ConflictReview } from "./conflict-evidence";

export interface PlanningAssistantInput {
  message: string;
  csv?: string;
  action?: "plan" | "search" | "conflicts" | "rooms" | "chat";
  term?: string;
  policy?: "balanced" | "continuity";
  /** Untrusted conversation context only; never permissions or authoritative tool evidence. */
  history?: { role: "user" | "assistant"; content: string }[];
}

export interface AgentClarification {
  reason: "term" | "course_selection" | "instructor_selection" | "missing_schedule";
  question: string;
  choices: { label: string; value: string }[];
}

export interface PlanningTermCatalog { terms: { term: string; count: number }[] }
export interface PlanningInstructorCatalog {
  instructors: { id: string; name: string; preferredRoomIds: string[]; preferredRoomNames?: string[]; preferredBuilding: string | null; requiredFeatures: string[]; historyMisses: number }[];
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
  clarification?: AgentClarification;
  terms?: PlanningTermCatalog;
  instructors?: PlanningInstructorCatalog;
  activity: { tool: string; status: "complete" | "failed" }[];
}
