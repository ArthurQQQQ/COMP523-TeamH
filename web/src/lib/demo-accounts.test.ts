import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const d = vi.hoisted(() => ({ cookie: vi.fn(), profile: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: d.cookie }) }));
vi.mock("@/lib/prisma", () => ({ prisma: { instructorProfile: { upsert: d.profile } } }));
import { createDemoToken, demoAccountsEnabled, demoSessionRequestAllowed, prepareDemoAccount, readDemoAccess, verifyDemoToken, DEMO_FACULTY_ID } from "./demo-accounts";

beforeEach(() => {
  vi.clearAllMocks();
  for (const [key, value] of Object.entries({ NODE_ENV: "test", COMP523_DEMO_ACCOUNTS: "true", COMP523_DEMO_SERVER: "true", DATABASE_URL: "postgresql://fixture@127.0.0.1:55429/comp523_roles_test_demo", GOOGLE_CALENDAR_MODE: "mock", TWENTYFIVE_LIVE_MODE: "mock", SHEETS_MODE: "off", GOOGLE_CALENDAR_WRITE: "false", AUTH_SECRET: "fictional-test-only-signing-material-123456789" })) vi.stubEnv(key, value);
});
afterEach(() => vi.unstubAllEnvs());

describe("explicit fictional demo identities", () => {
  it("uses signed independent identities with fixed server roles", () => {
    const faculty = createDemoToken("faculty", 1_000_000);
    const admin = createDemoToken("admin", 1_000_000);
    expect(faculty).not.toBe(admin);
    expect(verifyDemoToken(faculty, 1_001_000)).toMatchObject({ email: "faculty@localhost.invalid", role: "FACULTY", instructorId: DEMO_FACULTY_ID });
    expect(verifyDemoToken(admin, 1_001_000)).toMatchObject({ email: "demo@localhost.invalid", role: "ADMIN", instructorId: null });
  });
  it("rejects tampering, expiry, malformed tokens and arbitrary identities", () => {
    const token = createDemoToken("faculty", 1_000_000);
    const [payload, signature] = token.split(".");
    const promoted = Buffer.from(JSON.stringify({ account: "admin", exp: 15_400_000 })).toString("base64url");
    expect(verifyDemoToken(`${promoted}.${signature}`, 1_001_000)).toBeNull();
    expect(verifyDemoToken(token, 20_000_000)).toBeNull();
    for (const value of ["", `${payload}.invalid`, "x.y.z", "a".repeat(5000)]) expect(verifyDemoToken(value, 1_001_000)).toBeNull();
    expect(() => createDemoToken("forged-role" as "faculty")).toThrow();
  });
  it.each([
    ["NODE_ENV", "production"], ["COMP523_DEMO_ACCOUNTS", "false"], ["COMP523_DEMO_SERVER", "false"],
    ["DATABASE_URL", "postgresql://fixture@remote.example/real_demo"], ["DATABASE_URL", "postgresql://fixture@localhost/department"],
    ["GOOGLE_CALENDAR_MODE", "live"], ["TWENTYFIVE_LIVE_MODE", "file"], ["GOOGLE_CALENDAR_WRITE", "true"], ["SHEETS_MODE", "live"], ["AUTH_SECRET", "short"],
  ])("fails closed when %s violates the isolated demo guard", (key, value) => {
    const token = createDemoToken("admin"); vi.stubEnv(key, value);
    expect(demoAccountsEnabled()).toBe(false); expect(verifyDemoToken(token)).toBeNull();
    expect(() => createDemoToken("admin")).toThrow();
  });
  it("only prepares the fixed fictional faculty profile during explicit demo sign-in", async () => {
    await prepareDemoAccount("faculty");
    expect(d.profile).toHaveBeenCalledWith(expect.objectContaining({ where: { id: DEMO_FACULTY_ID }, update: {} }));
    d.profile.mockClear(); await prepareDemoAccount("admin"); expect(d.profile).not.toHaveBeenCalled();
  });
  it("allows the opted-in Plan-only mock while refusing an unscoped Sheet mode", () => {
    vi.stubEnv("SHEETS_MODE", "mock");
    expect(demoAccountsEnabled()).toBe(false);
    vi.stubEnv("COMP523_DEMO_SHEETS", "true");
    vi.stubEnv("GOOGLE_SHEET_PLAN_ONLY", "true");
    vi.stubEnv("GOOGLE_SHEET_PLAN_INPUT_TAB", "Plan Input");
    vi.stubEnv("GOOGLE_SHEET_PLAN_TAB", "Plan");
    expect(demoAccountsEnabled()).toBe(true);
    vi.stubEnv("SHEETS_MODE", "live");
    expect(demoAccountsEnabled()).toBe(false);
  });
  it("reads only the signed HTTP-only session and never creates records during reads", async () => {
    d.cookie.mockReturnValue({ value: createDemoToken("faculty") });
    expect(await readDemoAccess()).toMatchObject({ role: "FACULTY", source: "development" });
    expect(d.profile).not.toHaveBeenCalled();
    d.cookie.mockReturnValue(undefined); expect(await readDemoAccess()).toBeNull();
  });
  it("requires same-origin loopback requests for any demo session change", () => {
    const url = "http://127.0.0.1:3024/api/demo/session";
    expect(demoSessionRequestAllowed(new Request(url, { headers: { Origin: "http://127.0.0.1:3024" } }))).toBe(true);
    for (const headers of [{}, { Origin: "https://attacker.invalid" }, { Origin: "http://127.0.0.1:3024", "sec-fetch-site": "cross-site" }] as Record<string, string>[]) expect(demoSessionRequestAllowed(new Request(url, { headers }))).toBe(false);
    expect(demoSessionRequestAllowed(new Request("http://external.invalid/api/demo/session", { headers: { Origin: "http://external.invalid" } }))).toBe(false);
  });
  it("uses a validated loopback Host when Next normalizes its internal URL to localhost", () => {
    expect(demoSessionRequestAllowed(new Request("http://localhost:3024/api/demo/session", { headers: { Host: "127.0.0.1:3024", Origin: "http://127.0.0.1:3024" } }))).toBe(true);
    for (const headers of [
      { Host: "external.invalid", Origin: "http://external.invalid" },
      { Host: "127.0.0.1:3024", Origin: "http://127.0.0.1:8080" },
      { Host: "127.0.0.1:3024", Origin: "http://external.invalid" },
      { Host: "user@127.0.0.1:3024", Origin: "http://127.0.0.1:3024" },
    ]) expect(demoSessionRequestAllowed(new Request("http://localhost:3024/api/demo/session", { headers }))).toBe(false);
  });
});
