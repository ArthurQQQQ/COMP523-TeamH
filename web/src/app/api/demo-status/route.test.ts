import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => vi.unstubAllEnvs());
function demo() {
  for (const [key, value] of Object.entries({ NODE_ENV: "development", COMP523_DEMO_SERVER: "true", DATABASE_URL: "postgresql://localhost/comp523_agent_demo", AUTH_DEV_ADMIN: "demo@localhost.invalid", GOOGLE_CALENDAR_MODE: "mock", TWENTYFIVE_LIVE_MODE: "mock", SHEETS_MODE: "off", GOOGLE_CALENDAR_WRITE: "false", OPENROUTER_ENABLED: "false" })) vi.stubEnv(key, value);
}
describe("demo-only verification endpoint", () => {
  it("positively identifies the isolated mock launcher without disclosing its database URL", async () => {
    demo();
    const response = GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ demo: true });
  });
  it.each(["NODE_ENV", "COMP523_DEMO_SERVER", "DATABASE_URL", "AUTH_DEV_ADMIN", "GOOGLE_CALENDAR_MODE", "TWENTYFIVE_LIVE_MODE", "SHEETS_MODE", "GOOGLE_CALENDAR_WRITE", "OPENROUTER_ENABLED"])("rejects a non-demo %s configuration", (key) => {
    demo();
    vi.stubEnv(key, key === "NODE_ENV" ? "production" : "not-demo");
    expect(GET().status).toBe(404);
  });
});
