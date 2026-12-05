/** Public import metadata only. Raw table rows and credentials never enter Agent evidence. */
export interface DepartmentTableProvenance {
  kind: "department_table";
  filename: string;
  digest: string;
  sourceRowNumbers: number[];
  importedAt: string;
}

/** Read the bounded department CSV envelope without trusting arbitrary stored JSON. */
export function departmentTableProvenance(value: unknown): DepartmentTableProvenance | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.kind !== "department_table" || typeof record.filename !== "string" ||
      !/^.{1,251}\.csv$/iu.test(record.filename) || /[\\/\u0000-\u001f\u007f]/u.test(record.filename) ||
      typeof record.digest !== "string" || !/^[a-f0-9]{64}$/u.test(record.digest) ||
      typeof record.importedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/u.test(record.importedAt) || !Number.isFinite(Date.parse(record.importedAt)) ||
      !Array.isArray(record.sourceRowNumbers) || !record.sourceRowNumbers.length || record.sourceRowNumbers.length > 50_000 ||
      !record.sourceRowNumbers.every((row) => Number.isSafeInteger(row) && row >= 2 && row <= 50_001)) return null;
  return {
    kind: "department_table", filename: record.filename, digest: record.digest,
    sourceRowNumbers: [...new Set(record.sourceRowNumbers)].sort((a, b) => a - b), importedAt: record.importedAt,
  };
}

/** Keep existing source codes visible while giving the table snapshot an honest label. */
export function storedSourceLabel(source: string): string {
  return source === "DEPARTMENT_TABLE" ? "Department table snapshot" : source;
}
