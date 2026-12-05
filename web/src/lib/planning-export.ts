import type { SemesterPreview } from "@/services/semester-planning";
import type { SemesterRequest } from "./semester-planner";

function cell(value: string | number): string {
  let text = String(value);
  // Spreadsheet applications can execute formulas even in quoted CSV fields.
  if (/^[\s]*[=+@-]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const time = (minute: number) => `${Math.floor(minute / 60).toString().padStart(2, "0")}:${(minute % 60).toString().padStart(2, "0")}`;

/** A departmental review artifact. Exporting never creates or changes a booking. */
export function exportSemesterCsv(preview: SemesterPreview): string {
  const header = ["request_id", "title", "enrollment", "days", "start", "end", "start_date", "end_date", "preferred_building", "proposed_room", "recorded_capacity", "status", "coverage", "reasons", "generated_at", "google_mode", "25live_mode", "last_google_sync", "last_25live_sync", "warnings", "excluded_dates", "term", "class_number", "instructor_id", "preferred_room_ids", "required_features", "allocation_policy", "optimization_proven", "instructor_outcomes", "last_department_table_import"];
  const row = (request: SemesterRequest, room: string, capacity: number | "", status: string, reasons: string[]) => [
    request.id, request.title, request.enrollment, request.days.join("/"), time(request.startMinute), time(request.endMinute),
    request.startDate, request.endDate, request.preferredBuilding ?? "", room, capacity, status, "unknown", reasons.join(" | "), preview.generatedAt,
    preview.sources.googleCalendarMode, preview.sources.twentyFiveLiveMode, preview.sources.lastGoogleSync ?? "",
    preview.sources.lastTwentyFiveLiveSync ?? "", preview.plan.warnings.join(" | "), request.excludedDates?.join("|") ?? "",
    request.term ?? "", request.classNumber ?? "", request.instructorId ?? "", request.preferredRoomIds?.join("|") ?? "", request.requiredFeatures?.join("|") ?? "",
    preview.plan.policy ?? "", preview.plan.search ? String(preview.plan.search.optimal) : "", JSON.stringify(preview.plan.instructorOutcomes ?? []),
    preview.sources.lastDepartmentTableImport ?? "",
  ];
  const rows = [
    ...preview.plan.assignments.map((item) => row(item.request, item.room.name, item.room.capacity, "DRAFT", item.reasons)),
    ...preview.plan.unassigned.map((item) => row(item.request, "", "", "UNASSIGNED", item.reasons)),
  ];
  return [header, ...rows].map((fields) => fields.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function exportSemesterJson(preview: SemesterPreview): string {
  return JSON.stringify(preview, null, 2);
}

export function downloadReview(preview: SemesterPreview, format: "csv" | "json"): void {
  const data = format === "csv" ? exportSemesterCsv(preview) : exportSemesterJson(preview);
  const blob = new Blob([data], { type: format === "csv" ? "text/csv;charset=utf-8" : "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `semester-review-${preview.generatedAt.slice(0, 10)}.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
