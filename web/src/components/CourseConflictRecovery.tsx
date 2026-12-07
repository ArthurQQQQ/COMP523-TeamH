"use client";

import { useId, useState } from "react";
import { formatTimeRange } from "@/lib/scheduling";
import type { CourseConflictOptions } from "@/services/course-conflict-options";
import SchedulingCaseDraft from "./SchedulingCaseDraft";

export default function CourseConflictRecovery({ options, canRequestReview = false }: { options: CourseConflictOptions; canRequestReview?: boolean }) {
  const { course, original, alternatives, checkedDateCount, overlapDates } = options;
  const section = `${course.code}-${course.section}`;
  const time = formatTimeRange(original.startMinute, original.endMinute);
  const roomGroup = useId();
  const [selectedRoomId, setSelectedRoomId] = useState(alternatives[0]?.roomId);
  const [copyStatus, setCopyStatus] = useState<{ roomId: string; message: string }>();
  const selected = alternatives.find((room) => room.roomId === selectedRoomId);
  const note = selected ? [
    `Subject: Room change review for ${section} (${course.term})`,
    "",
    `Could you check whether ${selected.roomName} (${selected.capacity} seats) can accommodate ${section}${course.classNumber ? `, Class Number ${course.classNumber}` : ""} (${course.enrollment} students) instead of ${original.roomName} on the dates below?`,
    `Keep the recorded class time, ${time} Eastern.`,
    `Affected dates: ${overlapDates.join(", ")}.`,
    "The loaded schedule showed a room overlap on those dates and no recorded overlap in the proposed room for this class time. Please verify current availability and confirm any change.",
  ].join("\n") : "";

  async function copyNote() {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(note);
      setCopyStatus({ roomId: selected.roomId, message: "Room-change note copied." });
    } catch {
      setCopyStatus({ roomId: selected.roomId, message: "Select the note and copy it manually." });
    }
  }

  return <section aria-label="Same-time room alternatives" className="evidence-section space-y-3">
    <h4 className="evidence-heading">Keep the class time</h4>
    <p className="course-meta">{section} · {original.roomName} · {course.enrollment} students · {time} Eastern</p>
    <p className="text-sm">{overlapDates.length === 1 ? `Conflict on ${overlapDates[0]}` : `${overlapDates.length} affected dates`} · {checkedDateCount} class dates checked</p>
    {overlapDates.length > 1 && <details className="evidence-details">
      <summary>Affected dates</summary>
      <p className="evidence-details-body">{overlapDates.join(", ")}</p>
    </details>}
    {alternatives.length > 0 ? <>
      <p className="evidence-note">These rooms fit the recorded requirements and have no overlap in the loaded schedule across the checked class dates. Verify current availability with the scheduler.</p>
      <fieldset className="grid gap-2">
        <legend className="sr-only">Choose a room for the change note</legend>
        {alternatives.map((room) => <label key={room.roomId} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-[var(--rule)] p-3 text-sm">
          <input type="radio" name={roomGroup} checked={room.roomId === selectedRoomId} onChange={() => {
            setSelectedRoomId(room.roomId);
            setCopyStatus(undefined);
          }}/>
          <span className="min-w-0"><strong>{room.roomName}</strong> · {room.capacity} seats{room.sameBuilding ? " · Same building" : room.building ? ` · ${room.building}` : ""}</span>
        </label>)}
      </fieldset>
      {options.omittedAlternativeCount > 0 && <p className="course-meta">{options.omittedAlternativeCount} additional matches in the loaded schedule.</p>}
      <details className="evidence-details">
        <summary>Preview room-change note</summary>
        <p className="evidence-details-body whitespace-pre-wrap wrap-break-word" tabIndex={0}>{note}</p>
      </details>
      <button className="ui-button" type="button" onClick={() => void copyNote()} disabled={!selected}>Copy room-change note</button>
      <p role="status" className="course-meta">{copyStatus?.roomId === selected?.roomId ? copyStatus?.message : ""}</p>
    </> : <p className="evidence-note">None of the {options.checkedRoomCount} other configured classrooms met the requirements across all checked dates. Ask the scheduler to review the room or time.</p>}
    {canRequestReview && <SchedulingCaseDraft key={selected?.roomId ?? course.id}
      subject={{ kind: "course", courseId: course.id, ...(selected && { preferredRoomId: selected.roomId }) }}/>}
  </section>;
}
