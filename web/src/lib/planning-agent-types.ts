import type { SemesterPreview } from "@/services/semester-planning";

export interface PlanningAssistantInput {
  message: string;
  csv?: string;
}

/** Cards and explanations derive exclusively from server tool evidence, never raw model text. */
export interface PlanningAssistantResult {
  status: "DRAFT";
  mode: "tools" | "model";
  explanation: string;
  warnings: string[];
  preview: SemesterPreview | null;
  activity: { tool: string; status: "complete" | "failed" }[];
}
