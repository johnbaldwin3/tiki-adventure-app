import { describe, expect, it } from "vitest";
import { drinkMailtoHref, drinkShareText, drinkSmsHref, isSharedDrinkPath } from "./share-drink";

const url = "https://equalparts.online/cocktails/mai-tai";

describe("share a drink", () => {
  it("asks to order the drink by name", () => {
    expect(drinkShareText("Mai Tai")).toBe("Can I order a Mai Tai? 🍹");
  });

  it("prefills a text with the words and the link", () => {
    const href = drinkSmsHref("Mai Tai", url);
    expect(href.startsWith("sms:?&body=")).toBe(true);
    expect(decodeURIComponent(href.slice("sms:?&body=".length))).toBe(`Can I order a Mai Tai? 🍹 ${url}`);
  });

  it("prefills an email with a subject, the link and a sign-in note", () => {
    const href = drinkMailtoHref("Navy Grog & Co", url);
    const params = new URLSearchParams(href.slice("mailto:?".length));
    expect(params.get("subject")).toBe("Order: Navy Grog & Co");
    expect(params.get("body")).toContain(url);
    expect(params.get("body")).toContain("sign in");
  });

  it("spots a shared recipe in a sign-in next path", () => {
    expect(isSharedDrinkPath("/cocktails/mai-tai")).toBe(true);
    expect(isSharedDrinkPath("/cocktails/mai-tai?servings=2")).toBe(true);
    expect(isSharedDrinkPath("/cocktails/new")).toBe(false);
    expect(isSharedDrinkPath("/cocktails/mai-tai/edit")).toBe(false);
    expect(isSharedDrinkPath("/cabinet")).toBe(false);
    expect(isSharedDrinkPath("/")).toBe(false);
  });
});
