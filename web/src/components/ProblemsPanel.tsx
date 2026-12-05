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
    <details className="problems-panel">
      <summary><span className="issue-summary-label"><span className="issue-symbol" aria-hidden="true">!</span>{conflicts.length + capacityIssues.length + calendarMismatches.length} issues need review</span><span className="issue-summary-action">Review issues</span></summary>
      <ul>
        {conflicts.map((g) => (
          <li key={g.key} className="flex flex-wrap items-center justify-between gap-2">
            <span><strong>{g.duplicate ? `${g.label} is booked twice` : `${g.label} overlaps ${g.otherLabel}`}</strong>{g.roomName}, {g.days.join(", ")} {g.time}{g.dates.length > 0 && `, ${g.dates.length === 1 ? g.dates[0].toISOString().slice(0, 10) : `${g.dates.length} dates`}`}</span>
            {canEdit && (
              <button type="button" onClick={() => onResolve(g)} aria-label={`Resolve ${g.label} conflict in ${g.roomName}`} className="ui-button">
                Resolve
              </button>
            )}
          </li>
        ))}
        {calendarMismatches.map((m) => (
          <li key={`${m.meetingId}|${m.reservationIds[0]}`}>
            <span><strong>Calendar doesn&apos;t match 25Live for {m.label}</strong>Google Calendar has &ldquo;{m.calendarTitle}&rdquo; {formatDays(m.calendarDays)} {m.calendarTime} in {m.calendarRoom}; 25Live has {formatDays(m.scheduleDays)} {m.scheduleTime} in {m.scheduleRoom ?? "no room"}. Both source schedules remain visible for conflict checking.</span>
          </li>
        ))}
        {capacityIssues.map((c) => (
          <li key={c.meetingId}>
            <span><strong>{c.label} needs a larger room</strong>{c.expectedEnrollment} students; {c.roomName} has {c.capacity} seats.</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
