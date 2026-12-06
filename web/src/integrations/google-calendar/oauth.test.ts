import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authorizedClient } from "./oauth";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("managed Google Calendar credentials", () => {
  it("loads a supplied refresh token without reading or updating the filesystem", () => {
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_ID", "fixture-oauth-client");
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "fixture-oauth-secret");
    vi.stubEnv("GOOGLE_OAUTH_REFRESH_TOKEN", "fixture-refresh-token");
    const read = vi.spyOn(fs, "readFileSync");
    const write = vi.spyOn(fs, "writeFileSync");

    const client = authorizedClient();
    expect(client.credentials.refresh_token).toBe("fixture-refresh-token");
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
});
