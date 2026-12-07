import { devAdmin, requireWorkspaceAccess, signIn, signOut, workspaceSignInProviders } from "@/auth";
import Link from "next/link";
import type { CalendarItem } from "@/components/ScheduleCalendar";
import ScheduleExplorer from "@/components/ScheduleExplorer";
import SemesterPlanner from "@/components/SemesterPlanner";
import AgentAssistant from "@/components/AgentAssistant";
import WorkspaceShell from "@/components/WorkspaceShell";
import { integrationMode } from "@/integrations/types";
import OtherBuildings from "@/components/OtherBuildings";
import TableTabs from "@/components/TableTabs";
import AnnualCsvImportPanel from "@/components/AnnualCsvImportPanel";
import SchedulingRecords from "@/components/SchedulingRecords";
import AdminAccessPanel from "@/components/AdminAccessPanel";
import RoomEvaluationPanel from "@/components/RoomEvaluationPanel";
import FacultyAccountPanel from "@/components/FacultyAccountPanel";
import HistoryWorkspace from "@/components/HistoryWorkspace";
import { DemoAccountMenu, DemoAccountPicker } from "@/components/DemoAccounts";
import { demoAccountsEnabled } from "@/lib/demo-accounts";
import { getTwentyFiveLiveClient, twentyFiveLiveMode } from "@/integrations/twentyfive-live";
import type { OtherBuildingCourse } from "@/integrations/twentyfive-live/export-file";
import { getSchedule } from "@/lib/schedule-data";
import { seriesId } from "@/lib/sheet-rows";
import { departmentTableProvenance } from "@/lib/source-provenance";
import { formatDays, formatMinute, formatTimeRange, parseDayPattern, parseTime } from "@/lib/scheduling";
import { isISODate } from "@/lib/planner-validation";
import { RoomAvailabilityQuerySchema } from "@/lib/room-availability";

export const dynamic = "force-dynamic";

function tableSourceRows(value: unknown) {
  const source = departmentTableProvenance(value);
  if (!source) return [];
  const rows = source.sourceRowNumbers.slice(0, 12).join(", ");
  const more = source.sourceRowNumbers.length > 12 ? ` (+${source.sourceRowNumbers.length - 12} more)` : "";
  return [
    { label: "Original CSV", value: `${source.filename} · rows ${rows}${more}` },
    { label: "Imported at", value: source.importedAt },
    { label: "Source digest", value: source.digest },
  ];
}

/** "Every week" searches check from today through the last date we have data for. */
function searchRange(items: CalendarItem[]): { from: string; to: string } {
  const from = new Date().toISOString().slice(0, 10);
  const lastExclusive = items.reduce((max, i) => (i.endRecur > max ? i.endRecur : max), from);
  const to = new Date(new Date(`${lastExclusive}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
  return { from, to: to < from ? from : to };
}

/** CS classes in other buildings, from the 25Live export file. Read-only; empty for other 25Live modes. */
async function otherBuildingCourses(): Promise<OtherBuildingCourse[]> {
  if (twentyFiveLiveMode() !== "file") return [];
  try {
    return (await getTwentyFiveLiveClient().listOtherBuildingCourses?.()) ?? [];
  } catch (err) {
    console.error("Could not read the 25Live export:", err);
    return [];
  }
}

export default async function Home({ searchParams }: { searchParams: Promise<{
  caseRoom?: string; caseDate?: string; caseMeeting?: string; bookRoom?: string; bookDate?: string; bookStart?: string; bookEnd?: string;
}> }) {
  const access = await requireWorkspaceAccess();
  if (!access) {
    if (demoAccountsEnabled()) return <DemoAccountPicker/>;
    const providers = workspaceSignInProviders();
    return <main className="workspace-sign-in"><section className="view-panel">
      <p className="sign-in-brand">ScheduleSync</p><h1>University sign-in</h1>
      <p>Use your approved UNC account. A workspace administrator assigns your department and permissions.</p>
      {providers.length ? <div className="sign-in-actions">{providers.map((provider) => provider.id === "unc-saml"
        ? <form key={provider.id} action="/api/auth/unc-saml/login" method="post"><button className="ui-button ui-button-primary">{provider.label}</button></form>
        : <form key={provider.id} action={async () => { "use server"; await signIn(provider.id); }}><button className="ui-button ui-button-primary">{provider.label}</button></form>)}</div>
        : <p className="notice notice-warning">University sign-in is not configured on this host. Ask the workspace administrator to configure an approved provider.</p>}
      <p className="evidence-note">An email domain alone does not grant access. If you already signed in, ask an administrator to check your permission record.</p>
      <form action={async () => { "use server"; await signOut(); }}><button className="ui-button ui-button-subtle">Use another account</button></form>
    </section></main>;
  }
  const schedule = await getSchedule();
  const { rooms, meetings, reservations, conflicts, conflictGroups, capacityIssues, calendarMismatches, lastSyncs } = schedule;
  const dev = devAdmin();
  const canEdit = access.role === "ADMIN" || access.role === "SCHEDULER";
  const canUseAgent = canEdit || access.role === "FACULTY";
  const canBook = canEdit || access.role === "FACULTY";
  const { caseRoom, caseDate, caseMeeting, bookRoom, bookDate, bookStart, bookEnd } = canBook ? await searchParams : {};
  const requestTarget = canEdit && typeof caseRoom === "string" && rooms.some(room => room.name === caseRoom) && typeof caseDate === "string" && isISODate(caseDate)
    ? { room: caseRoom, date: caseDate, meetingId: typeof caseMeeting === "string" ? caseMeeting : undefined }
    : undefined;
  const bookingQuery = typeof bookStart === "string" && /^\d{1,4}$/u.test(bookStart) && typeof bookEnd === "string" && /^\d{1,4}$/u.test(bookEnd)
    ? RoomAvailabilityQuerySchema.safeParse({ room: bookRoom, date: bookDate, startMinute: Number(bookStart), endMinute: Number(bookEnd), requireLive: false }) : null;
  const bookingRoom = bookingQuery?.success ? rooms.find(room => room.name === bookingQuery.data.room) : undefined;
  const bookingTarget = bookingRoom && bookingQuery?.success ? { ...bookingQuery.data, roomId: bookingRoom.id } : undefined;
  const canManageAccess = access.role === "ADMIN";
  const elsewhere = canEdit ? await otherBuildingCourses() : [];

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
      meetingDates: m.meetingDates,
      excludedDates: m.excludedDates,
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
          { label: "Course identity", value: `${m.course.term} · Class Number ${m.course.classNumber ?? "unrecorded"}` },
          ...(m.meetingDates.length ? [{ label: "Recorded dates", value: `${m.meetingDates.length} exact occurrences` }] : []),
          { label: "Source", value: m.source === "LOCAL" ? "Edited here" : m.source === "TWENTYFIVE_LIVE" ? "25Live export" : m.source === "DEPARTMENT_TABLE" ? "Department table snapshot" : "Google Calendar" },
          ...tableSourceRows(m.sourceImport),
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
        canManage: canEdit,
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
            { label: "Source", value: r.source === "LOCAL" ? "Booked in this app" : r.source === "TWENTYFIVE_LIVE" ? "25Live export" : r.source === "DEPARTMENT_TABLE" ? "Department table snapshot" : "Google Calendar" },
            ...tableSourceRows(r.sourceImport),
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
          canManage: canEdit || (access.role === "FACULTY" && r.source === "LOCAL" && r.createdBy?.trim().toLowerCase() === access.email.trim().toLowerCase()),
        },
      };
    }),
  ];

  const account = demoAccountsEnabled() ? <DemoAccountMenu role={access.role} email={access.email}/> : dev ? (
    <span className="account-pill"><span className="account-avatar" aria-hidden="true">D</span><span>Demo administrator</span></span>
  ) : access ? (
    <form className="account-form" action={async () => { "use server"; await signOut(); }}>
      <span title={`${access.email}${access.unit ? ` · ${access.unit.name}` : ""}`}>{access.role === "ADMIN" ? "Administrator" : access.role === "SCHEDULER" ? "Scheduler" : access.role === "FACULTY" ? "Faculty" : "Viewer"}</span>
      <button className="ui-button ui-button-subtle">Sign out</button>
    </form>
  ) : (
    <form action={async () => { "use server"; await signIn("google"); }}>
      <button className="ui-button ui-button-primary">Sign in with Google</button>
    </form>
  );
  const liveMode = twentyFiveLiveMode();
  const googleMode = integrationMode("GOOGLE_CALENDAR_MODE");

  // Use the exact exported dates for the reference calendar.
  const elsewhereItems: CalendarItem[] = elsewhere.flatMap((c) => {
    const startMinute = parseTime(c.startTime);
    const endMinute = parseTime(c.endTime);
    const days = parseDayPattern(c.days);
    const time = formatTimeRange(startMinute, endMinute);
    return c.meetingDates.map((date) => ({
      id: `elsewhere:${c.code}-${c.section}-${c.room}-${c.startTime}-${c.endTime}-${date}`,
      label: `${c.code}-${c.section}`,
      roomName: c.room,
      days,
      startMinute,
      endMinute,
      startRecur: date,
      endRecur: endRecur(new Date(`${date}T00:00:00Z`)),
      kind: "course" as const,
      hasProblem: false,
      problem: null,
      details: {
        title: `${c.code}-${c.section} ${c.title}`,
        kindLabel: "Course (other building)",
        rows: [
          { label: "When", value: time },
          { label: "Date", value: day(new Date(`${date}T00:00:00Z`)) },
          { label: "Room", value: `${c.building}, ${c.room}` },
          { label: "Enrollment", value: String(c.expectedEnrollment) },
          { label: "Source", value: "25Live export" },
        ],
        problems: [],
        description: null,
        link: null,
      },
      edit: { title: c.title, description: null, roomId: null, source: "TWENTYFIVE_LIVE" as const, seriesKey: `elsewhere:${c.code}-${c.section}`, enrollment: c.expectedEnrollment },
    }));
  });
  // Open on this week while classes are on; otherwise on their first week.
  const today = new Date().toISOString().slice(0, 10);
  const todayDate = new Date(today);
  const currentMeetings = meetings.filter(m => m.startDate <= todayDate && todayDate <= m.endDate);
  const starterMeetings = currentMeetings.length ? currentMeetings : meetings;
  const ownMeetings = access.role === "FACULTY" && access.instructorId
    ? starterMeetings.filter(m => m.course.instructorId === access.instructorId) : [];
  const eligibleMeetings = ownMeetings.length ? ownMeetings : starterMeetings;
  const starterMeeting = eligibleMeetings.find(m => conflictIds.has(m.id)) ?? eligibleMeetings[0];
  const starterCourse = starterMeeting ? {
    code: starterMeeting.course.code, section: starterMeeting.course.section, term: starterMeeting.course.term,
    hasConflict: conflictIds.has(starterMeeting.id),
  } : undefined;
  const elsewhereStart = elsewhere.some((c) => c.startDate <= today && today <= c.endDate)
    ? undefined
    : elsewhere.map((c) => c.startDate).sort()[0];

  return (
    <WorkspaceShell
      account={account}
      roomCount={rooms.length}
      courseCount={meetings.length}
      unassignedCount={meetings.filter((meeting) => !meeting.roomId).length}
      demo={liveMode === "mock" && googleMode === "mock"}
      canPlan={canEdit}
      canUseAgent={canUseAgent}
      role={access.role}
      sources={<details className="source-details"><summary>Data sources</summary><div>
        <p><strong>25Live:</strong> {liveMode === "file" ? "ITS export snapshot" : liveMode === "live" ? "Live adapter unavailable" : liveMode}.</p>
        <p><strong>Google Calendar:</strong> {googleMode}.</p>
        <p><strong>Department CSV:</strong> {lastSynced("DEPARTMENT_TABLE")}.</p>
        <p>Recorded sync: 25Live {lastSynced("TWENTYFIVE_LIVE")}; Google {lastSynced("GOOGLE_CALENDAR")}.</p>
        <p>Sync times do not confirm current availability or full-semester coverage.</p>
      </div></details>}
      calendar={<section className="calendar-panel" aria-label="Room schedule">
        <ScheduleExplorer
          key={requestTarget ? `${requestTarget.room}-${requestTarget.date}-${requestTarget.meetingId ?? ""}` : bookingTarget ? `book-${bookingTarget.room}-${bookingTarget.date}-${bookingTarget.startMinute}-${bookingTarget.endMinute}` : "calendar"}
          canEdit={canEdit}
          canBook={canBook}
          requestTarget={requestTarget}
          bookingTarget={bookingTarget}
          conflictGroups={conflictGroups}
          capacityIssues={capacityIssues.map((c) => ({ meetingId: c.meetingId, label: c.label, roomName: c.roomName, capacity: c.capacity, expectedEnrollment: c.expectedEnrollment }))}
          calendarMismatches={calendarMismatches}
          rooms={rooms.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity, category: r.category }))}
          items={items}
          range={searchRange(items)}
        />
      </section>}
      semester={canEdit ? <><div className="term-planner-entry"><div><h2>Term planner</h2><p>Edit sections, compare 25Live and review calendar updates.</p></div><Link href="/planner" className="ui-button ui-button-primary">Open term planner</Link></div><details className="batch-planning-details"><summary>Batch room proposals</summary><SemesterPlanner canEdit={canEdit}/></details></> : null}
      assistant={canUseAgent ? <AgentAssistant canEdit={canEdit} canUseAgent={canUseAgent} canPlan={canEdit} canRequestReview={access.role === "FACULTY"} starterCourse={starterCourse}/> : null}
      courses={access.role === "VIEWER" ? null : <>{canEdit && <HistoryWorkspace canEdit={canEdit}/>}{canEdit && <AnnualCsvImportPanel initialYear={Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric" }).format(new Date()))}/>}{canManageAccess && <AdminAccessPanel/>}{(access.role === "FACULTY" || (canEdit && access.instructorId)) && <FacultyAccountPanel/>}{canEdit && <SchedulingRecords/>}{(canEdit || (access.role === "FACULTY" && access.instructorId)) && <RoomEvaluationPanel canConfirm={canEdit}/>} {canEdit && <TableTabs tabs={[
        { id: "cs-rooms", label: `CS rooms (${meetings.length})`, content: <section className="course-panel view-panel"><div className="panel-heading"><h2>Loaded course meetings</h2><p>Review room assignments, enrollment and source data.</p></div>
        {meetings.length ? <div className="course-table-scroll"><table className="course-table">
          <thead><tr><th scope="col">Course</th><th scope="col">Title</th><th scope="col">Days</th><th scope="col">Time</th><th scope="col">Room</th><th scope="col">Enrollment / seats</th><th scope="col">Source</th></tr></thead>
          <tbody>{meetings.map((m) => <tr key={m.id} className={problemIds.has(m.id) ? "needs-review" : ""}>
            <td className="course-code">{m.course.code}-{m.course.section}<span className="mt-1 block text-xs font-normal text-[#617583]">{m.course.term}<br/>Class Number: {m.course.classNumber ?? "unrecorded"}</span></td><td>{m.course.title}</td><td>{formatDays(m.days)}</td><td className="whitespace-nowrap">{formatMinute(m.startMinute)}–{formatMinute(m.endMinute)}</td><td>{m.room?.name ?? <span className="unassigned-label">Needs a room</span>}</td><td>{m.course.expectedEnrollment} / {m.room?.capacity ?? "—"}</td><td><span className="table-source">{m.source === "LOCAL" ? "Edited here" : m.source === "TWENTYFIVE_LIVE" ? "25Live export" : m.source === "DEPARTMENT_TABLE" ? "Department table snapshot" : "Google Calendar"}</span></td>
          </tr>)}</tbody>
        </table></div> : <p className="empty-message">No course meetings are loaded. Import approved course data before planning.</p>}
      </section> },
        ...(elsewhere.length ? [{
          id: "other-buildings",
          label: `Other buildings (${elsewhere.length})`,
          content: <section className="course-panel view-panel" aria-label="CS courses in other buildings">
            <OtherBuildings courses={elsewhere} items={elsewhereItems} initialDate={elsewhereStart} />
          </section>,
        }] : []),
      ]} />}</>}
    />
  );
}
