// Where the events spreadsheet lives. SHEETS_MODE=mock (default) writes a CSV file under .mock-data/,
// live writes the Google Sheet in GOOGLE_SHEET_ID, off turns it off.
import fs from "node:fs";
import path from "node:path";
import { google, type sheets_v4 } from "googleapis";
import { toCsv } from "@/lib/sheet-rows";
import { ServiceError } from "@/services/errors";
import { authorizedClient } from "../google-calendar/oauth";
import { integrationMode } from "../types";

export interface SheetClient {
  mode: "mock" | "live";
  /** Where the rows go, for messages ("Events tab of …", a file path). */
  target: string;
  /** Replaces the whole table, header row first. `kind` picks the tab: the events list or the term plan. */
  writeTable(rows: string[][], kind?: SheetKind): Promise<void>;
}

export type SheetKind = "events" | "plan";

export function sheetsEnabled(): boolean {
  return integrationMode("SHEETS_MODE") !== "off";
}

export function getSheetClient(): SheetClient | null {
  const mode = integrationMode("SHEETS_MODE");
  if (mode === "off") return null;
  return mode === "live" ? liveSheetClient() : mockSheetClient();
}

export function mockSheetPath(kind: SheetKind = "events"): string {
  return path.resolve(process.cwd(), process.env.MOCK_DATA_DIR || ".mock-data", `${kind}-sheet.csv`);
}

/** The department can designate an editable intake tab beside the published Plan. */
function inputTab(): string | undefined {
  const input = process.env.GOOGLE_SHEET_PLAN_INPUT_TAB?.trim();
  return input || undefined;
}

function outputTabs(): Record<SheetKind, string> {
  const tabs = { events: process.env.GOOGLE_SHEET_TAB || "Events", plan: process.env.GOOGLE_SHEET_PLAN_TAB || "Plan" };
  const input = inputTab()?.toLowerCase();
  if (input && Object.values(tabs).some(tab => tab.trim().toLowerCase() === input)) {
    throw new ServiceError("The editable input tab needs a different name from the generated Plan and Events tabs.");
  }
  return tabs;
}

export function connectedPlanInputEnabled() {
  return sheetsEnabled() && Boolean(inputTab());
}

const PLAN_INPUT_LIMIT = 500_000;
export async function readConnectedPlanInput(): Promise<string> {
  const tab = inputTab();
  if (!tab || !sheetsEnabled()) throw new ServiceError("A connected planning input tab is not configured.", 409);
  outputTabs();

  let text: string;
  try {
    if (integrationMode("SHEETS_MODE") === "mock") {
      const file = path.resolve(process.cwd(), process.env.MOCK_DATA_DIR || ".mock-data", "plan-input.tsv");
      if ((await fs.promises.stat(file)).size > PLAN_INPUT_LIMIT) throw new ServiceError("The planning input exceeds 500 KB.", 413);
      text = await fs.promises.readFile(file, "utf8");
    } else {
      const spreadsheetId = process.env.GOOGLE_SHEET_ID;
      if (!spreadsheetId) throw new ServiceError("The department spreadsheet is not configured.", 409);
      const sheets = google.sheets({ version: "v4", auth: authorizedClient() });
      const result = await sheets.spreadsheets.values.get({ spreadsheetId, range: `'${tab.replace(/'/g, "''")}'`, valueRenderOption: "FORMATTED_VALUE" });
      text = (result.data.values ?? []).map(row => row.map(cell => String(cell ?? "").replace(/[\r\n\t]+/g, " ")).join("\t")).join("\n");
    }
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError("The planning input could not be read. Check the configured source and access.", 502);
  }
  if (Buffer.byteLength(text, "utf8") > PLAN_INPUT_LIMIT) throw new ServiceError("The planning input exceeds 500 KB.", 413);
  if (!text.trim()) throw new ServiceError("The planning input tab is empty.", 409);
  return text;
}

function mockSheetClient(): SheetClient {
  const file = mockSheetPath();
  return {
    mode: "mock",
    target: file,
    async writeTable(rows, kind = "events") {
      const target = mockSheetPath(kind);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, toCsv(rows));
    },
  };
}

async function replacePlanTab(sheets: sheets_v4.Sheets, spreadsheetId: string, tab: string, rows: string[][]) {
  const { data } = await sheets.spreadsheets.get({
    spreadsheetId, fields: "sheets.properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount))",
  });
  const columns = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const existing = data.sheets?.find(sheet => sheet.properties?.title === tab)?.properties;
  const requests: sheets_v4.Schema$Request[] = [];
  let sheetId: number;
  if (existing) {
    const { gridProperties, sheetType } = existing;
    if (existing.sheetId == null || (sheetType && sheetType !== "GRID") || !gridProperties?.rowCount || !gridProperties.columnCount) {
      throw new ServiceError("The generated Plan tab needs to be a normal spreadsheet grid.");
    }
    sheetId = existing.sheetId;
    if (rows.length > gridProperties.rowCount) requests.push({ appendDimension: {
      sheetId, dimension: "ROWS", length: rows.length - gridProperties.rowCount,
    } });
    if (columns > gridProperties.columnCount) requests.push({ appendDimension: {
      sheetId, dimension: "COLUMNS", length: columns - gridProperties.columnCount,
    } });
  } else {
    const ids = new Set(data.sheets?.map(sheet => sheet.properties?.sheetId));
    sheetId = 1;
    while (ids.has(sheetId)) sheetId++;
    requests.push({ addSheet: { properties: {
      sheetId, title: tab, gridProperties: { rowCount: Math.max(1_000, rows.length), columnCount: Math.max(26, columns) },
    } } });
  }

  // A whole-tab range clears leftover values within the same request. Only cell values change.
  requests.push({ updateCells: {
    range: { sheetId },
    rows: rows.map(row => ({ values: row.map(value => value === "" ? {} : { userEnteredValue: { stringValue: value } }) })),
    fields: "userEnteredValue",
  } });
  await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
}

function liveSheetClient(): SheetClient {
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) throw new ServiceError("SHEETS_MODE=live needs GOOGLE_SHEET_ID in .env (the long ID in the sheet's URL).");
  const tabs = outputTabs();
  const sheets = google.sheets({ version: "v4", auth: authorizedClient() });

  return {
    mode: "live",
    target: `"${tabs.events}" and "${tabs.plan}" tabs of spreadsheet ${spreadsheetId}`,
    async writeTable(rows, kind = "events") {
      const tab = tabs[kind];
      if (kind === "plan") return replacePlanTab(sheets, spreadsheetId, tab, rows);
      // Write to our own tab, so nothing else in the client's spreadsheet is touched.
      const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: "sheets.properties.title" });
      if (!meta.data.sheets?.some((s) => s.properties?.title === tab)) {
        await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests: [{ addSheet: { properties: { title: tab } } }] } });
      }
      await sheets.spreadsheets.values.clear({ spreadsheetId, range: tab });
      await sheets.spreadsheets.values.update({ spreadsheetId, range: `${tab}!A1`, valueInputOption: "RAW", requestBody: { values: rows } });
    },
  };
}
