import type { RoomAvailabilityEvidence } from "./room-availability";
import type { RoomAvailabilitySearchEvidence } from "./room-availability-search";
import type { HistoricalEvidenceResult } from "./historical-evidence";
import type { SemesterPreview } from "@/services/semester-planning";
import type { CourseSearchResult, RoomStatistics } from "./scheduling-records";
import type { ConflictReview } from "./conflict-evidence";
import type { TeachingHistoryResult } from "@/services/teaching-history";
import type { CourseConflictOptions } from "@/services/course-conflict-options";

export interface PlanningAssistantInput {
  message: string;
  csv?: string;
  action?: "plan" | "search" | "conflicts" | "course-conflict" | "rooms" | "history" | "chat";
  term?: string;
  policy?: "balanced" | "continuity" | "teaching-continuity" | "historical-evidence";
  /** Untrusted conversation context only; never permissions or authoritative tool evidence. */
  history?: { role: "user" | "assistant"; content: string }[];
}

export interface AgentClarification {
  reason: "term" | "course_selection" | "instructor_selection" | "missing_schedule" | "room_schedule";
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
  conflictOptions?: CourseConflictOptions;
  roomStats?: RoomStatistics;
  clarification?: AgentClarification;
  terms?: PlanningTermCatalog;
  instructors?: PlanningInstructorCatalog;
  teachingHistory?: TeachingHistoryResult;
  historicalEvidence?: HistoricalEvidenceResult;
  availability?: RoomAvailabilityEvidence;
  availabilitySearch?: RoomAvailabilitySearchEvidence;
  activity: { tool: string; status: "complete" | "failed" }[];
}
