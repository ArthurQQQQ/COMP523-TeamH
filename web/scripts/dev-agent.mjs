import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const freeOnly = process.env.COMP523_AGENT_FREE_ONLY === "true";
const keychainService = freeOnly ? "COMP523 OpenRouter Free" : "COMP523 OpenRouter";
let key = process.env.OPENROUTER_API_KEY?.trim();
if (!key && process.platform === "darwin") {
  try {
    key = execFileSync("/usr/bin/security", ["find-generic-password", "-s", keychainService, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 }).trim();
  } catch { /* The key is configured by its owner; never guess or print it. */ }
}
try {
  if (!key) throw new Error(`No OpenRouter key is configured. Set OPENROUTER_API_KEY in the server environment, or save it in macOS Keychain as ${keychainService}. Do not put it in chat or project files.`);
  const child = spawn(process.execPath, [fileURLToPath(new URL("./dev-demo.mjs", import.meta.url)), ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, OPENROUTER_API_KEY: key, OPENROUTER_MODEL: process.env.OPENROUTER_MODEL?.trim() || (freeOnly ? "openrouter/free" : "openai/gpt-4.1-mini"), COMP523_DEMO_MODEL: "true" },
  });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
  child.on("error", () => { console.error("The Agent server could not start."); process.exitCode = 1; });
  child.on("exit", (code) => { process.exitCode = code ?? 0; });
} catch (error) {
  console.error(error instanceof Error ? error.message : "The Agent configuration could not be checked.");
  process.exitCode = 1;
}
