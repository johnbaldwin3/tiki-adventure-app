import { test, expect } from "@playwright/test";
import { FRAN, SIGNED_OUT, signIn } from "./auth";

// Fixtures (e2e/mock-supabase.mjs): John & Genny share a bar, Fran is
// John's friend, Sam is a stranger to them all.

test("home links to the family page, which lists every member by bar", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /The family/ }).click();
  await expect(page).toHaveURL(/\/members$/);
  await expect(page.getByRole("heading", { level: 1, name: "The family" })).toBeVisible();

  const bars = page.getByRole("list", { name: "Members by bar" }).locator(":scope > li");
  // My bar first, then my friend's, then everyone else. (Other specs can
  // add members, e.g. someone joining by invite, so don't pin the count.)
  await expect(bars.nth(0)).toHaveAccessibleName("John & Genny");
  await expect(bars.nth(0)).toContainText("Your bar");
  await expect(bars.nth(0)).toContainText("John");
  await expect(bars.nth(0)).toContainText("Genny");
  await expect(bars.nth(0)).toContainText("You");
  await expect(bars.nth(0)).toContainText("Admin");
  await expect(bars.nth(1)).toHaveAccessibleName("Fran");
  await expect(bars.nth(1)).toContainText("Friend");
  await expect(bars.filter({ has: page.getByText("Sam", { exact: true }) })).toHaveCount(1);
  // Names only: no ratings or emails here.
  await expect(page.getByText("Sam's secret")).toHaveCount(0);
  await expect(page.getByText(/@e2e\.test/)).toHaveCount(0);
});

test("a friend sees the whole family too, from their own side", async ({ page }) => {
  await signIn(page, FRAN, "/members");
  const bars = page.getByRole("list", { name: "Members by bar" }).locator(":scope > li");
  await expect(bars.nth(0)).toHaveAccessibleName("Fran");
  await expect(bars.nth(0)).toContainText("You");
  await expect(bars.nth(1)).toHaveAccessibleName("John & Genny");
  await expect(bars.nth(1)).toContainText("Friends");
  await expect(page.getByText("Sam", { exact: true })).toBeVisible();
});

test.describe("signed out", () => {
  test.use({ storageState: SIGNED_OUT });
  test("the family page needs a member", async ({ page }) => {
    await page.goto("/members");
    await expect(page).toHaveURL(/\/login\?next=%2Fmembers/);
  });
});
