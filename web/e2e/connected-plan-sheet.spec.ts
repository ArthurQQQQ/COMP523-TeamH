import { expect, test, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

const mockDirectory = process.env.COMP523_E2E_PLAN_MOCK_DIRECTORY;
const header = "Course Num\tSec\tMeeting pattern\tInstructor\tRoom\tCap\tTODO\tStatus\tTerm";
const table = (cap: number) => [header,
  `421\t001\tTuTh 2:00PM - 3:15PM\tInstructor E\tFB008\t${cap}\t\tIn 25Live\t2026FA`,
  "999\t001\tTuTh 2:00PM - 3:15PM\tInstructor Other\tFB008\t11\t\tDraft\t2031SP",
].join("\n");

async function signIn(page: Page, role: "administrator" | "faculty") {
  await page.goto("/demo");
  await page.getByRole("button", { name: `Continue as demo ${role}`, exact: true }).click();
  await expect(page.getByText(`${role === "administrator" ? "Administrator" : "Faculty"} · Demo`, { exact: true })).toBeVisible();
}

test.describe("connected Plan input and export", () => {
  test.skip(!mockDirectory, "Requires an isolated app with mock Sheets and an explicitly named test directory.");

  test("reviews Sheet edits before import, protects stale previews and exports a subsequent app edit", async ({ page, browser, baseURL }, info) => {
    if (!mockDirectory || !isAbsolute(mockDirectory) || !mockDirectory.includes("comp523-connected-plan.")) throw new Error("Use a task-owned mock directory.");
    const input = join(mockDirectory, "plan-input.tsv");
    const output = join(mockDirectory, "plan-sheet.csv");
    await signIn(page, "administrator");
    await page.goto("/planner?term=2026FA");
    const row = page.getByRole("row").filter({ has: page.getByRole("button", { name: "COMP 421-001", exact: true }) });
    await expect(row).toBeVisible();
    const priorCap = Number(await row.locator("td").nth(5).innerText());
    const initial = priorCap === 18 ? 19 : 18;
    await writeFile(input, table(initial));
    await page.getByRole("button", { name: "Import from sheet…", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Import from the planning sheet" });
    await expect(dialog.getByRole("radio", { name: "Connected Google Sheet" })).toBeChecked();
    await dialog.getByRole("button", { name: "Check rows", exact: true }).click();
    await expect(dialog).toContainText(`cap ${priorCap} -> ${initial}`);
    await expect(dialog).not.toContainText("COMP 999");
    await expect(row.locator("td").nth(5)).toHaveText(String(priorCap));

    const incoming = initial === 19 ? 17 : 19;
    await writeFile(input, table(incoming));
    await dialog.getByRole("button", { name: "Import 1", exact: true }).click();
    await expect(dialog).toContainText("The sheet or the plan changed.");
    await expect(row.locator("td").nth(5)).toHaveText(String(priorCap));
    await dialog.getByRole("button", { name: "Check rows", exact: true }).click();
    await expect(dialog).toContainText(`cap ${priorCap} -> ${incoming}`);
    await page.screenshot({ path: info.outputPath("sheet-import-preview.png") });
    await dialog.getByRole("button", { name: "Import 1", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(row.locator("td").nth(5)).toHaveText(String(incoming));

    await row.getByRole("button", { name: "COMP 421-001", exact: true }).click();
    const edit = page.getByRole("dialog");
    await edit.getByLabel("Cap", { exact: true }).fill("20");
    await edit.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(edit).toBeHidden();
    await expect(row.locator("td").nth(5)).toHaveText("20");
    const records = (await readFile(output, "utf8")).split("\n");
    expect(records.some(row => /^421,1,.*FB008,20,/u.test(row))).toBe(true);
    expect(await readFile(input, "utf8")).toBe(table(incoming));
    await page.screenshot({ path: info.outputPath("plan-app-edit-published.png") });

    const faculty = await browser.newContext({ baseURL });
    try {
      const facultyPage = await faculty.newPage();
      await signIn(facultyPage, "faculty");
      const denied = await faculty.request.post("/api/planner/connected-sheet", { data: { term: "2026FA" } });
      expect(denied.status()).toBe(403);
    } finally { await faculty.close(); }
  });
});
