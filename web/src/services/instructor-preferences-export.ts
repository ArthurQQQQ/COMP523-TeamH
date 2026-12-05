import { prisma } from "@/lib/prisma";
import { PreferredTimeWindows } from "@/lib/instructor-time-preferences";
import { ServiceError } from "./errors";

/** Every stored instructor profile, including profiles with no recorded preferences. */
export async function instructorPreferencesExport() {
  const [profiles, rooms] = await Promise.all([
    prisma.instructorProfile.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }], take: 50_001 }),
    prisma.room.findMany({ select: { id: true, name: true } }),
  ]);
  if (profiles.length > 50_000) throw new ServiceError("The preference export limit was exceeded. No partial download was generated; request a complete database export from the administrator.", 400);
  const names = new Map(rooms.map((room) => [room.id, room.name]));
  const instructors = profiles.map((profile) => {
    const times = PreferredTimeWindows.safeParse(profile.preferredTimeWindows ?? []);
    if (!times.success) throw new ServiceError(`Instructor ${profile.id} has invalid recorded time preferences. Repair the record before exporting; no partial download was generated.`, 400);
    return {
      id: profile.id, name: profile.name, email: profile.email,
      preferredRoomIds: profile.preferredRoomIds,
      preferredRoomNames: profile.preferredRoomIds.flatMap((id) => names.has(id) ? [names.get(id)!] : []),
      unresolvedPreferredRoomIds: profile.preferredRoomIds.filter((id) => !names.has(id)),
      preferredBuilding: profile.preferredBuilding, requiredFeatures: profile.requiredFeatures,
      preferredTimeWindows: times.data, timeZone: "America/New_York", timePreferencePolicy: "advisory_fixed_course_times_preserved",
      notes: profile.notes,
    };
  });
  return { generatedAt: new Date().toISOString(), total: instructors.length, instructors,
    note: "Every instructor profile stored in this workspace, including unrecorded preferences. Preferred rooms and time windows are stated preferences, not reservations or seniority. Time windows are advisory; fixed course times are preserved. Unknown room IDs are listed explicitly. This is not a complete university faculty directory." };
}

export function instructorPreferencesCsv(data: Awaited<ReturnType<typeof instructorPreferencesExport>>): string {
  const cell = (value: unknown) => {
    let text = value === null || value === undefined ? "" : Array.isArray(value) ? JSON.stringify(value) : String(value);
    if (/^\s*[=+@-]/u.test(text) || /^[\t\r]/u.test(text)) text = `'${text}`;
    return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const fields = ["instructor_id", "name", "email", "preferred_room_ids_json", "preferred_room_names_json", "unresolved_room_ids_json", "preferred_building", "required_features_json", "preferred_time_windows_json", "time_zone", "time_preference_policy", "notes", "exported_at"];
  const rows = data.instructors.map((profile) => [profile.id, profile.name, profile.email, profile.preferredRoomIds, profile.preferredRoomNames, profile.unresolvedPreferredRoomIds, profile.preferredBuilding, profile.requiredFeatures, profile.preferredTimeWindows, profile.timeZone, profile.timePreferencePolicy, profile.notes, data.generatedAt]);
  return [fields, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
