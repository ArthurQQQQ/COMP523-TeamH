import { defineConfig } from "@playwright/test";

if (process.env.RUN_BOOKING_CONCURRENCY !== "1" || !process.env.COMP523_E2E_BASE_URL || !process.env.COMP523_CONCURRENCY_DATABASE_URL) {
  throw new Error("Explicitly opt in with a loopback mock preview and its matching disposable database.");
}
const target = new URL(process.env.COMP523_E2E_BASE_URL);
const database = new URL(process.env.COMP523_CONCURRENCY_DATABASE_URL);
const local = ["127.0.0.1", "localhost", "[::1]"];
if (target.protocol !== "http:" || !local.includes(target.hostname) || target.username || target.password ||
    !["postgres:", "postgresql:"].includes(database.protocol) || !local.includes(database.hostname) ||
    database.port !== "55429" || !database.pathname.endsWith("_demo")) {
  throw new Error("Concurrency acceptance must use an explicitly named local disposable PostgreSQL database and preview.");
}

export default defineConfig({
  testDir: "./e2e", testMatch: "booking-concurrency.spec.ts", workers: 1, retries: 0,
  use: { baseURL: target.toString() }, reporter: "list",
});
