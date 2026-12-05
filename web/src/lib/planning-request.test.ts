import { describe, expect, it } from "vitest";
import { readPlanningJson } from "./planning-request";

const request = (body?: BodyInit) => new Request("http://localhost", { method: "POST", body });
describe("bounded planning JSON reader", () => {
  it("parses JSON within the shared request byte limit", async () => {
    expect(await readPlanningJson(request(JSON.stringify({ csv: "é", message: "Plan" })))).toEqual({ csv: "é", message: "Plan" });
  });
  it.each([undefined, "{", " ".repeat(120001)])("rejects missing, malformed and oversized input %#", async (body) => {
    await expect(readPlanningJson(request(body))).rejects.toMatchObject({ status: 400 });
  });
  it("cancels immediately after crossing the byte limit without pulling the remaining chunks", async () => {
    let pulls = 0; let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) { pulls++; controller.enqueue(new Uint8Array(50_000)); },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    await expect(readPlanningJson(new Request("http://localhost", { method: "POST", body, duplex: "half" } as RequestInit & { duplex: "half" }))).rejects.toMatchObject({ status: 400 });
    expect(pulls).toBe(3); expect(cancelled).toBe(true);
  });
  it("never exposes read failures or cancellation details", async () => {
    const body = new ReadableStream<Uint8Array>({ pull(controller) { controller.error(new Error("private stream detail")); } });
    await expect(readPlanningJson(new Request("http://localhost", { method: "POST", body, duplex: "half" } as RequestInit & { duplex: "half" }))).rejects.toMatchObject({ status: 400, message: "Invalid planning request JSON." });
  });
});
