/** Read-only account check. No inference, account changes or credentials in diagnostics. */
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
