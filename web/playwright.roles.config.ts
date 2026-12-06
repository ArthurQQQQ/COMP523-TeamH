import { defineConfig, devices } from "@playwright/test";

if (process.env.COMP523_E2E_ROLE_ACCOUNTS !== "1" || !process.env.COMP523_E2E_BASE_URL) {
  throw new Error("Opt in to fictional role-account acceptance and supply its explicit loopback demo URL.");
}
const target = new URL(process.env.COMP523_E2E_BASE_URL);
if (target.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.username || target.password) {
  throw new Error("Role acceptance only runs against an explicit loopback demo server.");
}
export default defineConfig({
  testDir: "./e2e", testMatch: ["role-accounts.spec.ts", "role-mobile.spec.ts", "student-booking-request.spec.ts"], fullyParallel: false, workers: 1, retries: 0,
  globalSetup: "./e2e/global-setup.ts", reporter: "list",
  use: { baseURL: target.toString(), trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    ...(process.env.COMP523_E2E_WEBKIT === "true" ? [{ name: "webkit", use: { ...devices["Desktop Safari"] } }] : []),
  ],
});
