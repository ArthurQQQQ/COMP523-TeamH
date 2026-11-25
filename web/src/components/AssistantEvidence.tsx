"use client";

import type { CourseSearchResult, RoomStatistics } from "@/lib/scheduling-records";
import type { ConflictReview } from "@/lib/conflict-evidence";
import type { SemesterPreview } from "@/services/semester-planning";
import { formatTimeRange } from "@/lib/scheduling";

export function CourseResults({ result }: { result: CourseSearchResult }) {
  return <section aria-label="Course search results" className="space-y-3 text-sm">
    <h3 className="font-semibold">Matching courses ({result.total}{result.truncated ? "+" : ""})</h3>
    {result.courses.length === 0 && <p>No matching stored courses. Try a course code, topic or Class Number.</p>}
    {result.courses.map((course) => <article key={course.id} className="rounded-lg border border-[var(--rule)] p-3">
      <h4 className="font-semibold">{course.code}.{course.section} · {course.title}</h4>
      <p>{course.term} · Class Number {course.classNumber ?? "unrecorded"} · {course.enrollment} students</p>
      <p>{course.instructor ?? "Instructor unrecorded"}</p>
      {course.meetings.map((m, index) => <p key={index} className="mt-2 text-xs leading-5">{m.room ?? "Unassigned room"} · {m.days.join("/")} {formatTimeRange(m.startMinute, m.endMinute)}<br/>{m.from} to {m.to} · {m.source} · {m.exactDates ? `${m.exactDates} recorded dates` : "weekly pattern"}</p>)}
      <details className="mt-2 text-xs"><summary>Identity and source aliases</summary><p className="break-all">Record ID {course.id}</p><ul>{course.aliases.map((a, i) => <li key={i}>{a.source} · {a.term} · {a.code}.{a.section} · {a.classNumber ?? "Class Number unrecorded"}</li>)}</ul></details>
    </article>)}
    {result.truncated && <p>Refine the search or choose a term to view the remaining records.</p>}
  </section>;
}

export function ConflictResults({ result }: { result: ConflictReview }) {
  return <section aria-label="Conflict source evidence" className="space-y-3 text-sm">
    <h3 className="font-semibold">Conflict source review</h3>
    <p>{result.counts.overlap} overlaps · {result.counts.possibleDuplicate} possible duplicates · {result.counts.sourceDisagreement} source disagreements</p>
    {result.items.length === 0 && <p>No flagged pairs were found in the loaded schedule.</p>}
    {result.omittedItems > 0 && <p>{result.omittedItems} additional pairs need review. The first 500 pairs are shown.</p>}
    {result.items.map((item) => <details key={item.id} className="rounded-lg border border-[var(--rule)] p-3">
      <summary className="cursor-pointer font-medium">{item.classification.replaceAll("_", " ")} · {item.sides.map((s) => s.label).join(" / ")}</summary>
      <p className="my-2">{item.explanation}</p>
      {item.sides.map((side) => <div key={`${side.source}-${side.id}`} className="my-2 break-words text-xs leading-5">
        <p>{side.label} · {side.source}<br/>{side.roomName ?? "Room unrecorded"} · {formatTimeRange(side.startMinute, side.endMinute)}<br/>{side.term ?? "Term unrecorded"} · Class Number {side.classNumber ?? "unrecorded"}<br/>Source ID {side.externalId ?? side.id}</p>
        {side.recordedDates && <p>Source dates ({side.recordedDateCount ?? side.recordedDates.length}) · {side.recordedDates.join(", ") || "No effective meeting dates"}{(side.recordedDateCount ?? 0) > side.recordedDates.length ? ` · Showing the first ${side.recordedDates.length} dates` : ""}</p>}
      </div>)}
      <p className="break-words text-xs">Overlapping dates ({item.overlappingDateCount}) · {item.overlappingDates.join(", ") || "Compare the source records"}</p>
      {item.overlappingDateCount > item.overlappingDates.length && <p className="text-xs">Showing the first {item.overlappingDates.length} dates.</p>}
    </details>)}
    <p className="text-xs text-[var(--secondary)]">Generated {new Date(result.generatedAt).toLocaleString()}. Confirm the source and proposed change with the scheduler.</p>
  </section>;
}

export function RoomStats({ result }: { result: RoomStatistics }) {
  return <section aria-label="Room inventory statistics" className="space-y-3 text-sm">
    <h3 className="font-semibold">Recorded room inventory ({result.totalRooms})</h3>
    {result.buildings.map((building) => <div key={building.building} className="rounded-lg border border-[var(--rule)] p-3">
      <h4 className="font-semibold">{building.building}</h4>
      <p>{building.rooms} rooms · {building.classrooms} classrooms · {building.minSeats}–{building.maxSeats} seats per room</p>
      <p className="text-xs">{building.recordedSeats} recorded seats total · Features missing for {building.missingFeatures} rooms · Location details missing for {building.missingLocation} rooms</p>
    </div>)}
    <details><summary>Room details</summary>{result.rooms.map((room) => <p key={room.id} className="my-2 text-xs">{room.name} · {room.category ?? "Unrecorded type"} · {room.capacity} seats<br/>{room.location ?? "Location details unrecorded"} · {room.features.join(", ") || "Features unrecorded"}</p>)}</details>
    <p className="text-xs text-[var(--secondary)]">{result.note}</p>
  </section>;
}

export function PlanningInsights({ preview }: { preview: SemesterPreview }) {
  const { policy, metrics, instructorOutcomes, search } = preview.plan;
  if (!metrics) return null;
  return <details className="rounded-lg border border-[var(--rule)] p-3 text-xs leading-5" open>
    <summary className="cursor-pointer font-semibold">Allocation policy and instructor outcomes</summary>
    <p className="mt-2">Policy · {policy === "continuity" ? "Preserve room continuity" : "Balanced preferences"}. Assigned {metrics.assigned} courses · Preference misses {metrics.totalPreferenceMisses} · Room changes {metrics.continuityChanges}</p>
    {search && <p>{search.optimal ? "Completed the bounded search." : "Search limit reached; showing the best draft found."} Explored {search.explored} alternatives.</p>}
    <ul className="mt-2 space-y-2">{instructorOutcomes?.map((outcome) => <li key={outcome.instructorId}>{outcome.name} · {outcome.assigned}/{outcome.requested} assigned · {outcome.hasPreferences ? `${outcome.preferencesMet} preferences met, ${outcome.preferenceMisses} missed` : "No recorded preferences"} · {outcome.historyMisses} recorded historical misses</li>)}</ul>
  </details>;
}
