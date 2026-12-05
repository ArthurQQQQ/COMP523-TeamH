import { z } from "zod";
import { WEEKDAYS, type Weekday } from "./scheduling";

export const PreferredTimeWindows = z.array(z.object({
  days: z.array(z.enum(WEEKDAYS)).min(1).max(7).refine((days) => new Set(days).size === days.length),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(1).max(1440),
}).strict().refine((window) => window.endMinute > window.startMinute, "A preferred window must end after it starts.")).max(14);
export type PreferredTimeWindow = z.infer<typeof PreferredTimeWindows>[number];

export function recordedTimeWindows(value: unknown): PreferredTimeWindow[] {
  const parsed = PreferredTimeWindows.safeParse(value);
  return parsed.success ? parsed.data : [];
}

/** Advisory only: every meeting day must fit at least one explicitly preferred window. */
export function fitsPreferredTimeWindows(windows: readonly PreferredTimeWindow[], meeting: { days: readonly Weekday[]; startMinute: number; endMinute: number }): boolean {
  return windows.length === 0 || meeting.days.every((day) => windows.some((window) => window.days.includes(day) && window.startMinute <= meeting.startMinute && window.endMinute >= meeting.endMinute));
}
