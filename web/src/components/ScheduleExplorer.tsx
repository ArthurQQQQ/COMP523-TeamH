"use client";

import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { noopSubscribe } from "@/lib/client-ready";
import type { ConflictGroup } from "@/lib/schedule-data";
import {
  buildingName,
  DEFAULT_DURATION,
  describeQuery,
  describeWindows,
  hasTimeQuery,
  matchesRoom,
  parseSearch,
  roomAvailability,
  type BusySlot,
  type RoomAvailability,
  type RoomCategory,
  type SearchQuery,
} from "@/lib/room-search";
import { formatTimeRange, type Weekday } from "@/lib/scheduling";
import BookingDialog, { type BookingDialogState } from "./BookingDialog";
import ProblemsPanel, { type CapacityProblem } from "./ProblemsPanel";
import type { CalendarMismatch } from "@/lib/schedule-data";
import ResolveDialog from "./ResolveDialog";
import RoomTimeline from "./RoomTimeline";
import type { CalendarItem } from "./ScheduleCalendar";
import { followUps, ScheduleActionsContext, sendJson, type ScheduleActions } from "./schedule-actions";

const ScheduleCalendar = dynamic(() => import("./ScheduleCalendar"), {
  loading: () => <div className="calendar-loading" role="status">Loading week calendar…</div>,
});

export interface ExplorerRoom {
  id: string;
  name: string;
  capacity: number;
  category: string | null;
}

const DAY_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Any day" },
  { value: "MON", label: "Monday" },
  { value: "TUE", label: "Tuesday" },
  { value: "WED", label: "Wednesday" },
  { value: "THU", label: "Thursday" },
  { value: "FRI", label: "Friday" },
  { value: "MON,WED,FRI", label: "Mon/Wed/Fri" },
  { value: "TUE,THU", label: "Tue/Thu" },
  { value: "MON,WED", label: "Mon/Wed" },
];

const EXAMPLES = [
  "SN014",
  "FB",
  "009",
  "Wednesday 1:15 min class with capacity at least 50",
  "TR at 2pm 40+ seats",
];

/** Search rooms by name or by the class you need to place (FR-2, FR-12), then see one room's schedule. */
export default function ScheduleExplorer({
  rooms,
  items,
  range,
  canEdit,
  canBook = canEdit,
  requestRoomNames,
  conflictGroups,
  capacityIssues,
  calendarMismatches = [],
}: {
  rooms: ExplorerRoom[];
  items: CalendarItem[];
  canEdit: boolean;
  canBook?: boolean;
  /** Defined for the student request view, with only the rooms it may preselect. */
  requestRoomNames?: string[];
  conflictGroups: ConflictGroup[];
  capacityIssues: CapacityProblem[];
  calendarMismatches?: CalendarMismatch[];
  /** Dates checked for "every week" searches (inclusive, YYYY-MM-DD). */
  range: { from: string; to: string };
}) {
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const [text, setText] = useState("");
  // Edits made in the controls, on top of what the text says. Typing in the box starts over.
  const [overrides, setOverrides] = useState<Partial<SearchQuery>>({});
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null);
  const [view, setView] = useState<"rooms" | "calendar">("rooms");
  // The filters and results open over the calendar while searching, so the calendar never moves.
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const suppressFocusOpen = useRef(false);
  const closeSearch = (restoreFocus = false) => {
    setOpen(false);
    const input = inputRef.current;
    if (restoreFocus && input && document.activeElement !== input) {
      suppressFocusOpen.current = true;
      input.focus();
    }
  };

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        const input = inputRef.current;
        if (input && document.activeElement !== input) { suppressFocusOpen.current = true; input.focus(); }
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const query: SearchQuery = { ...parseSearch(text), ...overrides };
  const timeQuery = hasTimeQuery(query);
  const set = (patch: Partial<SearchQuery>) =>
    setOverrides((o) => ({ ...o, ...patch }));

  const busyByRoom = useMemo(() => {
    const map = new Map<string, (BusySlot & { id: string })[]>();
    for (const i of items) {
      if (!i.roomName) continue;
      const slot = {
        id: i.id,
        label: i.label,
        days: i.days,
        startMinute: i.startMinute,
        endMinute: i.endMinute,
        startDate: i.startRecur,
        endDate: dayBefore(i.endRecur),
        meetingDates: i.meetingDates,
        excludedDates: i.excludedDates,
      };
      map.set(i.roomName, [...(map.get(i.roomName) ?? []), slot]);
    }
    return map;
  }, [items]);

  // Editing: dialogs, and messages about what a change did (calendar, spreadsheet).
  const router = useRouter();
  const [bookingDialog, setBookingDialog] = useState<BookingDialogState | null>(null);
  const [resolving, setResolving] = useState<ConflictGroup | null>(null);
  const [messages, setMessages] = useState<string[]>([]);
  const done = (lines: string[]) => {
    setBookingDialog(null);
    setResolving(null);
    setMessages(lines);
    router.refresh();
  };
  const canManageItem = (item: CalendarItem) => canEdit || (canBook && item.kind === "reservation" && item.edit.source === "LOCAL" && item.edit.canManage === true);
  const actions: ScheduleActions = {
    canEdit,
    canManageItem,
    editBooking: (item) =>
      setBookingDialog({
        editingId: item.id,
        ignoreIds: [item.id],
        draft: {
          title: item.edit.title,
          description: item.edit.description ?? "",
          roomId: item.edit.roomId ?? rooms[0]?.id ?? "",
          startDate: item.startRecur,
          endDate: dayBefore(item.endRecur) > item.startRecur ? dayBefore(item.endRecur) : "",
          days: item.days,
          startMinute: item.startMinute,
          endMinute: item.endMinute,
        },
      }),
    cancelBookings: async (ids, what) => {
      const result = await sendJson("/api/bookings/cancel", { ids });
      if (!result.ok) {
        setMessages([`Not cancelled: ${result.error}`]);
        return false;
      }
      done([`Cancelled ${what}.`, ...followUps(result.data)]);
      return true;
    },
    resolveFor: (item) => {
      const group = conflictGroups.find((g) => g.sides.some((s) => s.ids.includes(item.id)));
      if (group) setResolving(group);
      return Boolean(group);
    },
    seriesIds: (item) => items.filter((i) => i.kind === "reservation" && i.edit.seriesKey === item.edit.seriesKey && canManageItem(i)).map((i) => i.id),
  };
  const newBooking = () => {
    setOpen(false);
    setBookingDialog({
      draft: {
        title: "",
        description: "",
        roomId: (selectedRoom && rooms.find((r) => r.name === selectedRoom)?.id) || rooms[0]?.id || "",
        startDate: query.date ?? range.from,
        endDate: "",
        days: [],
        startMinute: query.startMinute ?? 10 * 60,
        endMinute: (query.startMinute ?? 10 * 60) + (query.duration ?? 60),
      },
    });
  };

  const requestRoom = selectedRoom && requestRoomNames?.includes(selectedRoom) ? selectedRoom : null;
  const requestedSlot = query.date && query.startMinute !== null
    ? { date: query.date, startMinute: query.startMinute, endMinute: query.startMinute + (query.duration ?? DEFAULT_DURATION) }
    : null;
  const currentRequestHref = bookingRequestHref(requestRoom, query.date, requestedSlot);

  const results = rooms
    .filter((r) => matchesRoom(r, query))
    .map((room) => ({
      room,
      availability: roomAvailability(
        busyByRoom.get(room.name) ?? [],
        query,
        range,
      ),
    }))
    .sort(
      (a, b) =>
        Number(b.availability?.fits ?? true) -
          Number(a.availability?.fits ?? true) ||
        (timeQuery
          ? a.room.capacity - b.room.capacity
          : a.room.name.localeCompare(b.room.name)),
    );

  const filtering = text.trim() !== "" || Object.keys(overrides).length > 0;
  const visibleRooms = selectedRoom
    ? new Set([selectedRoom])
    : filtering
      ? new Set(
          results
            .filter((r) => r.availability?.fits ?? true)
            .map((r) => r.room.name),
        )
      : null;
  const calendarItems = visibleRooms
    ? items.filter((i) => i.roomName && visibleRooms.has(i.roomName))
    : items;
  const timelineRooms = filtering
    ? rooms.filter((r) => visibleRooms?.has(r.name))
    : rooms;
  const fitting = results.filter((r) => r.availability?.fits).length;
  const dayValue = query.days.join(",");

  const clear = () => {
    setText("");
    setOverrides({});
    setSelectedRoom(null);
  };
  const summary = `${describeQuery(query, query.date ? undefined : range.to)}${timeQuery ? `, ${fitting} of ${results.length} with no loaded conflicts` : `, ${results.length} rooms`}`;

  return (
    <ScheduleActionsContext.Provider value={actions}>
    <div className="space-y-4">
      <ProblemsPanel conflicts={conflictGroups} capacityIssues={capacityIssues} calendarMismatches={calendarMismatches} canEdit={canEdit} onResolve={setResolving} />
      {messages.length > 0 && (
        <div role="status" className="flex items-start justify-between gap-3 rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
          <ul className="space-y-0.5">
            {messages.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <button type="button" onClick={() => setMessages([])} className="text-emerald-800" aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}
      <div ref={boxRef} className="relative" onBlur={(event) => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
        <div className="schedule-search-row">
          <label htmlFor="room-search" className="sr-only">
            Find a room
          </label>
          <input
            id="room-search"
            ref={inputRef}
            name="roomSearch"
            autoComplete="off"
            type="search"
            disabled={!isClient}
            value={text}
            onFocus={() => { if (suppressFocusOpen.current) suppressFocusOpen.current = false; else setOpen(true); }}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              setText(e.target.value);
              setOverrides({});
              setSelectedRoom(null);
              setOpen(true);
            }}
            placeholder="Search rooms or describe a time…"
            className="ui-field"
            aria-controls="room-search-panel"
          />
          {canBook && (
            <button type="button" onClick={newBooking} className="ui-button ui-button-primary">
              Reserve a room
            </button>
          )}
          {requestRoomNames && <Link href={currentRequestHref} className="ui-button ui-button-primary">Request a room</Link>}
          {filtering && !open && (
            <p className="flex items-center gap-2 text-sm text-zinc-600">
              <span>{summary}</span>
              <button
                type="button"
                onClick={clear}
                className="text-sky-700 underline underline-offset-2"
              >
                Clear
              </button>
            </p>
          )}
        </div>

        {open && (
          <section
            id="room-search-panel"
            className="absolute inset-x-0 top-full z-30 mt-2 max-h-[70vh] space-y-3 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-4 shadow-xl"
          >
            <div className="flex flex-wrap gap-2 text-xs text-zinc-500">
              <span>Try:</span>
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => {
                    setText(ex);
                    setOverrides({});
                    setSelectedRoom(null);
                  }}
                  className="rounded-full border border-zinc-200 px-2 py-0.5 hover:border-sky-400 hover:text-sky-700"
                >
                  {ex}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
              <Field label="Seats at least" htmlFor="min-seats">
                <input
                  id="min-seats"
                  type="number"
                  min={0}
                  value={query.minCapacity ?? ""}
                  onChange={(e) =>
                    set({
                      minCapacity:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  className="w-full rounded border border-zinc-300 px-2 py-1"
                />
              </Field>
              <Field label="Room type" htmlFor="room-type">
                <select
                  id="room-type"
                  value={query.category ?? ""}
                  onChange={(e) =>
                    set({
                      category: (e.target.value || null) as RoomCategory | null,
                    })
                  }
                  className="w-full rounded border border-zinc-300 px-2 py-1"
                >
                  <option value="">Any</option>
                  <option value="Classroom">Classroom</option>
                  <option value="Conference Room">Conference room</option>
                </select>
              </Field>
              <Field label="Day" htmlFor="day">
                <select
                  id="day"
                  value={dayValue}
                  onChange={(e) =>
                    set({
                      days: e.target.value
                        ? (e.target.value.split(",") as Weekday[])
                        : [],
                      date: null,
                    })
                  }
                  className="w-full rounded border border-zinc-300 px-2 py-1"
                >
                  {!DAY_OPTIONS.some((o) => o.value === dayValue) && (
                    <option value={dayValue}>{query.days.join("/")}</option>
                  )}
                  {DAY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Or one date" htmlFor="date">
                <input
                  id="date"
                  type="date"
                  value={query.date ?? ""}
                  onChange={(e) => set({ date: e.target.value || null })}
                  className="w-full rounded border border-zinc-300 px-2 py-1"
                />
              </Field>
              <Field label="Start time" htmlFor="start">
                <input
                  id="start"
                  type="time"
                  step={300}
                  value={
                    query.startMinute === null ? "" : toHHMM(query.startMinute)
                  }
                  onChange={(e) =>
                    set({
                      startMinute: e.target.value
                        ? fromHHMM(e.target.value)
                        : null,
                    })
                  }
                  className="w-full rounded border border-zinc-300 px-2 py-1"
                />
              </Field>
              <Field label="Length (minutes)" htmlFor="length">
                <input
                  id="length"
                  type="number"
                  min={5}
                  step={5}
                  value={query.duration ?? ""}
                  onChange={(e) =>
                    set({
                      duration:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  className="w-full rounded border border-zinc-300 px-2 py-1"
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <p className="text-zinc-600">{summary}</p>
              <div className="flex gap-3">
                {filtering && (
                  <button
                    type="button"
                    onClick={clear}
                    className="text-sky-700 underline underline-offset-2"
                  >
                    Clear search
                  </button>
                )}
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => closeSearch(true)}
                  className="text-zinc-600 underline underline-offset-2"
                >
                  Done
                </button>
              </div>
            </div>
            {!timeQuery &&
              (query.startMinute !== null || query.duration !== null) && (
                <p className="text-sm text-amber-700">
                  Add a day or date to check the loaded schedule.
                </p>
              )}

            <div className="overflow-x-auto">
              <p className="mb-3 text-xs leading-5 text-[#617583]">Matches use loaded records. Missing coverage means current availability is unverified.</p>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-zinc-500">
                  <tr>
                    <th>Room</th>
                    <th>Building</th>
                    <th>Type</th>
                    <th>Seats</th>
                    <th>{timeQuery ? "Availability" : ""}</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map(({ room, availability }) => {
                    const selected = selectedRoom === room.name;
                    return (
                      <tr
                        key={room.name}
                        onClick={() => {
                          setSelectedRoom(selected ? null : room.name);
                          closeSearch(true);
                        }}
                        className={`cursor-pointer border-b hover:bg-sky-50 ${selected ? "bg-sky-100" : ""} ${
                          availability && !availability.fits
                            ? "text-zinc-400"
                            : ""
                        }`}
                      >
                        <td className="font-medium">
                          <button
                            type="button"
                            className="text-left underline-offset-2 hover:underline"
                            aria-pressed={selected}
                          >
                            {room.name}
                          </button>
                        </td>
                        <td>{buildingName(room.name) ?? "—"}</td>
                        <td>{room.category ?? "—"}</td>
                        <td className="tabular-nums">{room.capacity}</td>
                        <td>
                          {availability && (
                            <AvailabilityText a={availability} query={query} />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {results.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-3 text-zinc-500">
                        No rooms match. Try fewer seats or a shorter name.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {selectedRoom ? (
        <section className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">
              {selectedRoom} · week view
              <span className="ml-2 text-sm font-normal text-zinc-500">
                {rooms.find((r) => r.name === selectedRoom)?.capacity} seats
              </span>
            </h2>
            <button
              type="button"
              onClick={() => setSelectedRoom(null)}
              className="text-sm text-sky-700 underline underline-offset-2"
            >
              {filtering ? "Back to matching rooms" : "Back to all rooms"}
            </button>
          </div>
          {requestRoom && <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link href={currentRequestHref} className="ui-button">Request {requestRoom}</Link>
            <p className="text-sm opacity-80">Select a time on the calendar to carry it into your request.</p>
          </div>}
          <ScheduleCalendar
            key={`${selectedRoom}-${query.date ?? "week"}`}
            items={calendarItems}
            initialDate={query.date ?? undefined}
            selectOverlap={requestRoom ? false : undefined}
            onSlotSelect={requestRoom ? slot => router.push(bookingRequestHref(requestRoom, slot.date, slot)) : undefined}
          />
        </section>
      ) : (
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">
              {filtering
                ? `${timelineRooms.length} matching rooms`
                : "All rooms"}
            </h2>
            <div
              role="group"
              aria-label="View"
              className="calendar-view-toggle"
            >
              {(
                [
                  ["rooms", "Rooms by time"],
                  ["calendar", "Week calendar"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={view === value}
                  onClick={() => setView(value)}
                  className=""
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {view === "calendar" ? (
            <ScheduleCalendar
              key={`all-${query.date ?? "week"}`}
              items={calendarItems}
              initialDate={query.date ?? undefined}
            />
          ) : (
            <RoomTimeline
              rooms={timelineRooms}
              items={items}
              onSelectRoom={setSelectedRoom}
              days={query.days}
              date={query.date}
              highlight={
                query.startMinute !== null
                  ? {
                      start: query.startMinute,
                      end:
                        query.startMinute +
                        (query.duration ?? DEFAULT_DURATION),
                    }
                  : null
              }
            />
          )}
        </section>
      )}

      <BookingDialog state={bookingDialog} rooms={rooms} busyByRoom={busyByRoom} onClose={() => setBookingDialog(null)} onDone={done} />
      <ResolveDialog
        group={resolving}
        rooms={rooms}
        busyByRoom={busyByRoom}
        range={range}
        itemOf={(id) => items.find((item) => item.id === id)}
        onClose={() => setResolving(null)}
        onDone={done}
        onReplace={(state) => {
          setResolving(null);
          setBookingDialog(state);
        }}
      />
    </div>
    </ScheduleActionsContext.Provider>
  );
}

function AvailabilityText({
  a,
  query,
}: {
  a: RoomAvailability;
  query: SearchQuery;
}) {
  const every = a.dates > 1 ? ` (all ${a.dates} dates)` : "";
  if (query.startMinute !== null) {
    const time = formatTimeRange(
      query.startMinute,
      query.startMinute + (query.duration ?? DEFAULT_DURATION),
    );
    return a.fits ? (
      <span className="text-[#477080]">
        No loaded conflicts {time}
        {every}
      </span>
    ) : (
      <span className="text-red-700">
        {a.blockers.length
          ? `Busy: ${a.blockers.slice(0, 3).join(", ")}${a.blockers.length > 3 ? ", …" : ""}`
          : "Outside 8 AM–9 PM"}
      </span>
    );
  }
  if (!a.fits)
    return (
      <span className="text-red-700">
        No matching {query.duration ?? 30}-minute window
      </span>
    );
  const shown = a.freeWindows.slice(0, 4);
  return (
    <span className="text-[#477080]">
      No loaded conflicts {describeWindows(shown)}
      {a.freeWindows.length > shown.length ? ", …" : ""}
      {every}
    </span>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-xs text-zinc-500">
        {label}
      </label>
      {children}
    </div>
  );
}

function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const toHHMM = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromHHMM = (s: string) =>
  Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

function bookingRequestHref(room: string | null, date: string | null, slot: { startMinute: number; endMinute: number } | null) {
  const query = new URLSearchParams();
  if (room) query.set("room", room);
  if (date) query.set("date", date);
  if (date && slot && slot.endMinute < 1440) {
    query.set("start", toHHMM(slot.startMinute));
    query.set("end", toHHMM(slot.endMinute));
  }
  return query.size ? `/booking-requests?${query}` : "/booking-requests";
}
