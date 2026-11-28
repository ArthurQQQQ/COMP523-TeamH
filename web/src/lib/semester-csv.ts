import { parseDayPattern, parseTime } from "./scheduling";
import { validateSemesterRequests, type SemesterRequest } from "./semester-planner";

const REQUIRED = ["id", "title", "enrollment", "days", "start", "end", "startDate", "endDate"] as const;
const ALLOWED = [...REQUIRED, "preferredBuilding", "excludedDates", "term", "classNumber", "instructorId", "preferredRoomIds", "requiredFeatures", "courseCode", "courseTopic", "instructorName"];

interface CsvRow {
  fields: string[];
  line: number;
}

/** Read quoted CSV, including escaped quotes, quoted line breaks, BOM and CRLF. */
function readRows(csv: string): CsvRow[] {
  const text = csv.replace(/^\uFEFF/, "");
  const rows: CsvRow[] = [];
  let fields: string[] = [];
  let field = "";
  let state: "plain" | "quoted" | "closed" = "plain";
  let line = 1;
  let rowLine = 1;
  const finishField = () => {
    fields.push(field);
    field = "";
    state = "plain";
  };
  const finishRow = () => {
    finishField();
    if (!(fields.length === 1 && !fields[0].trim())) rows.push({ fields, line: rowLine });
    fields = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (state === "quoted") {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else state = "closed";
      } else if (char === "\r" || char === "\n") {
        if (char === "\r" && text[i + 1] === "\n") i++;
        field += "\n";
        line++;
      } else field += char;
      continue;
    }
    if (char === ",") {
      finishField();
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      finishRow();
      line++;
      rowLine = line;
    } else if (state === "closed") {
      if (char !== " " && char !== "\t") throw new Error(`CSV line ${line}: unexpected text after a closing quote.`);
    } else if (char === '"') {
      if (field.trim()) throw new Error(`CSV line ${line}: a quote must begin a field or be escaped inside a quoted field.`);
      field = "";
      state = "quoted";
    } else field += char;
  }
  if (state === "quoted") throw new Error(`CSV line ${rowLine}: unterminated quoted field.`);
  finishRow();
  return rows;
}

/**
 * Import course requests, not bookings. Invalid rows reject the whole import instead of silently
 * dropping courses. The preferredBuilding and excludedDates columns are optional.
 */
export function parseSemesterCsv(csv: string): SemesterRequest[] {
  if (typeof csv !== "string") throw new Error("CSV input must be text.");
  const rows = readRows(csv);
  const header = rows.shift();
  if (!header) throw new Error("CSV needs a header row and at least one course row.");
  const headers = header.fields.map((value) => value.trim());
  if (new Set(headers.map((name) => name.toLowerCase())).size !== headers.length) {
    throw new Error("CSV contains duplicate headers.");
  }
  const missing = REQUIRED.filter((name) => !headers.includes(name));
  if (missing.length) throw new Error(`CSV is missing required headers: ${missing.join(", ")}.`);
  const unknown = headers.filter((name) => !ALLOWED.includes(name));
  if (unknown.length) throw new Error(`CSV contains unknown headers: ${unknown.join(", ")}.`);
  if (!rows.length) throw new Error("CSV needs at least one course row.");
  if (rows.length > 100) throw new Error("CSV supports at most 100 course rows.");
  const positions = new Map(headers.map((name, index) => [name, index]));

  const requests = rows.map(({ fields, line }): SemesterRequest => {
    if (fields.length !== headers.length) throw new Error(`CSV line ${line}: expected ${headers.length} fields, received ${fields.length}.`);
    const value = (name: string) => {
      const index = positions.get(name);
      return index === undefined ? "" : fields[index].trim();
    };
    for (const name of REQUIRED) {
      if (!value(name)) throw new Error(`CSV line ${line}: ${name} is required.`);
    }
    const enrollmentText = value("enrollment");
    const enrollment = Number(enrollmentText);
    if (!/^\d+$/.test(enrollmentText) || !Number.isSafeInteger(enrollment) || enrollment <= 0) {
      throw new Error(`CSV line ${line}: enrollment must be a positive integer.`);
    }
    const exclusions = value("excludedDates");
    try {
      return {
        id: value("id"),
        title: value("title"),
        enrollment,
        days: parseDayPattern(value("days")),
        startMinute: parseTime(value("start")),
        // Midnight may end a same-day interval; it cannot be used as a 24:00 start.
        endMinute: value("end") === "24:00" ? 1440 : parseTime(value("end")),
        startDate: value("startDate"),
        endDate: value("endDate"),
        preferredBuilding: value("preferredBuilding") || undefined,
        excludedDates: exclusions ? exclusions.split("|").map((date) => date.trim()) : undefined,
        term: value("term") || undefined,
        classNumber: value("classNumber") || undefined,
        instructorId: value("instructorId") || undefined,
        courseCode: value("courseCode") || undefined,
        courseTopic: value("courseTopic") || undefined,
        instructorName: value("instructorName") || undefined,
        preferredRoomIds: value("preferredRoomIds") ? value("preferredRoomIds").split("|") : undefined,
        requiredFeatures: value("requiredFeatures") ? value("requiredFeatures").split("|") : undefined,
      };
    } catch (error) {
      throw new Error(`CSV line ${line}: ${error instanceof Error ? error.message : "invalid course data"}`);
    }
  });
  return validateSemesterRequests(requests);
}
