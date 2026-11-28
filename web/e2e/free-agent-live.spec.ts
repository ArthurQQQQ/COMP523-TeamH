import { test, expect } from "@playwright/test";

// Explicit opt-in only. Ordinary CI/browser checks never consume a model quota.
// Start the loopback free-only demo launcher with the imported 336-source bundle.
test.use({ video: { mode: "on", size: { width: 1280, height: 720 } } });

test.describe("real zero-cost Agent acceptance", () => {
  test.skip(process.env.RUN_FREE_AGENT_E2E !== "1", "Requires explicit free-model acceptance opt-in.");

  test("Chinese course, conflict and historical room workflows call a real free model without CSV", async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    const connection = await page.request.get("/api/planning/assistant");
    expect(connection.ok()).toBe(true);
    const status = await connection.json();
    expect(status.mode).toBe("model");
    expect(status.model === "openrouter/free" || /^[a-z0-9._-]+\/[a-z0-9._-]+:free$/iu.test(status.model)).toBe(true);
    await page.goto("/#assistant");
    const panel = page.getByLabel("Agent workspace", { exact: true });
    const prompts = [
      "查询2026FA的COMP211，列出时间、房间、人数和数据来源。",
      "同学期COMP110的conflict是怎么回事？请给出双方来源、具体重叠日期和时间。",
      "查Montek Singh过去教COMP541用过哪些教室，并保留待审核状态和来源。",
      "请为Montek Singh的COMP541预览2027SP教室：20人，周一、周三、周五，13:25–14:15，2027-01-11至2027-01-15。使用待审核的已发布历史资料。只生成草案并解释理由。",
    ];
    for (let index = 0; index < prompts.length; index++) {
      await panel.getByLabel("Your request", { exact: true }).fill(prompts[index]);
      const pending = page.waitForResponse((response) => response.url().endsWith("/api/planning/assistant") && response.request().method() === "POST", { timeout: 120_000 });
      await panel.getByRole("button", { name: "Send", exact: true }).click();
      const response = await pending;
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON()).not.toHaveProperty("csv");
      const result = await response.json();
      expect(result.mode).toBe("model");
      expect(result.activity.some((activity: { status: string }) => activity.status === "complete")).toBe(true);
      if (index === 0) expect(result.courses.total).toBe(1);
      if (index === 1) {
        expect(result.conflicts.counts.overlap).toBe(1);
        expect(result.explanation).toContain("2026-10-05");
      }
      if (index === 2) {
        // A broad teacher search may also return their other courses; verify the requested subject.
        const teacherRecords = result.historicalEvidence.records.filter((record: { courseCode: string | null; instructorName: string | null }) => record.courseCode === "COMP 541" && /montek/iu.test(record.instructorName ?? ""));
        expect(teacherRecords).toHaveLength(3);
        expect(teacherRecords.every((record: { reviewStatus: string }) => record.reviewStatus === "PENDING")).toBe(true);
      }
      if (index === 3) {
        expect(result.preview.plan.policy).toBe("historical-evidence");
        expect(result.preview.plan.assignments[0].room.name).toBe("FB007");
        expect(result.preview.historicalEvidence[0].confirmedRoomNames).toEqual([]);
        await panel.getByText("Why this room?", { exact: true }).last().click();
        await expect(panel.getByText(/PENDING published schedule/).last()).toBeVisible();
      }
      await panel.getByRole("heading", { name: "Assistant response", exact: true }).last().click();
      await page.screenshot({ path: testInfo.outputPath(`workflow-${index + 1}.png`) });
    }
    await expect(panel).toContainText("Draft only. No rooms reserved.");
  });
});
