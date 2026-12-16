import { describe, expect, it } from "vitest";
import { ingredientHref, recipeReturn } from "./recipe-return";

describe("ingredientHref", () => {
  it("adds the recipe and batch size", () => {
    expect(ingredientHref("lemon-juice", "mai-tai", 2)).toBe("/ingredients/lemon-juice?from=mai-tai&serves=2");
    expect(ingredientHref("lemon-juice", "mai-tai", 1)).toBe("/ingredients/lemon-juice?from=mai-tai");
    expect(ingredientHref("lemon-juice")).toBe("/ingredients/lemon-juice");
    expect(ingredientHref("lemon-juice", "Not A Slug")).toBe("/ingredients/lemon-juice");
  });
});

describe("recipeReturn", () => {
  it("links back to the card, keeping the batch size", () => {
    expect(recipeReturn({ from: "merciless-virgin", serves: "2" })).toEqual({
      slug: "merciless-virgin",
      href: "/cocktails/merciless-virgin?serves=2",
      query: "?from=merciless-virgin&serves=2",
    });
    expect(recipeReturn({ from: "mai-tai" })?.href).toBe("/cocktails/mai-tai");
  });

  it("ignores junk", () => {
    for (const from of [undefined, "", "//evil.com", "https://evil.com", "../x", "new", "Mai Tai"]) {
      expect(recipeReturn({ from })).toBeNull();
    }
    expect(recipeReturn({ from: "mai-tai", serves: "9999" })?.href).toBe("/cocktails/mai-tai");
    expect(recipeReturn({ from: "mai-tai", serves: "abc" })?.href).toBe("/cocktails/mai-tai");
  });
});
