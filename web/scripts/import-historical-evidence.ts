import { readFile } from "node:fs/promises";
import { prisma } from "../src/lib/prisma";
import { parseHistoricalEvidenceBundle } from "../src/lib/historical-evidence";
import { importHistoricalEvidence } from "../src/services/historical-evidence-import";

// Operator entry point; the bundle is server-only and never changes current courses or occupancy.
async function main() {
  const args = process.argv.slice(2);
  const option = (name: string) => { const index = args.indexOf(name); return index < 0 ? null : args[index + 1] ?? null; };
  const path = option("--file") ?? new URL("../fixtures/history/unc-cs-2026-11-26.json", import.meta.url);
  const bundle: unknown = JSON.parse(await readFile(path, "utf8"));
  const rows = parseHistoricalEvidenceBundle(bundle);
  const description = { records: rows.length, pending: rows.length, planningDrafts: rows.filter((row) => row.evidenceKind === "historical_planning_draft").length, bySource: Object.fromEntries([...new Set(rows.map((row) => row.sourceName))].map((name) => [name, rows.filter((row) => row.sourceName === name).length])) };
  if (!args.includes("--apply")) { console.log(JSON.stringify({ ...description, operation: "review only; no database changes" }, null, 2)); return; }
  const actor = option("--actor");
  if (!actor) throw new Error("Supply the authorized scheduler email with --actor for an applied import.");
  console.log(JSON.stringify({ ...description, result: await importHistoricalEvidence(bundle, actor) }, null, 2));
}
main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Historical evidence import failed."); process.exitCode = 1; }).finally(() => prisma.$disconnect());
