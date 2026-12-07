import type { ReactNode } from "react";
import type { RoomAvailabilityEvidence as Evidence } from '@/lib/room-availability';
import type { RoomAvailabilitySearchEvidence } from '@/lib/room-availability-search';

const capturedTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: 'short', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
});
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const range = (start: number, end: number) => `${clock(start)}–${clock(end)}`;
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]';

export function RoomAvailabilityEvidence({ evidence, explanation, children }: { evidence: Evidence; explanation: string; children?: ReactNode }) {
  const { query, room, source, coverage, conflicts } = evidence;
  const status = evidence.status === 'busy' ? 'Busy in snapshot' : evidence.status === 'no_conflict_in_snapshot' ? 'No conflict in snapshot' : 'Availability unverified';
  const sourceHref = source.url?.startsWith('https://25live.collegenet.com/pro/unc/') ? source.url : null;
  const paragraphs = explanation.split(/\n\s*\n/u);
  const reason = evidence.status === 'unknown' ? paragraphs[1] ?? paragraphs[0] : null;
  const disagrees = room.sourceCapacity !== null && room.configuredCapacity !== null && room.sourceCapacity !== room.configuredCapacity;
  return <section aria-label="Room availability evidence" className="availability-evidence">
    <div className="availability-heading">
      <div className="min-w-0"><h4>{room.name}</h4></div>
      <span className="availability-status" data-status={evidence.status}>{status}</span>
    </div>
    <p className="availability-query"><time dateTime={query.date}>{query.date}</time> · {range(query.startMinute, query.endMinute)} <span>America/New_York</span></p>
    {reason && <p className="availability-explanation whitespace-pre-wrap break-words">{reason}</p>}
    {conflicts.length > 0 && <ul className="availability-conflicts">{conflicts.map((item, index) => {
      const visible = item.visibility === 'visible';
      const hasHold = item.startMinute !== item.eventStartMinute || item.endMinute !== item.eventEndMinute;
      return <li key={`${item.id}:${item.date}:${index}`}>
        <strong>{visible ? item.label : item.visibility === 'private' ? 'Private event' : 'Undisclosed event'}</strong>
        <p><span className="availability-block-time">{range(item.startMinute, item.endMinute)}</span>{visible && item.status ? ` · ${item.status}` : ''}</p>
        {hasHold && <p className="availability-hold-note">Room hold includes setup or takedown. {item.eventStartMinute === item.eventEndMinute ? 'Event occurs outside this dated slice.' : `Event: ${range(item.eventStartMinute, item.eventEndMinute)}.`}</p>}
      </li>;
    })}</ul>}
    {evidence.omittedConflicts > 0 && <p className="notice notice-warning">{evidence.omittedConflicts} additional conflicts are omitted. Narrow the time interval to review them.</p>}
    <p className="availability-limit">{source.kind === "snapshot" ? "25Live snapshot · coverage unverified" : "25Live source unavailable"} · live recheck required.</p>
    <details className="availability-source-details">
      <summary className={focus}>Details</summary>
    <div className="availability-provenance">
      <p>Captured {source.capturedAt ? <time dateTime={source.capturedAt}>{capturedTime.format(new Date(source.capturedAt))}</time> : 'not available'}</p>
      {(room.sourceCapacity !== null || room.configuredCapacity !== null) && <p className={disagrees ? 'availability-capacity-warning' : undefined}>Capacity · 25Live: <strong>{room.sourceCapacity ?? 'unrecorded'}</strong> · App: <strong>{room.configuredCapacity ?? 'unrecorded'}</strong>{disagrees ? ' · source disagreement' : ''}</p>}
    </div>

      <p className="whitespace-pre-wrap break-words mb-3">{explanation}</p>
      <dl>
        <div><dt>Source</dt><dd>{sourceHref ? <a href={sourceHref} target="_blank" rel="noreferrer" className="underline underline-offset-4">{source.name}<span className="sr-only"> (opens in a new tab)</span></a> : source.name}</dd></div>
        <div><dt>Collection</dt><dd>{source.method === 'browser_observation' ? 'Observed in the authorized portal' : source.method === 'its_csv' ? 'ITS CSV export' : source.method === 'ical_export' ? '25Live iCalendar export' : 'Source unavailable for this request'}</dd></div>
        <div><dt>{source.method === 'ical_export' ? 'Import scope' : 'Observed scope'}</dt><dd>{coverage.from && coverage.to ? `${coverage.from} to ${coverage.to}` : 'Not established'}{coverage.startMinute !== null && coverage.endMinute !== null ? ` · ${range(coverage.startMinute, coverage.endMinute)}` : ''}</dd></div>
        <div><dt>Requested events</dt><dd>{coverage.requestedIncluded === true ? 'Included in source view' : coverage.requestedIncluded === false ? 'Excluded from source view' : 'Unknown'}</dd></div>
        {room.sourceName && <div><dt>Source room</dt><dd>{room.sourceName}{room.sourceSpaceId ? ` · location ${room.sourceSpaceId}` : ''}</dd></div>}
        {source.sha256 && <div><dt>Snapshot SHA256</dt><dd className="break-all font-mono text-xs">{source.sha256}</dd></div>}
      </dl>
      {children}
    </details>
  </section>;
}

export function RoomAvailabilitySearchResults({ evidence, explanation, canOpenBooking }: {
  evidence: RoomAvailabilitySearchEvidence;
  explanation: string;
  canOpenBooking: boolean;
}) {
  const { query, matches, source } = evidence;
  const first = matches[0];
  const dates = (from: string, to: string) => from === to ? from : `${from} to ${to}`;
  return <section aria-label="Room search results" className="availability-evidence">
    <div className="availability-heading">
      <div className="min-w-0"><h4>{query.room ?? (query.minCapacity === null ? "Room openings" : `Rooms for ${query.minCapacity}+`)}</h4></div>
      <span className="availability-status" data-status={first ? "no_conflict_in_snapshot" : "unknown"}>{first ? "Candidate openings" : "No confirmed opening"}</span>
    </div>
    <p className="availability-query">{dates(query.from, query.to)} · {range(query.startMinute, query.endMinute)} · {query.durationMinutes} min <span>America/New_York</span></p>
    {first ? <ol className="availability-conflicts">
      {matches.map((slot, index) => <li key={`${slot.date}:${slot.room}`} className="flex flex-wrap items-center justify-between gap-2">
        <div><strong>{slot.room} · <time dateTime={slot.date}>{slot.date}</time></strong><p><span className="availability-block-time">{range(slot.startMinute, slot.endMinute)}</span>{slot.capacity === null ? "" : ` · ${slot.capacity} seats`}</p></div>
        {index === 0 && canOpenBooking && <a className="ui-button"
          href={`/?${new URLSearchParams({ bookRoom: slot.room, bookDate: slot.date, bookStart: String(slot.startMinute), bookEnd: String(slot.endMinute) })}#schedule`}>Open booking form</a>}
      </li>)}
    </ol> : <p className="availability-explanation">{explanation}</p>}
    {source && <details className="availability-source-details">
      <summary className={focus}>Snapshot details</summary>
      <dl>
        <div><dt>Source</dt><dd>{source.name}</dd></div>
        <div><dt>Captured</dt><dd><time dateTime={source.capturedAt}>{capturedTime.format(new Date(source.capturedAt))}</time></dd></div>
        <div><dt>Observed scope</dt><dd>{dates(source.from, source.to)} · {range(source.startMinute, source.endMinute)}</dd></div>
      </dl>
    </details>}
    {first && <p className="availability-limit">25Live snapshot · live recheck required.{source && (source.from > query.from || source.to < query.to) && " Some requested dates are outside the snapshot."}</p>}
  </section>;
}
