import { defineConfig, devices } from "@playwright/test";

// Separate from the mutating booking suite, whose model-off guard stays intact.
if (process.env.RUN_FREE_AGENT_E2E !== "1" || !process.env.COMP523_E2E_BASE_URL) {
  throw new Error("Explicitly opt in to the read-only free-model acceptance and supply its loopback URL.");
}
const target = new URL(process.env.COMP523_E2E_BASE_URL);
if (target.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.username || target.password) {
  throw new Error("Free Agent acceptance only runs against an explicit loopback server.");
}

export default defineConfig({
  testDir: "./e2e",
  testMatch: "free-agent-live.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: { baseURL: target.toString(), trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
