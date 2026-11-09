import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const target = process.env.COMP523_DEMO_DATABASE_URL;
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
const args = process.argv.slice(2);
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
const child = spawn(process.execPath, [fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url)), "dev", "--hostname", "127.0.0.1", ...args], {
  stdio: "inherit",
  env: {
    ...process.env,
    DATABASE_URL: target,
    COMP523_DEMO_SERVER: "true",
    AUTH_SECRET: randomBytes(32).toString("hex"),
    AUTH_DEV_ADMIN: "demo@localhost.invalid",
    GOOGLE_CALENDAR_MODE: "mock",
    TWENTYFIVE_LIVE_MODE: "mock",
    TWENTYFIVE_LIVE_FIXTURE: "demo",
    GOOGLE_CALENDAR_WRITE: "false",
    SHEETS_MODE: "off",
    OPENROUTER_ENABLED: "false",
  },
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("error", () => { console.error("The demo server could not start."); process.exitCode = 1; });
child.on("exit", (code) => { process.exitCode = code ?? 0; });
