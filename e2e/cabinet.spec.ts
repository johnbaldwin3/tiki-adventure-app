import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { GENNY, JOHN, MOCK_URL, signIn, SIGNED_OUT } from "./auth";
import type { Page } from "@playwright/test";

/** Expand a family's <details> (families you own start open). */
async function openFamily(page: Page, family: string) {
  const details = page.locator("details").filter({ has: page.locator("summary", { hasText: `${family} ·` }) });
  if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
}

// Both tests that change shared state run in order, in one worker.
test.describe.configure({ mode: "serial" });

// Start (and restart, on retry) from an empty bar and shopping list. Only in
// the project that mutates them, so it never resets mid-test under another.
test.beforeEach(async ({ request }, testInfo) => {
  if (testInfo.project.name !== "chromium") return;
  const res = await request.post(`${MOCK_URL}/__mock/reset-shared`);
  expect(res.ok()).toBe(true);
});

// The cabinet is one shared bar for the whole app, and the mock keeps writes
// in memory while projects run in parallel. So the test that changes it runs
// in the desktop project only; the mobile project checks read-only views.

test.describe("signed out", () => {
  test.use({ storageState: SIGNED_OUT });
  test("our bar sends you to sign in, then back", async ({ page }) => {
    await page.goto("/cabinet");
    await expect(page).toHaveURL(/\/login\?next=%2Fcabinet$/);
  });
  test("so does pick a drink", async ({ page }) => {
    await page.goto("/pick");
    await expect(page).toHaveURL(/\/login\?next=%2Fpick$/);
  });
  test("so does the edit page", async ({ page }) => {
    await page.goto("/cabinet/edit");
    await expect(page).toHaveURL(/\/login\?next=%2Fcabinet%2Fedit$/);
  });
});

test("stock the bar, see what we can make, and share it between tasters", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet");

  await signIn(page, JOHN, "/cabinet");
  await page.getByRole("link", { name: /^(Edit our bar|Add what we have)$/ }).click();
  await expect(page).toHaveURL(/\/cabinet\/edit$/);
  await expect(page).toHaveTitle(/Edit our bar/);

  // Staples aren't offered; they're assumed on hand.
  await expect(page.getByRole("checkbox", { name: /Lime \/ lime juice/ })).toHaveCount(0);

  // Bottle field appears only once the box is ticked (CSS :has, no JS).
  await openFamily(page, "Rum");
  const navy = page.getByRole("checkbox", { name: /^Navy rum/ });
  const navyBottle = page.locator("#bottle-navy-rum");
  await expect(navyBottle).toBeHidden();
  await navy.check();
  await expect(navyBottle).toBeVisible();
  await navyBottle.fill("  Pusser's   Gunpowder Proof ");

  await openFamily(page, "Juices & purées");
  await page.getByRole("checkbox", { name: /^Pineapple juice/ }).check();
  await openFamily(page, "Other");
  await page.getByRole("checkbox", { name: /^Cream of coconut/ }).check();

  await page.getByRole("button", { name: "Save our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\?saved=1$/);
  await expect(page.getByRole("status")).toContainText("Our bar is saved.");
  await expect(page.getByText("3 ingredients on the shelf · 1 drink ready to make")).toBeVisible();

  const ready = page.getByRole("list", { name: "Ready to make" });
  await expect(ready.getByRole("link", { name: /Painkiller/ })).toBeVisible();

  const shelf = page.getByRole("region", { name: "On the shelf" });
  await expect(shelf.getByText("Pusser's Gunpowder Proof", { exact: true })).toBeVisible();

  // The recipe card knows too.
  await ready.getByRole("link", { name: /Painkiller/ }).click();
  await expect(page).toHaveURL(/\/cocktails\/painkiller$/);
  await expect(page.getByText(/We can make this with what's in our bar/)).toBeVisible();

  await page.goto("/cocktails/zombie");
  await expect(page.getByText(/Missing from our bar:/)).toBeVisible();

  // And the ingredient page.
  await page.goto("/ingredients/navy-rum");
  await expect(page.getByText(/In our bar: Pusser's Gunpowder Proof/)).toBeVisible();

  // John opens the edit page and leaves it open (stale) while Genny edits.
  await page.goto("/cabinet/edit");

  // Genny sees the same shared bar.
  const ctx = await browser.newContext();
  const genny = await ctx.newPage();
  await signIn(genny, GENNY, "/cabinet");
  await expect(genny.getByRole("list", { name: "Ready to make" }).getByRole("link", { name: /Painkiller/ })).toBeVisible();

  // She unticks the pineapple juice; Painkiller drops off and it becomes a "buy next".
  await genny.getByRole("link", { name: "Edit our bar", exact: true }).click();
  await genny.getByRole("checkbox", { name: /^Pineapple juice/ }).uncheck();
  // The bottle she didn't touch is kept.
  await expect(genny.locator("#bottle-navy-rum")).toHaveValue("Pusser's Gunpowder Proof");
  await genny.getByRole("button", { name: "Save our bar" }).click();
  await expect(genny).toHaveURL(/\/cabinet\?saved=1$/);
  await expect(genny.getByText(/2 ingredients on the shelf/)).toBeVisible();
  await expect(genny.getByRole("list", { name: "Ready to make" })).toHaveCount(0);
  await expect(
    genny.getByRole("region", { name: "Buy next" }).getByRole("link", { name: "Pineapple juice", exact: true })
  ).toBeVisible();
  await ctx.close();

  // John's stale form only saves what he changed: adding orgeat doesn't
  // bring back the pineapple juice Genny just removed.
  await openFamily(page, "Syrups");
  await page.getByRole("checkbox", { name: /^Orgeat \(almond\) syrup/ }).check();
  await page.getByRole("button", { name: "Save our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\?saved=1$/);
  await expect(page.getByText(/^3 ingredients on the shelf/)).toBeVisible();
  const shelfNow = page.getByRole("region", { name: "On the shelf" });
  await expect(shelfNow.getByRole("link", { name: "Orgeat (almond) syrup", exact: true })).toBeVisible();
  await expect(shelfNow.getByRole("link", { name: "Pineapple juice", exact: true })).toHaveCount(0);

  // Axe on both signed-in pages.
  for (const path of ["/cabinet", "/cabinet/edit"]) {
    await page.goto(path);
    await expect(page).toHaveTitle(/Equal Parts/);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations, path).toEqual([]);
  }

  // Clean up so reruns start empty.
  await page.goto("/cabinet/edit");
  const owned = await page.locator('input[name="have"]:checked').evaluateAll((els) =>
    els.map((el) => (el as HTMLInputElement).value)
  );
  for (const id of owned) await page.locator(`#have-${id}`).uncheck();
  await page.getByRole("button", { name: "Save our bar" }).click();
  await expect(page.getByText(/0 ingredients on the shelf/)).toBeVisible();
});

test("shopping list: add missing, see what it unlocks, got it, remove", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared shopping list and cabinet");

  await signIn(page, JOHN, "/shopping");
  await expect(page.getByRole("heading", { level: 1, name: "Shopping list" })).toBeVisible();
  await expect(page.getByText(/The list is empty/)).toBeVisible();

  // From a recipe card: add everything it's missing.
  await page.goto("/cocktails/painkiller");
  await expect(page.getByText(/Missing from our bar:/)).toBeVisible();
  await page.getByRole("button", { name: "Add all 3 to shopping list" }).click();
  await expect(page).toHaveURL(/\/cocktails\/painkiller\?shopping=added$/);
  await expect(page.getByRole("status")).toContainText("Added to the shopping list.");
  await expect(page.getByRole("link", { name: /On the shopping list/ })).toBeVisible();

  await page.getByRole("link", { name: /On the shopping list/ }).click();
  await expect(page).toHaveURL(/\/shopping$/);
  await expect(page.getByText(/^3 to buy · would let us make \d+ more drinks?$/)).toBeVisible();
  const list = page.getByRole("list", { name: "To buy" });
  await expect(list.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Navy rum", exact: true }) })).toContainText(
    /With the rest of the list, completes:.*Painkiller/
  );
  await expect(page.getByRole("link", { name: /Search Total Wine for Pusser's/ }).first()).toHaveAttribute(
    "href",
    /totalwine\.com\/search\/all\?text=Pusser/
  );
  await expect(page.getByRole("link", { name: "(864) 283-6049" })).toHaveAttribute("href", "tel:+18642836049");

  // Genny sees the same list.
  const ctx = await browser.newContext();
  const genny = await ctx.newPage();
  await signIn(genny, GENNY, "/shopping");
  await expect(genny.getByText(/^3 to buy/)).toBeVisible();
  await ctx.close();

  // Got it: onto the shelf, off the list.
  await page.getByRole("button", { name: "Got it — add to our bar: Navy rum" }).click();
  await expect(page).toHaveURL(/\/shopping\?shopping=bought$/);
  await expect(page.getByRole("status")).toContainText("Moved to our bar.");
  await expect(page.getByText(/^2 to buy/)).toBeVisible();
  await page.goto("/cabinet");
  await expect(page.getByRole("region", { name: "On the shelf" }).getByRole("link", { name: "Navy rum", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Shopping list \(2\)/ })).toBeVisible();

  // Remove one.
  await page.goto("/shopping");
  await page.getByRole("button", { name: "Remove: Cream of coconut" }).click();
  await expect(page.getByRole("status")).toBeFocused();
  await expect(page.getByText(/^1 to buy/)).toBeVisible();

  // A recipe card offers only what isn't on the list yet.
  await page.goto("/cocktails/painkiller");
  await expect(page.getByRole("button", { name: "Add Cream of coconut to shopping list" })).toBeVisible();

  // From an ingredient page: add, then remove.
  await page.goto("/ingredients/falernum");
  await page.getByRole("button", { name: "Add to shopping list", exact: true }).click();
  await expect(page).toHaveURL(/\/ingredients\/falernum\?shopping=added$/);
  await expect(page.getByRole("link", { name: /On the shopping list/ })).toBeVisible();
  await page.goto("/shopping");
  await expect(page.getByText(/^2 to buy/)).toBeVisible();

  await expect(page).toHaveTitle(/Equal Parts/);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);

  // An ingredient we already have can go on the list too, to buy another.
  await page.goto("/ingredients/navy-rum");
  await expect(page.getByText(/In our bar/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to shopping list", exact: true })).toBeVisible();

  // Clean up so reruns start empty.
  await page.goto("/shopping");
  for (const name of ["Pineapple juice", "Falernum liqueur"]) {
    await page.getByRole("button", { name: `Remove: ${name}` }).click();
    await expect(page).toHaveURL(/shopping=removed/);
  }
  await expect(page.getByText(/The list is empty/)).toBeVisible();
  await page.goto("/cabinet/edit");
  await page.locator("#have-navy-rum").uncheck();
  await page.getByRole("button", { name: "Save our bar" }).click();
  await expect(page.getByText(/^0 ingredients on the shelf/)).toBeVisible();
});

test.describe("signed out (shopping)", () => {
  test.use({ storageState: SIGNED_OUT });
  test("the shopping list sends you to sign in", async ({ page }) => {
    await page.goto("/shopping");
    await expect(page).toHaveURL(/\/login\?next=%2Fshopping$/);
  });
});

test("bottle levels, 'We made this' counting down (and undo), and running-low alerts", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet");
  const row = (name: string) =>
    page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }) });

  await signIn(page, JOHN, "/cabinet/edit");
  for (const [family, box] of [
    ["Rum", /^Navy rum/],
    ["Juices & purées", /^Pineapple juice/],
    ["Other", /^Cream of coconut/],
  ] as const) {
    await openFamily(page, family);
    await page.getByRole("checkbox", { name: box }).check();
  }
  await page.getByRole("button", { name: "Save our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\?saved=1$/);

  await page.getByRole("link", { name: /Bottle levels/ }).click();
  await expect(page).toHaveURL(/\/cabinet\/levels$/);
  await expect(page.getByRole("heading", { level: 1, name: "Bottle levels" })).toBeVisible();

  await row("Navy rum").getByLabel("Bottle size").selectOption("700");
  await row("Navy rum").getByRole("button", { name: "½ full" }).click();
  await expect(page).toHaveURL(/\/cabinet\/levels\?levels=saved&id=navy-rum#level-navy-rum$/);
  await expect(row("Navy rum").getByRole("status")).toHaveText("Saved Navy rum.");
  await expect(row("Navy rum").getByRole("status")).toBeFocused();
  await expect(row("Navy rum")).toContainText("about 350 ml (11 3/4 fl oz) left");

  // A mixer is one total, typed in ounces or ml.
  await row("Pineapple juice").getByLabel("How much we have: unit").selectOption("ml");
  await row("Pineapple juice").getByLabel(/^How much we have \(blank/).fill("1000");
  await row("Pineapple juice").getByRole("button", { name: "Save Pineapple juice" }).click();
  await expect(row("Pineapple juice")).toContainText("about 1000 ml");
  await expect(row("Cream of coconut")).toContainText("Not tracked");
  await expect(page).toHaveTitle(/Equal Parts/);
  const levelsScan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(levelsScan.violations).toEqual([]);

  // Renaming a bottle on the edit page keeps its level.
  await page.goto("/cabinet/edit");
  await page.locator("#bottle-navy-rum").fill("Pusser's Gunpowder Proof");
  await page.getByRole("button", { name: "Save our bar" }).click();
  await page.goto("/cabinet/levels");
  await expect(row("Navy rum")).toContainText("about 350 ml");

  // Make two Painkillers.
  await page.goto("/cocktails/painkiller?serves=2");
  const making = page.getByRole("region", { name: "Making it" });
  await expect(making).toContainText("Counts down our bar: Navy rum 90 ml, Pineapple juice 180 ml.");
  await expect(making).toContainText("Not tracked: Cream of coconut.");
  // A double submit (same form, twice) records once.
  await making.locator("form").filter({ has: page.getByRole("button", { name: "We made this (2 drinks)" }) }).evaluate((f: HTMLFormElement) => {
    f.requestSubmit();
    f.requestSubmit();
  });
  await expect(page).toHaveURL(/\/cocktails\/painkiller\?serves=2&made=[0-9a-f-]{36}#made$/);
  const done = page.getByRole("status").filter({ hasText: "Cheers! Recorded 2 drinks." });
  await expect(done).toBeFocused();
  await expect(done).toContainText("Navy rum: −90 ml, about 260 ml (8 3/4 fl oz) left");
  await expect(done).toContainText("Pineapple juice: −180 ml, about 820 ml");
  await expect(making.getByRole("button", { name: "Made another round (2 drinks)" })).toBeVisible();
  await expect(page).toHaveTitle(/Equal Parts/);
  const cardScan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(cardScan.violations).toEqual([]);

  // Undo puts back exactly what was taken, keeps the servings, and a second undo says so.
  const undoUrl = page.url();
  await making.getByRole("button", { name: "Undo" }).click();
  await expect(page).toHaveURL(/\/cocktails\/painkiller\?serves=2&made=undone#made$/);
  await expect(page.getByRole("status").filter({ hasText: "Undone" })).toBeVisible();
  await page.goto(undoUrl);
  await expect(page.getByRole("status").filter({ hasText: "Cheers" })).toHaveCount(0); // that pour is gone
  await page.goto("/cabinet/levels");
  await expect(row("Navy rum")).toContainText("about 350 ml");

  // Nearly empty -> running low on our bar and the home page, then restock via the shopping list.
  await row("Navy rum").getByRole("button", { name: "Nearly empty" }).click();
  await expect(row("Navy rum")).toContainText("Running low");
  await page.goto("/cabinet");
  const low = page.getByRole("region", { name: /Running low/ });
  await expect(low.getByRole("link", { name: "Navy rum" })).toBeVisible();
  await expect(low).toContainText("about 70 ml");
  await low.getByRole("button", { name: "Add to shopping list: Navy rum" }).click();
  await expect(page.getByRole("link", { name: /Shopping list \(1\)/ })).toBeVisible();
  await page.goto("/");
  await expect(page.getByText(/Running low:\s*Navy rum/)).toBeVisible();

  await page.goto("/shopping");
  const item = page.getByRole("list", { name: "To buy" }).getByRole("listitem").filter({ hasText: "Navy rum" }).first();
  await expect(item).toContainText("Restock — we're running low (about 70 ml");
  await item.locator("summary").click();
  await expect(item.getByLabel("What size?")).toHaveValue("700"); // ours, unless changed
  await item.getByRole("button", { name: "Add to our bar: Navy rum" }).click();
  await expect(page).toHaveURL(/\/shopping\?bought=added/);
  await expect(page.getByText(/The list is empty/)).toBeVisible();
  // The new bottle waits as a spare while the open one still has some left.
  await page.goto("/cabinet/levels");
  await expect(row("Navy rum")).toContainText("about 70 ml");
  await expect(row("Navy rum")).toContainText("Running low · spare ready");
  await expect(row("Navy rum")).toContainText("1 spare on the shelf");
  // Our bar reminds us (and keeps it off the shopping list); home says a spare is ready.
  await page.goto("/cabinet");
  await expect(low).toContainText("We have a spare: open it when this bottle's done.");
  await expect(low.getByRole("button", { name: /Add to shopping list/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Shopping list \(0\)/ })).toBeVisible();
  await page.goto("/");
  await expect(page.getByText(/Running low:\s*Navy rum \(spare ready to open\)/)).toBeVisible();
  // Open the next bottle: full again, no spares left; a stale second tap opens nothing.
  await page.goto("/cabinet");
  const openForm = low.locator("form").filter({ has: page.getByRole("button", { name: /Open the next bottle/ }) });
  await openForm.evaluate((f: HTMLFormElement) => {
    f.requestSubmit();
    f.requestSubmit();
  });
  await expect(page).toHaveURL(/\/cabinet\?spare=(opened|gone)&id=navy-rum#low$/);
  await page.goto("/cabinet/levels");
  await expect(row("Navy rum")).toContainText("about 700 ml");
  await expect(row("Navy rum")).not.toContainText("Running low");
  await expect(row("Navy rum")).not.toContainText("spare");
});

// A 2x2 PNG, enough for the browser to decode and resize.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==",
  "base64"
);

test("scan a bottle (style, size, level) and a receipt into our bar", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet");
  const scan = async (kind: "A bottle" | "A receipt") => {
    await page.goto("/cabinet");
    await page.getByRole("link", { name: /Scan a bottle or receipt/ }).click();
    await expect(page).toHaveURL(/\/cabinet\/scan$/);
    await page.getByText(kind, { exact: true }).click();
    await page.getByLabel("Photo", { exact: true }).setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByRole("img", { name: "The photo you chose" })).toBeVisible();
    await page.getByRole("button", { name: "Read the photo" }).click();
  };
  const axe = async () => {
    await expect(page).toHaveTitle(/Equal Parts/);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(r.violations).toEqual([]);
  };
  const row = (name: string) =>
    page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }) });

  await signIn(page, JOHN, "/cabinet");
  await axe();

  // A bottle.
  await scan("A bottle");
  await expect(page.getByRole("heading", { name: "Check the bottle, then save" })).toBeFocused();
  await expect(page.getByLabel("Bottle", { exact: true })).toHaveValue("Pusser's Gunpowder Proof");
  await expect(page.getByLabel("Style in our catalog")).toHaveValue("navy-rum");
  await expect(page.getByLabel("Bottle size")).toHaveValue("700");
  await expect(page.getByLabel(/How full/)).toHaveValue("60");
  await expect(page.getByText("Dark glass, so the level is a rough guess.")).toBeVisible();
  await axe();
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\/levels\?levels=saved&id=navy-rum#level-navy-rum$/);
  await expect(row("Navy rum")).toContainText("Pusser's Gunpowder Proof");
  await expect(row("Navy rum")).toContainText("about 420 ml");

  // A receipt.
  await scan("A receipt");
  await expect(page.getByRole("heading", { name: "Check the receipt, then add" })).toBeFocused();
  const add = (label: RegExp) => page.getByRole("checkbox", { name: label });
  await expect(add(/Pusser's/)).toBeChecked();
  await expect(add(/Falernum/)).toBeChecked();
  await expect(add(/Coco López/)).toBeChecked();
  await expect(add(/Limes/)).not.toBeChecked(); // a staple, not a bar bottle
  await expect(add(/Bag fee/)).not.toBeChecked();
  // Something we already have: a spare by default, or it can replace ours.
  const already = page.getByRole("group", { name: /We already have this: Pusser's Gunpowder Proof \(about 420 ml/ });
  await expect(already.getByRole("radio", { name: /Add as a spare/ })).toBeChecked();
  await expect(already.getByRole("radio", { name: /Replace the one we have/ })).not.toBeChecked();
  await expect(page.getByText("Bought 2: all of them are counted.")).toBeVisible();
  await axe();
  // Coco López has no size on the receipt: it must be fixed or unticked.
  await page.getByRole("button", { name: "Add ticked items to our bar" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Each ticked item needs what it is and its size." })).toBeFocused();
  await expect(page.getByText("Pick a size, or untick it.")).toBeVisible();
  await expect(page.getByLabel("Size").nth(2)).toHaveAttribute("aria-invalid", "true");
  await add(/Coco López/).uncheck();
  await page.getByRole("button", { name: "Add ticked items to our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\?scanned=2$/);
  await expect(page.getByRole("status").filter({ hasText: "Added 2 bottles from the receipt." })).toBeVisible();
  await page.goto("/cabinet/levels");
  await expect(row("Navy rum")).toContainText("about 420 ml"); // the open bottle is untouched...
  await expect(row("Navy rum")).toContainText("1 spare on the shelf"); // ...and the bought bottle is a spare
  await expect(row("Falernum liqueur")).toContainText("about 750 ml");
  await expect(row("Falernum liqueur")).not.toContainText("spare");

  // Scanning one more of something we have: add it as a spare, or replace the open bottle.
  await scan("A bottle");
  await expect(page.getByRole("radio", { name: /Add as a spare/ })).toBeChecked();
  await expect(page.getByLabel(/How full/)).toHaveCount(0); // a spare is sealed and full
  await axe();
  await page.getByRole("radio", { name: /Replace the one we have/ }).check();
  await expect(page.getByLabel(/How full/)).toHaveValue("60");
  await page.getByRole("radio", { name: /Add as a spare/ }).check();
  await page.getByRole("button", { name: "Add the spare to our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\/levels\?levels=saved&id=navy-rum#level-navy-rum$/);
  await expect(row("Navy rum")).toContainText("about 420 ml");
  await expect(row("Navy rum")).toContainText("2 spares on the shelf");
});

test("type a bottle into our bar (no photo)", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet");
  const row = (name: string) =>
    page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }) });

  await signIn(page, JOHN, "/cabinet");
  // Reachable from the scanner too.
  await page.goto("/cabinet/scan");
  await page.getByRole("button", { name: /No photo\? Type the bottle in instead/ }).click();
  await expect(page.getByRole("heading", { name: "Type in a bottle" })).toBeVisible();

  await page.goto("/cabinet");
  await page.getByRole("link", { name: /Type in a bottle/ }).click();
  await expect(page).toHaveURL(/\/cabinet\/scan\?type=1$/);
  await expect(page.getByRole("heading", { name: "Type in a bottle" })).toBeVisible();

  // Saving needs a style and size.
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Pick what it is and its size, then save." })).toBeFocused();

  // The style is guessed from the name as it's typed.
  await page.getByLabel("Bottle", { exact: true }).fill("Smith & Cross Traditional Jamaica Rum");
  await expect(page.getByLabel("Style in our catalog")).toHaveValue("overproof-aged-pot-rum");
  await expect(page.getByText("Guessed from the name. Change it if it's wrong.")).toBeVisible();
  await expect(page.getByLabel(/How full/)).toHaveValue("100");
  await page.getByLabel("Bottle size").selectOption("750");
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(r.violations).toEqual([]);
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\/levels\?levels=saved&id=overproof-aged-pot-rum#level-overproof-aged-pot-rum$/);
  await expect(row("Overproof aged pot-still rum")).toContainText("Smith & Cross Traditional Jamaica Rum");
  await expect(row("Overproof aged pot-still rum")).toContainText("about 750 ml");
});

test("quicker adds: suggestions and AI fill-in while typing, and barcodes remembered for next time", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet");
  const row = (name: string) =>
    page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }) });

  // Typing suggests catalog brands; a pick fills in the style.
  await signIn(page, JOHN, "/cabinet/scan?type=1");
  await page.getByLabel("Bottle", { exact: true }).fill("hamp");
  const matches = page.getByRole("list", { name: "Matching bottles" });
  await matches.getByRole("button", { name: /^Hampden Estate HLCF Classic/ }).click();
  await expect(page.getByLabel("Bottle", { exact: true })).toHaveValue("Hampden Estate HLCF Classic");
  await expect(page.getByLabel("Style in our catalog")).toHaveValue("overproof-aged-pot-rum");
  await expect(page.getByText("Filled in from a bottle we know.")).toBeVisible();
  await expect(matches).toBeHidden();

  // A bottle the catalog doesn't know: the AI helper fills in name, style and size.
  await page.goto("/cabinet/scan?type=1");
  await page.getByLabel("Bottle", { exact: true }).fill("doorlys 12");
  await page.getByRole("button", { name: "Fill in the rest with AI" }).click();
  await expect(page.getByLabel("Bottle", { exact: true })).toHaveValue("Doorly's 12 Year Old Rum");
  await expect(page.getByLabel("Style in our catalog")).toHaveValue("aged-caribbean-rum");
  await expect(page.getByLabel("Bottle size")).toHaveValue("750");
  await expect(page.getByText("Filled in by the AI helper. Check it before saving.")).toBeVisible();
  await expect(page.getByText("Doorly's also makes a 5 and 8 year; 12 year assumed.")).toBeVisible();
  const lastAsk = await (await page.request.get(`${MOCK_URL}/__mock/last-openrouter`)).json();
  expect(lastAsk.response_format.json_schema.name).toBe("bottle_name");

  // Barcode page, from our bar. No camera in the test browser: type the number.
  await page.goto("/cabinet");
  await page.getByRole("link", { name: /Scan a barcode/ }).click();
  await expect(page).toHaveURL(/\/cabinet\/scan\?barcode=1$/);
  await expect(page.getByRole("heading", { level: 2, name: "Scan a barcode" })).toBeVisible();
  const number = page.getByLabel("Or type the number under the bars");

  // A bad check digit is caught before any lookup.
  await number.fill("012345678906");
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That isn't a valid barcode." })).toBeFocused();

  // Open Food Facts knows this one: name, size and a guessed style.
  await number.fill("0 12345 67890 5");
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByRole("heading", { name: "Check the bottle, then save" })).toBeFocused();
  await expect(page.getByText("Found it on Open Food Facts.")).toBeVisible();
  await expect(page.getByLabel("Bottle", { exact: true })).toHaveValue("Smith & Cross Traditional Jamaica Rum");
  await expect(page.getByLabel("Style in our catalog")).toHaveValue("overproof-aged-pot-rum");
  await expect(page.getByLabel("Bottle size")).toHaveValue("750");
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(r.violations).toEqual([]);
  await page.getByLabel(/How full/).fill("50");
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\/levels\?levels=saved&id=overproof-aged-pot-rum/);
  await expect(row("Overproof aged pot-still rum")).toContainText("Smith & Cross Traditional Jamaica Rum");

  // The next scan of that barcode is ours: instant, with the saved details.
  await page.goto("/cabinet/scan?barcode=1");
  await page.getByLabel("Or type the number under the bars").fill("012345678905");
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByText("someone in Equal Parts has scanned this bottle before")).toBeVisible();
  await expect(page.getByLabel("Bottle", { exact: true })).toHaveValue("Smith & Cross Traditional Jamaica Rum");
  // ...and it's suggested while typing, with its size.
  await page.goto("/cabinet/scan?type=1");
  await page.getByLabel("Bottle", { exact: true }).fill("smith");
  await expect(
    page.getByRole("list", { name: "Matching bottles" }).getByRole("button", { name: /Smith & Cross Traditional Jamaica Rum.*750 ml.*scanned before/ })
  ).toBeVisible();

  // Only UPCitemdb knows this one, and the catalog can't guess its style: ask the AI helper.
  await page.goto("/cabinet/scan?barcode=1");
  await page.getByLabel("Or type the number under the bars").fill("036000291452");
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByText("Found it in a product database (UPCitemdb).")).toBeVisible();
  await expect(page.getByLabel("Bottle", { exact: true })).toHaveValue("Plantation O.F.T.D. Overproof Rum");
  await expect(page.getByLabel("Bottle size")).toHaveValue("1000");
  await page.getByRole("button", { name: "Fill in the rest with AI" }).click();
  await expect(page.getByLabel("Style in our catalog")).toHaveValue("overproof-aged-pot-rum");

  // Nobody knows this one: snap the label, the AI helper reads it, and the barcode is saved with it.
  await page.goto("/cabinet/scan?barcode=1");
  await page.getByLabel("Or type the number under the bars").fill("5010327000176");
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByRole("heading", { name: "New barcode: snap the bottle" })).toBeFocused();
  await expect(page.getByText("A receipt", { exact: true })).toBeHidden(); // a bottle, not a receipt
  await page.getByLabel("Photo of the bottle's label").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Read the photo" }).click();
  await expect(page.getByRole("heading", { name: "Check the bottle, then save" })).toBeFocused();
  await expect(page.getByLabel("Bottle", { exact: true })).toHaveValue("Pusser's Gunpowder Proof");
  await expect(page.getByText("Barcode 5010327000176 is saved with this bottle")).toBeVisible();
  const photoAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(photoAxe.violations).toEqual([]);
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\/levels\?levels=saved&id=navy-rum/);
  // The next scan needs no AI.
  await page.goto("/cabinet/scan?barcode=1");
  await page.getByLabel("Or type the number under the bars").fill("5010327000176");
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByText("someone in Equal Parts has scanned this bottle before")).toBeVisible();
  await expect(page.getByLabel("Bottle", { exact: true })).toHaveValue("Pusser's Gunpowder Proof");
  await expect(page.getByLabel("Style in our catalog")).toHaveValue("navy-rum");
  await expect(page.getByLabel("Bottle size")).toHaveValue("700");

  // ...or type its name instead.
  await page.goto("/cabinet/scan?barcode=1");
  await page.getByLabel("Or type the number under the bars").fill("4006040052302");
  await page.getByRole("button", { name: "Look up" }).click();
  await page.getByRole("button", { name: "Type its name instead" }).click();
  await expect(page.getByRole("heading", { name: "New barcode: type the bottle's name" })).toBeVisible();
  await page.getByLabel("Bottle", { exact: true }).fill("Wray & Nephew Overproof");
  await page.getByLabel("Style in our catalog").selectOption("overproof-aged-pot-rum");
  await page.getByLabel("Bottle size").selectOption("1000");
  // We already have that style (Smith & Cross, above): it goes in as a spare, and its barcode is still remembered.
  await page.getByRole("button", { name: "Add the spare to our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\/levels\?levels=saved&id=overproof-aged-pot-rum/);
  await page.goto("/cabinet/scan?barcode=1");
  await page.getByLabel("Or type the number under the bars").fill("4006040052302");
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByLabel("Bottle", { exact: true })).toHaveValue("Wray & Nephew Overproof");
});

test("barcodes: optional when typing a bottle in, and added, changed or cleared on any bottle", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet");
  const lookUp = async (code: string) => {
    await page.goto("/cabinet/scan?barcode=1");
    await page.getByLabel("Or type the number under the bars").fill(code);
    await page.getByRole("button", { name: "Look up" }).click();
  };

  // Typing a bottle in: a mistyped barcode is caught; a good one is saved with it.
  await signIn(page, JOHN, "/cabinet/scan?type=1");
  await page.getByLabel("Bottle", { exact: true }).fill("Pusser's Gunpowder Proof");
  await page.getByLabel("Style in our catalog").selectOption("navy-rum");
  await page.getByLabel("Bottle size").selectOption("700");
  await page.getByLabel("Barcode").fill("5010327000175");
  await page.getByLabel("Barcode").blur();
  await expect(page.getByText("That isn't a valid barcode.")).toBeVisible();
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That barcode isn't valid." })).toBeFocused();
  await page.getByLabel("Barcode").fill("5010327000176");
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\/levels\?levels=saved&id=navy-rum/);
  await lookUp("5010327000176");
  await expect(page.getByText("someone in Equal Parts has scanned this bottle before")).toBeVisible();

  // Its edit page shows the barcode; renaming the bottle keeps the barcode in step.
  await page.goto("/cabinet/bottle/navy-rum");
  await expect(page.getByLabel("Barcode")).toHaveValue("5010327000176");
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(axe.violations).toEqual([]);
  await page.getByLabel(/Which bottle/).fill("Pusser's Gunpowder Proof Navy Rum");
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=saved&id=navy-rum$/);
  await lookUp("5010327000176");
  await expect(page.getByLabel("Bottle", { exact: true })).toHaveValue("Pusser's Gunpowder Proof Navy Rum");

  // A bad one is refused; changing it takes the old one off.
  await page.goto("/cabinet/bottle/navy-rum");
  await page.getByLabel("Barcode").fill("123");
  await page.getByLabel("Barcode").blur();
  await expect(page.getByText("That isn't a valid barcode.")).toBeVisible();
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That barcode isn't valid." })).toBeVisible();
  await page.getByLabel("Barcode").fill("0 12345 67890 5");
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=saved&id=navy-rum$/);
  await page.goto("/cabinet/bottle/navy-rum");
  await expect(page.getByLabel("Barcode")).toHaveValue("0012345678905");
  await lookUp("5010327000176");
  await expect(page.getByRole("heading", { name: "New barcode: snap the bottle" })).toBeFocused();

  // Clearing it takes it off.
  await page.goto("/cabinet/bottle/navy-rum");
  await page.getByLabel("Barcode").fill("");
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=saved&id=navy-rum$/);
  await page.goto("/cabinet/bottle/navy-rum");
  await expect(page.getByLabel("Barcode")).toHaveValue("");
});

test("bought it: add one or more bottles from the shelf, the ingredient page and the bottle page", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet and shopping list");
  const axe = async () => {
    await expect(page).toHaveTitle(/Equal Parts/);
    const scan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(scan.violations).toEqual([]);
  };

  await signIn(page, JOHN, "/cabinet/edit");
  await openFamily(page, "Rum");
  await page.getByRole("checkbox", { name: /^Navy rum/ }).check();
  await page.getByRole("button", { name: "Save our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\?saved=1$/);

  // Something we have can go on the shopping list, from its shelf row, and it shows there.
  const row = page.locator("#shelf-navy-rum");
  const add = page.getByRole("button", { name: "Add to our bar: Navy rum" });
  await row.getByRole("button", { name: "Add to shopping list: Navy rum" }).click();
  await expect(page).toHaveURL(/\/cabinet\?at=navy-rum&shopping=added#shelf-navy-rum$/);
  await expect(row.getByRole("status")).toContainText("Added to the shopping list.");
  await expect(page.getByRole("link", { name: /Shopping list \(1\)/ })).toBeVisible();
  await page.goto("/shopping");
  await expect(page.getByRole("list", { name: "To buy" })).toContainText("Another bottle — we have this already.");

  // The first tap only asks; Cancel adds nothing.
  await page.goto("/cabinet");
  await expect(add).toBeHidden();
  await row.locator("summary").click();
  await expect(add).toBeVisible();
  await axe();
  await row.locator("summary", { hasText: "Cancel" }).click();
  await expect(add).toBeHidden();
  await expect(row).not.toContainText("spare");

  // Three at once; a double submit counts them once. It comes off the shopping list.
  await row.locator("summary").click();
  await row.getByLabel("How many bottles?").selectOption("3");
  // We never said what size ours is, so it has to be picked.
  await add.click();
  await expect(page).toHaveURL(/\/cabinet$/);
  await row.getByLabel("What size?").selectOption("750");
  await row.locator("details form").evaluate((f: HTMLFormElement) => {
    f.requestSubmit();
    f.requestSubmit();
  });
  await expect(row).toContainText("+ 3 spares");
  await expect(page).toHaveURL(/\/cabinet\?at=navy-rum&bought=(added|changed)&id=navy-rum/);
  await expect(add).toBeHidden();
  await expect(page.getByRole("link", { name: /Shopping list \(0\)/ })).toBeVisible();

  // The ingredient page has both buttons.
  await page.goto("/ingredients/navy-rum");
  await expect(page.getByRole("button", { name: "Add to shopping list", exact: true })).toBeVisible();
  await page.locator("summary", { hasText: "Bought it" }).click();
  await page.getByLabel("What size?").selectOption("750");
  await add.click();
  await expect(page).toHaveURL(/\/ingredients\/navy-rum\?bought=added&id=navy-rum&count=1$/);
  await expect(page.getByRole("status")).toContainText("Added 1 bottle of Navy rum. 4 spares on the shelf now.");
  await expect(page.getByRole("status")).toBeFocused();
  await expect(page.getByRole("region", { name: "In our bar" })).toContainText("+ 4 spares");
  await axe();

  // So does the bottle page. Ours is finished with no spares: the first new one is the open bottle.
  await page.goto("/cabinet/bottle/navy-rum");
  await expect(page.getByRole("button", { name: "Add to shopping list", exact: true })).toBeVisible();
  await page.getByLabel(/How much is left/).fill("0");
  await page.getByRole("spinbutton", { name: /Spare bottles/ }).fill("0");
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=saved&id=navy-rum$/);
  await page.goto("/cabinet/bottle/navy-rum");
  await page.locator("summary", { hasText: "Bought it" }).click();
  await page.getByLabel("How many bottles?").selectOption("2");
  await add.click();
  await expect(page.getByRole("status")).toContainText("Ours was finished, so a new one is open and full. 1 spare on the shelf now.");
  await expect(page.getByLabel(/How much is left/)).toHaveValue("100");
  await expect(page.getByRole("spinbutton", { name: /Spare bottles/ })).toHaveValue("1");
  await axe();
});

test("bought it in another size: its own barcode, its own size when opened, and sizes in ounces", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet and barcodes");
  const self = "/cabinet/bottle/navy-rum";
  const add = page.getByRole("button", { name: "Add to our bar: Navy rum" });
  const saveBottle = page.getByRole("button", { name: "Save this bottle" });
  const buy = async (size: string, barcode?: string) => {
    await page.goto(self);
    await page.locator("summary", { hasText: "Bought it" }).click();
    await page.getByLabel("What size?").selectOption(size);
    if (barcode) await page.getByLabel(/^Barcode for the/).fill(barcode);
    await add.click();
  };

  // A 750 ml bottle with its barcode, nearly gone.
  await signIn(page, JOHN, "/cabinet/scan?type=1");
  await page.getByLabel("Bottle", { exact: true }).fill("Size Test Rum");
  await page.getByLabel("Style in our catalog").selectOption("navy-rum");
  await page.getByLabel("Bottle size").selectOption("750");
  await page.getByLabel("Barcode").fill("4006381333931");
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\/levels\?levels=saved&id=navy-rum/);

  // Same size: no barcode asked. Another size: it is, and the 750 ml one is refused.
  await page.goto(self);
  await page.locator("summary", { hasText: "Bought it" }).click();
  await expect(page.getByLabel("What size?")).toHaveValue("750");
  await expect(page.getByLabel(/^Barcode for the/)).toHaveCount(0);
  await page.getByLabel("What size?").selectOption("1000");
  await expect(page.getByLabel("Barcode for the 1 L bottle")).toBeVisible();
  await expect(page).toHaveTitle(/Equal Parts/);
  const scan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(scan.violations).toEqual([]);
  await buy("1000", "4006381333931");
  await expect(page.getByRole("alert").filter({ hasText: "already saved for a different bottle or size" })).toBeFocused();
  await expect(page.getByRole("spinbutton", { name: /Spare bottles/ })).toHaveValue("0");
  await buy("1000", "5901234123457");
  await expect(page.getByRole("status")).toContainText("Added 1 bottle of Navy rum. 1 spare (1 L) on the shelf now.");
  // The open 750 ml bottle keeps its own barcode, and the 1 L one is known now.
  await expect(page.getByLabel("Barcode", { exact: true })).toHaveValue("4006381333931");
  await page.goto(self);
  await page.locator("summary", { hasText: "Bought it" }).click();
  await page.getByLabel("What size?").selectOption("1000");
  await expect(page.getByLabel(/^Barcode for the/)).toHaveCount(0);

  // A spare added by mistake comes off again on this screen, by size; a double submit takes one.
  await buy("750");
  const spares = page.getByRole("list", { name: "Spare bottles" });
  await expect(spares.getByRole("listitem")).toHaveText([/1 × 1 L, sealed/, /1 × 750 ml, sealed/]);
  await spares.locator("form").nth(1).evaluate((f: HTMLFormElement) => {
    f.requestSubmit();
    f.requestSubmit();
  });
  await expect(page).toHaveURL(/spare=(removed|changed)&id=navy-rum$/);
  await expect(spares.getByRole("listitem")).toHaveText([/1 × 1 L, sealed/]);
  await expect(page.getByRole("spinbutton", { name: /Spare bottles/ })).toHaveValue("1");
  const removeScan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(removeScan.violations).toEqual([]);

  // Opening it: the open bottle is 1 L, full, with the 1 L barcode.
  await page.getByRole("button", { name: "Open the next bottle (1 L)" }).click();
  await expect(page).toHaveURL(/spare=opened/);
  await page.goto(self);
  await expect(page.getByLabel("Bottle size")).toHaveValue("1000");
  await expect(page.getByLabel(/How much is left/)).toHaveValue("100");
  await expect(page.getByLabel("Barcode", { exact: true })).toHaveValue("5901234123457");

  // Changing the size on the edit page leaves that barcode with its size and asks for a new one. Ounces work too.
  await page.getByLabel("Bottle size").selectOption({ label: "32 oz" });
  await saveBottle.click();
  await expect(page.getByRole("status")).toContainText("Its old barcode is for the old size, so it needs a new one.");
  await expect(page.getByRole("region", { name: "On the shelf" })).toContainText("about 32 fl oz (945 ml) left");
  await page.goto(self);
  await expect(page.getByLabel("Barcode", { exact: true })).toHaveValue("");
  await page.goto("/cabinet/scan?barcode=1");
  await page.getByLabel("Or type the number under the bars").fill("5901234123457");
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByLabel("Bottle size")).toHaveValue("1000");
});

test("mixers: every purchase adds to one total, in ounces or ml; and sizes can be typed", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet and shopping list");
  const axe = async () => {
    await expect(page).toHaveTitle(/Equal Parts/);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(r.violations).toEqual([]);
  };
  const add = page.getByRole("button", { name: "Add to our bar: Pineapple juice" });

  // Not in our bar yet: bought from the shopping list as a 24-pack; a double submit counts once.
  await signIn(page, JOHN, "/ingredients/pineapple-juice");
  await page.getByRole("button", { name: "Add to shopping list", exact: true }).click();
  await expect(page.getByRole("status")).toBeVisible();
  await page.goto("/shopping");
  await page.locator("summary", { hasText: "Bought it" }).click();
  await page.getByLabel("How many (cans, cartons, bottles)?").fill("24");
  await page.getByLabel("What size is each?").selectOption({ label: "8 oz" });
  await expect(page.getByText("Adds 192 fl oz (5688 ml) to what we have.")).toBeVisible();
  await axe();
  await page.locator("details form").evaluate((f: HTMLFormElement) => {
    f.requestSubmit();
    f.requestSubmit();
  });
  await expect(page.getByText(/The list is empty/)).toBeVisible();
  await page.goto("/cabinet");
  const shelf = page.locator("#shelf-pineapple-juice");
  await expect(shelf).toContainText("about 192 fl oz (5690 ml) left");
  await expect(shelf).not.toContainText("spare");

  // A big carton next: added on top, no spares.
  await shelf.locator("summary").click();
  await shelf.getByLabel("What size is each?").selectOption({ label: "46 oz" });
  await add.click();
  await expect(shelf.getByRole("status")).toContainText("Added 1 × 46 oz of Pineapple juice. Now about 238 fl oz (7050 ml) left.");

  // Typed in as another bottle: adds up too.
  await page.goto("/cabinet/scan?type=1");
  await page.getByLabel("Style in our catalog").selectOption("pineapple-juice");
  await expect(page.getByRole("radio", { name: "Add to what we have" })).toBeChecked();
  await page.getByLabel(/^How many/).fill("2");
  await page.getByLabel("Bottle size").selectOption("1000");
  await axe();
  await page.getByRole("button", { name: "Add to our bar" }).click();
  await expect(page).toHaveURL(/levels=saved&id=pineapple-juice/);
  const row = page.locator("#level-pineapple-juice");
  await expect(row).toContainText("about 9050 ml");

  // The total can be corrected, and low goes by the total.
  await page.goto("/cabinet/bottle/pineapple-juice");
  await expect(page.getByLabel(/Spare bottles/)).toHaveCount(0);
  await page.getByLabel("How much we have in all: unit").selectOption("oz");
  await page.getByLabel(/^How much we have in all \(blank/).fill("6");
  await axe();
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page.getByRole("region", { name: /Running low/ })).toContainText("Pineapple juice");

  // A size that isn't listed can be typed, and is remembered for that bottle.
  await page.goto("/cabinet/scan?type=1");
  await page.getByLabel("Style in our catalog").selectOption("orange-bitters");
  await page.getByLabel("Bottle size").selectOption("Other size…");
  await page.getByLabel("Other size: amount").fill("3");
  await axe();
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page).toHaveURL(/levels=saved&id=orange-bitters/);
  await expect(page.locator("#level-orange-bitters")).toContainText("about 3 fl oz (90 ml) left");
  await expect(page.locator("#level-orange-bitters").getByLabel("Bottle size").locator("option:checked")).toHaveText("3 oz");
});

test("Angostura is a bottle we track, like any other bitters", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet");
  await signIn(page, JOHN, "/cabinet/scan?type=1");
  await page.getByLabel("Bottle", { exact: true }).fill("Angostura Aromatic");
  await page.getByLabel("Style in our catalog").selectOption("angostura-bitters");
  await page.getByLabel("Bottle size").selectOption({ label: "4 oz" });
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page).toHaveURL(/levels=saved&id=angostura-bitters/);
  await expect(page.locator("#level-angostura-bitters")).toContainText("about 4 fl oz (120 ml) left");
  await page.goto("/ingredients/angostura-bitters");
  await expect(page.getByText(/In our bar: Angostura Aromatic/)).toBeVisible();
  await expect(page.getByText("Staple: assumed always on hand")).toHaveCount(0);
});

test("edit one bottle (style, name, size, level), remove it, and clear the whole bar", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet");

  await signIn(page, JOHN, "/cabinet/edit");
  for (const [family, box] of [
    ["Rum", /^Navy rum/],
    ["Juices & purées", /^Pineapple juice/],
  ] as const) {
    await openFamily(page, family);
    await page.getByRole("checkbox", { name: box }).check();
  }
  await page.getByRole("button", { name: "Save our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\?saved=1$/);

  // Edit Navy rum from the shelf: name, size and a typed level.
  const shelf = page.getByRole("region", { name: "On the shelf" });
  await shelf.getByRole("link", { name: "Edit Navy rum" }).click();
  await expect(page).toHaveURL(/\/cabinet\/bottle\/navy-rum$/);
  await expect(page.getByRole("heading", { level: 1, name: "Navy rum" })).toBeVisible();
  await page.getByLabel(/Which bottle/).fill("Pusser's Gunpowder Proof");
  await page.getByLabel("Bottle size").selectOption("700");
  await page.getByLabel(/How much is left/).fill("40");
  await expect(page).toHaveTitle(/Equal Parts/);
  const scan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(scan.violations).toEqual([]);
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=saved&id=navy-rum$/);
  await expect(page.getByRole("status")).toHaveText("Saved Navy rum.");
  await expect(shelf).toContainText("Pusser's Gunpowder Proof");
  await expect(shelf).toContainText("about 280 ml");

  // Spare bottles: counted on the shelf, and one can be opened from here.
  await page.goto("/cabinet/bottle/navy-rum");
  await page.getByRole("spinbutton", { name: /Spare bottles/ }).fill("2");
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=saved&id=navy-rum$/);
  await expect(shelf).toContainText("+ 2 spares");
  await page.goto("/cabinet/bottle/navy-rum");
  await expect(page.getByText("Plus 2 spares, sealed, on the shelf.")).toBeVisible();
  await page.getByRole("button", { name: /Open the next bottle/ }).click();
  await expect(page).toHaveURL(/\/cabinet\/bottle\/navy-rum\?spare=opened&id=navy-rum$/);
  await expect(page.getByRole("status")).toContainText("Opened the next bottle of Navy rum.");
  await expect(page.getByText("about 700 ml")).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: /Spare bottles/ })).toHaveValue("1");
  // Back to the bottle we were checking below (40% of 700 ml, no spares).
  await page.getByLabel(/How much is left/).fill("40");
  await page.getByRole("spinbutton", { name: /Spare bottles/ }).fill("0");
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=saved&id=navy-rum$/);
  await expect(shelf).not.toContainText("spare");

  // A bad level is refused; moving to a style already on the shelf is too.
  await page.goto("/cabinet/bottle/navy-rum");
  await expect(page.getByLabel(/How much is left/)).toHaveValue("40");
  await page.getByLabel(/How much is left/).evaluate((el: HTMLInputElement) => {
    el.type = "text";
    el.value = "lots";
  });
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "needs a number" })).toContainText("needs a number from 0 to 100");
  await page.getByLabel("What it is").selectOption("pineapple-juice");
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "already on our shelf" })).toContainText("Pineapple juice is already on our shelf");

  // Change what it is: the bottle moves, keeping its name and level.
  await page.getByLabel("What it is").selectOption("dark-rum");
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=saved&id=dark-rum$/);
  await expect(shelf.getByRole("link", { name: "Navy rum", exact: true })).toHaveCount(0);
  await shelf.getByRole("link", { name: "Edit Dark / black rum" }).click();
  await expect(page.getByLabel(/Which bottle/)).toHaveValue("Pusser's Gunpowder Proof");

  // Nothing in the list fits? Make a new style right there (it needs a group).
  await page.getByText("Not in the list? Make a new style").click();
  await page.getByLabel("New style name").fill("Smoked pineapple liqueur");
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Pick a group" })).toBeVisible();
  await page.getByLabel("New style name").fill("Smoked pineapple liqueur");
  await page.getByLabel("Group it under").selectOption("Liqueurs");
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=saved&id=custom-smoked-pineapple-liqueur$/);
  await expect(page.getByRole("status")).toHaveText("Saved Smoked pineapple liqueur.");
  await shelf.getByRole("link", { name: "Edit Smoked pineapple liqueur" }).click();
  await expect(page.getByLabel(/Which bottle/)).toHaveValue("Pusser's Gunpowder Proof");
  await expect(page.getByLabel("What it is")).toHaveValue("custom-smoked-pineapple-liqueur");
  await expect(page.getByLabel("What it is").locator("optgroup[label='Liqueurs'] option", { hasText: "Smoked pineapple liqueur" })).toHaveCount(1);

  // Remove it.
  await page.getByRole("button", { name: /^Remove .* from our bar$/ }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=removed&id=custom-smoked-pineapple-liqueur$/);
  await expect(page.getByText(/^1 ingredient on the shelf/)).toBeVisible();

  // Clear everything, after a confirm step that can be backed out of.
  await page.getByRole("link", { name: "Clear our bar and start fresh" }).click();
  await expect(page).toHaveURL(/\/cabinet\/clear$/);
  await expect(page.getByText(/takes all 1 bottle off our shelf/)).toBeVisible();
  await page.getByRole("link", { name: "Keep our bar" }).click();
  await expect(page.getByText(/^1 ingredient on the shelf/)).toBeVisible();
  await page.goto("/cabinet/clear");
  await page.getByRole("button", { name: "Yes, clear our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\?cleared=1$/);
  await expect(page.getByRole("status")).toContainText("Our bar is cleared.");
  await expect(page.getByText(/^0 ingredients on the shelf/)).toBeVisible();
});

test("add a bottle under a new style when nothing in the list fits", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet");
  const row = (name: string) =>
    page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }) });

  await signIn(page, JOHN, "/cabinet/scan?type=1");
  await page.getByLabel("Bottle", { exact: true }).fill("Nonna's walnut nocino");
  await page.getByRole("button", { name: "Not in the list? Make a new style" }).click();
  await expect(page.getByLabel("New style name")).toBeFocused();
  await page.getByLabel("New style name").fill("Nocino");
  await page.getByLabel("Group it under").selectOption("Liqueurs");
  await page.getByLabel("Bottle size").selectOption("500");
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(r.violations).toEqual([]);
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\/levels\?levels=saved&id=custom-nocino#level-custom-nocino$/);
  await expect(row("Nocino")).toContainText("Nonna's walnut nocino");

  // Typing a name we already have reuses that style instead of making a twin.
  await page.goto("/cabinet/scan?type=1");
  await page.getByLabel("Bottle", { exact: true }).fill("Some other nocino");
  await page.getByRole("button", { name: "Not in the list? Make a new style" }).click();
  await page.getByLabel("New style name").fill("  NOCINO ");
  await page.getByLabel("Bottle size").selectOption("750");
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page).toHaveURL(/id=custom-nocino#level-custom-nocino$/);
  await expect(row("Nocino")).toContainText("Some other nocino");

  // It's in the list for the next bottle, and on its own page.
  await page.goto("/cabinet/scan?type=1");
  await expect(page.getByLabel("Style in our catalog").locator("option", { hasText: "Nocino" })).toHaveCount(1);
  await page.goto("/ingredients/custom-nocino");
  await expect(page.getByRole("heading", { level: 1, name: "Nocino" })).toBeVisible();

  // Tidy up for the other tests.
  await page.goto("/cabinet/bottle/custom-nocino");
  await page.getByRole("button", { name: /^Remove .* from our bar$/ }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=removed&id=custom-nocino$/);
});

test("a bottle that also counts as another style: added, made, edited", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet");
  const axe = async () =>
    expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations).toEqual([]);

  // Brooklyn Burro needs light gold rum, ginger syrup, pineapple juice and Angostura.
  await signIn(page, JOHN, "/cabinet/edit");
  for (const [family, id] of [["Syrups", "ginger-syrup"], ["Juices & purées", "pineapple-juice"], ["Bitters", "angostura-bitters"]] as const) {
    await openFamily(page, family);
    await page.locator(`#have-${id}`).check();
  }
  await page.getByRole("button", { name: "Save our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\?saved=1$/);
  await page.goto("/cocktails/brooklyn-burro");
  await expect(page.getByText(/^Missing from our bar/)).toContainText("Light gold rum");

  // Add an aged rum that's also fine as a light gold rum.
  await page.goto("/cabinet/scan?type=1");
  await page.getByLabel("Bottle", { exact: true }).fill("Flor de Caña 7");
  await page.getByLabel("Style in our catalog").selectOption("aged-caribbean-rum");
  await page.getByLabel("Also counts as, style 1").selectOption("light-gold-rum");
  await page.getByLabel("Also counts as, style 2").selectOption("dark-rum");
  // Not offered twice, nor its own style.
  await expect(page.getByLabel("Also counts as, style 3").locator('option[value="light-gold-rum"], option[value="aged-caribbean-rum"]')).toHaveCount(0);
  await page.getByLabel("Bottle size").selectOption("750");
  await axe();
  await page.getByRole("button", { name: "Save to our bar" }).click();
  await expect(page).toHaveURL(/id=aged-caribbean-rum#level-aged-caribbean-rum$/);

  // It makes the drink, the card says so, and the drink pours from it.
  await page.goto("/cabinet");
  await expect(page.getByRole("list", { name: "Ready to make" })).toContainText("Brooklyn Burro");
  const shelf = page.getByRole("region", { name: "On the shelf" });
  await expect(shelf).toContainText("Also counts as Light gold rum, Dark / black rum");
  await page.goto("/cocktails/brooklyn-burro");
  await expect(page.getByText(/We can make this with what's in/)).toBeVisible();
  await expect(page.getByText("From our bar: Flor de Caña 7 for the Light gold rum.")).toBeVisible();
  await axe();
  await page.getByRole("button", { name: "We made this (1 drink)" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cheers!" })).toContainText(/Aged Caribbean rum.*−\d/);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText(/Undone/)).toBeVisible();
  await page.goto("/ingredients/light-gold-rum");
  await expect(page.getByRole("region", { name: "In our bar" })).toContainText("Flor de Caña 7");
  await expect(page.getByRole("region", { name: "In our bar" })).toContainText("Also counts as this");

  // Replacing it starts from what ours counts as; a spare doesn't ask.
  await page.goto("/cabinet/scan?type=1");
  await page.getByLabel("Style in our catalog").selectOption("aged-caribbean-rum");
  await expect(page.getByLabel("Also counts as, style 1")).toHaveCount(0);
  await page.getByRole("radio", { name: /Replace the one we have/ }).check();
  await expect(page.getByLabel("Also counts as, style 1")).toHaveValue("light-gold-rum");

  // Take it off again on the edit page: the drink is no longer makeable.
  await page.goto("/cabinet/bottle/aged-caribbean-rum");
  await expect(page.getByLabel("Also counts as, style 2")).toHaveValue("dark-rum");
  await page.getByLabel("Also counts as, style 1").selectOption("");
  await axe();
  await page.getByRole("button", { name: "Save this bottle" }).click();
  await expect(page).toHaveURL(/\/cabinet\?bottle=saved&id=aged-caribbean-rum$/);
  await expect(shelf).toContainText("Also counts as Dark / black rum");
  await page.goto("/cocktails/brooklyn-burro");
  await expect(page.getByText(/^Missing from our bar/)).toContainText("Light gold rum");
});

test("pick a drink: ready first, then near-misses, with filters and a random pick", async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "mutates the shared cabinet and shopping list");

  // Stock the bar: Painkiller, Jungle Bird and Garibaldi are ready, Royal Hawaiian needs gin.
  await signIn(page, JOHN, "/cabinet/edit");
  for (const family of ["Rum", "Juices & purées", "Other", "Syrups", "Amari, aperitivi & absinthe"]) await openFamily(page, family);
  for (const id of ["navy-rum", "dark-rum", "pineapple-juice", "cream-of-coconut", "rich-sugar-syrup", "orgeat-syrup", "italian-red-bitter"]) {
    await page.locator(`#have-${id}`).check();
  }
  await page.getByRole("button", { name: "Save our bar" }).click();
  await expect(page).toHaveURL(/\/cabinet\?saved=1$/);

  // Linked from the bar.
  await page.getByRole("link", { name: /Pick a drink/ }).click();
  await expect(page).toHaveURL(/\/pick$/);
  await expect(page).toHaveTitle(/Pick a drink/);
  await expect(page.getByText("3 drinks we can make right now, favourites first.")).toBeVisible();

  // Our best-rated first; the untried Garibaldi counts as our average (above Jungle Bird's 8.14).
  const now = page.getByRole("list", { name: "Make it now" });
  await expect(now.getByRole("link")).toHaveText(["Painkiller ›", "Garibaldi ›", "Jungle Bird ›"]);
  const oneAway = page.getByRole("list", { name: "One bottle away" });
  const royal = oneAway.getByRole("listitem").filter({ has: page.getByRole("link", { name: /Royal Hawaiian/ }) });
  await expect(royal).toContainText("Need: London dry gin");
  await expect(page.getByRole("region", { name: /Two bottles away/ })).toBeVisible();

  // A random pick, from the ready drinks only.
  await page.getByRole("button", { name: "Pick one for us" }).click();
  await expect(page.getByRole("status").getByRole("link", { name: /^(Painkiller|Jungle Bird|Garibaldi)$/ })).toBeVisible();
  await page.getByRole("button", { name: "Pick another" }).click();
  await expect(page.getByRole("status").getByRole("link", { name: /^(Painkiller|Jungle Bird|Garibaldi)$/ })).toBeVisible();

  // Base spirit filter: gin leaves only gin drinks, and nothing is ready.
  await page.getByRole("navigation", { name: "Pick filters" }).getByRole("link", { name: "Gin", exact: true }).click();
  await expect(page).toHaveURL(/\/pick\?base=gin$/);
  await expect(page.getByText(/Nothing we can make with everything on hand with these filters/)).toBeVisible();
  await expect(page.getByRole("list", { name: "One bottle away" }).getByRole("link", { name: /Royal Hawaiian/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Painkiller/ })).toHaveCount(0);

  // Add the missing bottle to the shopping list; we come back to the same view.
  await page.getByRole("button", { name: "Add to shopping list: London dry gin for Royal Hawaiian" }).click();
  await expect(page).toHaveURL(/\/pick\?base=gin&shopping=added$/);
  await expect(page.getByRole("status")).toContainText("Added to the shopping list.");

  // Not tried yet + Anything.
  await page.getByRole("link", { name: "Anything", exact: true }).click();
  // Wait for that page before the next tap, or it lands on the old page's link (base=gin kept).
  await expect(page).toHaveURL(/\/pick$/);
  await page.getByRole("link", { name: "Not tried yet", exact: true }).first().click();
  await expect(page).toHaveURL(/\/pick\?show=untasted$/);

  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);

  // Clean up so reruns start empty.
  expect((await request.post(`${MOCK_URL}/__mock/reset-shared`)).ok()).toBe(true);
});
