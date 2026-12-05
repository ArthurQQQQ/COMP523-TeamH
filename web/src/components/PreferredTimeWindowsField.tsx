"use client";

import { useState } from "react";
import { recordedTimeWindows, type PreferredTimeWindow } from "@/lib/instructor-time-preferences";
import { WEEKDAYS } from "@/lib/scheduling";

const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const minutes = (value: string, allowMidnight = false): number | null => {
  if (!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/u.test(value) && !(allowMidnight && value === "24:00")) return null;
  const [hour, minute] = value.split(":").map(Number); return hour * 60 + minute;
};
interface DraftWindow { days: PreferredTimeWindow["days"]; start: string; end: string }

export default function PreferredTimeWindowsField({ initialWindows }: { initialWindows?: unknown }) {
  // Preserve partial user input such as "1" or "11:" until the time is complete.
  const [windows, setWindows] = useState<DraftWindow[]>(() => recordedTimeWindows(initialWindows).map((window) => ({ days: window.days, start: clock(window.startMinute), end: clock(window.endMinute) })));
  const change = (index: number, patch: Partial<DraftWindow>) => setWindows((current) => current.map((window, position) => position === index ? { ...window, ...patch } : window));
  const submittedWindows = windows.map((window) => ({ days: window.days, startMinute: minutes(window.start), endMinute: minutes(window.end, true) }));
  return <fieldset className="space-y-3 sm:col-span-2" aria-label="Preferred meeting times">
    <legend className="font-medium">Preferred meeting times</legend>
    <p className="text-xs leading-5 text-[var(--secondary)]">Optional, America/New_York time. These are advisory preferences. Recorded course times stay fixed; room proposals flag a mismatch without moving a class.</p>
    <input type="hidden" name="preferredTimeWindows" value={JSON.stringify(submittedWindows)}/>
    {windows.map((window, index) => <fieldset key={index} className="rounded-lg border border-[var(--rule)] p-3">
      <legend className="px-1 text-xs font-medium">Preferred window {index + 1}</legend>
      <div className="flex flex-wrap gap-3">{WEEKDAYS.map((day) => <label key={day} className="inline-flex min-h-11 items-center gap-1"><input type="checkbox" checked={window.days.includes(day)} onChange={(event) => change(index, { days: event.target.checked ? [...window.days, day] : window.days.filter((value) => value !== day) })}/>{day.slice(0, 1) + day.slice(1).toLowerCase()}</label>)}</div>
      <div className="flex flex-wrap items-end gap-3"><label>Preferred start<input aria-label={`Preferred start ${index + 1}`} type="time" required value={window.start} onChange={(event) => change(index, { start: event.target.value })} className="ui-field mt-1"/></label><label>Preferred end<input aria-label={`Preferred end ${index + 1}`} type="text" inputMode="numeric" pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00" placeholder="17:00" title="Use HH:MM, or 24:00 for the end of the day." required value={window.end} onChange={(event) => change(index, { end: event.target.value })} className="ui-field mt-1"/></label><button type="button" onClick={() => setWindows((current) => current.filter((_, position) => position !== index))} className="ui-button ui-button-subtle">Remove window {index + 1}</button></div>
      {!window.days.length ? <p className="mt-2 text-xs text-[var(--secondary)]">Choose at least one weekday before saving.</p> : null}
    </fieldset>)}
    {!windows.length ? <p className="text-xs text-[var(--secondary)]">No preferred time recorded.</p> : null}
    <button type="button" disabled={windows.length >= 14} onClick={() => setWindows((current) => [...current, { days: [], start: "09:00", end: "17:00" }])} className="ui-button ui-button-subtle">Add preferred time</button>
  </fieldset>;
}
