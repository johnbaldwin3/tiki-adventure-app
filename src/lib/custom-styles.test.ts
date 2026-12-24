import { describe, expect, it } from "vitest";
import { INGREDIENTS } from "@/data/ingredients";
import { CUSTOM_ID_PATTERN, customStyleId, findStyleByName, normalizeStyleName, parseFamily } from "./custom-styles";
import { allIngredients, getIngredient, ingredientsByFamily, setCustomIngredients } from "./ingredients";

describe("custom styles", () => {
  it("tidies typed names and refuses ones that aren't names", () => {
    expect(normalizeStyleName("  Ginger   liqueur ")).toBe("Ginger liqueur");
    expect(normalizeStyleName("x")).toBe("");
    expect(normalizeStyleName("--")).toBe("");
    expect(normalizeStyleName(42)).toBe("");
    expect(normalizeStyleName("a".repeat(80))).toHaveLength(60);
  });

  it("only takes the catalog's groups", () => {
    expect(parseFamily("Liqueurs")).toBe("Liqueurs");
    expect(parseFamily("Snacks")).toBeNull();
  });

  it("makes ids that can't clash with the catalog and fit the DB check", () => {
    expect(customStyleId("Crème de gingembre")).toBe("custom-creme-de-gingembre");
    expect(customStyleId("!!")).toBeNull();
    const long = customStyleId("word ".repeat(30))!;
    expect(long.length).toBeLessThanOrEqual(64);
    expect(long).toMatch(CUSTOM_ID_PATTERN);
    for (const i of INGREDIENTS) expect(i.id.startsWith("custom-")).toBe(false);
  });

  it("finds a style by name ignoring case and accents, but never a staple", () => {
    expect(findStyleByName("GINGER SYRUP", INGREDIENTS)?.id).toBe("ginger-syrup");
    expect(findStyleByName("Ginger liqueur", INGREDIENTS)).toBeUndefined();
    expect(findStyleByName("creme de cassis (blackcurrant)", INGREDIENTS)?.id).toBe("creme-de-cassis");
    const staple = INGREDIENTS.find((i) => i.staple)!;
    expect(findStyleByName(staple.name, INGREDIENTS)).toBeUndefined();
  });

  it("adds members' styles alongside the catalog", () => {
    setCustomIngredients([{ id: "custom-nocino", name: "Nocino", family: "Liqueurs", brands: [] }]);
    expect(getIngredient("custom-nocino")).toMatchObject({ name: "Nocino", custom: true });
    expect(allIngredients()).toHaveLength(INGREDIENTS.length + 1);
    const liqueurs = ingredientsByFamily().find((g) => g.family === "Liqueurs")!;
    expect(liqueurs.items.map((i) => i.id)).toContain("custom-nocino");
    setCustomIngredients([]);
    expect(getIngredient("custom-nocino")).toBeUndefined();
  });
});
