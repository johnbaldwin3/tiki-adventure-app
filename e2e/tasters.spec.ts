import { test, expect } from "@playwright/test";

// Fixtures: seed-data/cocktails.json via e2e/mock-supabase.mjs. Other specs
// edit a few ratings in parallel, so this checks structure and links, not
// exact averages.

test("an average tile opens that taster's ratings page", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /John's average/ }).click();
  await expect(page).toHaveURL(/\/tasters\/jb$/);
  await expect(page.getByRole("heading", { level: 1, name: "John's ratings" })).toBeVisible();
});

test("taster page shows preferences, suggestions and a clickable rated list", async ({ page }) => {
  await page.goto("/tasters/gm");
  await expect(page.getByRole("heading", { level: 1, name: "Genny's ratings" })).toBeVisible();
  for (const heading of ["Make something for Genny", "Base spirits", "Styles", "Favorite ingredients", "Every drink Genny's rated"]) {
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  }
  const rated = page.getByRole("list").filter({ has: page.getByText("Genny's rating", { exact: false }) }).last();
  const first = rated.getByRole("link").first();
  const name = (await first.locator("span.font-semibold").first().innerText()).trim();
  await first.click();
  await expect(page).toHaveURL(/\/cocktails\//);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name.replace(/✦ Original/, "").trim());
});

test("uppercase initials redirect, and unknown tasters are not found", async ({ page }) => {
  await page.goto("/tasters/JB");
  await expect(page).toHaveURL(/\/tasters\/jb$/);
  const res = await page.goto("/tasters/zz");
  expect(res?.status()).toBe(404);
});

test("the tile keeps the chosen collection", async ({ page }) => {
  await page.goto("/?c=tiki");
  await page.getByRole("link", { name: /Genny's average/ }).click();
  await expect(page).toHaveURL(/\/tasters\/gm\?c=tiki$/);
  await expect(page.getByText(/Tiki drinks only/)).toBeVisible();
});
