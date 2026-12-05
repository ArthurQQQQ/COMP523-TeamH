"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { OtherBuildingCourse } from "@/integrations/twentyfive-live/export-file";
import { formatMinute, parseDayPattern, parseTime } from "@/lib/scheduling";
import type { CalendarItem } from "./ScheduleCalendar";

const ScheduleCalendar = dynamic(() => import("./ScheduleCalendar"), {
  loading: () => <div className="calendar-loading" role="status">Loading week calendar…</div>,
});

/** "2026-08-18" -> "Aug 18" */
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/**
 * CS classes held outside Sitterson and Brooks, as a table or a week calendar. Read-only: the detail
 * dialog has no edit actions here because there's no ScheduleActions provider.
 */
export default function OtherBuildings({
  courses,
  items,
  initialDate,
}: {
  courses: OtherBuildingCourse[];
  items: CalendarItem[];
  initialDate?: string;
}) {
  const [view, setView] = useState<"table" | "calendar">("table");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-zinc-500">
          The 25Live export lists these CS classes outside Sitterson and Brooks. Use this view as a course reference.
        </p>
        <div role="group" aria-label="Other buildings view" className="inline-flex overflow-hidden rounded border border-zinc-300 text-sm">
          {(
            [
              ["table", "Table"],
              ["calendar", "Week calendar"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={`px-3 py-1 ${view === value ? "bg-zinc-800 text-white" : "bg-white text-zinc-700 hover:bg-zinc-50"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {view === "calendar" ? (
        <ScheduleCalendar items={items} initialDate={initialDate} />
      ) : (
        <table className="course-table">
          <thead className="border-b text-zinc-500">
            <tr>
              <th className="py-2">Course</th>
              <th>Title</th>
              <th>Days</th>
              <th>Time</th>
              <th>Building</th>
              <th>Room</th>
              <th>Enrollment</th>
              <th>Dates</th>
            </tr>
          </thead>
          <tbody>
            {courses.map((c) => (
              <tr key={`${c.code}-${c.section}-${c.room}-${c.startTime}-${c.endTime}-${c.startDate}`} className="border-b">
                <td className="whitespace-nowrap py-2 pr-2 font-medium">{c.code}-{c.section}</td>
                <td>{c.title}</td>
                <td className="whitespace-nowrap pr-2">{parseDayPattern(c.days).join(" ")}</td>
                <td className="whitespace-nowrap pr-2">{formatMinute(parseTime(c.startTime))}–{formatMinute(parseTime(c.endTime))}</td>
                <td>{c.building}</td>
                <td className="whitespace-nowrap pr-2">{c.room}</td>
                <td>{c.expectedEnrollment}</td>
                <td className="whitespace-nowrap">{shortDate(c.startDate)} – {shortDate(c.endDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
