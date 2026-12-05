import { request, type FullConfig } from "@playwright/test";

export default async function verifyDemo(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) throw new Error("An explicit disposable demo URL is required for browser tests.");
  const url = new URL(baseURL);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.username || url.password) {
    throw new Error("Browser tests only run against a loopback demo server.");
  }
  const client = await request.newContext();
  try {
    const response = await client.get(new URL("/api/demo-status", url).toString(), { timeout: 5000 });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok() || !payload || typeof payload !== "object" || !("demo" in payload) || payload.demo !== true) {
      throw new Error("The browser suite creates bookings. Start the isolated mock launcher before running it.");
    }
  } finally { await client.dispose(); }
}
