"use client";

import type { ConflictGroup } from "@/lib/schedule-data";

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
  canEdit,
  onResolve,
}: {
  conflicts: ConflictGroup[];
  capacityIssues: CapacityProblem[];
  canEdit: boolean;
  onResolve: (group: ConflictGroup) => void;
}) {
  if (!conflicts.length && !capacityIssues.length) return null;
  return (
    <details className="problems-panel">
      <summary><span className="issue-summary-label"><span className="issue-symbol" aria-hidden="true">!</span>{conflicts.length + capacityIssues.length} issues need review</span><span className="issue-summary-action">Review issues</span></summary>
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
        {capacityIssues.map((c) => (
          <li key={c.meetingId}>
            <span><strong>{c.label} needs a larger room</strong>{c.expectedEnrollment} students; {c.roomName} has {c.capacity} seats.</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
