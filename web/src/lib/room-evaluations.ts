export interface RoomEvaluationRecord {
  id: string;
  roomId: string;
  roomName: string;
  instructorId: string | null;
  instructorName: string | null;
  term: string | null;
  observedOn: string;
  overall: number;
  equipment: number | null;
  acoustics: number | null;
  layout: number | null;
  accessibility: number | null;
  comment: string | null;
  source: string;
  confirmed: boolean;
  recordedBy: string;
  createdAt: string;
  supersedesId: string | null;
  isCurrent: boolean;
}

export const evaluationDimensions = ["overall", "equipment", "acoustics", "layout", "accessibility"] as const;
export type EvaluationDimension = typeof evaluationDimensions[number];

export interface RoomEvaluationSummary {
  roomId: string;
  roomName: string;
  observations: number;
  confirmed: number;
  unconfirmed: number;
  corrections: number;
  averages: Record<EvaluationDimension, number | null>;
  latestObservedOn: string | null;
}

export interface RoomEvaluationHistory {
  generatedAt: string;
  scope: "workspace" | "own";
  rooms: { id: string; name: string }[];
  instructors: { id: string; name: string }[];
  evaluations: RoomEvaluationRecord[];
  summaries: RoomEvaluationSummary[];
  note: string;
}

/** Corrections preserve the original observation but replace it in current statistics. */
export function summarizeRoomEvaluations(rooms: RoomEvaluationHistory["rooms"], evaluations: RoomEvaluationRecord[]): RoomEvaluationSummary[] {
  const superseded = new Set(evaluations.flatMap((evaluation) => evaluation.supersedesId ? [evaluation.supersedesId] : []));
  return rooms.map((room) => {
    const all = evaluations.filter((evaluation) => evaluation.roomId === room.id);
    const current = all.filter((evaluation) => evaluation.isCurrent && !superseded.has(evaluation.id));
    const confirmed = current.filter((evaluation) => evaluation.confirmed);
    const averages = Object.fromEntries(evaluationDimensions.map((dimension) => {
      const values = confirmed.flatMap((evaluation) => evaluation[dimension] === null ? [] : [evaluation[dimension]!]);
      return [dimension, values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 100) / 100 : null];
    })) as RoomEvaluationSummary["averages"];
    return {
      roomId: room.id, roomName: room.name, observations: current.length, confirmed: confirmed.length,
      unconfirmed: current.length - confirmed.length, corrections: all.filter((evaluation) => evaluation.supersedesId !== null).length,
      averages, latestObservedOn: confirmed.map((evaluation) => evaluation.observedOn).sort().at(-1) ?? null,
    };
  });
}

function csvCell(value: string | number | boolean | null): string {
  let text = value === null ? "" : String(value);
  if (/^\s*[=+@-]/.test(text) || /^[\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Complete observation history, including corrected and unconfirmed records, for administrator handoff. */
export function exportRoomEvaluationCsv(history: RoomEvaluationHistory): string {
  const superseded = new Set(history.evaluations.flatMap((evaluation) => evaluation.supersedesId ? [evaluation.supersedesId] : []));
  const fields = ["id", "room_id", "room", "instructor_id", "instructor", "term", "observed_on", ...evaluationDimensions, "comment", "source", "confirmed", "recorded_by", "recorded_at", "supersedes_id", "is_current", "scope", "exported_at"];
  const rows = history.evaluations.map((evaluation) => [
    evaluation.id, evaluation.roomId, evaluation.roomName, evaluation.instructorId, evaluation.instructorName, evaluation.term,
    evaluation.observedOn, ...evaluationDimensions.map((dimension) => evaluation[dimension]), evaluation.comment, evaluation.source,
    evaluation.confirmed, evaluation.recordedBy, evaluation.createdAt, evaluation.supersedesId, evaluation.isCurrent && !superseded.has(evaluation.id), history.scope, history.generatedAt,
  ]);
  return [fields, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
