import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../scripts/dev-demo.mjs", import.meta.url));
describe("isolated demo startup", () => {
  it.each([["--hostname", "0.0.0.0"], ["--hostname=0.0.0.0"], ["-H", "192.0.2.1"], ["-H0.0.0.0"]])("refuses a public bind override %j", (...args) => {
    const result = spawnSync(process.execPath, [script, ...args, "--help"], { encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH, COMP523_DEMO_DATABASE_URL: "postgresql://localhost/comp523_agent_demo" }, timeout: 3000 });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("loopback");
  });
  it("refuses to start without an explicit demo database instead of inheriting DATABASE_URL", () => {
    const result = spawnSync(process.execPath, [script], { encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH, DATABASE_URL: "postgresql://example.invalid/production" }, timeout: 3000 });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("COMP523_DEMO_DATABASE_URL");
  });
  it("refuses a non-demo database name before starting a server", () => {
    const result = spawnSync(process.execPath, [script], { encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH, COMP523_DEMO_DATABASE_URL: "postgresql://localhost/production" }, timeout: 3000 });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("must end in _demo");
  });
  it("requires model credentials and an approved budget for the separate real-Agent launcher", () => {
    const result = spawnSync(process.execPath, [script], { encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH, COMP523_DEMO_DATABASE_URL: "postgresql://localhost/comp523_agent_demo", COMP523_DEMO_MODEL: "true" }, timeout: 3000 });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("approved test budget");
  });
  it.each([
    { COMP523_AGENT_BUDGET_USD: "0", OPENROUTER_MODEL: "openai/gpt-4.1-mini" },
    { COMP523_AGENT_BUDGET_USD: "1", OPENROUTER_MODEL: "openrouter/free" },
    { COMP523_AGENT_BUDGET_USD: "", OPENROUTER_MODEL: "openrouter/free" },
  ])("free-only startup rejects paid models, positive or missing allowances before networking %#", (extra) => {
    const result = spawnSync(process.execPath, [script], { encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH, COMP523_DEMO_DATABASE_URL: "postgresql://localhost/comp523_agent_demo", COMP523_DEMO_MODEL: "true", COMP523_AGENT_FREE_ONLY: "true", OPENROUTER_API_KEY: "fictional-key", ...extra }, timeout: 3000 });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("approved test budget");
  });
});
