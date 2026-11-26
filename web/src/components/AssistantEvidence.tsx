"use client";

import type { CourseSearchResult, RoomStatistics } from "@/lib/scheduling-records";
import type { ConflictReview } from "@/lib/conflict-evidence";
import type { SemesterPreview } from "@/services/semester-planning";
import { formatTimeRange } from "@/lib/scheduling";

export function CourseResults({ result }: { result: CourseSearchResult }) {
  return <section aria-label="Course search results" className="evidence-courses evidence-section">
    <h3 className="evidence-heading">Matching courses ({result.total}{result.truncated ? "+" : ""})</h3>
    {result.courses.length === 0 && <p className="evidence-note">No matches. Try a course code, topic or Class Number.</p>}
    {result.courses.map((course) => <article key={course.id} className="course-row">
      <h4 className="course-heading"><strong>{course.code}.{course.section}</strong><span className="course-title">{course.title}</span></h4>
      <p className="course-meta">{course.term} · Class Number {course.classNumber ?? "unrecorded"} · {course.enrollment} students</p>
      <p className="course-meta">{course.instructor ?? "Instructor unrecorded"}</p>
      <div className="course-meetings">{course.meetings.map((meeting, index) => <div key={index} className="course-meeting">
        <strong className="course-room">{meeting.room ?? "Unassigned"}</strong>
        <div><p className="course-time">{meeting.days.join("/")} {formatTimeRange(meeting.startMinute, meeting.endMinute)}</p><p className="course-meta">{meeting.from} to {meeting.to}</p></div>
      </div>)}</div>
      <details className="evidence-details"><summary>Identity and source aliases</summary><div className="evidence-details-body"><p className="break-all">Record ID {course.id}</p><ul>{course.meetings.map((meeting, index) => <li key={`meeting-${index}`}>{meeting.room ?? "Unassigned room"} · {meeting.days.join("/")} {formatTimeRange(meeting.startMinute, meeting.endMinute)} · {meeting.from} to {meeting.to} · {meeting.source} · {meeting.exactDates ? `${meeting.exactDates} recorded dates` : "weekly pattern"}</li>)}</ul><ul>{course.aliases.map((alias, index) => <li key={index}>{alias.source} · {alias.term} · {alias.code}.{alias.section} · {alias.classNumber ?? "Class Number unrecorded"}</li>)}</ul></div></details>
    </article>)}
    {result.truncated && <p className="evidence-note">More results exist. Refine the search or choose a term.</p>}
  </section>;
}

export function ConflictResults({ result }: { result: ConflictReview }) {
  return <section aria-label="Conflict source evidence" className="evidence-conflicts evidence-section">
    <h3 className="evidence-heading">Conflict source review</h3>
    <dl className="conflict-counts">
      <div className="conflict-count is-overlap" data-active={result.counts.overlap > 0}><dt>Overlaps</dt><dd>{result.counts.overlap}</dd></div>
      <div className="conflict-count is-duplicate" data-active={result.counts.possibleDuplicate > 0}><dt>Possible duplicates</dt><dd>{result.counts.possibleDuplicate}</dd></div>
      <div className="conflict-count is-source" data-active={result.counts.sourceDisagreement > 0}><dt>Source differences</dt><dd>{result.counts.sourceDisagreement}</dd></div>
    </dl>
    {result.items.length === 0 && <p className="evidence-note">No flagged pairs in the loaded schedule.</p>}
    {result.omittedItems > 0 && <p className="evidence-note">{result.omittedItems} more pairs need review. Showing the first 500.</p>}
    {result.items.map((item) => <details key={item.id} className="conflict-row">
      <summary><span className="conflict-kind">{item.classification.replaceAll("_", " ")}</span><span className="conflict-pair">{item.sides.map((side) => side.label).join(" / ")}</span><span className="conflict-sources">{item.sides.map((side) => side.source).join(" / ")}</span></summary>
      <div className="evidence-details-body"><p>{item.explanation}</p>
      {item.sides.map((side) => <div key={`${side.source}-${side.id}`} className="conflict-side">
        <p>{side.label} · {side.source}<br/>{side.roomName ?? "Room unrecorded"} · {formatTimeRange(side.startMinute, side.endMinute)}<br/>{side.term ?? "Term unrecorded"} · Class Number {side.classNumber ?? "unrecorded"}<br/>Source ID {side.externalId ?? side.id}</p>
        {side.recordedDates && <p>Source dates ({side.recordedDateCount ?? side.recordedDates.length}) · {side.recordedDates.join(", ") || "No effective meeting dates"}{(side.recordedDateCount ?? 0) > side.recordedDates.length ? ` · Showing the first ${side.recordedDates.length} dates` : ""}</p>}
      </div>)}
      <p className="conflict-dates">Overlapping dates ({item.overlappingDateCount}) · {item.overlappingDates.join(", ") || "Compare the source records"}</p>
      {item.overlappingDateCount > item.overlappingDates.length && <p>Showing the first {item.overlappingDates.length} dates.</p>}</div>
    </details>)}
    <details className="evidence-details"><summary>Source review details</summary><p className="evidence-details-body">Generated {new Date(result.generatedAt).toLocaleString()}. Confirm the source and proposed change with the scheduler.</p></details>
  </section>;
}

export function RoomStats({ result }: { result: RoomStatistics }) {
  return <section aria-label="Room inventory statistics" className="evidence-rooms evidence-section">
    <h3 className="evidence-heading">Recorded room inventory ({result.totalRooms})</h3>
    <div className="room-inventory-list">{result.buildings.map((building) => <div key={building.building} className="room-inventory-row">
      <div className="room-inventory-heading"><h4>{building.building}</h4><strong>{building.rooms} <span>rooms</span></strong></div>
      <p className="course-meta">{building.classrooms} classrooms · <span className="room-capacity">{building.minSeats}–{building.maxSeats} seats</span> per room</p>
      <p className="course-meta">{building.recordedSeats} seats total · {building.missingFeatures} rooms with features unrecorded · {building.missingLocation} with location details unrecorded</p>
    </div>)}
    </div>
    <details className="evidence-details"><summary>Room details</summary><div className="evidence-details-body">{result.rooms.map((room) => <p key={room.id} className="room-record"><strong>{room.name}</strong> · {room.category ?? "Unrecorded type"} · {room.capacity} seats<br/>{room.location ?? "Location details unrecorded"} · {room.features.join(", ") || "Features unrecorded"}</p>)}</div></details>
    <p className="evidence-note">{result.note}</p>
  </section>;
}

export function PlanningInsights({ preview }: { preview: SemesterPreview }) {
  const { policy, metrics, instructorOutcomes, search } = preview.plan;
  if (!metrics) return null;
  return <section aria-label="Allocation policy and instructor outcomes" className="planning-insights">
    <h4 className="evidence-heading">Allocation policy and instructor outcomes</h4>
    <p className="insights-policy">Policy · {policy === "continuity" ? "Preserve room continuity" : "Balanced preferences"}</p>
    <dl className="insights-metrics"><div><dt>Assigned</dt><dd>{metrics.assigned}</dd></div><div><dt>Preference misses</dt><dd>{metrics.totalPreferenceMisses}</dd></div><div><dt>Room changes</dt><dd>{metrics.continuityChanges}</dd></div></dl>
    <ul className="instructor-outcomes">{instructorOutcomes?.map((outcome) => <li key={outcome.instructorId} className="instructor-outcome"><p className="outcome-summary"><strong>{outcome.name}</strong><span>{outcome.assigned}/{outcome.requested} assigned</span></p><p className="outcome-meta">{outcome.hasPreferences ? `${outcome.preferencesMet} preferences met, ${outcome.preferenceMisses} missed` : "No recorded preferences"} · {outcome.historyMisses} recorded historical misses</p></li>)}</ul>
    {search && <p className="evidence-note">{search.optimal ? "Completed the bounded search." : "Search limit reached; showing the best draft found."} Explored {search.explored} alternatives.</p>}
  </section>;
}
