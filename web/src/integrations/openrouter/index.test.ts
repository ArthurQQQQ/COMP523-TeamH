import { afterEach, describe, expect, it, vi } from "vitest";
import { createOpenRouter, openRouterStatus } from "./index";

const config = { OPENROUTER_ENABLED: "true", OPENROUTER_API_KEY: "secret-test-key", OPENROUTER_MODEL: "vendor/test-model" };
const messages = [{ role: "user" as const, content: "Plan" }];
const completion = { choices: [{ message: { role: "assistant", content: "Ready" }, finish_reason: "stop" }] };
afterEach(() => vi.useRealTimers());

describe("OpenRouter adapter", () => {
  it("requires explicit enablement, key and model; status contains no key", () => {
    expect(openRouterStatus(config)).toEqual({ mode: "model", model: "vendor/test-model" });
    for (const env of [{}, { ...config, OPENROUTER_ENABLED: "false" }, { ...config, OPENROUTER_API_KEY: "" }, { ...config, OPENROUTER_MODEL: "" }]) {
      expect(openRouterStatus(env)).toEqual({ mode: "tools", model: null });
      expect(createOpenRouter(env)).toBeNull();
    }
  });

  it("sends only the configured OpenRouter request with token cap and no fallback", async () => {
    let sent: RequestInit | undefined;
    let endpoint = "";
    const client = createOpenRouter(config, async (url, init) => {
      endpoint = String(url); sent = init;
      return Response.json(completion);
    })!;
    expect(await client.complete(messages, [])).toEqual({ role: "assistant", content: "Ready" });
    expect(endpoint).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(JSON.parse(sent!.body as string)).toMatchObject({ model: config.OPENROUTER_MODEL, max_completion_tokens: 1200, stream: false, provider: { allow_fallbacks: false, require_parameters: true } });
    expect(JSON.parse(sent!.body as string)).not.toHaveProperty("models");
    expect(sent!.signal).toBeInstanceOf(AbortSignal);
  });

  it("reports HTTP failure without echoing provider secrets or retrying", async () => {
    let calls = 0;
    const client = createOpenRouter(config, async () => { calls++; return Response.json({ error: { message: "secret-test-key private prompt" } }, { status: 429 }); })!;
    await expect(client.complete(messages, [])).rejects.toThrow("OpenRouter request failed (HTTP 429)");
    expect(calls).toBe(1);
  });

  it.each(["not json", JSON.stringify({ choices: [] }), JSON.stringify({ error: { code: 401, message: "secret-test-key" } }), JSON.stringify({ choices: [{ message: { role: "assistant", content: "Partial" }, finish_reason: "length" }] })])("rejects invalid, error and truncated responses", async (body) => {
    const client = createOpenRouter(config, async () => new Response(body))!;
    await expect(client.complete(messages, [])).rejects.toThrow(/OpenRouter/);
  });

  it("applies the same deadline while waiting for the response body", async () => {
    vi.useFakeTimers();
    const body = new ReadableStream<Uint8Array>({ start() {} });
    const client = createOpenRouter(config, async () => new Response(body))!;
    const pending = expect(client.complete(messages, [])).rejects.toThrow("OpenRouter request timed out after 15 seconds");
    await vi.advanceTimersByTimeAsync(15_000);
    await pending;
  });

  it("rejects malformed tool envelopes rather than passing arguments to the runner", async () => {
    const client = createOpenRouter(config, async () => Response.json({ choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [{ id: "call-1", type: "function", function: { name: "list_rooms", arguments: "{}", actor: "forged" } }] } }] }))!;
    await expect(client.complete(messages, [])).rejects.toThrow("OpenRouter returned an invalid response");
  });
  it("normalizes the transport index returned by the real non-streamed provider", async () => {
    const client = createOpenRouter(config, async () => Response.json({ choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, refusal: null, reasoning: null, tool_calls: [{ id: "live-shape", type: "function", index: 0, function: { name: "list_terms", arguments: "{}" } }] } }] }))!;
    expect(await client.complete(messages, [])).toEqual({ role: "assistant", content: null, tool_calls: [{ id: "live-shape", type: "function", function: { name: "list_terms", arguments: "{}" } }] });
  });

  it("sanitizes rejected network errors", async () => {
    const client = createOpenRouter(config, async () => { throw new Error("secret-test-key private address"); })!;
    await expect(client.complete(messages, [])).rejects.toThrow("OpenRouter could not be reached");
  });

  it("times out after 15 seconds and aborts the request without retries", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    const client = createOpenRouter(config, async (_url, init) => {
      signal = init?.signal;
      return new Promise<Response>(() => {});
    })!;
    const pending = expect(client.complete(messages, [])).rejects.toThrow("OpenRouter request timed out after 15 seconds");
    await vi.advanceTimersByTimeAsync(15_000);
    await pending;
    expect(signal?.aborted).toBe(true);
  });
});
