import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { constants, copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyAgentKeyBudget, verifyFreeAgentKey, isFreeAgentModel } from "./agent-provider-check.mjs";
import { clientDemoEnvironment, writeAssistantDemoSnapshot } from "./demo-db.mjs";

const clientDemo = process.argv.includes("--client-demo");
let clientEnvironment = {};
if (clientDemo) {
  try { clientEnvironment = clientDemoEnvironment(); }
  catch (error) { console.error(error.message); process.exit(1); }
}
const target = clientEnvironment.COMP523_DEMO_DATABASE_URL || process.env.COMP523_DEMO_DATABASE_URL;
if (!target) {
  console.error("Set COMP523_DEMO_DATABASE_URL to an isolated disposable database before starting the demo.");
  process.exit(1);
}
let database;
try { database = new URL(target); } catch {
  console.error("COMP523_DEMO_DATABASE_URL must be a valid PostgreSQL URL.");
  process.exit(1);
}
if (!["postgres:", "postgresql:"].includes(database.protocol) || !database.pathname.endsWith("_demo")) {
  console.error("The isolated demo database name must end in _demo.");
  process.exit(1);
}
const args = process.argv.slice(2).filter(arg => arg !== "--client-demo");
const enableModel = !clientDemo && process.env.COMP523_DEMO_MODEL === "true";
const mockSheets = process.env.COMP523_DEMO_SHEETS === "true";
const sheetEnvironment = mockSheets ? {
  COMP523_DEMO_SHEETS: "true",
  GOOGLE_SHEET_PLAN_INPUT_TAB: "Plan Input",
  GOOGLE_SHEET_PLAN_TAB: "Plan",
  GOOGLE_SHEET_TAB: "Events",
  GOOGLE_SHEET_PLAN_ONLY: "true",
} : {};
const approvedBudget = Number(process.env.COMP523_AGENT_BUDGET_USD);
const freeOnly = process.env.COMP523_AGENT_FREE_ONLY === "true";
const budgetApproved = process.env.COMP523_AGENT_BUDGET_USD?.trim() !== "" && process.env.COMP523_AGENT_BUDGET_USD !== undefined
  && Number.isFinite(approvedBudget) && (freeOnly ? approvedBudget === 0 && isFreeAgentModel(process.env.OPENROUTER_MODEL?.trim()) : approvedBudget > 0);
if (enableModel && (!process.env.OPENROUTER_API_KEY?.trim() || !process.env.OPENROUTER_MODEL?.trim() || !budgetApproved)) {
  console.error("Use npm run dev:agent with a configured OpenRouter key, model and approved test budget.");
  process.exit(1);
}
for (let index = 0; index < args.length; index++) {
  const arg = args[index];
  const host = arg === "--hostname" || arg === "-H" ? args[++index]
    : arg.startsWith("--hostname=") ? arg.slice(11)
      : arg.startsWith("-H") ? arg.slice(2).replace(/^=/, "") : null;
  if (host !== null && !["127.0.0.1", "localhost", "::1"].includes(host)) {
    console.error("The automatic demo administrator is restricted to loopback hostnames.");
    process.exit(1);
  }
}
if (enableModel) {
  try {
    if (freeOnly) await verifyFreeAgentKey(process.env.OPENROUTER_API_KEY, process.env.OPENROUTER_MODEL);
    else await verifyAgentKeyBudget(process.env.OPENROUTER_API_KEY, approvedBudget);
  }
  catch (error) {
    console.error(error instanceof Error ? error.message : "The approved model budget could not be checked.");
    process.exit(1);
  }
}
if (mockSheets) {
  try {
    const { MOCK_DATA_DIR } = clientDemoEnvironment();
    // The packaged demo has a fictional input ready. Existing input is kept. The low-level
    // test launcher uses the fixture directory supplied by its caller.
    if (clientDemo) {
      mkdirSync(MOCK_DATA_DIR, { recursive: true });
      try { copyFileSync(new URL("../../docs/handoff/sample-plan-rows.tsv", import.meta.url), join(MOCK_DATA_DIR, "plan-input.tsv"), constants.COPYFILE_EXCL); }
      catch (error) { if (error.code !== "EEXIST") throw error; }
    }
  } catch (error) { console.error(error.message); process.exit(1); }
}
if (clientDemo && process.env.COMP523_DEMO_ASSISTANT === "true") {
  try {
    clientEnvironment.TWENTYFIVE_LIVE_AVAILABILITY_FILE = writeAssistantDemoSnapshot(clientEnvironment.MOCK_DATA_DIR);
  } catch (error) {
    console.error(`Could not prepare Assistant training data: ${error.message}`);
    process.exit(1);
  }
}

const child = spawn(process.execPath, [fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url)), "dev", "--hostname", "127.0.0.1", ...args], {
  stdio: "inherit",
  env: {
    ...process.env,
    ...clientEnvironment,
    ...sheetEnvironment,
    DATABASE_URL: target,
    COMP523_DEMO_SERVER: "true",
    AUTH_SECRET: randomBytes(32).toString("hex"),
    AUTH_DEV_ADMIN: "demo@localhost.invalid",
    COMP523_DEMO_ACCOUNTS: clientDemo || process.env.COMP523_DEMO_ACCOUNTS === "true" ? "true" : "false",
    GOOGLE_CALENDAR_MODE: "mock",
    TWENTYFIVE_LIVE_MODE: "mock",
    TWENTYFIVE_LIVE_FIXTURE: "demo",
    GOOGLE_CALENDAR_WRITE: "false",
    SHEETS_MODE: mockSheets ? "mock" : "off",
    OPENROUTER_ENABLED: enableModel ? "true" : "false",
  },
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("error", () => { console.error("The demo server could not start."); process.exitCode = 1; });
child.on("exit", (code) => { process.exitCode = code ?? 0; });
