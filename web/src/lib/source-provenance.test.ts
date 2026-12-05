import { describe, expect, it } from "vitest";
import { departmentTableProvenance, storedSourceLabel } from "./source-provenance";

const source = { kind: "department_table", filename: "fictional-department.csv", digest: "a".repeat(64), sourceRowNumbers: [4, 2, 4], importedAt: "2026-12-02T18:00:00.000Z" };

describe("department table source evidence", () => {
  it("projects public metadata and discards raw rows and unrelated stored fields", () => {
    expect(departmentTableProvenance({ ...source, rawRows: ["private source content"], token: "not public" })).toEqual({ ...source, sourceRowNumbers: [2, 4] });
    expect(storedSourceLabel("DEPARTMENT_TABLE")).toBe("Department table snapshot");
    expect(storedSourceLabel("TWENTYFIVE_LIVE")).toBe("TWENTYFIVE_LIVE");
  });

  it.each([
    { filename: "../table.csv" }, { digest: "not-a-digest" }, { importedAt: "not-a-date" },
    { sourceRowNumbers: [0] }, { sourceRowNumbers: ["2"] }, { sourceRowNumbers: [] }, { kind: "live25live" },
  ])("rejects malformed provenance %j", (change) => {
    expect(departmentTableProvenance({ ...source, ...change })).toBeNull();
  });
});
