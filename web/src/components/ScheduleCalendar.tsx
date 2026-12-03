"use client";

import "temporal-polyfill/global";
import FullCalendar from "@fullcalendar/react";
import classicThemePlugin from "@fullcalendar/react/themes/classic";
import interactionPlugin from "@fullcalendar/react/interaction";
import timeGridPlugin from "@fullcalendar/react/timegrid";
import "@fullcalendar/react/skeleton.css";
import "@fullcalendar/react/themes/classic/theme.css";
import "@fullcalendar/react/themes/classic/palette.css";
import { useState, useSyncExternalStore } from "react";
import DetailDialog from "./DetailDialog";
import { Legend, sourceColor } from "./event-style";

const DAY_INDEX = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 } as const;

export interface CalendarItem {
  id: string;
  label: string;
  roomName: string | null;
  days: (keyof typeof DAY_INDEX)[];
  startMinute: number;
  endMinute: number;
  /** ISO dates; endRecur is exclusive. */
  startRecur: string;
  endRecur: string;
  kind: "course" | "reservation";
  hasProblem: boolean;
  /** Shown as a small badge; a conflict wins over a too-small room. */
  problem: "conflict" | "capacity" | null;
  details: ItemDetails;
  /** What editing and conflict resolution need. */
  edit: {
    title: string;
    description: string | null;
    roomId: string | null;
    source: "LOCAL" | "TWENTYFIVE_LIVE" | "GOOGLE_CALENDAR";
    /** Same for every date of one repeating calendar booking. */
    seriesKey: string;
    enrollment: number | null;
  };
}

/** What the detail dialog shows; prepared on the server. */
export interface ItemDetails {
  title: string;
  kindLabel: string;
  rows: { label: string; value: string }[];
  problems: string[];
  description: string | null;
  link: string | null;
}

const WEEKDAY_OF = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;

/** A weekly time slot someone dragged across on the calendar. */
export interface SlotSelection {
  day: (typeof WEEKDAY_OF)[number];
  startMinute: number;
  endMinute: number;
}

const hhmm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/**
 * Weekly view of courses and room bookings (FR-3, I-2). Courses are blue, calendar bookings gray,
 * anything with a problem red (I-7). Click an event for its details.
 */
export default function ScheduleCalendar({
  items,
  initialDate,
  onItemClick,
  onSlotSelect,
}: {
  items: CalendarItem[];
  initialDate?: string;
  /** Instead of the detail dialog (the planner opens its edit dialog). */
  onItemClick?: (id: string) => void;
  /** Lets people drag across empty time to start something there. */
  onSlotSelect?: (slot: SlotSelection) => void;
}) {
  // Render in the browser only: server and browser Intl output differ slightly (e.g. spaces in "9:05 – 9:55"),
  // which breaks hydration.
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = items.find((i) => i.id === selectedId) ?? null;

  if (!isClient) return <div className="min-h-[600px]" />;

  return (
    <>
      <FullCalendar
        plugins={onSlotSelect ? [timeGridPlugin, interactionPlugin, classicThemePlugin] : [timeGridPlugin, classicThemePlugin]}
        selectable={Boolean(onSlotSelect)}
        selectMirror
        select={(info) => {
          const minute = (d: Date) => d.getHours() * 60 + d.getMinutes();
          // A drag stays within one day in the week view; a drag to midnight ends the day.
          const end = info.end.getDate() !== info.start.getDate() ? 24 * 60 : minute(info.end);
          onSlotSelect?.({ day: WEEKDAY_OF[info.start.getDay()], startMinute: minute(info.start), endMinute: end });
          info.view.calendar.unselect();
        }}
        initialView="timeGridWeek"
        initialDate={initialDate}
        headerToolbar={{ start: "title", end: "today prev,next" }}
        dayHeaderFormat={{ weekday: "short", month: "numeric", day: "numeric" }}
        weekends={false}
        allDaySlot={false}
        slotMinTime="08:00"
        slotMaxTime="21:00"
        height="auto"
        eventClick={(info) => {
          info.jsEvent.preventDefault();
          if (onItemClick) onItemClick(info.event.id);
          else setSelectedId(info.event.id);
        }}
        events={items.map((m) => ({
          id: m.id,
          title: m.roomName ? `${m.label} · ${m.roomName}` : m.label,
          daysOfWeek: m.days.map((d) => DAY_INDEX[d]),
          startTime: hhmm(m.startMinute),
          endTime: hhmm(m.endMinute),
          startRecur: m.startRecur,
          endRecur: m.endRecur,
          color: sourceColor(m),
          className: ["cursor-pointer", m.problem && `event-${m.problem}`].filter(Boolean).join(" "),
        }))}
      />
      <div className="mt-2">
        <Legend />
      </div>
      <DetailDialog item={selected} onClose={() => setSelectedId(null)} />
    </>
  );
}

export const noopSubscribe = () => () => {};
