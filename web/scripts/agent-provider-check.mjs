/** Read-only account check. No inference, account changes or credentials in diagnostics. */
export function isFreeAgentModel(model) {
  return typeof model === "string" && (model === "openrouter/free" || /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*:free$/iu.test(model));
}

/** Zero-cost mode authenticates but does not require an allowance for paid requests. */
export async function verifyFreeAgentKey(key, model, transport = fetch) {
  if (!key?.trim() || !isFreeAgentModel(model)) throw new Error("Configure an OpenRouter key and an explicit free model (openrouter/free or a catalog :free model).");
  const read = async (url, authenticated) => {
    let response;
    try {
      response = await transport(url, {
        ...(authenticated ? { headers: { Authorization: `Bearer ${key}` } } : {}),
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
      });
    } catch { throw new Error("OpenRouter free-model preflight could not be reached. No model server was started."); }
    if (!response.ok) throw new Error(`OpenRouter ${authenticated ? "key" : "free-model catalog"} check failed (HTTP ${response.status}). No model server was started.`);
    return response.json().catch(() => null);
  };
  const account = (await read("https://openrouter.ai/api/v1/key", true))?.data;
  if (!account || typeof account !== "object") throw new Error("OpenRouter returned incomplete key metadata. No model server was started.");
  const remaining = account.free_model_daily_requests?.remaining;
  if (Number.isFinite(remaining) && remaining <= 0) throw new Error("The free daily request allowance is exhausted. No paid fallback was enabled.");
  if (account.expires_at && (!Number.isFinite(Date.parse(account.expires_at)) || Date.parse(account.expires_at) <= Date.now())) throw new Error("The OpenRouter key has expired. No model server was started.");
  const catalog = await read("https://openrouter.ai/api/v1/models", false);
  const found = Array.isArray(catalog?.data) ? catalog.data.find((entry) => entry.id === model) : null;
  const zero = (value) => value === 0 || (typeof value === "string" && value.trim() !== "" && Number(value) === 0);
  if (!found || !zero(found.pricing?.prompt) || !zero(found.pricing?.completion)
    || (found.pricing?.request != null && !zero(found.pricing.request))
    || !found.supported_parameters?.includes("tools") || !found.supported_parameters?.includes("tool_choice")) {
    throw new Error("Choose a currently zero-priced tool model from the OpenRouter catalog. No paid fallback was enabled.");
  }
  return { model, freeOnly: true, dailyRequestsRemaining: Number.isFinite(remaining) ? remaining : null };
}

export async function verifyAgentKeyBudget(key, approvedBudget, transport = fetch) {
  if (!key?.trim() || !Number.isFinite(approvedBudget) || approvedBudget <= 0) {
    throw new Error("Configure an OpenRouter key and a positive approved test budget.");
  }
  let response;
  try {
    response = await transport("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${key}` }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
    });
  } catch { throw new Error("OpenRouter key limits could not be checked. No model server was started."); }
  if (!response.ok) throw new Error(`OpenRouter key check failed (HTTP ${response.status}). No model server was started.`);
  const payload = await response.json().catch(() => null);
  const data = payload?.data;
  if (!data || !Number.isFinite(data.limit) || !Number.isFinite(data.limit_remaining) || data.limit_remaining <= 0 || data.limit_remaining > approvedBudget || data.limit_reset) {
    throw new Error("Use a dedicated, non-renewing OpenRouter key with positive remaining credit no greater than the approved test budget. Set its limit in OpenRouter first.");
  }
  return { remaining: data.limit_remaining };
}
