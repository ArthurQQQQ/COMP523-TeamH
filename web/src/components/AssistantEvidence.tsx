"use client";

import type { ReactNode } from "react";
import type { HistoricalEvidenceRecord, HistoricalEvidenceResult } from "@/lib/historical-evidence";
import type { CourseSearchResult, RoomStatistics } from "@/lib/scheduling-records";
import type { ConflictEvidence, ConflictReview } from "@/lib/conflict-evidence";
import type { SemesterPreview } from "@/services/semester-planning";
import type { TeachingHistoryResult } from "@/services/teaching-history";
import { formatTimeRange } from "@/lib/scheduling";
import { storedSourceLabel, type DepartmentTableProvenance } from "@/lib/source-provenance";
import { SOURCES } from "./event-style";
import { PLAN_STATUS_LABEL } from "@/lib/plan";

function SourceImportDetails({ value }: { value: DepartmentTableProvenance | null | undefined }) {
  if (!value) return null;
  return <p className="mt-2 break-words text-xs text-[var(--secondary)]">Imported file: {value.filename}<br/>
    Source rows: {value.sourceRowNumbers.slice(0, 20).join(", ")}{value.sourceRowNumbers.length > 20 ? ` · ${value.sourceRowNumbers.length} rows total` : ""}<br/>
    Uploaded {new Date(value.importedAt).toLocaleString()}<br/><span className="break-all">SHA-256: {value.digest}</span><br/>
    This snapshot does not establish current availability or complete term coverage.</p>;
}

export function CourseResults({ result }: { result: CourseSearchResult }) {
  return <section aria-label="Course search results" className="evidence-courses evidence-section">
    <h3 className="evidence-heading">Matching courses ({result.total}{result.truncated ? "+" : ""})</h3>
    {result.courses.length === 0 && <p className="evidence-note">No matches. Try a course code, topic or Class Number.</p>}
    {result.courses.map((course) => <article key={course.id} className="course-row">
      <h4 className="course-heading"><strong>{course.code}.{course.section}</strong><span className="course-title">{course.title}</span></h4>
      <p className="course-meta">{course.term} · Class Number {course.classNumber ?? "unrecorded"} · {course.enrollment} students</p>
      {result.detailScope !== "public" && <p className="course-meta">{course.instructor ?? "Instructor unrecorded"}</p>}
      <div className="course-meetings">{course.meetings.map((meeting, index) => <div key={index} className="course-meeting">
        <strong className="course-room">{meeting.room ?? "Unassigned"}</strong>
        <div><p className="course-time">{meeting.days.join("/")} {formatTimeRange(meeting.startMinute, meeting.endMinute)}</p><p className="course-meta">{meeting.from} to {meeting.to}</p>
          {meeting.planStatus && <p className="course-meta">Plan · {PLAN_STATUS_LABEL[meeting.planStatus]}</p>}
          {meeting.campusRoom && <p className="course-meta">Campus room · other bookings unknown</p>}
          {meeting.liveComparison && <p className="course-meta">25Live · {meeting.liveComparison === "unrecorded" ? "Comparison unrecorded" : meeting.liveComparison === "matches" ? "Room, days and time match; date coverage unverified" : meeting.liveDifferences?.map((difference) => `${difference.field}: ${difference.live} → ${difference.planned}`).join("; ") || "Recorded plan differs"}</p>}
        </div>
      </div>)}</div>
      <details className="evidence-details"><summary>Identity and source aliases</summary><div className="evidence-details-body">{result.detailScope !== "public" && <p className="break-all">Record ID {course.id}</p>}<ul>{course.meetings.map((meeting, index) => <li key={`meeting-${index}`}>{meeting.room ?? "Unassigned room"} · {meeting.days.join("/")} {formatTimeRange(meeting.startMinute, meeting.endMinute)} · {meeting.from} to {meeting.to} · {storedSourceLabel(meeting.source)} · {meeting.exactDates ? `${meeting.exactDates} recorded dates` : "weekly pattern"}<SourceImportDetails value={meeting.sourceImport}/></li>)}</ul><ul>{course.aliases.map((alias, index) => <li key={index}>{storedSourceLabel(alias.source)} · {alias.term} · {alias.code}.{alias.section} · {alias.classNumber ?? "Class Number unrecorded"}</li>)}</ul></div></details>
    </article>)}
    {result.truncated && <p className="evidence-note">More results exist. Refine the search or choose a term.</p>}
  </section>;
}

const conflictLabels = {
  overlap: "Room overlap",
  possible_duplicate: "Possible duplicate",
  source_disagreement: "Source difference",
};
const monthLabel = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const sampleLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function formatEvidenceDate(date: string, formatter: Intl.DateTimeFormat) {
  const parsed = new Date(date + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) ? formatter.format(parsed) : date;
}

function ConflictDates({ dates, count }: { dates: string[]; count: number }) {
  const months = new Map<string, string[]>();
  for (const date of dates) {
    const month = date.slice(0, 7);
    if (!months.has(month)) months.set(month, []);
    months.get(month)!.push(String(Number(date.slice(8))));
  }
  return <>
    {dates.length === 0 && <p>No dates listed.</p>}
    <dl className="conflict-months">{Array.from(months, ([month, days]) => <div key={month}>
      <dt>{formatEvidenceDate(month + "-01", monthLabel)}</dt><dd>{days.join(", ")}</dd>
    </div>)}</dl>
    {count > dates.length && <p>Showing the first {dates.length} of {count} dates.</p>}
  </>;
}

function ConflictPair({ item, publicOnly }: { item: ConflictEvidence; publicOnly: boolean }) {
  const [first, second] = item.sides;
  const rooms = [...new Set(item.sides.map((side) => side.roomName ?? "Room unrecorded"))];
  const start = Math.max(first.startMinute, second.startMinute);
  const end = Math.min(first.endMinute, second.endMinute);
  const sameRoom = first.roomId && first.roomId === second.roomId;
  const overlap = sameRoom && start < end && item.overlappingDateCount > 0;
  const dateUnit = item.overlappingDateCount === 1 ? "date" : "dates";
  const dateSummary = item.classification === "source_disagreement" ? "shared" : "affected";
  return <article className="conflict-pair">
    <header className="conflict-heading">
      <div><p className="conflict-kind" data-kind={item.classification}>{conflictLabels[item.classification]}</p>
        <h4>{rooms.join(" / ")}{overlap && <> <span>· {formatTimeRange(start, end)}</span></>}</h4></div>
      <p className="conflict-date-count">{item.overlappingDateCount} {dateSummary} {dateUnit}</p>
    </header>
    <div className="conflict-cards">{item.sides.map((side) => {
      const source = Object.hasOwn(SOURCES, side.source) ? SOURCES[side.source as keyof typeof SOURCES] : undefined;
      return <div key={[side.source, side.kind, side.id].join(":")} className="conflict-side">
        <p className="conflict-source-name"><span aria-hidden="true" style={{ backgroundColor: source?.color }}/>{source?.label ?? storedSourceLabel(side.source)}</p>
        <strong>{side.label}</strong>
        <p className="conflict-source-time">{formatTimeRange(side.startMinute, side.endMinute)}{!sameRoom && ` · ${side.roomName ?? "Room unrecorded"}`}</p>
      </div>;
    })}</div>
    <details className="conflict-row">
      <summary>Dates and source details{item.overlappingDates.length > 0 && <span className="conflict-sample" aria-hidden="true">{item.overlappingDates.slice(0, 3).map((date) => formatEvidenceDate(date, sampleLabel)).join(", ")}{item.overlappingDateCount > 3 && "…"}</span>}</summary>
      <div className="evidence-details-body">
        <p>{item.explanation}</p>
        <h5>Overlapping dates ({item.overlappingDateCount})</h5>
        <ConflictDates dates={item.overlappingDates} count={item.overlappingDateCount}/>
        {item.sides.map((side) => {
          const dates = side.recordedDates;
          const count = side.recordedDateCount ?? dates?.length ?? 0;
          const matches = dates && count === dates.length && count === item.overlappingDateCount &&
            dates.length === item.overlappingDates.length && dates.every((date, index) => date === item.overlappingDates[index]);
          return <div className="conflict-source-details" key={[side.source, side.kind, side.id].join(":")}>
            <h5>{side.label} · {storedSourceLabel(side.source)}</h5>
            {(!publicOnly || side.term || side.classNumber) && <p>{side.term ?? "Term unrecorded"} · Class Number {side.classNumber ?? "unrecorded"}{!publicOnly && <><br/>Source ID {side.externalId ?? side.id}</>}</p>}
            <SourceImportDetails value={side.sourceImport}/>
            {dates && (matches ? <p>Source dates ({count}) match the overlapping dates.</p>
              : <><p>Source dates ({count})</p><ConflictDates dates={dates} count={count}/></>)}
          </div>;
        })}
      </div>
    </details>
  </article>;
}

export function ConflictResults({ result }: { result: ConflictReview }) {
  const publicOnly = result.detailScope === "public";
  return <section aria-label="Conflict source evidence" className="evidence-conflicts evidence-section">
    <h3 className="evidence-heading">Conflict source review</h3>
    {result.scopeNote && <p className="evidence-note">{result.scopeNote}</p>}
    <dl className="conflict-counts">
      <div className="conflict-count is-overlap" data-active={result.counts.overlap > 0}><dt>Overlaps</dt><dd>{result.counts.overlap}</dd></div>
      <div className="conflict-count is-duplicate" data-active={result.counts.possibleDuplicate > 0}><dt>Possible duplicates</dt><dd>{result.counts.possibleDuplicate}</dd></div>
      <div className="conflict-count is-source" data-active={result.counts.sourceDisagreement > 0}><dt>Source differences</dt><dd>{result.counts.sourceDisagreement}</dd></div>
    </dl>
    {result.items.length === 0 && <p className="evidence-note">No flagged pairs in the loaded schedule.</p>}
    {result.omittedItems > 0 && <p className="evidence-note">{result.omittedItems} more pairs need review. Showing the first 500.</p>}
    {result.items.slice(0, 2).map((item) => <ConflictPair key={item.id} item={item} publicOnly={publicOnly}/>)}
    {result.items.length > 2 && <details className="evidence-details conflict-more"><summary>{result.items.length - 2} more flagged {result.items.length === 3 ? "pair" : "pairs"}</summary>
      {result.items.slice(2).map((item) => <ConflictPair key={item.id} item={item} publicOnly={publicOnly}/>)}
    </details>}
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

function TeachingInstructorEvidence({ instructor }: { instructor: TeachingHistoryResult["instructors"][number] }) {
  const { affiliation, courseExperience } = instructor.experience;
  return <article className="instructor-outcome">
    <p className="outcome-summary"><strong>{instructor.name}</strong><span>{courseExperience.status === "returning" ? "Verified prior teaching" : courseExperience.status === "unknown" ? "Evidence incomplete" : "No verified match"}</span></p>
    <p className="course-meta">{courseExperience.status === "returning" ? `${courseExperience.priorTerms.join(", ")} · ${instructor.priorRoomNames.join(", ") || "Room not in current inventory"}` : "Prior-course experience is not established. Missing history does not mean a new instructor."}</p>
    <details className="evidence-details"><summary>Evidence and affiliation</summary><div className="evidence-details-body">
      <p>{affiliation.status === "recorded" ? `Confirmed UNC start: ${affiliation.startedOn}` : "UNC start date unconfirmed"}<br/>{affiliation.source ?? "No confirmed affiliation source"}</p>
      <p>{courseExperience.evidenceCount} verified earlier teaching records · As of {instructor.experience.asOf}</p>
      {courseExperience.notes.map((note, index) => <p key={index}>{note}</p>)}
    </div></details>
  </article>;
}

export function TeachingHistoryResults({ result }: { result: TeachingHistoryResult }) {
  return <section aria-label="Verified teaching history" className="evidence-section">
    <h3 className="evidence-heading">Verified teaching history</h3>
    <p className="course-meta">{result.courseCode}{result.topic ? ` · ${result.topic}` : ""} · Before {result.term}</p>
    {result.truncated ? <p className="notice notice-warning">History lookup is incomplete. Review the full records before using room priority.</p> : null}
    {result.instructors.length ? result.instructors.slice(0, 5).map((instructor) => <TeachingInstructorEvidence key={instructor.id} instructor={instructor}/>) : <p className="evidence-note">No verified earlier teaching match in recorded data. This does not establish that anyone is new to the course or to UNC.</p>}
    {result.instructors.length > 5 ? <details className="evidence-details"><summary>More recorded instructors ({result.instructors.length - 5})</summary>{result.instructors.slice(5).map((instructor) => <TeachingInstructorEvidence key={instructor.id} instructor={instructor}/>)}</details> : null}
    <p className="evidence-note">Past rooms are evidence, not stated preferences. Sign-in and employment dates do not determine seniority priority.</p>
    <details className="evidence-details"><summary>Lookup scope and method</summary><p className="evidence-details-body">As of {result.asOf}. {result.note}</p></details>
  </section>;
}

export function HistoricalEvidenceCard({ record, children }: { record: HistoricalEvidenceRecord; children?: ReactNode }) {
  const status = record.reviewStatus === "PENDING" ? "Pending review" : record.reviewStatus === "CONFIRMED" ? "Confirmed" : "Rejected";
  return <article className="course-row min-w-0">
    <div className="flex flex-wrap items-start justify-between gap-2"><h4 className="course-heading min-w-0"><strong>{record.courseCode ?? (record.courseAliases.join(" / ") || "Course code unrecorded")}{record.section ? `.${record.section}` : ""}</strong><span className="course-title">{record.title}</span></h4><span className="result-status shrink-0">{status}</span></div>
    <p className="course-meta">{record.term} · {record.instructorName ?? "Instructor unrecorded"}</p>
    <p className="course-meta">{record.roomName ?? record.roomRaw ?? "Room unrecorded"} · {record.scheduleRaw ?? "Schedule unrecorded"}</p>
    <p className="course-meta">{record.evidenceKind === "historical_planning_draft" ? "Historical planning draft · reference only" : "Published course schedule"}</p>
    <p className="mt-2 text-sm"><a href={record.sourceUrl} target="_blank" rel="noopener noreferrer" className="break-words font-medium text-[var(--accent)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4">{record.sourceName}<span className="sr-only"> (opens in a new tab)</span></a><span className="course-meta"> · Source row {record.sourceRow}</span></p>
    <details className="evidence-details"><summary>Source details</summary><div className="evidence-details-body space-y-2"><p className="break-all">{record.sourceUrl}</p><p>Retrieved {new Date(record.retrievedAt).toLocaleString()}<br/>Historical Class Number {record.classNumber ?? "unrecorded"} · Not reused for a new term</p>{record.courseAliases.length ? <p>Explicit course aliases: {record.courseAliases.join(", ")}</p> : null}{record.notes ? <p>{record.notes}</p> : null}<p className="break-all text-xs">Source hash {record.sourceHash}</p></div></details>
    {children}
  </article>;
}

export function HistoricalEvidenceResults({ result }: { result: HistoricalEvidenceResult }) {
  return <section aria-label="Historical teaching source evidence" className="evidence-section">
    <h3 className="evidence-heading">Teaching history sources ({result.matchedTotal})</h3>
    <p className="course-meta">{result.counts.pending} Pending review · {result.counts.confirmed} Confirmed · {result.counts.rejected} Rejected · {result.counts.planningDrafts} planning drafts in {result.total} stored records</p>
    {result.records.length ? result.records.map((record) => <HistoricalEvidenceCard key={record.id} record={record}/>) : <p className="evidence-note">No source records match. Try a course code, topic or instructor name.</p>}
    {result.hasMore ? <p className="evidence-note">More records match. Refine your query, or browse all pages in Teaching history under Courses.</p> : null}
    <p className="evidence-note">{result.note}</p>
    <p className="evidence-note">Pending published history is advisory and requires opt-in for a room preview. Historical rooms are not teacher preferences. Planning drafts and Rejected sources receive no room priority.</p>
  </section>;
}

export function PlanningInsights({ preview }: { preview: SemesterPreview }) {
  const { policy, metrics, instructorOutcomes, search } = preview.plan;
  if (!metrics) return null;
  return <section aria-label="Allocation policy and instructor outcomes" className="planning-insights">
    <h4 className="evidence-heading">Allocation policy and instructor outcomes</h4>
    <p className="insights-policy">Policy · {policy === "continuity" ? "Preserve room continuity" : policy === "teaching-continuity" ? "Verified teaching continuity" : policy === "historical-evidence" ? "Historical evidence (pending advisory)" : "Balanced preferences"}</p>
    <dl className="insights-metrics"><div><dt>Assigned</dt><dd>{metrics.assigned}</dd></div><div><dt>Preference misses</dt><dd>{metrics.totalPreferenceMisses}</dd></div><div><dt>Room changes</dt><dd>{metrics.continuityChanges}</dd></div>{metrics.verifiedTeachingRoomMisses !== undefined ? <div><dt>Confirmed room misses</dt><dd>{metrics.verifiedTeachingRoomMisses}</dd></div> : null}{policy === "historical-evidence" && metrics.publishedTeachingRoomMisses !== undefined ? <div><dt>Pending advisory misses</dt><dd>{metrics.publishedTeachingRoomMisses}</dd></div> : null}</dl>
    <ul className="instructor-outcomes">{instructorOutcomes?.map((outcome) => <li key={outcome.instructorId} className="instructor-outcome"><p className="outcome-summary"><strong>{outcome.name}</strong><span>{outcome.assigned}/{outcome.requested} assigned</span></p><p className="outcome-meta">{outcome.hasPreferences ? `${outcome.preferencesMet} preferences met, ${outcome.preferenceMisses} missed` : "No recorded preferences"} · {outcome.historyMisses} recorded historical misses</p></li>)}</ul>
    {preview.teachingEvidence?.length ? <div className="teaching-evidence"><h4 className="evidence-heading">Verified teaching background</h4>{preview.teachingEvidence.map((evidence) => <article key={evidence.requestId} className="instructor-outcome"><p className="outcome-summary"><strong>{evidence.instructorName}</strong><span>{evidence.courseCode}</span></p><p className="course-meta">{evidence.experience.affiliation.status === "recorded" ? `Confirmed UNC start: ${evidence.experience.affiliation.startedOn}` : "UNC start date unconfirmed"}</p><p className="course-meta">{evidence.experience.courseExperience.status === "returning" ? `Prior teaching: ${evidence.experience.courseExperience.priorTerms.join(", ")} · ${evidence.priorRoomNames.join(", ") || "Room not in current inventory"}` : "No verified prior teaching match. This does not establish that the instructor is new."}</p><details className="evidence-details"><summary>Evidence and method</summary><p>{evidence.experience.affiliation.source ?? "No confirmed affiliation source"}</p><p>As of {evidence.experience.asOf}. Only confirmed prior terms and matching course/topic are used. Login dates do not determine seniority.</p></details></article>)}</div> : null}
    {preview.historicalEvidence?.length ? <div className="teaching-evidence"><h4 className="evidence-heading">Historical source evidence</h4>{preview.historicalEvidence.map((evidence) => <section key={evidence.requestId} className="space-y-2"><p className="course-meta">Confirmed rooms: {evidence.confirmedRoomNames.join(", ") || "No confirmed historical room"}<br/>Pending review rooms: {evidence.pendingRoomNames.join(", ") || "None"}</p>{evidence.records.map((record) => <HistoricalEvidenceCard key={record.id} record={record}/>)}</section>)}<p className="evidence-note">{policy === "historical-evidence" ? "Pending published rooms are advisory after confirmed continuity, fairness and explicit preferences." : "Pending room evidence is shown for review and does not affect this draft."} Historical rooms do not establish a stated preference or seniority.</p></div> : null}
    {search && <p className="evidence-note">{search.optimal ? "Completed the bounded search." : "Search limit reached; showing the best draft found."} Explored {search.explored} alternatives.</p>}
  </section>;
}
