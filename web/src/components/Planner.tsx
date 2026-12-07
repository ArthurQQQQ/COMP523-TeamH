"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CLASSROOM_REQUEST_FORM_URL,
  PICKABLE_STATUSES,
  PLAN_STATUS_LABEL,
  REGISTRAR_ASSIGNS,
  termLabel,
  type PlanDifference,
  type PlanSlot,
  type PlanStatus,
} from "@/lib/plan";
import { formatDays, formatTimeRange, WEEKDAYS, type Weekday } from "@/lib/scheduling";
import RoomTimeline, { type TimelineDrop, type TimelineRoom } from "./RoomTimeline";
import ScheduleCalendar, { type CalendarItem, type SlotSelection } from "./ScheduleCalendar";
import { followUps, sendJson } from "./schedule-actions";

/** One planner row, as the page sends it. */
export interface PlannerRow {
  id: string;
  term: string;
  code: string;
  section: string;
  title: string;
  instructor: string | null;
  enrollment: number;
  roomId: string | null;
  campusRoom: string | null;
  capacity: number | null;
  planned: PlanSlot;
  status: PlanStatus;
  note: string | null;
  requestedAt: string | null;
  live: PlanSlot | null;
  differences: PlanDifference[];
  planOnly: boolean;
  problems: string[];
  problem: "conflict" | "capacity" | null;
}

export interface PlannerRoom {
  id: string;
  name: string;
  capacity: number;
  category?: string | null;
}

type Filter = "all" | "problems" | "differs" | "new" | PlanStatus;

const FILTERS: [Filter, string][] = [
  ["all", "All sections"],
  ["problems", "Has a problem"],
  ["differs", "Differs from 25Live"],
  ["new", "Not in 25Live yet"],
  ["DRAFT", "Draft"],
  ["CONFIRMED", "Confirmed"],
  ["CHANGE_REQUESTED", "25Live change requested"],
  ["IN_25LIVE", "In 25Live"],
];

const STATUS_STYLE: Record<PlanStatus, string> = {
  DRAFT: "bg-zinc-100 text-zinc-700",
  CONFIRMED: "bg-sky-100 text-sky-900",
  CHANGE_REQUESTED: "bg-amber-100 text-amber-900",
  IN_25LIVE: "bg-emerald-100 text-emerald-900",
};

const SCHOOL_DAYS: Weekday[] = ["MON", "TUE", "WED", "THU", "FRI"];
const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromHHMM = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const diffText = (d: PlanDifference) => `${d.field} ${d.live} → ${d.planned}`;

function liveText(row: PlannerRow): { text: string; tone: string } {
  if (!row.live) return { text: "Not in 25Live yet", tone: "text-sky-800" };
  if (!row.differences.length) return { text: "Matches", tone: "text-emerald-700" };
  return { text: row.differences.map(diffText).join("; "), tone: "text-amber-800" };
}

function matches(row: PlannerRow, filter: Filter, query: string): boolean {
  if (filter === "problems" && !row.problems.length) return false;
  if (filter === "differs" && !(row.live && row.differences.length)) return false;
  if (filter === "new" && row.live) return false;
  if (PICKABLE_STATUSES.includes(filter as PlanStatus) || filter === "IN_25LIVE") {
    if (row.status !== filter) return false;
  }
  if (!query) return true;
  const hay = `${row.code}-${row.section} ${row.title} ${row.instructor ?? ""} ${row.planned.roomName ?? ""} ${row.note ?? ""}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((w) => hay.includes(w));
}

/**
 * The department's term plan (the spreadsheet it replaces): every section with its room, time,
 * status and note. Edits are checked for conflicts as you type; sections that differ from 25Live
 * can be sent to the Registrar as a change request.
 */
export default function Planner({
  terms,
  term,
  rows,
  rooms,
  items,
  canEdit,
  connectedSheet = false,
  initialDate,
}: {
  terms: string[];
  term: string | null;
  rows: PlannerRow[];
  rooms: PlannerRoom[];
  items: CalendarItem[];
  canEdit: boolean;
  connectedSheet?: boolean;
  initialDate?: string;
}) {
  const router = useRouter();
  const [view, setView] = useState<"table" | "calendar" | "rooms">("table");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<SectionDraft | null>(null);
  const [requesting, setRequesting] = useState<string[] | null>(null);
  const [copying, setCopying] = useState(false);
  const [importing, setImporting] = useState(false);
  const [deletingTerm, setDeletingTerm] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [messages, setMessages] = useState<{ tone: "ok" | "error"; lines: string[] } | null>(null);

  const visible = useMemo(() => rows.filter((r) => matches(r, filter, query.trim())), [rows, filter, query]);
  const visibleIds = new Set(visible.map((r) => r.id));
  const selectedVisible = visible.filter((r) => selected.has(r.id));
  const counts = useMemo(() => {
    const c: Record<string, number> = { problems: 0, differs: 0, new: 0, DRAFT: 0, CONFIRMED: 0, CHANGE_REQUESTED: 0, IN_25LIVE: 0 };
    for (const r of rows) {
      c[r.status]++;
      if (r.problems.length) c.problems++;
      if (r.live && r.differences.length) c.differs++;
      if (!r.live) c.new++;
    }
    return c;
  }, [rows]);

  const done = (lines: string[], tone: "ok" | "error" = "ok") => {
    setMessages({ tone, lines });
    router.refresh();
  };

  async function setStatus(row: PlannerRow, status: PlanStatus) {
    const result = await sendJson(`/api/planner/sections/${row.id}`, { ...draftFromRow(row), planStatus: status }, "PATCH");
    if (!result.ok) return setMessages({ tone: "error", lines: [result.error ?? "Could not change the status."] });
    done([`${row.code}-${row.section}: ${PLAN_STATUS_LABEL[status]}.`, ...followUps(result.data)]);
  }

  // Where a drop on the rooms view lands: one of our rooms, a campus room, or "Registrar assigns".
  const placeIn = (roomName: string): Pick<SectionDraft, "roomId" | "campusRoom"> => {
    if (roomName === REGISTRAR_ASSIGNS) return { roomId: null, campusRoom: "" };
    const ours = rooms.find((r) => r.name === roomName);
    return ours ? { roomId: ours.id, campusRoom: "" } : { roomId: null, campusRoom: roomName };
  };
  const timelineRooms: TimelineRoom[] = [
    ...rooms.map((r) => ({ name: r.name, capacity: r.capacity, category: r.category ?? null })),
    ...[...new Set(rows.map((r) => r.campusRoom).filter((c): c is string => Boolean(c)))].sort().map((name) => ({ name, capacity: null, category: "Pre-assigned campus rooms" })),
    { name: REGISTRAR_ASSIGNS, capacity: null, category: "No room yet" },
  ];
  const timelineItems = items.filter((i) => visibleIds.has(i.id)).map((i) => ({ ...i, roomName: i.roomName ?? REGISTRAR_ASSIGNS }));
  const moveTo = (id: string, to: TimelineDrop) => {
    const row = rows.find((r) => r.id === id);
    if (row) setEditing({ ...draftFromRow(row), ...placeIn(to.roomName), startMinute: to.startMinute, endMinute: to.endMinute });
  };

  const newDraft = (slot?: SlotSelection & { roomName?: string }): SectionDraft => {
    const termRows = rows.filter((r) => r.term === term);
    const start = termRows.map((r) => r.planned.startDate).sort()[0] ?? "";
    const end = termRows.map((r) => r.planned.endDate).sort().at(-1) ?? "";
    return {
      id: null,
      planOnly: true,
      live: null,
      term: term ?? "",
      code: "COMP ",
      section: "001",
      title: "",
      instructorName: "",
      expectedEnrollment: 40,
      ...(slot?.roomName ? placeIn(slot.roomName) : { roomId: null, campusRoom: "" }),
      days: slot ? [slot.day] : ["TUE", "THU"],
      startMinute: slot?.startMinute ?? 9 * 60 + 30,
      endMinute: slot?.endMinute ?? 10 * 60 + 45,
      startDate: start,
      endDate: end,
      planStatus: "DRAFT",
      planNote: "",
    };
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-sm">
            <span className="block text-xs text-zinc-500">Term</span>
            <select
              id="planner-term"
              value={term ?? ""}
              onChange={(e) => router.push(`/planner?term=${encodeURIComponent(e.target.value)}`)}
              className="rounded border border-zinc-300 px-2 py-1.5"
            >
              {terms.map((t) => (
                <option key={t} value={t}>
                  {termLabel(t)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="block text-xs text-zinc-500">Show</span>
            <select id="planner-filter" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="rounded border border-zinc-300 px-2 py-1.5">
              {FILTERS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                  {value !== "all" ? ` (${counts[value] ?? 0})` : ` (${rows.length})`}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="block text-xs text-zinc-500">Search</span>
            <input
              id="planner-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Course, title, instructor, room, note"
              className="w-64 rounded border border-zinc-300 px-2 py-1.5"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <div role="group" aria-label="Planner view" className="inline-flex overflow-hidden rounded border border-zinc-300">
            {(
              [
                ["table", "Table"],
                ["calendar", "Week calendar"],
                ["rooms", "Rooms by time"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => setView(value)}
                className={`px-3 py-1.5 ${view === value ? "bg-zinc-800 text-white" : "bg-white text-zinc-700 hover:bg-zinc-50"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {canEdit && (
            <>
              <button type="button" onClick={() => setCopying(true)} className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50">
                New term plan…
              </button>
              <button type="button" onClick={() => setImporting(true)} className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50">
                Import from sheet…
              </button>
              <button type="button" disabled={!term} onClick={() => setCalendarOpen(true)} className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50 disabled:opacity-40">
                Update Google Calendar…
              </button>
              <button
                type="button"
                disabled={!term || !rows.some((r) => r.planOnly)}
                title={term && !rows.some((r) => r.planOnly) ? "Every section of this term is in 25Live" : undefined}
                onClick={() => setDeletingTerm(true)}
                className="rounded border border-red-300 px-3 py-1.5 text-red-700 hover:bg-red-50 disabled:opacity-40"
              >
                Delete term plan…
              </button>
              <button type="button" disabled={!term} onClick={() => setEditing(newDraft())} className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50 disabled:opacity-40">
                Add section
              </button>
              <button
                type="button"
                disabled={!selectedVisible.length}
                onClick={() => setRequesting(selectedVisible.map((r) => r.id))}
                className="rounded bg-zinc-900 px-3 py-1.5 text-white disabled:opacity-40"
              >
                Request 25Live change{selectedVisible.length ? ` (${selectedVisible.length})` : ""}
              </button>
            </>
          )}
        </div>
      </div>

      <p className="text-sm text-zinc-500">
        {counts.problems} with a problem · {counts.differs} differ from 25Live · {counts.new} not in 25Live yet · {counts.CHANGE_REQUESTED} change requested ·{" "}
        {counts.IN_25LIVE} in 25Live
      </p>

      {messages && (
        <div role="status" className={`flex items-start justify-between gap-3 rounded border p-2 text-sm ${messages.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}>
          <div>
            {messages.lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </div>
          <button type="button" onClick={() => setMessages(null)} aria-label="Dismiss" className="px-1">
            ✕
          </button>
        </div>
      )}

      {!term ? (
        <p className="text-sm text-zinc-500">No sections yet. Import from 25Live, or start a term plan with “New term plan…”.</p>
      ) : view === "rooms" ? (
        <RoomTimeline
          rooms={timelineRooms}
          items={timelineItems}
          initialDate={initialDate}
          onItemClick={
            canEdit
              ? (id) => {
                  const row = rows.find((r) => r.id === id);
                  if (row) setEditing(draftFromRow(row));
                }
              : undefined
          }
          onMove={canEdit ? moveTo : undefined}
          onSlotSelect={canEdit && term ? (slot) => setEditing(newDraft({ day: slot.day as SlotSelection["day"], startMinute: slot.startMinute, endMinute: slot.endMinute, roomName: slot.roomName })) : undefined}
        />
      ) : view === "calendar" ? (
        <div className="space-y-2">
          {canEdit && <p className="text-sm text-zinc-500">Click a section to edit it, or drag across empty time to add one there.</p>}
          <ScheduleCalendar
            items={items.filter((i) => visibleIds.has(i.id))}
            initialDate={initialDate}
            onItemClick={
              canEdit
                ? (id) => {
                    const row = rows.find((r) => r.id === id);
                    if (row) setEditing(draftFromRow(row));
                  }
                : undefined
            }
            onSlotSelect={canEdit && term ? (slot) => setEditing(newDraft(slot)) : undefined}
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-zinc-500">
              <tr>
                {canEdit && (
                  <th className="w-8 py-2">
                    <input
                      type="checkbox"
                      aria-label="Select all shown"
                      checked={visible.length > 0 && selectedVisible.length === visible.length}
                      onChange={(e) => setSelected(new Set(e.target.checked ? visible.map((r) => r.id) : []))}
                    />
                  </th>
                )}
                <th className="py-2">Course</th>
                <th>Title / Instructor</th>
                <th>Days &amp; time</th>
                <th>Room</th>
                <th>Cap</th>
                <th>Status</th>
                <th>25Live</th>
                <th>Problems</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const live = liveText(row);
                return (
                  <tr key={row.id} className={`border-b align-top ${row.problem === "conflict" ? "bg-red-50" : row.problem === "capacity" ? "bg-amber-50" : ""}`}>
                    {canEdit && (
                      <td className="py-2">
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.code}-${row.section}`}
                          checked={selected.has(row.id)}
                          onChange={(e) => {
                            const next = new Set(selected);
                            if (e.target.checked) next.add(row.id);
                            else next.delete(row.id);
                            setSelected(next);
                          }}
                        />
                      </td>
                    )}
                    <td className="whitespace-nowrap py-2 pr-2 font-medium">
                      {canEdit ? (
                        <button type="button" onClick={() => setEditing(draftFromRow(row))} className="text-left text-sky-800 underline-offset-2 hover:underline">
                          {row.code}-{row.section}
                        </button>
                      ) : (
                        `${row.code}-${row.section}`
                      )}
                    </td>
                    <td className="pr-2">
                      <div>{row.title}</div>
                      {row.instructor && <div className="text-xs text-zinc-500">{row.instructor}</div>}
                    </td>
                    <td className="whitespace-nowrap pr-2">
                      {formatDays(row.planned.days)}
                      <div className="text-xs text-zinc-500">{formatTimeRange(row.planned.startMinute, row.planned.endMinute)}</div>
                    </td>
                    <td className="whitespace-nowrap pr-2">
                      {row.planned.roomName ?? <span className="text-zinc-500">{REGISTRAR_ASSIGNS}</span>}
                      {row.capacity != null && <div className="text-xs text-zinc-500">{row.capacity} seats</div>}
                      {row.campusRoom && <div className="text-xs text-zinc-500">campus room</div>}
                    </td>
                    <td className="pr-2">{row.enrollment}</td>
                    <td className="whitespace-nowrap pr-2">
                      {canEdit && row.status !== "IN_25LIVE" ? (
                        <select
                          aria-label={`Status of ${row.code}-${row.section}`}
                          value={row.status}
                          onChange={(e) => void setStatus(row, e.target.value as PlanStatus)}
                          className={`rounded px-1 py-0.5 text-xs ${STATUS_STYLE[row.status]}`}
                        >
                          {PICKABLE_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {PLAN_STATUS_LABEL[s]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className={`rounded px-1.5 py-0.5 text-xs ${STATUS_STYLE[row.status]}`}>{PLAN_STATUS_LABEL[row.status]}</span>
                      )}
                      {row.requestedAt && row.status === "CHANGE_REQUESTED" && (
                        <div className="text-xs text-zinc-500">since {new Date(row.requestedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</div>
                      )}
                    </td>
                    <td className={`max-w-56 pr-2 text-xs ${live.tone}`}>{live.text}</td>
                    <td className="max-w-56 pr-2 text-xs text-red-800">{row.problems.join("; ")}</td>
                    <td className="max-w-56 whitespace-pre-wrap text-xs text-zinc-700">{row.note}</td>
                  </tr>
                );
              })}
              {!visible.length && (
                <tr>
                  <td colSpan={10} className="py-4 text-center text-zinc-500">
                    Nothing matches.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <SectionDialog draft={editing} rooms={rooms} onClose={() => setEditing(null)} onDone={(lines) => { setEditing(null); done(lines); }} />
      <RequestDialog ids={requesting} onClose={() => setRequesting(null)} onDone={(lines) => { setRequesting(null); setSelected(new Set()); done(lines); }} />
      <CalendarDialog
        open={calendarOpen}
        term={term}
        onClose={() => setCalendarOpen(false)}
        onDone={(lines) => {
          setCalendarOpen(false);
          done(lines);
        }}
      />
      <DeleteTermDialog
        open={deletingTerm}
        term={term}
        planOnly={rows.filter((r) => r.planOnly).length}
        inLive={rows.filter((r) => !r.planOnly).length}
        onClose={() => setDeletingTerm(false)}
        onDone={(lines, emptied) => {
          setDeletingTerm(false);
          setMessages({ tone: "ok", lines });
          if (emptied) router.push("/planner");
          router.refresh();
        }}
      />
      <ImportDialog
        open={importing}
        term={term}
        connectedSheet={connectedSheet}
        onClose={() => setImporting(false)}
        onDone={(to, lines) => {
          setImporting(false);
          setMessages({ tone: "ok", lines });
          router.push(`/planner?term=${encodeURIComponent(to)}`);
          router.refresh();
        }}
      />
      <CopyTermDialog
        open={copying}
        terms={terms}
        from={term}
        onClose={() => setCopying(false)}
        onDone={(to, lines) => {
          setCopying(false);
          setMessages({ tone: "ok", lines });
          router.push(`/planner?term=${encodeURIComponent(to)}`);
          router.refresh();
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

interface SectionDraft {
  id: string | null;
  planOnly: boolean;
  live: PlanSlot | null;
  term: string;
  code: string;
  section: string;
  title: string;
  instructorName: string;
  expectedEnrollment: number;
  roomId: string | null;
  /** Typed campus room ("Carroll 0111"); used when roomId is null. Empty: the Registrar assigns one. */
  campusRoom: string;
  days: Weekday[];
  startMinute: number;
  endMinute: number;
  startDate: string;
  endDate: string;
  planStatus: PlanStatus;
  planNote: string;
}

function draftFromRow(row: PlannerRow): SectionDraft {
  return {
    id: row.id,
    planOnly: row.planOnly,
    live: row.live,
    term: row.term,
    code: row.code,
    section: row.section,
    title: row.title,
    instructorName: row.instructor ?? "",
    expectedEnrollment: row.enrollment,
    roomId: row.roomId,
    campusRoom: row.campusRoom ?? "",
    days: row.planned.days,
    startMinute: row.planned.startMinute,
    endMinute: row.planned.endMinute,
    startDate: row.planned.startDate,
    endDate: row.planned.endDate,
    planStatus: row.status,
    planNote: row.note ?? "",
  };
}

function bodyOf(d: SectionDraft) {
  return {
    term: d.term,
    code: d.code,
    section: d.section,
    title: d.title,
    instructorName: d.instructorName || null,
    expectedEnrollment: d.expectedEnrollment,
    roomId: d.roomId,
    campusRoom: d.roomId ? null : d.campusRoom.trim() || null,
    days: d.days,
    startMinute: d.startMinute,
    endMinute: d.endMinute,
    startDate: d.startDate,
    endDate: d.endDate,
    planStatus: d.planStatus,
    planNote: d.planNote || null,
  };
}

interface CheckResult {
  conflicts: { with: string; days: Weekday[] }[];
  capacity: { capacity: number; expectedEnrollment: number } | null;
  differences: PlanDifference[];
  inLive: boolean;
  status: PlanStatus;
}

function useModal(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return ref;
}

function Modal({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useModal(open);
  const headingId = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={headingId}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className={`m-auto ${wide ? "w-[min(44rem,calc(100vw-2rem))]" : "w-[min(36rem,calc(100vw-2rem))]"} rounded-lg p-0 shadow-xl backdrop:bg-black/40`}
    >
      {open && (
        <div className="space-y-4 p-5 text-sm text-zinc-800">
          <div className="flex items-start justify-between gap-4">
            <h2 id={headingId} className="text-lg font-semibold text-zinc-900">{title}</h2>
            <button type="button" onClick={onClose} className="rounded px-2 py-1 text-zinc-500 hover:bg-zinc-100" aria-label="Close">
              ✕
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

const field = "w-full rounded border border-zinc-300 px-2 py-1.5";

/** Add or edit a section, with a live check against everything else in the room. */
function SectionDialog({ draft: initial, rooms, onClose, onDone }: { draft: SectionDraft | null; rooms: PlannerRoom[]; onClose: () => void; onDone: (lines: string[]) => void }) {
  const [draft, setDraft] = useState<SectionDraft | null>(null);
  const [shownFor, setShownFor] = useState<SectionDraft | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (initial !== shownFor) {
    setShownFor(initial);
    setDraft(initial);
    setCheck(null);
    setError(null);
    setConfirmDelete(false);
  }
  const set = (patch: Partial<SectionDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const url = draft?.id ? `/api/planner/sections/${draft.id}` : "/api/planner/sections";
  const method = draft?.id ? "PATCH" : "POST";
  const ready = Boolean(draft && draft.title.trim() && draft.startDate && draft.endDate && draft.days.length && draft.endMinute > draft.startMinute);

  // Check as they type (debounced). The server is the judge: it knows every booking in the room.
  const key = draft ? JSON.stringify(bodyOf(draft)) : "";
  useEffect(() => {
    if (!draft || !ready) return;
    const timer = setTimeout(async () => {
      const result = await sendJson<{ check: CheckResult }>(url, { ...bodyOf(draft), dryRun: true }, method);
      if (result.ok && result.data) {
        setCheck(result.data.check);
        setError(null);
      } else setError(result.error ?? null);
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);

  async function save() {
    if (!draft) return;
    setSaving(true);
    const result = await sendJson(url, bodyOf(draft), method);
    setSaving(false);
    if (!result.ok) return setError(result.error ?? "Could not save.");
    onDone([`${draft.code}-${draft.section} ${draft.id ? "saved" : "added"}.`, ...followUps(result.data)]);
  }

  async function remove() {
    if (!draft?.id) return;
    const res = await fetch(`/api/planner/sections/${draft.id}`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setError(json.error ?? "Could not delete.");
    onDone([`${json.deleted} deleted from the plan.`, ...followUps(json)]);
  }

  const room = rooms.find((r) => r.id === draft?.roomId);
  const [campusMode, setCampusMode] = useState(false);
  const [modeFor, setModeFor] = useState<SectionDraft | null>(null);
  if (initial !== modeFor) {
    setModeFor(initial);
    setCampusMode(Boolean(initial && !initial.roomId && initial.campusRoom));
  }
  const roomLabel = room?.name ?? (campusMode && draft?.campusRoom.trim() ? draft.campusRoom.trim() : null);
  return (
    <Modal open={Boolean(initial)} title={draft?.id ? `Edit ${draft.code}-${draft.section}` : "Add a section"} onClose={onClose} wide>
      {draft && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">Term</span>
              <input id="section-term" required disabled={Boolean(draft.id)} value={draft.term} onChange={(e) => set({ term: e.target.value })} className={field} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">Course</span>
              <input id="section-code" required disabled={Boolean(draft.id)} value={draft.code} onChange={(e) => set({ code: e.target.value })} className={field} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">Section</span>
              <input id="section-section" required disabled={Boolean(draft.id)} value={draft.section} onChange={(e) => set({ section: e.target.value })} className={field} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">Cap</span>
              <input id="section-enrollment" type="number" min={0} required value={draft.expectedEnrollment} onChange={(e) => set({ expectedEnrollment: Number(e.target.value) })} className={field} />
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">Title</span>
              <input id="section-title" required value={draft.title} onChange={(e) => set({ title: e.target.value })} className={field} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">Instructor</span>
              <input id="section-instructor" value={draft.instructorName} onChange={(e) => set({ instructorName: e.target.value })} className={field} />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="col-span-2 block space-y-1">
              <span className="text-xs text-zinc-500">Room</span>
              <select
                id="section-room"
                value={draft.roomId ?? (campusMode ? "campus" : "")}
                onChange={(e) => {
                  const v = e.target.value;
                  setCampusMode(v === "campus");
                  set(v === "campus" ? { roomId: null } : { roomId: v || null, campusRoom: "" });
                }}
                className={field}
              >
                <option value="">{REGISTRAR_ASSIGNS}</option>
                <optgroup label="Our rooms">
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.capacity} seats)
                    </option>
                  ))}
                </optgroup>
                <option value="campus">Pre-assigned campus room…</option>
              </select>
              {campusMode && (
                <input
                  id="section-campus-room"
                  aria-label="Campus room"
                  required
                  placeholder="e.g. Carroll 0111"
                  value={draft.campusRoom}
                  onChange={(e) => set({ campusRoom: e.target.value })}
                  className={`${field} mt-1`}
                />
              )}
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">Start</span>
              <input id="section-start" type="time" step={300} required value={toHHMM(draft.startMinute)} onChange={(e) => e.target.value && set({ startMinute: fromHHMM(e.target.value) })} className={field} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">End</span>
              <input id="section-end" type="time" step={300} required value={toHHMM(draft.endMinute)} onChange={(e) => e.target.value && set({ endMinute: fromHHMM(e.target.value) })} className={field} />
            </label>
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <fieldset className="space-y-1">
              <legend className="text-xs text-zinc-500">Days</legend>
              <div className="flex gap-3">
                {SCHOOL_DAYS.map((d) => (
                  <label key={d} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={draft.days.includes(d)}
                      onChange={(e) => set({ days: WEEKDAYS.filter((x) => (x === d ? e.target.checked : draft.days.includes(x))) })}
                    />
                    {d[0] + d.slice(1).toLowerCase()}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">First class</span>
              <input id="section-first" type="date" required value={draft.startDate} onChange={(e) => set({ startDate: e.target.value })} className={field} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">Last class</span>
              <input id="section-last" type="date" required min={draft.startDate} value={draft.endDate} onChange={(e) => set({ endDate: e.target.value })} className={field} />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">Status</span>
              <select id="section-status" value={draft.planStatus === "IN_25LIVE" ? "DRAFT" : draft.planStatus} onChange={(e) => set({ planStatus: e.target.value as PlanStatus })} className={field}>
                {PICKABLE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {PLAN_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs text-zinc-500">Note</span>
              <textarea id="section-note" rows={2} value={draft.planNote} onChange={(e) => set({ planNote: e.target.value })} className={field} placeholder="e.g. instructor prefers mornings; asked Registrar on 12/3" />
            </label>
          </div>

          <div className="space-y-1 rounded border border-zinc-200 bg-zinc-50 p-3" aria-live="polite">
            {!ready ? (
              <p className="text-zinc-500">Fill in the title, days, times and dates to check this section.</p>
            ) : !check ? (
              <p className="text-zinc-500">Checking…</p>
            ) : (
              <>
                {check.conflicts.length ? (
                  <p className="text-red-700">
                    Conflict in {roomLabel}: {check.conflicts.map((c) => `${c.with} (${formatDays(c.days)})`).join(", ")}.
                  </p>
                ) : room ? (
                  <p className="text-emerald-700">No conflicts in loaded data for {room.name} then.</p>
                ) : roomLabel ? (
                  <p className="text-emerald-700">No other CS section is in {roomLabel} then. (We can&apos;t see that room&apos;s other bookings.)</p>
                ) : (
                  <p className="text-zinc-600">The Registrar assigns a campus classroom, so there&apos;s nothing to clash with here.</p>
                )}
                {check.capacity && (
                  <p className="text-amber-800">
                    Too small: cap {check.capacity.expectedEnrollment}, {room?.name} seats {check.capacity.capacity}.
                  </p>
                )}
                {check.inLive ? (
                  check.differences.length ? (
                    <p className="text-amber-800">Differs from 25Live ({check.differences.map(diffText).join("; ")}). Change it in ConnectCarolina, or request it once it&apos;s final.</p>
                  ) : (
                    <p className="text-emerald-700">Matches 25Live.</p>
                  )
                ) : (
                  <p className="text-sky-800">Not in 25Live yet: add it in ConnectCarolina, or request it after the deadline.</p>
                )}
                <p className="text-xs text-zinc-500">Will be saved as: {PLAN_STATUS_LABEL[check.status]}.</p>
              </>
            )}
          </div>
          {error && <p className="rounded border border-red-200 bg-red-50 p-2 text-red-800">{error}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {draft.id && draft.planOnly && (
                confirmDelete ? (
                  <span className="flex items-center gap-2">
                    Delete from the plan?
                    <button type="button" onClick={() => void remove()} className="rounded bg-red-700 px-3 py-1.5 text-white">
                      Delete
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(false)} className="rounded border border-zinc-300 px-3 py-1.5">
                      Keep
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setConfirmDelete(true)} className="rounded border border-red-300 px-3 py-1.5 text-red-700 hover:bg-red-50">
                    Delete…
                  </button>
                )
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50">
                Cancel
              </button>
              <button type="submit" disabled={saving || !ready} className="rounded bg-zinc-900 px-3 py-1.5 text-white disabled:opacity-40">
                {saving ? "Saving…" : draft.id ? "Save changes" : "Add section"}
              </button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Shows the change request text for the Registrar; marking it sent sets those sections to "requested". */
function RequestDialog({ ids, onClose, onDone }: { ids: string[] | null; onClose: () => void; onDone: (lines: string[]) => void }) {
  const [result, setResult] = useState<{ text: string; included: string[]; skipped: { label: string; reason: string }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shownFor, setShownFor] = useState<string[] | null>(null);
  if (ids !== shownFor) {
    setShownFor(ids);
    setResult(null);
    setError(null);
    setCopied(false);
  }

  useEffect(() => {
    if (!ids) return;
    void sendJson<{ text: string; included: string[]; skipped: { label: string; reason: string }[] }>("/api/planner/request", { ids }).then((r) =>
      r.ok && r.data ? setResult(r.data) : setError(r.error ?? "Could not prepare the request."),
    );
  }, [ids]);

  async function markSent() {
    if (!ids) return;
    const r = await sendJson<{ included: string[] }>("/api/planner/request", { ids, markRequested: true });
    if (!r.ok) return setError(r.error ?? "Could not mark them requested.");
    onDone([`Marked ${r.data?.included.length} section(s) "25Live change requested".`, ...followUps(r.data)]);
  }

  return (
    <Modal open={Boolean(ids)} title="Request a 25Live change" onClose={onClose} wide>
      {!result && !error && <p className="text-zinc-500">Preparing…</p>}
      {error && <p className="rounded border border-red-200 bg-red-50 p-2 text-red-800">{error}</p>}
      {result && (
        <div className="space-y-3">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong>Before the change deadline:</strong> edit the course entry in ConnectCarolina yourself. You can still mark it requested here to
              track it.
            </li>
            <li>
              <strong>After the deadline:</strong> copy this into the{" "}
              <a href={CLASSROOM_REQUEST_FORM_URL} target="_blank" rel="noreferrer" className="text-sky-800 underline">
                Classroom Scheduling Request form
              </a>{" "}
              (UNC sign-in), then mark it sent.
            </li>
          </ul>
          <p className="text-zinc-600">When a later 25Live import shows the change, the section turns “In 25Live” by itself.</p>
          {result.skipped.length > 0 && (
            <p className="text-amber-800">Left out: {result.skipped.map((s) => `${s.label} (${s.reason})`).join(", ")}.</p>
          )}
          {result.text ? (
            <textarea id="request-text" readOnly rows={12} value={result.text} className="w-full rounded border border-zinc-300 p-2 font-mono text-xs" />
          ) : (
            <p className="text-zinc-500">Nothing to request.</p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50">
              Close
            </button>
            {result.text && (
              <>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(result.text).then(() => setCopied(true), () => setError("Couldn't copy; select the text and copy it instead."))}
                  className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50"
                >
                  {copied ? "Copied" : "Copy text"}
                </button>
                <button type="button" onClick={() => void markSent()} className="rounded bg-zinc-900 px-3 py-1.5 text-white">
                  Mark {result.included.length} as requested
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Starts a term's plan by copying an earlier term's sections as drafts. */
function CopyTermDialog({
  open,
  terms,
  from,
  onClose,
  onDone,
}: {
  open: boolean;
  terms: string[];
  from: string | null;
  onClose: () => void;
  onDone: (to: string, lines: string[]) => void;
}) {
  const [form, setForm] = useState({ from: from ?? "", to: "", startDate: "", endDate: "", keepRooms: true });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm({ from: from ?? terms.at(-1) ?? "", to: "", startDate: "", endDate: "", keepRooms: true });
      setError(null);
    }
  }

  async function submit() {
    setSaving(true);
    const r = await sendJson<{ to: string; created: number; skipped: number }>("/api/planner/copy", form);
    setSaving(false);
    if (!r.ok || !r.data) return setError(r.error ?? "Could not copy.");
    onDone(r.data.to, [
      `Copied ${r.data?.created} section(s) into the new term as drafts${r.data?.skipped ? ` (${r.data.skipped} already there)` : ""}.`,
      ...followUps(r.data),
    ]);
  }

  return (
    <Modal open={open} title="Start a term plan" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-3"
      >
        <p className="text-zinc-600">Copies every section of an earlier term (course, days, times, rooms) as Drafts, so planning starts from last year&apos;s schedule.</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs text-zinc-500">Copy from</span>
            <select id="copy-from" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} className={field}>
              {terms.map((t) => (
                <option key={t} value={t}>
                  {termLabel(t)}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-zinc-500">New term</span>
            <input id="copy-to" required placeholder="Fall 2027 or 2027FA" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} className={field} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-zinc-500">First day of classes</span>
            <input id="copy-start" type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className={field} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-zinc-500">Last day of classes</span>
            <input id="copy-end" type="date" required min={form.startDate} value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className={field} />
          </label>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.keepRooms} onChange={(e) => setForm({ ...form, keepRooms: e.target.checked })} />
          Keep the same rooms
        </label>
        {error && <p className="rounded border border-red-200 bg-red-50 p-2 text-red-800">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="rounded bg-zinc-900 px-3 py-1.5 text-white disabled:opacity-40">
            {saving ? "Copying…" : "Copy sections"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface ImportPreview {
  lines: { line: number; label: string; action: "add" | "update" | "unchanged" | "error"; detail: string }[];
  errors: string[];
  added: number;
  updated: number;
  previewToken?: string;
}

const ACTION_STYLE = { add: "text-sky-800", update: "text-amber-800", unchanged: "text-zinc-500", error: "text-red-700" } as const;

/** Paste rows from the department's planning sheet; shows what would change, then imports. */
function ImportDialog({ open, term, connectedSheet, onClose, onDone }: { open: boolean; term: string | null; connectedSheet: boolean; onClose: () => void; onDone: (term: string, lines: string[]) => void }) {
  const [form, setForm] = useState({ term: term ?? "", text: "", startDate: "", endDate: "" });
  const [source, setSource] = useState<"connected" | "paste">(connectedSheet ? "connected" : "paste");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm({ term: term ?? "", text: "", startDate: "", endDate: "" });
      setSource(connectedSheet ? "connected" : "paste");
      setPreview(null);
      setError(null);
    }
  }
  const connected = source === "connected";
  const endpoint = connected ? "/api/planner/connected-sheet" : "/api/planner/import";
  const body = (dryRun: boolean) => ({
    term: form.term, startDate: form.startDate || undefined, endDate: form.endDate || undefined,
    ...(connected ? (dryRun ? {} : { previewToken: preview?.previewToken }) : { text: form.text, dryRun }),
  });

  async function check() {
    setBusy(true);
    const r = await sendJson<ImportPreview>(endpoint, body(true));
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.error ?? "Could not read the rows."), setPreview(null);
    setError(null);
    setPreview(r.data);
  }

  async function run() {
    setBusy(true);
    const r = await sendJson<ImportPreview>(endpoint, body(false));
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.error ?? "Could not import.");
    onDone(form.term, [`Imported from the sheet: ${r.data.added} added, ${r.data.updated} updated.`, ...followUps(r.data)]);
  }

  const changes = preview ? preview.added + preview.updated : 0;
  const errors = preview ? preview.errors.length + preview.lines.filter(line => line.action === "error").length : 0;
  return (
    <Modal open={open} title="Import from the planning sheet" onClose={onClose} wide>
      <div className="space-y-3">
        {connectedSheet && <fieldset disabled={busy} className="flex flex-wrap gap-4 text-sm">
          <legend className="sr-only">Sheet source</legend>
          <label><input type="radio" name="plan-import-source" checked={connected} onChange={() => { setSource("connected"); setPreview(null); setError(null); }}/> Connected Google Sheet</label>
          <label><input type="radio" name="plan-import-source" checked={!connected} onChange={() => { setSource("paste"); setPreview(null); setError(null); }}/> Paste rows</label>
        </fieldset>}
        {connected ? <p className="text-zinc-600">Check the rows for the selected term in the editable input tab. Confirm the preview to apply them to the planner. The generated Plan tab receives the updated schedule.</p> : <p className="text-zinc-600">
          In the Google Sheet, select the rows <strong>with the header row</strong> (Course Num, Sec, Meeting pattern, Instructor, Room, Cap, TODO, Status), copy, and paste
          here. A blank room means the Registrar assigns one; rooms outside Sitterson (e.g. Carroll 0111) become pre-assigned campus rooms. Sections already in the plan are
          updated; nothing is deleted.
        </p>}
        <div className="grid grid-cols-3 gap-3">
          <label className="block space-y-1">
            <span className="text-xs text-zinc-500">Term</span>
            <input id="import-term" required disabled={busy} placeholder="Spring 2027" value={form.term} onChange={(e) => (setForm({ ...form, term: e.target.value }), setPreview(null))} className={field} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-zinc-500">First day (new term only)</span>
            <input id="import-start" type="date" disabled={busy} value={form.startDate} onChange={(e) => (setForm({ ...form, startDate: e.target.value }), setPreview(null))} className={field} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-zinc-500">Last day (new term only)</span>
            <input id="import-end" type="date" disabled={busy} value={form.endDate} onChange={(e) => (setForm({ ...form, endDate: e.target.value }), setPreview(null))} className={field} />
          </label>
        </div>
        {!connected && <label className="block space-y-1">
          <span className="text-xs text-zinc-500">Rows from the sheet</span>
          <textarea
            id="import-text"
            disabled={busy}
            rows={8}
            value={form.text}
            onChange={(e) => (setForm({ ...form, text: e.target.value }), setPreview(null))}
            placeholder={"Course Num\tSec\tMeeting pattern\tInstructor\tRoom\tCap\tTODO\tStatus\n110\t1\tMoWeFr 9:05AM - 9:55AM\tInstructor A\t\t296\t\t"}
            className={`${field} font-mono text-xs`}
          />
        </label>}
        {error && <p className="rounded border border-red-200 bg-red-50 p-2 text-red-800">{error}</p>}
        {preview && (
          <div className="max-h-64 space-y-1 overflow-y-auto rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
            <p className="font-medium">
              {preview.added} to add, {preview.updated} to update, {preview.lines.filter((l) => l.action === "unchanged").length} unchanged
              {errors ? `, ${errors} can't be read` : ""}.
            </p>
            {preview.errors.map((e) => (
              <p key={e} className="text-red-700">{e}</p>
            ))}
            {preview.lines.map((l) => (
              <p key={`${l.line}-${l.label}`} className={ACTION_STYLE[l.action]}>
                {l.label}: {l.action === "add" ? "add" : l.action === "update" ? "update" : l.action === "error" ? "error" : "unchanged"} — {l.detail}
              </p>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50">
            Cancel
          </button>
          <button type="button" disabled={busy || (!connected && !form.text.trim()) || !form.term.trim()} onClick={() => void check()} className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50 disabled:opacity-40">
            {busy && !preview ? "Checking…" : "Check rows"}
          </button>
          <button type="button" disabled={busy || !preview || !changes || (connected && (errors > 0 || !preview.previewToken))} onClick={() => void run()} className="rounded bg-zinc-900 px-3 py-1.5 text-white disabled:opacity-40">
            {busy && preview ? "Importing…" : `Import ${changes || ""}`.trim()}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Deletes the planned sections of the shown term; sections 25Live has stay. */
function DeleteTermDialog({
  open,
  term,
  planOnly,
  inLive,
  onClose,
  onDone,
}: {
  open: boolean;
  term: string | null;
  planOnly: number;
  inLive: number;
  onClose: () => void;
  onDone: (lines: string[], emptied: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setError(null);
  }

  async function remove() {
    if (!term) return;
    setBusy(true);
    const r = await sendJson<{ deleted: number; kept: number }>("/api/planner/delete-term", { term });
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.error ?? "Could not delete the plan.");
    onDone(
      [`Deleted ${r.data.deleted} planned section(s) of ${termLabel(term)}${r.data.kept ? `; kept ${r.data.kept} that 25Live has` : ""}.`, ...followUps(r.data)],
      r.data.kept === 0,
    );
  }

  return (
    <Modal open={open} title={`Delete the ${term ? termLabel(term) : ""} plan?`} onClose={onClose}>
      <div className="space-y-3">
        <p>
          This deletes the <strong>{planOnly}</strong> section(s) that only exist in the plan, with their notes and statuses. It can&apos;t be undone.
        </p>
        {inLive > 0 && <p className="text-zinc-600">{inLive} section(s) are in 25Live and stay; only the Registrar can remove those.</p>}
        {error && <p className="rounded border border-red-200 bg-red-50 p-2 text-red-800">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50">
            Keep it
          </button>
          <button type="button" disabled={busy} onClick={() => void remove()} className="rounded bg-red-700 px-3 py-1.5 text-white disabled:opacity-40">
            {busy ? "Deleting…" : `Delete ${planOnly} section(s)`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

interface TermCalendarPreview {
  mode: string;
  canApply: boolean;
  checked: number;
  created: string[];
  moved: string[];
  updated: string[];
  adopted: string[];
  unchanged: number;
  skipped: string[];
  removedDrafts: number;
  failures: string[];
  roomHolds?: Omit<TermCalendarPreview, "roomHolds" | "canApply" | "adopted" | "removedDrafts">;
}

/** Shows what putting the term on the room calendars would change, then does it. */
function CalendarDialog({ open, term, onClose, onDone }: { open: boolean; term: string | null; onClose: () => void; onDone: (lines: string[]) => void }) {
  const [preview, setPreview] = useState<TermCalendarPreview | null>(null);
  const [includeRoomHolds, setIncludeRoomHolds] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPreview(null);
      setError(null);
      setIncludeRoomHolds(false);
    }
  }

  useEffect(() => {
    if (!open || !term) return;
    let current = true;
    void sendJson<TermCalendarPreview>("/api/planner/calendar", { term, dryRun: true, includeRoomHolds }).then(r => {
      if (!current) return;
      if (r.ok && r.data) setPreview(r.data);
      else setError(r.error ?? "Could not check the calendars.");
    });
    return () => { current = false; };
  }, [open, term, includeRoomHolds]);

  const holdChanges = (preview?.roomHolds?.created.length ?? 0) + (preview?.roomHolds?.updated.length ?? 0);
  const changes = preview ? preview.created.length + preview.moved.length + preview.updated.length + preview.removedDrafts + holdChanges : 0;
  const needsReview = preview && (preview.skipped.length || preview.failures.length || preview.roomHolds?.skipped.length || preview.roomHolds?.failures.length);
  async function apply() {
    if (!term) return;
    setBusy(true);
    const r = await sendJson<TermCalendarPreview>("/api/planner/calendar", { term, includeRoomHolds });
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.error ?? "Could not update the calendars.");
    const d = r.data;
    onDone([
      `Google Calendar (${d.mode}): ${d.created.length} added, ${d.moved.length} moved, ${d.updated.length} updated${d.removedDrafts ? `, ${d.removedDrafts} draft(s) taken off` : ""}, ${d.unchanged} already right.`,
      ...(d.roomHolds ? [`25Live room holds: ${d.roomHolds.created.length} added, ${d.roomHolds.updated.length} updated, ${d.roomHolds.unchanged} already right.`] : []),
      ...(d.failures.length ? [`Failed: ${d.failures.join("; ")}`] : []),
      ...(d.roomHolds?.failures.length ? [`Room holds to review: ${d.roomHolds.failures.join("; ")}`] : []),
    ]);
  }

  const list = (title: string, items: string[], tone: string) =>
    items.length > 0 && (
      <div>
        <p className={`font-medium ${tone}`}>
          {title} ({items.length})
        </p>
        <p className="text-zinc-700">{items.join(", ")}</p>
      </div>
    );

  return (
    <Modal open={open} title={`Update Google Calendar${term ? ` — ${termLabel(term)}` : ""}`} onClose={onClose} wide>
      <div className="space-y-3">
        <p className="text-zinc-600">
          Puts every section that is <strong>Confirmed or further along</strong> on its room&apos;s Google Calendar. Drafts are left off. The department&apos;s own course
          events are updated in place, never duplicated or deleted.
        </p>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={includeRoomHolds} disabled={busy} onChange={event => {
            setPreview(null); setError(null); setIncludeRoomHolds(event.target.checked);
          }}/>
          Include 25Live room holds
        </label>
        {!preview && !error && <p className="text-zinc-500">Checking the calendars…</p>}
        {error && <p className="rounded border border-red-200 bg-red-50 p-2 text-red-800">{error}</p>}
        {preview && (
          <div className="max-h-72 space-y-2 overflow-y-auto rounded border border-zinc-200 bg-zinc-50 p-3 text-xs">
            <p className="text-sm font-medium">
              {changes ? `${changes} change(s) to the ${preview.mode === "mock" ? "demo (mock)" : "real"} calendars` : needsReview ? "No changes ready to apply" : "The calendars already match."} · {preview.checked} section(s) checked ·{" "}
              {preview.unchanged} already right
            </p>
            {list("Add", preview.created, "text-sky-800")}
            {list("Move to another room's calendar", preview.moved, "text-amber-800")}
            {list("Change the time", preview.updated, "text-amber-800")}
            {list("Department events updated in place", preview.adopted, "text-zinc-700")}
            {preview.removedDrafts > 0 && <p className="font-medium text-zinc-700">Take {preview.removedDrafts} draft(s) off the calendar</p>}
            {list("Not on a calendar of ours", preview.skipped, "text-zinc-500")}
            {list("Can't check", preview.failures, "text-red-700")}
            {preview.roomHolds && <div className="space-y-2 border-t border-zinc-200 pt-2">
              <p className="font-semibold">25Live room holds · {preview.roomHolds.checked} checked · {preview.roomHolds.unchanged} already right</p>
              {list("Add room hold", preview.roomHolds.created, "text-sky-800")}
              {list("Update room hold", preview.roomHolds.updated, "text-amber-800")}
              {list("Review room hold", [...preview.roomHolds.skipped, ...preview.roomHolds.failures], "text-zinc-700")}
            </div>}
          </div>
        )}
        {preview && !preview.canApply && <p className="text-sm text-zinc-600">Calendar writes are off. This is a read-only preview.</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-zinc-300 px-3 py-1.5 hover:bg-zinc-50">
            Cancel
          </button>
          <button type="button" disabled={busy || !changes || !preview?.canApply} onClick={() => void apply()} className="rounded bg-zinc-900 px-3 py-1.5 text-white disabled:opacity-40">
            {busy ? "Updating…" : `Apply ${changes} change(s)`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
