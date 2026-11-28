import { z } from "zod";
import { isFreeAgentModel } from "../../../scripts/agent-provider-check.mjs";

export interface OpenRouterTool {
  type: "function";
  function: { name: string; description: string; strict: true; parameters: Record<string, unknown> };
}
export interface OpenRouterToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}
export interface OpenRouterMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: OpenRouterToolCall[];
  tool_call_id?: string;
  /** Preserve provider reasoning signatures through tool rounds when supplied. */
  reasoning_details?: unknown[];
}
export interface OpenRouterClient {
  complete(messages: OpenRouterMessage[], tools: OpenRouterTool[]): Promise<OpenRouterMessage>;
}
type Environment = Record<string, string | undefined>;

export function openRouterStatus(env: Environment = process.env): { mode: "tools" | "model"; model: string | null } {
  const enabled = env.OPENROUTER_ENABLED === "true" && Boolean(env.OPENROUTER_API_KEY?.trim()) && Boolean(env.OPENROUTER_MODEL?.trim())
    && (env.COMP523_AGENT_FREE_ONLY !== "true" || isFreeAgentModel(env.OPENROUTER_MODEL?.trim()));
  return enabled ? { mode: "model", model: env.OPENROUTER_MODEL!.trim() } : { mode: "tools", model: null };
}

/** Every message is chosen here, never copied from upstream bodies, headers, or exceptions. */
export class OpenRouterError extends Error {
  constructor(kind: "http" | "timeout" | "network" | "invalid" | "truncated", status?: number, timeoutSeconds = 15) {
    super(kind === "http" ? `OpenRouter request failed (HTTP ${status}).`
      : kind === "timeout" ? `OpenRouter request timed out after ${timeoutSeconds} seconds.`
        : kind === "network" ? "OpenRouter could not be reached."
          : kind === "truncated" ? "OpenRouter stopped at the completion limit. Shorten the request and try again."
            : "OpenRouter returned an invalid response.");
  }
}

const Call = z.object({
  id: z.string().min(1).max(200), type: z.literal("function"),
  // OpenRouter includes this transport position even in non-streamed completions.
  index: z.number().int().min(0).max(6).optional(),
  function: z.object({ name: z.string().min(1).max(100), arguments: z.string().max(150_000) }).strict(),
}).strict().transform((call) => ({ id: call.id, type: call.type, function: call.function }));
const Completion = z.object({ choices: z.array(z.object({
  finish_reason: z.string().nullable(),
  message: z.object({ role: z.literal("assistant"), content: z.string().max(20_000).nullable().optional(), tool_calls: z.array(Call).max(7).optional(), reasoning_details: z.array(z.unknown()).optional() }),
})).min(1).max(1) });

/** Fixed OpenRouter endpoint, one configured model, one request per call, no retries. */
export function createOpenRouter(env: Environment = process.env, transport: typeof fetch = fetch): OpenRouterClient | null {
  const config = openRouterStatus(env);
  if (config.mode !== "model") return null;
  const key = env.OPENROUTER_API_KEY!.trim();
  const freeOnly = env.COMP523_AGENT_FREE_ONLY === "true";
  const deadlineMs = freeOnly ? 45_000 : 15_000;
  return {
    async complete(messages, tools) {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new OpenRouterError("timeout", undefined, deadlineMs / 1000)); }, deadlineMs);
      });
      try {
        return await Promise.race([timedOut, (async () => {
          let response: Response;
          try {
            response = await transport("https://openrouter.ai/api/v1/chat/completions", {
              method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
              signal: controller.signal, cache: "no-store", redirect: "error",
              body: JSON.stringify({ model: config.model, messages, tools, tool_choice: "auto", stream: false,
                ...(freeOnly ? { max_tokens: 4096 } : { max_completion_tokens: 1200 }),
                provider: { allow_fallbacks: false, require_parameters: true,
                  ...(freeOnly ? { max_price: { prompt: 0, completion: 0, request: 0 } } : {}) } }),
            });
          } catch {
            throw new OpenRouterError(controller.signal.aborted ? "timeout" : "network", undefined, deadlineMs / 1000);
          }
          if (!response.ok) throw new OpenRouterError("http", response.status);
          const parsed = Completion.safeParse(await response.json().catch(() => null));
          if (!parsed.success) throw new OpenRouterError("invalid");
          const choice = parsed.data.choices[0];
          if (choice.finish_reason === "length") throw new OpenRouterError("truncated");
          if (choice.finish_reason !== "stop" && choice.finish_reason !== "tool_calls") throw new OpenRouterError("invalid");
          const message = choice.message;
          if (!message.content?.trim() && !message.tool_calls?.length) throw new OpenRouterError("invalid");
          return { ...message, content: message.content ?? null };
        })()]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
