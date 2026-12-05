import { test, expect } from "@playwright/test";

test("faculty and admin navigation use the mobile bar without a vacant tab column", async ({ page }, info) => {
  test.skip(process.env.COMP523_E2E_ROLE_ACCOUNTS !== "1", "Requires the guarded fictional account preview.");
  await page.setViewportSize({ width: 375, height: 812 });
  for (const account of ["faculty", "administrator"] as const) {
    await page.goto("/demo");
    const signedIn = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/demo/session" && response.request().method() === "POST");
    await page.getByRole("button", { name: `Continue as demo ${account}`, exact: true }).click();
    expect((await signedIn).ok()).toBe(true);
    await expect(page.getByRole("heading", { name: "Room calendar", exact: true })).toBeVisible();
    const navigation = page.getByRole("navigation", { name: "Workspace navigation", exact: true });
    const layout = await navigation.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const tabs = [...element.children].map((child) => { const rect = child.getBoundingClientRect(); return { right: rect.right, height: rect.height }; });
      return { left: bounds.left, width: bounds.width, tabs, overflow: document.documentElement.scrollWidth > innerWidth };
    });
    expect(layout.tabs).toHaveLength(account === "faculty" ? 3 : 4);
    expect(layout.tabs.at(-1)!.right).toBeGreaterThan(layout.left + layout.width * 0.9);
    expect(layout.tabs.every((tab) => tab.height >= 44)).toBe(true);
    expect(layout.overflow).toBe(false);
    await page.screenshot({ path: info.outputPath(`${account}-mobile-calendar.png`) });
  }
});
