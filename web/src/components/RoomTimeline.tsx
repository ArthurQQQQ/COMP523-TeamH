"use client";

import { useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { buildingName, OPEN_HOURS } from "@/lib/room-search";
import { formatTimeRange, WEEKDAYS, type Weekday } from "@/lib/scheduling";
import DetailDialog from "./DetailDialog";
import { Legend, ProblemBadge, sourceColor } from "./event-style";
import { noopSubscribe } from "@/lib/client-ready";
import type { CalendarItem } from "./ScheduleCalendar";

export interface TimelineRoom {
  name: string;
  /** Unknown for rooms outside our buildings. */
  capacity: number | null;
  category: string | null;
}

/** Where something was dropped, or the empty stretch someone dragged across. */
export interface TimelineDrop {
  roomName: string;
  day: Weekday;
  startMinute: number;
  endMinute: number;
}

const SNAP = 5;
const snap = (minute: number) => Math.round(minute / SNAP) * SNAP;

const SPAN = OPEN_HOURS.end - OPEN_HOURS.start;
const HOURS = Array.from({ length: SPAN / 60 + 1 }, (_, i) => OPEN_HOURS.start + i * 60);
const LANE_HEIGHT = 26;
const WEEKDAY_OF = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
const SCHOOL_DAYS: Weekday[] = ["MON", "TUE", "WED", "THU", "FRI"];

/**
 * One day, every room: rooms down the side, time across the top (like 25Live's daily availability
 * grid). Click a booking for details, or a room name for that room's week.
 */
export default function RoomTimeline({
  rooms,
  items,
  onSelectRoom,
  days,
  date: fixedDate,
  highlight,
  initialDate,
  onItemClick,
  onMove,
  onSlotSelect,
}: {
  rooms: TimelineRoom[];
  items: CalendarItem[];
  onSelectRoom?: (room: string) => void;
  /** Start here instead of today (e.g. a term that hasn't started). */
  initialDate?: string;
  /** Instead of the detail dialog. */
  onItemClick?: (id: string) => void;
  /** Lets people drag a booking to another time or room. */
  onMove?: (id: string, to: TimelineDrop) => void;
  /** Lets people drag across empty time in a room. */
  onSlotSelect?: (slot: TimelineDrop) => void;
  /** Only step through these weekdays (e.g. a search for Wednesdays). */
  days?: Weekday[];
  /** Show this date and hide the day controls. */
  date?: string | null;
  /** A requested time to shade, e.g. from a search. */
  highlight?: { start: number; end: number } | null;
}) {
  // Render in the browser only: "today" depends on the viewer's clock and time zone.
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const [viewDate, setViewDate] = useState(() => (isClient ? initialDate || localToday() : ""));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // A booking being dragged (ghost shown at its new place) and an empty stretch being selected.
  const [drag, setDrag] = useState<{ id: string; roomName: string; startMinute: number; duration: number; moved: boolean } | null>(null);
  const [selection, setSelection] = useState<{ roomName: string; from: number; to: number } | null>(null);
  const origin = useRef<{ x: number; y: number; startMinute: number; width: number } | null>(null);
  if (!isClient) return <div className="min-h-[600px]" />;

  const allowed = days?.length ? days : SCHOOL_DAYS;
  const today = localToday();
  const date = fixedDate ?? nextAllowed(viewDate || initialDate || today, allowed, 0);
  const step = (dir: 1 | -1) => setViewDate(nextAllowed(addDays(date, dir), allowed, dir));
  const weekday = weekdayOf(date);

  const onDay = items.filter((i) => i.roomName && i.startRecur <= date && date < i.endRecur &&
    (i.meetingDates?.length ? i.meetingDates.includes(date) : i.days.includes(weekday)) && !i.excludedDates?.includes(date));
  const byRoom = new Map<string, CalendarItem[]>();
  for (const i of onDay) byRoom.set(i.roomName!, [...(byRoom.get(i.roomName!) ?? []), i]);

  const known = ["Classroom", "Conference Room"];
  const otherCategories = [...new Set(rooms.map((r) => r.category).filter((c): c is string => Boolean(c) && !known.includes(c!)))];
  const groups = [
    { label: "Classrooms", rooms: rooms.filter((r) => r.category === "Classroom") },
    { label: "Conference rooms", rooms: rooms.filter((r) => r.category === "Conference Room") },
    { label: "Other rooms", rooms: rooms.filter((r) => !r.category) },
    ...otherCategories.map((c) => ({ label: c, rooms: rooms.filter((r) => r.category === c) })),
  ].filter((g) => g.rooms.length);

  // Minutes from a pointer position over a room's track.
  const minuteAt = (clientX: number, track: Element) => {
    const rect = track.getBoundingClientRect();
    return OPEN_HOURS.start + ((clientX - rect.left) / rect.width) * SPAN;
  };
  const roomAt = (clientX: number, clientY: number) => document.elementFromPoint(clientX, clientY)?.closest("[data-room]")?.getAttribute("data-room") ?? null;

  const startDrag = (e: ReactPointerEvent<HTMLButtonElement>, item: CalendarItem) => {
    if (!onMove || e.button !== 0) return;
    const track = e.currentTarget.closest("[data-room]")!;
    origin.current = { x: e.clientX, y: e.clientY, startMinute: item.startMinute, width: track.getBoundingClientRect().width };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id: item.id, roomName: item.roomName!, startMinute: item.startMinute, duration: item.endMinute - item.startMinute, moved: false });
  };
  const moveDrag = (e: ReactPointerEvent) => {
    if (!drag || !origin.current) return;
    const dx = e.clientX - origin.current.x;
    const moved = drag.moved || Math.abs(dx) > 4 || Math.abs(e.clientY - origin.current.y) > 4;
    const start = Math.min(Math.max(snap(origin.current.startMinute + (dx / origin.current.width) * SPAN), OPEN_HOURS.start), OPEN_HOURS.end - drag.duration);
    setDrag({ ...drag, moved, startMinute: start, roomName: roomAt(e.clientX, e.clientY) ?? drag.roomName });
  };
  const endDrag = (item: CalendarItem) => {
    const d = drag;
    setDrag(null);
    origin.current = null;
    if (!d || !d.moved) return onItemClick ? onItemClick(item.id) : setSelectedId(item.id);
    if (d.roomName !== item.roomName || d.startMinute !== item.startMinute) {
      onMove?.(item.id, { roomName: d.roomName, day: weekday, startMinute: d.startMinute, endMinute: d.startMinute + d.duration });
    }
  };

  const startSelect = (e: ReactPointerEvent<HTMLDivElement>, roomName: string) => {
    if (!onSlotSelect || e.button !== 0 || e.target !== e.currentTarget) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const m = snap(minuteAt(e.clientX, e.currentTarget));
    setSelection({ roomName, from: m, to: m });
  };
  const moveSelect = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!selection) return;
    setSelection({ ...selection, to: Math.min(Math.max(snap(minuteAt(e.clientX, e.currentTarget)), OPEN_HOURS.start), OPEN_HOURS.end) });
  };
  const endSelect = () => {
    const s = selection;
    setSelection(null);
    if (!s || Math.abs(s.to - s.from) < 15) return;
    onSlotSelect?.({ roomName: s.roomName, day: weekday, startMinute: Math.min(s.from, s.to), endMinute: Math.max(s.from, s.to) });
  };

  const nowMinute = date === today ? minutesNow() : null;
  const pct = (minute: number) => `${((Math.min(Math.max(minute, OPEN_HOURS.start), OPEN_HOURS.end) - OPEN_HOURS.start) / SPAN) * 100}%`;

  return (
    <div className="room-timeline space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="timeline-date">{longDate(date)}</h3>
        {!fixedDate && (
          <div className="flex items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => setViewDate(nextAllowed(today, allowed, 0))}
              className="rounded border border-zinc-300 px-3 py-1 hover:bg-zinc-50"
            >
              Today
            </button>
            <button type="button" onClick={() => step(-1)} aria-label="Previous day" className="rounded border border-zinc-300 px-3 py-1 hover:bg-zinc-50">
              ‹
            </button>
            <button type="button" onClick={() => step(1)} aria-label="Next day" className="rounded border border-zinc-300 px-3 py-1 hover:bg-zinc-50">
              ›
            </button>
          </div>
        )}
      </div>

      <p className="timeline-scroll-hint">Scroll across to explore the day. Room names stay in view.</p>
      <div className="timeline-scroll" role="region" aria-label="Room timeline" tabIndex={0}>
        <div className="min-w-[760px]">
          {/* Hour scale */}
          <div className="timeline-layout grid grid-cols-[9.5rem_1fr] border-b border-zinc-200 text-xs text-zinc-500">
            <div className="timeline-room-heading px-3 py-2">Room</div>
            <div className="relative h-8">
              {HOURS.map((h) => (
                <span
                  key={h}
                  className={`absolute top-2 tabular-nums ${h === OPEN_HOURS.end ? "-translate-x-full pr-1" : h === OPEN_HOURS.start ? "pl-1" : "-translate-x-1/2"}`}
                  style={{ left: pct(h) }}
                >
                  {hourLabel(h)}
                </span>
              ))}
            </div>
          </div>

          {groups.map((group) => (
            <div key={group.label}>
              <div className="timeline-group-label">
                {group.label}
              </div>
              {group.rooms.map((room) => {
                const lanes = assignLanes(byRoom.get(room.name) ?? []);
                const laneCount = Math.max(1, ...lanes.map((l) => l.lane + 1));
                return (
                  <div key={room.name} className="timeline-layout grid grid-cols-[9.5rem_1fr] border-b border-zinc-100 last:border-b-0">
                    {onSelectRoom ? (
                      <button
                        type="button"
                        onClick={() => onSelectRoom(room.name)}
                        className="timeline-room-name text-left"
                        title={`Show ${room.name}'s week`}
                      >
                        <span className="font-medium text-zinc-900 underline-offset-2 hover:underline">{room.name}</span>
                        {room.capacity != null && <span className="text-xs tabular-nums text-zinc-500">{room.capacity} seats</span>}
                      </button>
                    ) : (
                      <div className="timeline-room-name">
                        <span className="font-medium text-zinc-900">{room.name}</span>
                        {room.capacity != null && <span className="text-xs tabular-nums text-zinc-500">{room.capacity} seats</span>}
                      </div>
                    )}
                    <div
                      data-room={room.name}
                      className={`relative ${onSlotSelect ? "cursor-crosshair" : ""} ${drag?.moved && drag.roomName === room.name ? "bg-sky-50" : ""}`}
                      style={{ height: Math.max(45, laneCount * LANE_HEIGHT + 10), touchAction: onSlotSelect || onMove ? "none" : undefined }}
                      onPointerDown={(e) => startSelect(e, room.name)}
                      onPointerMove={moveSelect}
                      onPointerUp={endSelect}
                    >
                      {selection?.roomName === room.name && selection.from !== selection.to && (
                        <div
                          className="pointer-events-none absolute inset-y-1 rounded border-2 border-dashed border-sky-500 bg-sky-100/70"
                          style={{ left: pct(Math.min(selection.from, selection.to)), width: `calc(${pct(Math.max(selection.from, selection.to))} - ${pct(Math.min(selection.from, selection.to))})` }}
                        />
                      )}
                      {drag?.moved && drag.roomName === room.name && (
                        <div
                          className="pointer-events-none absolute z-10 overflow-hidden whitespace-nowrap rounded border-2 border-dashed border-sky-600 bg-sky-200/80 px-1.5 text-xs leading-[18px] text-sky-900"
                          style={{ left: pct(drag.startMinute), width: `calc(${pct(drag.startMinute + drag.duration)} - ${pct(drag.startMinute)})`, top: 5, height: LANE_HEIGHT - 4 }}
                        >
                          {formatTimeRange(drag.startMinute, drag.startMinute + drag.duration)}
                        </div>
                      )}

                      {HOURS.map((h) => (
                        <div key={h} className="absolute inset-y-0 border-l border-zinc-100" style={{ left: pct(h) }} />
                      ))}
                      {highlight && (
                        <div
                          className="absolute inset-y-0 border-x border-sky-300 bg-sky-100/60"
                          style={{ left: pct(highlight.start), width: `calc(${pct(highlight.end)} - ${pct(highlight.start)})` }}
                        />
                      )}
                      {nowMinute !== null && nowMinute >= OPEN_HOURS.start && nowMinute <= OPEN_HOURS.end && (
                        <div className="absolute inset-y-0 w-px bg-red-500" style={{ left: pct(nowMinute) }} />
                      )}
                      {lanes.map(({ item, lane }) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={onMove ? undefined : () => (onItemClick ? onItemClick(item.id) : setSelectedId(item.id))}
                          onPointerDown={(e) => startDrag(e, item)}
                          onPointerMove={moveDrag}
                          onPointerUp={() => onMove && endDrag(item)}
                          onKeyDown={(e) => {
                            if (!onMove || (e.key !== "Enter" && e.key !== " ")) return;
                            e.preventDefault();
                            if (onItemClick) onItemClick(item.id);
                            else setSelectedId(item.id);
                          }}
                          title={`${item.label} · ${formatTimeRange(item.startMinute, item.endMinute)}`}
                          aria-label={`${item.label}, ${room.name}, ${longDate(date)}, ${formatTimeRange(item.startMinute, item.endMinute)}${item.problem ? `, ${item.problem === "conflict" ? "room conflict" : "room too small"}` : ""}`}
                          className={`absolute overflow-hidden whitespace-nowrap rounded px-1.5 text-left text-xs leading-[22px] text-white shadow-sm hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                            item.problem === "conflict" ? "pr-5 ring-2 ring-red-600 ring-offset-1" : item.problem === "capacity" ? "pr-5 ring-2 ring-amber-500 ring-offset-1" : ""
                          }`}
                          style={{
                            background: sourceColor(item),
                            opacity: drag?.moved && drag.id === item.id ? 0.35 : undefined,
                            cursor: onMove ? "grab" : undefined,
                            left: pct(item.startMinute),
                            width: `max(4px, calc(${pct(item.endMinute)} - ${pct(item.startMinute)} - 2px))`,
                            top: 5 + lane * LANE_HEIGHT,
                            height: LANE_HEIGHT - 4,
                          }}
                        >
                          {item.label}
                          <ProblemBadge problem={item.problem} />
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
          {rooms.length === 0 && <p className="px-3 py-6 text-sm text-zinc-500">No rooms match the search.</p>}
        </div>
      </div>
      <div className="space-y-1">
        <Legend />
        <p className="text-xs text-zinc-500">
          {buildingNote(rooms)}{" "}
          {onMove ? "Drag a section to another time or room, drag across empty time to add one, or click a section to edit it." : "Click a room for its week, or a booking for its details."}
        </p>
      </div>

      <DetailDialog item={items.find((i) => i.id === selectedId) ?? null} onClose={() => setSelectedId(null)} />
    </div>
  );
}

/** Puts overlapping bookings in the same room on separate lanes so none hide each other. */
function assignLanes(items: CalendarItem[]): { item: CalendarItem; lane: number }[] {
  const laneEnds: number[] = [];
  return [...items]
    .sort((a, b) => a.startMinute - b.startMinute || b.endMinute - a.endMinute)
    .map((item) => {
      let lane = laneEnds.findIndex((end) => end <= item.startMinute);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = item.endMinute;
      return { item, lane };
    });
}

function buildingNote(rooms: TimelineRoom[]): string {
  const buildings = [...new Set(rooms.map((r) => buildingName(r.name)).filter(Boolean))];
  return buildings.length ? `${buildings.join(" & ")}.` : "";
}

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function minutesNow(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function weekdayOf(iso: string): Weekday {
  return WEEKDAY_OF[new Date(`${iso}T00:00:00Z`).getUTCDay()];
}

/** `iso` itself if it's an allowed weekday, else the nearest allowed day in direction `dir` (0 = forward). */
function nextAllowed(iso: string, allowed: Weekday[], dir: -1 | 0 | 1): string {
  const valid = allowed.filter((d) => WEEKDAYS.includes(d));
  let d = iso;
  for (let i = 0; i < 7 && !valid.includes(weekdayOf(d)); i++) d = addDays(d, dir === -1 ? -1 : 1);
  return d;
}

function longDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

function hourLabel(minute: number): string {
  const h = minute / 60;
  return h === 12 ? "12pm" : h > 12 ? `${h - 12}pm` : `${h}am`;
}
