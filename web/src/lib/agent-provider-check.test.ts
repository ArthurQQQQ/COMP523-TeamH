import { describe, expect, it, vi } from "vitest";
import { verifyAgentKeyBudget } from "../../scripts/agent-provider-check.mjs";

describe("real Agent test-key preflight", () => {
  it("does no network access without a key and approved positive budget", async () => {
    const transport = vi.fn();
    await expect(verifyAgentKeyBudget("", 1, transport)).rejects.toThrow(/positive approved/);
    await expect(verifyAgentKeyBudget("fictional-key", NaN, transport)).rejects.toThrow(/positive approved/);
    expect(transport).not.toHaveBeenCalled();
  });
  it("accepts a provider-enforced nonrenewing key limit within the approved remainder", async () => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({ data: { limit: 1, limit_remaining: 0.8, limit_reset: null } }));
    expect(await verifyAgentKeyBudget("fictional-key", 1, transport)).toEqual({ remaining: 0.8 });
    expect(transport.mock.calls[0][0]).toBe("https://openrouter.ai/api/v1/key");
    expect(transport.mock.calls[0][1]).toMatchObject({ redirect: "error" });
  });
  it.each([
    { limit: null, limit_remaining: null },
    { limit: 5, limit_remaining: 5 },
    { limit: 1, limit_remaining: 0 },
    { limit: 1, limit_remaining: 1, limit_reset: "daily" },
  ])("refuses unlimited, exhausted, renewing or over-budget keys %#", async (data) => {
    await expect(verifyAgentKeyBudget("fictional-key", 1, async () => Response.json({ data }))).rejects.toThrow(/dedicated, non-renewing/);
  });
  it("does not echo upstream secrets on HTTP and network failures", async () => {
    await expect(verifyAgentKeyBudget("fictional-key", 1, async () => Response.json({ error: "fictional-key" }, { status: 401 }))).rejects.toThrow("OpenRouter key check failed (HTTP 401)");
    await expect(verifyAgentKeyBudget("fictional-key", 1, async () => { throw new Error("fictional-key"); })).rejects.toThrow("OpenRouter key limits could not be checked");
  });
});
