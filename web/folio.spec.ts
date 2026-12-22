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

test("Recall and delete an explicit decision", async ({ page }) => {
  const base = process.env.BASE_URL || "http://127.0.0.1:5087";
  await page.goto(base + "/#atlas");
  await page.getByRole("button", { name: "Save decision" }).click();
  const title = "Release checklist " + Date.now();
  await page.getByPlaceholder("Decision title").fill(title);
  await page
    .getByPlaceholder("What did we decide and why?")
    .fill("Verify staging before the release.");
  await page.getByRole("button", { name: "Save to Atlas" }).click();
  await expect(page.getByRole("dialog")).toContainText(title);
  await page.reload();
  await expect(page.getByRole("dialog")).toContainText(title);
  await page.getByLabel("Close", { exact: true }).click();
  const input = page.getByLabel("Question", { exact: true });
  await input.fill(title);
  await input.press("Enter");
  await expect(page.locator(".cite")).toContainText(title);
  await page.locator(".cite").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete decision" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Ask about Atlas" }),
  ).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
});
