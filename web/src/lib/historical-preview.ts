import type { Weekday } from "./scheduling";

/** A new, explicitly scheduled draft. Historical class numbers are never reused. */
export interface HistoricalPreviewInput {
  recordId: string;
  targetTerm: string;
  courseCode?: string | null;
  enrollment: number;
  days: Weekday[];
  startMinute: number;
  endMinute: number;
  startDate: string;
  endDate: string;
  usePendingHistory: boolean;
}
