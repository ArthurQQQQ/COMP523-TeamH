"use client";

import type { CalendarMismatch, ConflictGroup } from "@/lib/schedule-data";
import { formatDays } from "@/lib/scheduling";

export interface CapacityProblem {
  meetingId: string;
  label: string;
  roomName: string;
  capacity: number;
  expectedEnrollment: number;
}

/** Conflicts and rooms that are too small (FR-5, FR-6), each conflict with a Resolve button. */
export default function ProblemsPanel({
  conflicts,
  capacityIssues,
  calendarMismatches = [],
  canEdit,
  onResolve,
}: {
  conflicts: ConflictGroup[];
  capacityIssues: CapacityProblem[];
  /** The same class at another time or room in Google Calendar than in 25Live. */
  calendarMismatches?: CalendarMismatch[];
  canEdit: boolean;
  onResolve: (group: ConflictGroup) => void;
}) {
  if (!conflicts.length && !capacityIssues.length && !calendarMismatches.length) return null;
  return (
    <section className="space-y-2 rounded border border-red-300 bg-red-50 p-4 text-sm text-red-900">
      <h2 className="font-semibold">
        Problems ({conflicts.length + capacityIssues.length + calendarMismatches.length})
      </h2>
      <ul className="space-y-1.5">
        {conflicts.map((g) => (
          <li key={g.key} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {g.duplicate ? `Booked twice in ${g.roomName}: ${g.label}` : `Room conflict in ${g.roomName}: ${g.label} and ${g.otherLabel}`} · {g.days.join(", ")} {g.time}
              {g.dates.length > 0 && ` · ${g.dates.length === 1 ? g.dates[0].toISOString().slice(0, 10) : `${g.dates.length} dates`}`}
            </span>
            {canEdit && (
              <button type="button" onClick={() => onResolve(g)} className="rounded border border-red-400 bg-white px-2 py-0.5 text-xs font-medium hover:bg-red-100">
                Resolve…
              </button>
            )}
          </li>
        ))}
        {calendarMismatches.map((m) => (
          <li key={`${m.meetingId}|${m.reservationIds[0]}`}>
            Calendar doesn&apos;t match 25Live for {m.label}: Google Calendar has &ldquo;{m.calendarTitle}&rdquo; {formatDays(m.calendarDays)} {m.calendarTime} in{" "}
            {m.calendarRoom}; 25Live has {formatDays(m.scheduleDays)} {m.scheduleTime} in {m.scheduleRoom ?? "no room"}. Not counted as a conflict.
          </li>
        ))}
        {capacityIssues.map((c) => (
          <li key={c.meetingId}>
            {c.label} expects {c.expectedEnrollment} students but {c.roomName} seats {c.capacity}
          </li>
        ))}
      </ul>
    </section>
  );
}
