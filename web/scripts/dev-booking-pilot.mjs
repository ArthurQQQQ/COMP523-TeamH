import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

function launch() {
  const env = process.env;
  const database = URL.canParse(env.COMP523_DEMO_DATABASE_URL ?? "") ? new URL(env.COMP523_DEMO_DATABASE_URL) : null;
  const loopback = ["localhost", "127.0.0.1", "[::1]"];
  const hostOverride = database?.searchParams.get("host");
  const port = Number(env.BOOKING_REQUEST_PILOT_PORT ?? 3196);
  if (process.argv.length !== 2 || env.NODE_ENV === "production" || !database ||
    !["postgres:", "postgresql:"].includes(database.protocol) || !loopback.includes(database.hostname) ||
    (hostOverride && !hostOverride.startsWith("/") && !loopback.includes(hostOverride)) ||
    !database.pathname.endsWith("_demo") || !Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("The booking pilot requires a disposable local PostgreSQL database and a loopback port.");
  }
  const account = env.BOOKING_REQUEST_PILOT_SERVICE_EMAIL ?? "";
  if (!env.BOOKING_REQUEST_PILOT_REQUEST_ID?.trim() || !/^[a-z0-9_+-]+@group\.calendar\.google\.com$/u.test(env.BOOKING_REQUEST_PILOT_CALENDAR_ID ?? "") ||
    !/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/u.test(account)) {
    throw new Error("Set the selected pending request ID, sandbox calendar ID and dedicated service account email.");
  }
  let credential = env.BOOKING_REQUEST_PILOT_SERVICE_ACCOUNT_JSON;
  if (!credential && process.platform === "darwin") {
    try {
      credential = execFileSync("/usr/bin/security", ["find-generic-password", "-s", "ScheduleSync Google Calendar Pilot", "-a", account, "-w"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim();
    } catch { /* An absent or locked credential disables the pilot. */ }
  }
  if (!credential) throw new Error("The dedicated calendar pilot credential is unavailable.");
  const child = spawn(process.execPath, [fileURLToPath(new URL("./dev-demo.mjs", import.meta.url)), "--port", String(port)], {
    stdio: "inherit",
    env: { ...env, COMP523_DEMO_ACCOUNTS: "true", COMP523_DEMO_MODEL: "false", BOOKING_REQUEST_ROOM_NAMES: "FB007",
      BOOKING_REQUEST_PILOT_ENABLED: "true", BOOKING_REQUEST_PILOT_SERVICE_ACCOUNT_JSON: credential },
  });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
  child.on("error", () => { console.error("The local booking pilot could not start."); process.exitCode = 1; });
  child.on("exit", code => { process.exitCode = code ?? 0; });
}
try { launch(); } catch (error) { console.error(error.message); process.exitCode = 1; }
