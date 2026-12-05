import { expect, type Page } from "@playwright/test";

// Batch CSV proposals are an optional disclosure beneath the primary term planner.
export async function openBatchRoomProposals(page: Page) {
  const disclosure = page.locator("details").filter({ has: page.locator("summary").filter({ hasText: /^Batch room proposals$/ }) });
  await expect(disclosure.locator(":scope > summary")).toBeVisible();
  if (!(await disclosure.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await disclosure.locator(":scope > summary").click();
  }
  await expect(page.getByLabel("Course CSV", { exact: true })).toBeVisible();
}
