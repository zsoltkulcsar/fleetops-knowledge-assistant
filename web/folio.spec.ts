import { test, expect } from "@playwright/test";

for (const width of [390, 1280]) {
  test("Project boundaries and section links at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.goto(process.env.BASE_URL || "http://127.0.0.1:5087");
    await expect(
      page.getByRole("heading", { name: "Ask about Atlas" }),
    ).toBeVisible();
    if (process.env.CAPTURE)
      await page.screenshot({ path: "../folio-" + width + ".png" });
    const input = page.getByLabel("Question", { exact: true });
    await input.fill("When are production releases?");
    await input.press("Enter");
    await expect(page.getByText(/Tuesdays/)).toBeVisible();
    await page.locator(".cite").click();
    await expect(page.getByRole("dialog")).toContainText("Tuesdays");
    await page.reload();
    await expect(page.getByRole("dialog")).toContainText("Tuesdays");
    await page.getByLabel("Close", { exact: true }).click();
    await page.getByRole("button", { name: "Production releases" }).click();
    await expect(page.getByText(/Tuesdays/)).toBeVisible();
    if (width < 760) await page.getByLabel("Toggle sidebar").click();
    await page.getByLabel("Project", { exact: true }).selectOption("studio");
    await expect(page.getByText(/Tuesdays/)).toHaveCount(0);
    await input.fill("When are production releases?");
    await input.press("Enter");
    await expect(page.getByText(/Fridays/)).toBeVisible();
    await input.fill("What are the API rate limits?");
    await input.press("Enter");
    await expect(page.getByText("Not in the docs.")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}
