import { describe, expect, it, vi } from "vitest";
import { verifyAgentKeyBudget, verifyFreeAgentKey } from "../../scripts/agent-provider-check.mjs";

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

describe("zero-cost Agent preflight", () => {
  const catalog = { data: [{ id: "openrouter/free", pricing: { prompt: "0", completion: "0" }, supported_parameters: ["tools", "tool_choice"] }] };
  const keyData = { data: { limit: 0, limit_remaining: 0, free_model_daily_requests: { remaining: 15 } } };
  it("accepts a valid key and a currently zero-priced tool model without a paid allowance", async () => {
    const transport = vi.fn<typeof fetch>(async (url) => Response.json(String(url).endsWith("/key") ? keyData : catalog));
    expect(await verifyFreeAgentKey("fictional-key", "openrouter/free", transport)).toEqual({ model: "openrouter/free", freeOnly: true, dailyRequestsRemaining: 15 });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[1][1]?.headers).toBeUndefined();
  });
  it.each(["openai/gpt-4.1-mini", "openrouter/auto", "vendor/model:free:online", "https://example.invalid/free", ""])('rejects a paid, decorated or unsupported model before any network call: %s', async (model) => {
    const transport = vi.fn();
    await expect(verifyFreeAgentKey("fictional-key", model, transport)).rejects.toThrow(/free model/);
    expect(transport).not.toHaveBeenCalled();
  });
  it.each([
    { data: [] },
    { data: [{ ...catalog.data[0], pricing: { prompt: "0.01", completion: "0" } }] },
    { data: [{ ...catalog.data[0], pricing: { prompt: "0", completion: "0", request: "0.01" } }] },
    { data: [{ ...catalog.data[0], supported_parameters: ["temperature"] }] },
  ])("rejects missing, nonzero-priced or non-tool catalog entries %#", async (models) => {
    await expect(verifyFreeAgentKey("fictional-key", "openrouter/free", async (url) => Response.json(String(url).endsWith("/key") ? keyData : models))).rejects.toThrow(/zero-priced.*tool/);
  });
  it("stops on expired credentials without trying inference or exposing a provider body", async () => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({ error: "fictional-key" }, { status: 401 }));
    await expect(verifyFreeAgentKey("fictional-key", "openrouter/free", transport)).rejects.toThrow("OpenRouter key check failed (HTTP 401)");
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("stops when the free daily allowance is exhausted", async () => {
    await expect(verifyFreeAgentKey("fictional-key", "openrouter/free", async () => Response.json({ data: { free_model_daily_requests: { remaining: 0 } } }))).rejects.toThrow(/daily.*exhausted/);
  });
});
