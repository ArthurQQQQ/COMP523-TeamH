import { beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
const mocks = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock("@/auth", () => ({ requireAdmin: mocks.admin }));
import { plannerAction, plannerRequestError } from "./action";

const body = z.object({ term: z.string() });
const request = (origin: string | null = "https://schedule.example", contentType = "application/json", text = '{"term":"2027SP"}') => new Request("https://schedule.example/api/planner/sections", {
  method: "POST", headers: { ...(origin === null ? {} : { Origin: origin }), "Content-Type": contentType }, body: text,
});
beforeEach(() => { vi.resetAllMocks(); mocks.admin.mockResolvedValue("scheduler@example.invalid"); });

it.each(["https://other.example", "https://schedule.example:444", "null"])("rejects foreign browser Origin %s before authorization or mutation", async (origin) => {
  const run = vi.fn();
  expect((await plannerAction(request(origin), body, run)).status).toBe(403);
  expect(mocks.admin).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled();
});
it.each(["text/plain", "application/x-www-form-urlencoded"])("rejects simple-request content type %s", async (contentType) => {
  const run = vi.fn();
  expect((await plannerAction(request(null, contentType), body, run)).status).toBe(415);
  expect(run).not.toHaveBeenCalled();
});
it("accepts same-origin JSON and an explicit nonbrowser JSON request without Origin", async () => {
  const run = vi.fn().mockResolvedValue({ saved: false });
  for (const origin of ["https://schedule.example", null]) expect((await plannerAction(request(origin, "application/json; charset=utf-8"), body, run)).status).toBe(200);
  expect(run).toHaveBeenCalledTimes(2);
  expect(run).toHaveBeenCalledWith({ term: "2027SP" }, "scheduler@example.invalid");
});
it("rechecks the current staff grant for each request", async () => {
  const run = vi.fn().mockResolvedValue({});
  mocks.admin.mockResolvedValueOnce("scheduler@example.invalid").mockResolvedValueOnce(null);
  expect((await plannerAction(request(), body, run)).status).toBe(200);
  expect((await plannerAction(request(), body, run)).status).toBe(403);
  expect(run).toHaveBeenCalledTimes(1);
});
it("protects bodyless DELETE origins while allowing legitimate clients", () => {
  expect(plannerRequestError(new Request("https://schedule.example/api/planner/sections/a", { method: "DELETE", headers: { Origin: "https://other.example" } }), false)?.status).toBe(403);
  expect(plannerRequestError(new Request("https://schedule.example/api/planner/sections/a", { method: "DELETE" }), false)).toBeNull();
});
it("checks the incoming Host when Next normalizes the request URL", () => {
  const incoming = (origin: string, extra: Record<string, string> = {}) => new Request("http://localhost:3030/api/planner/sections", {
    method: "POST", headers: { Host: "127.0.0.1:3030", Origin: origin, "Content-Type": "application/json", ...extra }, body: "{}",
  });
  expect(plannerRequestError(incoming("http://127.0.0.1:3030"))).toBeNull();
  expect(plannerRequestError(incoming("http://localhost:3030"))?.status).toBe(403);
  expect(plannerRequestError(incoming("https://127.0.0.1:3030"))?.status).toBe(403);
  expect(plannerRequestError(incoming("https://other.example", { "X-Forwarded-Host": "other.example", "X-Forwarded-Proto": "https" }))?.status).toBe(403);
});
it("rejects invalid JSON and a body over the bounded bulk-import limit before calling the service", async () => {
  const run = vi.fn();
  expect((await plannerAction(request(null, "application/json", "{"), body, run)).status).toBe(400);
  expect((await plannerAction(request(null, "application/json", "x".repeat(600_001)), body, run)).status).toBe(413);
  expect(run).not.toHaveBeenCalled();
});
