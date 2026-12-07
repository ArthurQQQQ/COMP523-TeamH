import { test, expect, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { readFile } from "node:fs/promises";
import type { PlanningAssistantResult } from "../src/lib/planning-agent-types";

// These UI tests intercept every assistant request in the page. The model status and chat
// replies are controlled transport fixtures, not evidence of a live provider connection.
// The only direct API reads use explicit deterministic actions on the guarded demo server.
const TEST_MODEL = "test/controlled-transport-not-live";
const FIXTURE_NOTE = "受控浏览器测试 fixture，未调用真实模型。";
type ChatRequest = { action: string; message: string; history: { role: string; content: string }[]; csv?: string };

async function interceptAssistant(page: Page, reply: (route: Route, body: ChatRequest) => Promise<void>, model = true) {
  await page.route("**/api/planning/assistant", async (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: { mode: model ? "model" : "tools", model: model ? TEST_MODEL : null } });
    }
    if (route.request().method() !== "POST") return route.abort();
    const body = route.request().postDataJSON() as ChatRequest;
    expect(body.action).toBe("chat");
    expect(body).not.toHaveProperty("csv");
    return reply(route, body);
  });
}

async function courseFixture(request: APIRequestContext): Promise<PlanningAssistantResult> {
  const response = await request.post("/api/planning/assistant", { data: { action: "search", message: "COMP211", term: "2026FA" } });
  expect(response.ok()).toBe(true);
  const data = await response.json() as PlanningAssistantResult;
  expect(data.courses?.courses.length).toBeGreaterThan(0);
  return { ...data, mode: "model", explanation: `${FIXTURE_NOTE}已从 2026FA 课程记录查到 COMP 211。` };
}

function clarificationFixture(): PlanningAssistantResult {
  return {
    status: "DRAFT", mode: "model", explanation: `${FIXTURE_NOTE}请先明确学期。`, warnings: [], preview: null,
    activity: [{ tool: "list_terms", status: "complete" }],
    clarification: { reason: "term", question: "要查询哪个学期？", choices: [{ label: "2026 年秋季", value: "2026FA" }] },
  };
}

async function openChat(page: Page) {
  await page.goto("/#assistant");
  const panel = page.getByLabel("Agent workspace");
  await expect(panel.getByLabel("Assistant task", { exact: true })).toHaveValue("chat");
  return panel;
}

test("an empty mobile composer suggests a grounded prompt and sends only the edited draft", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const calls: ChatRequest[] = [];
  await interceptAssistant(page, async (route, body) => {
    calls.push(body);
    await route.fulfill({ json: clarificationFixture() });
  });
  const panel = await openChat(page);
  const suggestion = panel.getByRole("button", { name: "Use suggestion", exact: true });
  const input = panel.getByLabel("Your request", { exact: true });
  await expect(suggestion).toBeVisible();
  await expect(input).toHaveAttribute("placeholder", /COMP \d+-\d+.*2026FA/);
  const prompt = (await input.getAttribute("placeholder"))!;
  await expect(input).toHaveValue("");
  await expect(panel.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await suggestion.click();
  await expect(input).toHaveValue(prompt);
  await expect(input).toBeFocused();
  await expect(suggestion).toBeHidden();
  expect(calls).toHaveLength(0);
  const edited = `${prompt} Include source records.`;
  await input.fill(edited);
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel.getByRole("article", { name: "Turn 1", exact: true })).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ action: "chat", message: edited, history: [] });
});

test("the term planner suggests a balanced draft scoped to its visible term", async ({ page }) => {
  await interceptAssistant(page, () => { throw new Error("Showing a suggestion must not send an Agent request."); });
  await page.goto("/planner?term=2026FA");
  const panel = page.getByLabel("Agent workspace");
  const input = panel.getByLabel("Your request", { exact: true });
  await expect(input).toHaveAttribute("placeholder", "Draft a balanced room plan for 2026FA. Keep class times.");
  await expect(input).toHaveValue("");
  await expect(panel.getByLabel("Course requests CSV", { exact: true })).toHaveCount(0);
});

test("the suggestion opens a usable review tool when the model is off", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/planning/assistant" && request.method() === "POST") requests.push(request.postDataJSON().action);
  });
  const panel = await openChat(page);
  await expect(panel).toContainText("Tools mode");
  await expect(panel.getByLabel("Your request", { exact: true })).toHaveAttribute("placeholder", "Review recorded room conflicts.");
  await panel.getByRole("button", { name: "Use suggestion", exact: true }).click();
  const review = panel.getByRole("button", { name: "Review conflicts", exact: true });
  await expect(review).toBeFocused();
  expect(requests).toHaveLength(0);
  await review.click();
  await expect(panel.getByRole("heading", { name: "Assistant response", exact: true })).toBeVisible();
  expect(requests).toEqual(["conflicts"]);
});

test("the composer waits for connection readiness before accepting a draft", async ({ page, request }) => {
  const answer = await courseFixture(request);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const calls: ChatRequest[] = [];
  await page.route("**/api/planning/assistant", async (route) => {
    if (route.request().method() === "GET") {
      await pending;
      return route.fulfill({ json: { mode: "model", model: TEST_MODEL } });
    }
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: answer });
  });
  const panel = await openChat(page);
  const input = panel.getByLabel("Your request", { exact: true });
  const tools = panel.locator("details.assistant-tools");
  try {
    await expect(input).toBeDisabled();
    await expect(panel.getByRole("button", { name: "Find a course", exact: true })).toBeDisabled();
    await expect(panel.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
    await expect(tools).toHaveAttribute("inert", "");
    // An actual pointer click must not open the native disclosure before React is ready.
    await tools.locator(":scope > summary").scrollIntoViewIfNeeded();
    const summary = await tools.locator(":scope > summary").boundingBox();
    expect(summary).not.toBeNull();
    await page.mouse.click(summary!.x + summary!.width / 2, summary!.y + summary!.height / 2);
    await expect(tools).not.toHaveAttribute("open", "");
  } finally { release(); }
  await expect(input).toBeEnabled();
  await expect(tools).not.toHaveAttribute("inert", "");
  await tools.locator(":scope > summary").click();
  const task = panel.getByLabel("Assistant task", { exact: true });
  await task.selectOption("history");
  await expect(task).toHaveValue("history");
  await expect(tools).toHaveAttribute("open", "");
  await task.selectOption("chat");
  const question = "请查 2026FA 的 COMP 211";
  await input.fill(question);
  await expect(input).toHaveValue(question);
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel.getByRole("heading", { name: /Matching courses/ })).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ action: "chat", message: question, history: [] });
});

test("default chat stays disabled without a model and retains Chinese input and manual tools", async ({ page }) => {
  let posted = false;
  await interceptAssistant(page, async (route) => { posted = true; await route.abort(); }, false);
  const panel = await openChat(page);
  await expect(panel).toContainText("Tools mode");
  await expect(panel).toContainText("AI is not configured");
  await panel.getByLabel("Your request", { exact: true }).fill("查一下 2026 秋季 COMP 211");
  await expect(panel.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await expect(panel.getByLabel("Course requests CSV", { exact: true })).toBeHidden();
  await expect(panel.getByLabel("Assistant task", { exact: true })).toBeHidden();
  await panel.getByText("More tools", { exact: true }).click();
  await panel.getByLabel("Assistant task", { exact: true }).selectOption("search");
  await expect(panel.getByRole("button", { name: "Search courses", exact: true })).toBeEnabled();
  expect(posted).toBe(false);
});

test("guided course lookup collects real input locally and preserves the exact submitted intent in history", async ({ page }) => {
  const calls: ChatRequest[] = [];
  await interceptAssistant(page, async (route, body) => {
    calls.push(body);
    await route.fulfill({ json: clarificationFixture() });
  });
  const panel = await openChat(page);
  await expect(panel).toContainText("AI configured");
  await panel.getByRole("button", { name: "Find a course", exact: true }).click();
  const input = panel.getByLabel("Your request", { exact: true });
  await expect(input).toHaveValue("");
  await expect(panel.getByText("Enter a course code, Class Number or topic. Add a term if known.", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await expect(panel.getByLabel("Your request", { exact: true })).toBeFocused();
  await expect(panel.getByLabel("Course requests CSV", { exact: true })).toBeHidden();
  expect(calls).toHaveLength(0);
  const question = "请查 COMP 211";
  const submitted = `Find stored courses for: ${question}`;
  await input.fill(question);
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel.getByText("要查询哪个学期？", { exact: true })).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0]).not.toHaveProperty("csv");
  expect(calls[0].message).toBe(submitted);
  await expect(panel.getByRole("article", { name: "Turn 1", exact: true }).locator(".assistant-user-message p")).toHaveText(submitted);
  await expect(panel.locator(".assistant-task-guide")).toBeHidden();
  await panel.getByRole("button", { name: "2026 年秋季", exact: true }).click();
  await expect(panel.getByRole("article", { name: "Turn 2", exact: true })).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(calls[1].message).toBe("2026FA");
  expect(calls[1].history[0]).toEqual({ role: "user", content: submitted });
});

test("switching guided tasks never sends example text and failed retries do not duplicate the task prefix", async ({ page }) => {
  const calls: ChatRequest[] = [];
  await interceptAssistant(page, async (route, body) => {
    calls.push(body);
    if (calls.length === 1) return route.fulfill({ status: 502, json: { error: "Controlled provider failure; input retained." } });
    return route.fulfill({ json: clarificationFixture() });
  });
  const panel = await openChat(page);
  const input = panel.getByLabel("Your request", { exact: true });
  const send = panel.getByRole("button", { name: "Send", exact: true });
  for (const name of ["Find a room", "Find a course", "Plan rooms", "Explain a conflict"]) {
    await panel.getByRole("button", { name, exact: true }).click();
    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();
    await expect(send).toBeDisabled();
    await expect(panel.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(calls).toHaveLength(0);
    await input.fill("Text discarded when choosing the next task");
  }
  const question = "2026FA COMP 110";
  const submitted = `Explain schedule conflicts for: ${question}`;
  await input.fill(question);
  await send.click();
  await expect(panel.getByRole("alert")).toContainText("input retained");
  await expect(input).toHaveValue(question);
  await expect(panel.locator(".assistant-task-guide")).toContainText("Explain a conflict");
  await send.click();
  await expect(panel.getByRole("article", { name: "Turn 1", exact: true })).toBeVisible();
  expect(calls.map(call => call.message)).toEqual([submitted, submitted]);
  expect(calls.every(call => call.history.length === 0)).toBe(true);
  await expect(panel.locator(".assistant-task-guide")).toBeHidden();

  await panel.getByRole("button", { name: "New conversation", exact: true }).click();
  await panel.getByRole("button", { name: "Plan rooms", exact: true }).click();
  await input.fill("请查 COMP 541 的历史");
  await panel.getByRole("button", { name: "Use free-form chat", exact: true }).click();
  await expect(panel.locator(".assistant-task-guide")).toBeHidden();
  await expect(input).toHaveValue("请查 COMP 541 的历史");
  await send.click();
  await expect(panel.getByRole("article", { name: "Turn 1", exact: true })).toBeVisible();
  expect(calls[2]).toMatchObject({ message: "请查 COMP 541 的历史", history: [] });
});

test("course quick option opens deterministic search when no model is configured", async ({ page }) => {
  await interceptAssistant(page, async (route) => route.abort(), false);
  const panel = await openChat(page);
  await expect(panel).toContainText("Tools mode");
  await panel.getByRole("button", { name: "Find a course", exact: true }).click();
  await expect(panel.getByLabel("Assistant task", { exact: true })).toHaveValue("search");
  await expect(panel.getByRole("button", { name: "Search courses", exact: true })).toBeVisible();
  await expect(panel.getByLabel("Course requests CSV", { exact: true })).toBeHidden();
});

test("Chinese clarification and course lookup send conversation history without CSV", async ({ page, request }) => {
  const answer = await courseFixture(request);
  const calls: ChatRequest[] = [];
  await interceptAssistant(page, async (route, body) => {
    calls.push(body);
    await route.fulfill({ json: calls.length === 1 ? clarificationFixture() : answer });
  });
  const panel = await openChat(page);
  const question = "查一下 COMP 211 的教室，学期不明确时先问我";
  await panel.getByLabel("Your request", { exact: true }).fill(question);
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel.getByText("要查询哪个学期？", { exact: true })).toBeVisible();
  expect(calls[0]).toMatchObject({ action: "chat", message: question, history: [] });
  await panel.getByRole("button", { name: "2026 年秋季", exact: true }).click();
  await expect(panel.getByRole("heading", { name: /Matching courses/ })).toBeVisible();
  await expect(panel).toContainText("COMP 211");
  await expect(panel).toContainText("Systems Fundamentals");
  expect(calls).toHaveLength(2);
  expect(calls[1].message).toBe("2026FA");
  expect(calls[1].history).toHaveLength(2);
  expect(calls[1].history[0]).toEqual({ role: "user", content: question });
  expect(calls[1].history[1]).toMatchObject({ role: "assistant", content: expect.stringContaining("要查询哪个学期？") });
  expect(calls[1].history[1].content).toContain("2026FA");
  await expect(panel.getByLabel("Your request", { exact: true })).toHaveValue("");
  await expect(panel.getByRole("log", { name: "Agent conversation" }).getByRole("article")).toHaveCount(3);
});

test("failed chat keeps input and retry does not duplicate successful history", async ({ page, request }) => {
  const answer = await courseFixture(request);
  const calls: ChatRequest[] = [];
  await interceptAssistant(page, async (route, body) => {
    calls.push(body);
    if (calls.length === 1) return route.fulfill({ status: 502, json: { error: "受控 fixture：模型暂时不可用，请重试。" } });
    return route.fulfill({ json: answer });
  });
  const panel = await openChat(page);
  const question = "请查 2026FA 的 COMP 211";
  await panel.getByLabel("Your request", { exact: true }).fill(question);
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("模型暂时不可用");
  await expect(panel.getByLabel("Your request", { exact: true })).toHaveValue(question);
  await expect(panel.getByRole("log", { name: "Agent conversation" }).getByRole("article")).toHaveCount(0);
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel.getByRole("heading", { name: /Matching courses/ })).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(calls.every((call) => call.message === question && call.history.length === 0)).toBe(true);
  await expect(panel.getByRole("article", { name: "Turn 1", exact: true })).toBeVisible();
  await expect(panel.getByRole("article", { name: "Turn 2", exact: true })).toBeHidden();
});

test("new conversation cancels a pending turn and ignores its late response", async ({ page, request }) => {
  const answer = await courseFixture(request);
  const calls: ChatRequest[] = [];
  let release!: () => void;
  let start!: () => void;
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const started = new Promise<void>((resolve) => { start = resolve; });
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  await interceptAssistant(page, async (route, body) => {
    calls.push(body);
    if (calls.length === 1) {
      start();
      await pending;
      try { await route.fulfill({ json: { ...answer, explanation: "迟到的旧回复，不应覆盖新对话。" } }); }
      catch { /* A cancelled browser fetch may already have released its route. */ }
      finally { finish(); }
      return;
    }
    await route.fulfill({ json: answer });
  });
  const panel = await openChat(page);
  await panel.getByLabel("Your request", { exact: true }).fill("旧对话：查课程");
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await started;
  try {
    await expect(panel.getByRole("status")).toContainText("Reading course records and checking scheduling tools");
    await panel.getByRole("button", { name: "New conversation", exact: true }).click();
    await expect(panel.getByLabel("Your request", { exact: true })).toHaveValue("");
    await expect(panel.getByRole("log", { name: "Agent conversation", includeHidden: true })).toBeEmpty();
    await panel.getByLabel("Your request", { exact: true }).fill("新对话：查 2026FA COMP 211");
    await panel.getByRole("button", { name: "Send", exact: true }).click();
    await expect(panel.getByRole("heading", { name: /Matching courses/ })).toBeVisible();
    expect(calls[1].history).toEqual([]);
  } finally { release(); }
  await finished;
  await expect(panel).not.toContainText("迟到的旧回复");
  await expect(panel.getByRole("article", { name: "Turn 1", exact: true })).toContainText("新对话");
  await expect(panel.getByRole("article", { name: "Turn 2", exact: true })).toBeHidden();
});

test("controlled no-CSV planning chat and evidence fit a 390px mobile viewport", async ({ page, request }) => {
  const csv = "id,title,enrollment,days,start,end,startDate,endDate\nchat-ui-fixture,受控测试课程,20,M,09:00,09:50,2027-01-11,2027-01-11";
  const previewResponse = await request.post("/api/planning/assistant", { data: { action: "plan", message: "Create an explicit deterministic test fixture", csv } });
  expect(previewResponse.ok()).toBe(true);
  const preview = await previewResponse.json() as PlanningAssistantResult;
  expect(preview.preview?.plan.summary.proposed).toBe(1);
  const answer = { ...preview, mode: "model", explanation: `${FIXTURE_NOTE}以下为真实排课服务生成的只读草案。` };
  const calls: ChatRequest[] = [];
  await interceptAssistant(page, async (route, body) => { calls.push(body); await route.fulfill({ json: answer }); });
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await openChat(page);
  await panel.getByLabel("Your request", { exact: true }).fill("请按已登记的教师偏好和历史记录分教室，不要让我填 CSV");
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel).toContainText("受控测试课程");
  await expect(panel.getByText(answer.explanation, { exact: true })).toBeHidden();
  await panel.getByText("Details", { exact: true }).click();
  await expect(panel.getByRole("button", { name: "Download JSON", exact: true })).toBeVisible();
  await panel.getByText("Full explanation", { exact: true }).click();
  await expect(panel.getByText(answer.explanation, { exact: true })).toBeVisible();
  await expect(panel).toContainText(FIXTURE_NOTE);
  await expect(panel.getByLabel("Course requests CSV", { exact: true })).toBeHidden();
  expect(calls).toHaveLength(1);
  expect(calls[0]).not.toHaveProperty("csv");
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "test-results/agent-chat-controlled-transport-mobile.png", fullPage: true });
});

test("compact no-CSV results lead with room facts and preserve the complete explanation and export", async ({ page, request }) => {
  const csv = "id,title,enrollment,days,start,end,startDate,endDate\ncompact-result,Compact controlled seminar,20,M,09:00,09:50,2027-01-11,2027-01-11";
  const previewResponse = await request.post("/api/planning/assistant", { data: { action: "plan", message: "Prepare a deterministic compact-result fixture", csv } });
  expect(previewResponse.ok()).toBe(true);
  const preview = await previewResponse.json() as PlanningAssistantResult;
  expect(preview.preview?.plan.summary).toEqual({ requested: 1, proposed: 1, unassigned: 0 });
  const answer: PlanningAssistantResult = { ...preview, mode: "model", explanation: "Controlled browser fixture; no live model call. The stored course has 20 students. A room proposal was generated from recorded availability, and its complete evidence must remain available for review." };
  const calls: ChatRequest[] = [];
  await interceptAssistant(page, async (route, body) => { calls.push(body); await route.fulfill({ json: answer }); });
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await openChat(page);
  await expect(panel.getByRole("button", { name: "Find a room", exact: true })).toBeVisible();
  await expect(panel).toContainText("AI configured");
  await page.screenshot({ path: "test-results/compact-controlled-mobile-initial.png", fullPage: true });
  await panel.getByLabel("Your request", { exact: true }).fill("Please assign the stored seminar without CSV.");
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel.getByRole("heading", { name: "Assistant response", exact: true })).toHaveText("1 room proposed");
  const proposals = panel.getByLabel("Proposed rooms", { exact: true });
  await expect(proposals).toContainText("Compact controlled seminar");
  await expect(proposals).toContainText(answer.preview!.plan.assignments[0].room.name);
  await expect(panel.getByText(answer.explanation, { exact: true })).toBeHidden();
  await expect(panel.getByText("Draft only. No rooms reserved. Verify availability and term coverage.", { exact: true })).toBeVisible();
  const readingArea = await panel.getByRole("log", { name: "Agent conversation" }).boundingBox();
  const inputArea = await panel.locator(".assistant-composer").boundingBox();
  expect(readingArea).not.toBeNull();
  expect(inputArea).not.toBeNull();
  expect(inputArea!.y).toBeGreaterThanOrEqual(readingArea!.y + readingArea!.height);
  await page.screenshot({ path: "test-results/compact-controlled-mobile-result.png", fullPage: true });
  await panel.getByText("Details", { exact: true }).click();
  await panel.getByText("Full explanation", { exact: true }).click();
  await expect(panel.getByText(answer.explanation, { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Download JSON", exact: true }).click();
  const file = await download;
  expect(JSON.parse(await readFile((await file.path())!, "utf8"))).toEqual(answer.preview);
  expect(calls).toHaveLength(1);
  expect(calls[0]).not.toHaveProperty("csv");
});

test("mobile follow-up and bottom navigation preserve the conversation", async ({ page, request }) => {
  const answer = await courseFixture(request);
  const calls: ChatRequest[] = [];
  await interceptAssistant(page, async (route, body) => {
    calls.push(body);
    await route.fulfill({ json: answer });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = await openChat(page);
  const question = "查询 2026 年秋季 COMP 211 的教室和时间";
  await panel.getByLabel("Your request", { exact: true }).fill(question);
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel.getByRole("heading", { name: /Matching courses/ })).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const composer = panel.getByLabel("Your request", { exact: true });
  await expect(composer).toBeInViewport();
  await composer.fill("继续查询这门课的来源");
  const send = panel.getByRole("button", { name: "Send", exact: true });
  await expect(send).toBeInViewport();
  await expect(send).toBeEnabled();
  await send.click();
  await expect(panel.getByRole("article", { name: "Turn 2", exact: true })).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(calls[1].history[0]).toEqual({ role: "user", content: question });

  for (const name of ["Assistant", "Calendar", "Plan"]) {
    await expect(page.getByRole("link", { name, exact: true })).toBeInViewport();
  }
  const more = page.getByRole("navigation", { name: "Workspace navigation", exact: true }).getByText("More", { exact: true });
  await expect(more).toBeInViewport();
  await more.click();
  await expect(page.getByRole("link", { name: "Courses", exact: true })).toBeInViewport();
  await page.getByRole("link", { name: "Calendar", exact: true }).click();
  await expect(page.getByRole("searchbox", { name: "Find a room", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Assistant", exact: true }).click();
  await expect(panel.getByRole("article", { name: "Turn 1", exact: true })).toContainText(question);
  await expect(panel.getByRole("article", { name: "Turn 2", exact: true })).toContainText("继续查询这门课的来源");
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`${colorScheme} appearance keeps English prompts and the send action readable`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await interceptAssistant(page, async (route) => { throw new Error(`Appearance verification must not send a model request: ${route.request().method()}`); });
    const panel = await openChat(page);
    await expect(panel).toContainText("AI configured");
    const title = page.getByRole("heading", { name: "Scheduling assistant", level: 1 });
    const description = page.getByText("Find courses, check conflicts, or plan rooms.", { exact: true });
    await expect(title).toBeVisible();
    await expect(title).toHaveText("How can I help?");
    await expect(description).toBeVisible();
    const initialMetrics = await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('[aria-label="Agent workspace"]')!;
      const input = panel.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your request"]')!;
      const prompt = panel.querySelector<HTMLButtonElement>(".assistant-prompt")!;
      const title = document.querySelector<HTMLElement>('h1[aria-label="Scheduling assistant"]')!;
      return { words: panel.innerText.trim().split(/\s+/).length, inputTop: input.getBoundingClientRect().top, promptTop: prompt.getBoundingClientRect().top, titleSize: parseFloat(getComputedStyle(title).fontSize) };
    });
    expect(initialMetrics.words).toBeLessThanOrEqual(70);
    expect(initialMetrics.inputTop).toBeLessThan(initialMetrics.promptTop);
    expect(initialMetrics.titleSize).toBeGreaterThanOrEqual(30);
    await panel.getByRole("button", { name: "Find a room", exact: true }).click();
    await expect(panel.getByLabel("Your request", { exact: true })).toBeFocused();
    const send = panel.getByRole("button", { name: "Send", exact: true });
    await expect(send).toBeDisabled();
    await panel.getByLabel("Your request", { exact: true }).fill("SN011, 2026-12-04, 12:00–13:00");
    await expect(send).toBeEnabled();
    const ratios = await page.evaluate(() => {
      const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const luminance = (color: number[]) => color.reduce((sum, channel, index) => {
        const value = channel / 255;
        return sum + (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index];
      }, 0);
      const contrast = (foreground: string, background: string) => {
        const values = [luminance(rgb(foreground)), luminance(rgb(background))].sort((a, b) => b - a);
        return (values[0] + 0.05) / (values[1] + 0.05);
      };
      const backdrop = (element: Element) => {
        for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
          const color = getComputedStyle(ancestor).backgroundColor;
          if (color !== "transparent" && color !== "rgba(0, 0, 0, 0)") return color;
        }
        return "rgb(255, 255, 255)";
      };
      const panel = document.querySelector('[aria-label="Agent workspace"]')!;
      const heading = document.querySelector('h1[aria-label="Scheduling assistant"]')!;
      const intro = Array.from(document.querySelectorAll("p")).find((element) => element.textContent === "Find courses, check conflicts, or plan rooms.")!;
      const description = getComputedStyle(intro);
      const title = getComputedStyle(heading);
      const action = getComputedStyle(panel.querySelector(".assistant-send")!);
      const icons = Array.from(panel.querySelectorAll(".prompt-icon")).map((icon) => {
        const style = getComputedStyle(icon);
        return contrast(style.color, style.backgroundColor);
      });
      return { description: contrast(description.color, backdrop(intro)), title: contrast(title.color, backdrop(heading)), action: contrast(action.color, action.backgroundColor), icons };
    });
    expect(ratios.description).toBeGreaterThanOrEqual(4.5);
    expect(ratios.title).toBeGreaterThanOrEqual(7);
    expect(ratios.action).toBeGreaterThanOrEqual(4.5);
    expect(ratios.icons.every((ratio) => ratio >= 4.5)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await page.screenshot({ path: `test-results/compact-controlled-${colorScheme}-desktop.png`, fullPage: true });
  });
}
