import { auth, devAdmin, isAdmin, signIn, signOut } from "@/auth";
import type { CalendarItem } from "@/components/ScheduleCalendar";
import ScheduleExplorer from "@/components/ScheduleExplorer";
import SemesterPlanner from "@/components/SemesterPlanner";
import AgentAssistant from "@/components/AgentAssistant";
import { twentyFiveLiveMode } from "@/integrations/twentyfive-live";
import { integrationMode } from "@/integrations/types";
import { getSchedule } from "@/lib/schedule-data";
import { seriesId } from "@/lib/sheet-rows";
import { formatDays, formatMinute, formatTimeRange } from "@/lib/scheduling";

export const dynamic = "force-dynamic";

/** "Every week" searches check from today through the last date we have data for. */
function searchRange(items: CalendarItem[]): { from: string; to: string } {
  const from = new Date().toISOString().slice(0, 10);
  const lastExclusive = items.reduce((max, i) => (i.endRecur > max ? i.endRecur : max), from);
  const to = new Date(new Date(`${lastExclusive}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
  return { from, to: to < from ? from : to };
}

export default async function Home() {
  const [session, schedule] = await Promise.all([auth(), getSchedule()]);
  const { rooms, meetings, reservations, conflicts, conflictGroups, capacityIssues, lastSyncs } = schedule;
  const dev = devAdmin();
  const canEdit = Boolean(dev) || isAdmin(session?.user?.email);

  const conflictIds = new Set(conflicts.flatMap((c) => [c.meetingId, c.otherMeetingId]));
  const capacityIds = new Set(capacityIssues.map((c) => c.meetingId));
  const problemIds = new Set([...conflictIds, ...capacityIds]);
  const problemOf = (id: string) => (conflictIds.has(id) ? ("conflict" as const) : capacityIds.has(id) ? ("capacity" as const) : null);
  const lastSynced = (system: string) => lastSyncs.find((s) => s.system === system)?.finishedAt?.toLocaleString() ?? "never";
  const endRecur = (d: Date) => new Date(d.getTime() + 86_400_000).toISOString().slice(0, 10); // exclusive
  const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const synced = (d: Date | null) => (d ? d.toLocaleString("en-US") : "never");

  // What each item overlaps with, for the detail dialog.
  const problemsById = new Map<string, Set<string>>();
  const addProblem = (id: string, text: string) => problemsById.set(id, (problemsById.get(id) ?? new Set()).add(text));
  for (const c of conflicts) {
    const twice = c.label === c.otherLabel;
    addProblem(c.meetingId, twice ? "Booked twice at this time" : `Overlaps ${c.otherLabel} in ${c.roomName}`);
    addProblem(c.otherMeetingId, twice ? "Booked twice at this time" : `Overlaps ${c.label} in ${c.roomName}`);
  }
  for (const c of capacityIssues) addProblem(c.meetingId, `${c.expectedEnrollment} students expected, ${c.roomName} seats ${c.capacity}`);
  const problems = (id: string) => [...(problemsById.get(id) ?? [])];

  const items: CalendarItem[] = [
    ...meetings.map((m) => ({
      id: m.id,
      label: `${m.course.code}-${m.course.section}`,
      roomName: m.room?.name ?? null,
      days: m.days,
      startMinute: m.startMinute,
      endMinute: m.endMinute,
      startRecur: m.startDate.toISOString().slice(0, 10),
      endRecur: endRecur(m.endDate),
      kind: "course" as const,
      hasProblem: problemIds.has(m.id),
      problem: problemOf(m.id),
      details: {
        title: `${m.course.code}-${m.course.section} ${m.course.title}`,
        kindLabel: "Course",
        rows: [
          { label: "When", value: `${formatDays(m.days)} ${formatTimeRange(m.startMinute, m.endMinute)}` },
          { label: "Dates", value: `${day(m.startDate)} – ${day(m.endDate)}` },
          { label: "Room", value: m.room ? `${m.room.name} (${m.room.capacity} seats)` : "No room assigned" },
          { label: "Enrollment", value: `${m.course.expectedEnrollment} expected` },
          { label: "Instructor", value: m.course.instructorName ?? "—" },
          { label: "Source", value: m.source === "LOCAL" ? "Edited here" : m.source === "TWENTYFIVE_LIVE" ? "25Live" : "Google Calendar" },
          { label: "Last synced", value: synced(m.lastSyncedAt) },
        ],
        problems: problems(m.id),
        description: null,
        link: null,
      },
      edit: {
        title: m.course.title,
        description: null,
        roomId: m.roomId,
        source: m.source,
        seriesKey: m.id,
        enrollment: m.course.expectedEnrollment,
      },
    })),
    ...reservations.map((r) => {
      const oneDay = r.startDate.getTime() === r.endDate.getTime();
      return {
        id: r.id,
        label: r.title,
        roomName: r.room.name,
        days: r.days,
        startMinute: r.startMinute,
        endMinute: r.endMinute,
        startRecur: r.startDate.toISOString().slice(0, 10),
        endRecur: endRecur(r.endDate),
        kind: "reservation" as const,
        hasProblem: problemIds.has(r.id),
        problem: problemOf(r.id),
        details: {
          title: r.title,
          kindLabel: r.source === "LOCAL" ? "Room booking (this app)" : "Room booking",
          rows: [
            { label: "When", value: `${oneDay ? day(r.startDate) : `Every ${formatDays(r.days)}`} · ${formatTimeRange(r.startMinute, r.endMinute)}` },
            ...(oneDay ? [] : [{ label: "Dates", value: `${day(r.startDate)} – ${day(r.endDate)}` }]),
            { label: "Room", value: `${r.room.name} (${r.room.capacity} seats)` },
            { label: "Booked by", value: r.organizer ?? r.createdBy ?? "—" },
            { label: "Source", value: r.source === "LOCAL" ? "Booked in this app" : r.source === "TWENTYFIVE_LIVE" ? "25Live" : "Google Calendar" },
            { label: "Last synced", value: synced(r.lastSyncedAt) },
          ],
          problems: problems(r.id),
          description: r.description,
          link: r.htmlLink,
        },
        edit: {
          title: r.title,
          description: r.description,
          roomId: r.roomId,
          source: r.source,
          seriesKey: `${r.roomId}|${seriesId(r.externalId)}`,
          enrollment: null,
        },
      };
    }),
  ];

  return (
    <main className="min-h-screen bg-[#f5f7fa]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <a href="#workspace" className="flex items-center gap-3 text-slate-950">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#132e47] text-white" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-6 w-6"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-13 5 3 3 5-5"/></svg>
            </span>
            <span><span className="block text-base font-bold tracking-tight">Schedule<span className="text-[#2978ad]">Sync</span></span><span className="block text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500">UNC Computer Science</span></span>
          </a>
          <nav aria-label="Workspace navigation" className="hidden items-center gap-7 text-xs font-medium text-slate-500 md:flex">
            <a href="#workspace" className="text-[#176b9e]">Overview</a><a href="#schedule">Room schedule</a><a href="#semester-planning">Semester planning</a><a href="#courses">Course list</a>
          </nav>
        {dev ? (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-900">Demo admin · {dev}</span>
        ) : session?.user ? (
          <form action={async () => { "use server"; await signOut(); }}>
            <span className="mr-3 text-sm">
              {session.user.email} {isAdmin(session.user.email) ? "(admin)" : "(view only)"}
            </span>
            <button className="rounded border px-3 py-1 text-sm">Sign out</button>
          </form>
        ) : (
          <form action={async () => { "use server"; await signIn("google"); }}>
            <button className="rounded bg-[#4b9cd3] px-3 py-1 text-sm text-white">Sign in with Google</button>
          </form>
        )}
        </div>
      </header>

      <div id="workspace" className="mx-auto max-w-[1680px] px-5 py-7 sm:px-8 sm:py-9">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#337fab]">Room &amp; course management</p>
            <h1 className="text-2xl font-semibold tracking-tight text-[#152c42] sm:text-3xl">Your scheduling workspace</h1>
            <p className="mt-2 text-sm text-slate-500">See the schedule. Resolve conflicts. Plan the semester ahead.</p>
          </div>
          <a href="#semester-planning" className="inline-flex items-center gap-2 rounded-lg bg-[#1876ad] px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[#125f8d]">Plan a semester <span aria-hidden="true">↗</span></a>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "Rooms in workspace", value: rooms.length, note: "From loaded source data", color: "text-[#176b9e]" },
            { label: "Course meetings", value: meetings.length, note: "Recurring course patterns", color: "text-slate-800" },
            { label: "Conflict groups", value: conflictGroups.length, note: "Overlaps to review", color: conflictGroups.length ? "text-rose-600" : "text-slate-800" },
            { label: "Unassigned meetings", value: meetings.filter((meeting) => !meeting.roomId).length, note: `${capacityIssues.length} capacity issues also flagged`, color: "text-amber-700" },
          ].map((metric) => <div key={metric.label} className="rounded-xl border border-slate-200 bg-white px-4 py-4 sm:px-5"><p className="text-[11px] font-medium text-slate-500">{metric.label}</p><p className={`mt-2 text-3xl font-semibold tracking-tight ${metric.color}`}>{metric.value}</p><p className="mt-2 text-[10px] text-slate-400">{metric.note}</p></div>)}
        </div>

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_390px]">
          <div className="min-w-0 space-y-5">
            <section aria-label="Data sources" className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-[11px] text-slate-500">
              <span className="font-semibold text-slate-700">Data sources</span>
              <span><span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#4b9cd3]"/>25Live · <strong className="font-medium text-slate-700">{twentyFiveLiveMode() === "file" ? "ITS export snapshot" : twentyFiveLiveMode() === "live" ? "Live adapter unavailable" : twentyFiveLiveMode()}</strong></span>
              <span><span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-slate-400"/>Google Calendar · <strong className="font-medium text-slate-700">{integrationMode("GOOGLE_CALENDAR_MODE")}</strong></span>
              <span className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-800">Full-semester coverage unverified</span>
              <p className="w-full text-[10px] text-slate-400">Last recorded sync — 25Live: {lastSynced("TWENTYFIVE_LIVE")} · Google: {lastSynced("GOOGLE_CALENDAR")} · Sync times do not confirm current availability.</p>
            </section>

      <section id="schedule" aria-labelledby="schedule-heading" className="workbench-calendar scroll-mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="mb-5 flex items-center justify-between gap-3"><div><h2 id="schedule-heading" className="text-base font-semibold tracking-tight text-slate-900">Room schedule</h2><p className="mt-1 text-xs text-slate-500">Explore rooms, course meetings and bookings.</p></div><span className="rounded-md bg-slate-50 px-2 py-1 text-[10px] text-slate-500">America/New_York</span></div>
        <ScheduleExplorer
          canEdit={canEdit}
          conflictGroups={conflictGroups}
          capacityIssues={capacityIssues.map((c) => ({ meetingId: c.meetingId, label: c.label, roomName: c.roomName, capacity: c.capacity, expectedEnrollment: c.expectedEnrollment }))}
          rooms={rooms.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity, category: r.category }))}
          items={items}
          range={searchRange(items)}
        />
      </section>

      <div id="semester-planning" className="scroll-mt-5"><SemesterPlanner canEdit={canEdit} /></div>

      {meetings.length > 0 && <details id="courses" className="scroll-mt-5 rounded-2xl border border-slate-200 bg-white p-5"><summary className="cursor-pointer text-sm font-semibold text-slate-800">Course list <span className="ml-2 font-normal text-slate-400">{meetings.length} meetings</span></summary><div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b text-zinc-500">
            <tr>
              <th className="py-2">Course</th>
              <th>Title</th>
              <th>Days</th>
              <th>Time</th>
              <th>Room</th>
              <th>Enrollment / Capacity</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {meetings.map((m) => (
              <tr key={m.id} className={`border-b ${problemIds.has(m.id) ? "bg-red-50" : ""}`}>
                <td className="py-2 font-medium">{m.course.code}-{m.course.section}</td>
                <td>{m.course.title}</td>
                <td>{m.days.join(" ")}</td>
                <td>{formatMinute(m.startMinute)}–{formatMinute(m.endMinute)}</td>
                <td>{m.room?.name ?? "—"}</td>
                <td>{m.course.expectedEnrollment} / {m.room?.capacity ?? "—"}</td>
                <td>{m.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div></details>}
          </div>
          <aside aria-label="Agent workspace" className="min-w-0 xl:sticky xl:top-5"><AgentAssistant canEdit={canEdit} /></aside>
        </div>
        <footer className="mt-7 flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-4 text-[10px] text-slate-400"><span>ScheduleSync · COMP 523 Team H</span><span>Planning drafts require departmental review.</span></footer>
      </div>
    </main>
  );
}
