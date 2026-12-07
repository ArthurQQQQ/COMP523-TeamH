import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSheetClient } from "./index";

const sdk = vi.hoisted(() => ({ get: vi.fn(), batchUpdate: vi.fn(), clear: vi.fn(), update: vi.fn() }));
vi.mock("googleapis", () => ({ google: { sheets: () => ({ spreadsheets: {
  get: sdk.get, batchUpdate: sdk.batchUpdate, values: { clear: sdk.clear, update: sdk.update },
} }) } }));
vi.mock("../google-calendar/oauth", () => ({ authorizedClient: () => ({}) }));

const normalTab = { properties: { sheetId: 0, title: "Published Plan", sheetType: "GRID", gridProperties: { rowCount: 1_000, columnCount: 26 } } };
const inputTab = { properties: { sheetId: 1, title: "Plan Input" } };
const eventsTab = { properties: { sheetId: 2, title: "Events" } };
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SHEETS_MODE", "live");
  vi.stubEnv("GOOGLE_SHEET_ID", "fixture-spreadsheet");
  vi.stubEnv("GOOGLE_SHEET_PLAN_TAB", "Published Plan");
  vi.stubEnv("GOOGLE_SHEET_PLAN_INPUT_TAB", "Plan Input");
  vi.stubEnv("GOOGLE_SHEET_TAB", "Events");
  sdk.get.mockResolvedValue({ data: { sheets: [normalTab, inputTab, eventsTab] } });
});
afterEach(() => vi.unstubAllEnvs());

describe("live generated Plan publication", () => {
  it("replaces values in the existing Plan atomically and retains raw text", async () => {
    await getSheetClient()!.writeTable([["Section", "Cap"], ["001", ""], ["=untouched literal", "30"]], "plan");
    expect(sdk.batchUpdate).toHaveBeenCalledExactlyOnceWith({ spreadsheetId: "fixture-spreadsheet", requestBody: { requests: [{ updateCells: {
      range: { sheetId: 0 }, fields: "userEnteredValue", rows: [
        { values: [{ userEnteredValue: { stringValue: "Section" } }, { userEnteredValue: { stringValue: "Cap" } }] },
        { values: [{ userEnteredValue: { stringValue: "001" } }, {}] },
        { values: [{ userEnteredValue: { stringValue: "=untouched literal" } }, { userEnteredValue: { stringValue: "30" } }] },
      ],
    } }] } });
    expect(sdk.clear).not.toHaveBeenCalled();
    expect(sdk.update).not.toHaveBeenCalled();
  });

  it("adds only the extra grid dimensions needed for a large export in the same batch", async () => {
    const rows = Array.from({ length: 1_015 }, (_, index) => index === 0 ? Array(28).fill("Column") : [`Course ${index}`]);
    await getSheetClient()!.writeTable(rows, "plan");
    expect(sdk.batchUpdate).toHaveBeenCalledTimes(1);
    const requests = sdk.batchUpdate.mock.calls[0][0].requestBody.requests;
    expect(requests.slice(0, 2)).toEqual([
      { appendDimension: { sheetId: 0, dimension: "ROWS", length: 15 } },
      { appendDimension: { sheetId: 0, dimension: "COLUMNS", length: 2 } },
    ]);
    expect(requests[2].updateCells.rows).toHaveLength(rows.length);
    expect(requests[2].updateCells.rows.at(-1)).toEqual({ values: [{ userEnteredValue: { stringValue: "Course 1014" } }] });
  });

  it("creates a missing Plan and writes it within one batch", async () => {
    sdk.get.mockResolvedValue({ data: { sheets: [inputTab, eventsTab] } });
    await getSheetClient()!.writeTable([["Section"]], "plan");
    expect(sdk.batchUpdate).toHaveBeenCalledExactlyOnceWith({ spreadsheetId: "fixture-spreadsheet", requestBody: { requests: [
      { addSheet: { properties: { sheetId: 3, title: "Published Plan", gridProperties: { rowCount: 1_000, columnCount: 26 } } } },
      { updateCells: { range: { sheetId: 3 }, fields: "userEnteredValue", rows: [{ values: [{ userEnteredValue: { stringValue: "Section" } }] }] } },
    ] } });
  });

  it("fails without a separate clear or update when Google rejects the batch", async () => {
    sdk.batchUpdate.mockRejectedValue(new Error("Google rejected the write"));
    await expect(getSheetClient()!.writeTable([["Section"]], "plan")).rejects.toThrow("Google rejected the write");
    expect(sdk.clear).not.toHaveBeenCalled();
    expect(sdk.update).not.toHaveBeenCalled();
  });

  it("refuses an output tab with the right name but no normal grid", async () => {
    sdk.get.mockResolvedValue({ data: { sheets: [{ properties: { sheetId: 0, title: "Published Plan", sheetType: "OBJECT" } }] } });
    await expect(getSheetClient()!.writeTable([["Section"]], "plan")).rejects.toThrow("normal spreadsheet grid");
    expect(sdk.batchUpdate).not.toHaveBeenCalled();
  });

  it("keeps the existing Events export path", async () => {
    await getSheetClient()!.writeTable([["Event"]]);
    expect(sdk.batchUpdate).not.toHaveBeenCalled();
    expect(sdk.clear).toHaveBeenCalledExactlyOnceWith({ spreadsheetId: "fixture-spreadsheet", range: "Events" });
    expect(sdk.update).toHaveBeenCalledExactlyOnceWith({
      spreadsheetId: "fixture-spreadsheet", range: "Events!A1", valueInputOption: "RAW", requestBody: { values: [["Event"]] },
    });
  });
});
