import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../", import.meta.url));
const dockerDemoUrl = "postgresql://comp523:comp523@127.0.0.1:5432/scheduling_demo?schema=public";

export function clientDemoEnvironment() {
  const target = process.env.COMP523_DEMO_DATABASE_URL || dockerDemoUrl;
  let database;
  try { database = new URL(target); } catch { throw new Error("The demo database URL is invalid."); }
  const options = [...database.searchParams];
  if (!["postgres:", "postgresql:"].includes(database.protocol) ||
      !["127.0.0.1", "localhost", "[::1]"].includes(database.hostname) ||
      !/^\/[a-z0-9_]+_demo$/u.test(database.pathname) || database.hash ||
      (options.length > 0 && (options.length !== 1 || database.searchParams.get("schema") !== "public"))) {
    throw new Error("Use a loopback PostgreSQL database whose name ends in _demo, with the public schema.");
  }

  const databaseKey = createHash("sha256").update(`${database.host}${database.pathname}`).digest("hex").slice(0, 16);
  return {
    DATABASE_URL: target,
    COMP523_DEMO_DATABASE_URL: target,
    MOCK_DATA_DIR: join(web, ".mock-data", `client-demo-${databaseKey}`),
    GOOGLE_CALENDAR_MODE: "mock",
    GOOGLE_CALENDAR_WRITE: "false",
    TWENTYFIVE_LIVE_MODE: "mock",
    TWENTYFIVE_LIVE_FIXTURE: "demo",
    TWENTYFIVE_LIVE_AVAILABILITY_FILE: "",
    TWENTYFIVE_LIVE_ICAL_SNAPSHOT_FILE: "",
    SHEETS_MODE: "off",
    OPENROUTER_ENABLED: "false",
  };
}

export function writeAssistantDemoSnapshot(directory, now = new Date()) {
  const timezone = "America/New_York";
  const dateParts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const datePart = (type) => dateParts.find((part) => part.type === type).value;
  const today = `${datePart("year")}-${datePart("month")}-${datePart("day")}`;
  const tomorrow = new Date(Date.parse(today + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
  const year = Math.max(2027, Number(tomorrow.slice(0, 4)) + Number(tomorrow.slice(5) > "11-30"));
  const novemberStart = `${year}-11-01`;
  const rooms = JSON.parse(readFileSync(new URL("../config/rooms.json", import.meta.url), "utf8")).rooms
    .filter(({ name }) => ["FB007", "FB008", "SN011", "SN284"].includes(name))
    .map(({ name, capacity }) => ({ name, capacity, sourceName: name, sourceSpaceId: null }));
  const holds = [
    ["SN011", tomorrow, 540, 600],
    ["FB007", novemberStart, 540, 600],
    ["SN011", novemberStart, 540, 660],
  ];
  const occurrences = holds.filter(([, date]) => date >= tomorrow)
    .map(([room, date, startMinute, endMinute], index) => ({
      id: `training-hold-${index + 1}`, room, date, startMinute, endMinute,
      eventStartMinute: startMinute, eventEndMinute: endMinute,
      label: "Training hold", visibility: "private", status: null, reference: null,
    }));
  const snapshot = {
    version: 1, name: "ScheduleSync training snapshot", method: "browser_observation",
    sourceUrl: null, capturedAt: now.toISOString(), timezone,
    scope: { from: tomorrow, to: `${year}-11-30`, startMinute: 540, endMinute: 1020, includesRequested: true, complete: false },
    rooms, occurrences,
  };
  mkdirSync(directory, { recursive: true });
  const snapshotPath = join(directory, "assistant-demo-availability.json");
  writeFileSync(snapshotPath, JSON.stringify(snapshot));
  return snapshotPath;
}

function run(program, args, env) {
  const result = spawnSync("npm", ["exec", "--no", "--", program, ...args], { cwd: web, stdio: "inherit", env });
  if (result.status !== 0) throw new Error(`${program} could not finish preparing the local demo.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const action = process.argv[2];
    const env = { ...process.env, ...clientDemoEnvironment() };
    if (action === "reset") {
      if (!existsSync(join(env.MOCK_DATA_DIR, "seeded-by-setup"))) {
        throw new Error("This checkout has no setup receipt for that demo database. Use a new disposable database with npm run setup.");
      }
      run("prisma", ["migrate", "reset", "--force", "--skip-seed", "--skip-generate"], env);
      rmSync(join(env.MOCK_DATA_DIR, "google-calendar.json"), { force: true });
      rmSync(join(env.MOCK_DATA_DIR, "plan-sheet.csv"), { force: true });
      run("tsx", ["scripts/seed-client-demo.ts"], env);
    } else if (action === "setup") {
      run("prisma", ["migrate", "deploy"], env);
      run("tsx", ["scripts/seed-client-demo.ts"], env);
    } else if (action !== "validate") {
      throw new Error("Choose setup or reset.");
    }
  } catch (error) {
    console.error(`Local demo: ${error.message}`);
    process.exitCode = 1;
  }
}
