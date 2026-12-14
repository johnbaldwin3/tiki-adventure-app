import { describe, expect, it } from "vitest";
import type { CocktailRecord } from "./cocktails";
import { computeTasterProfile, suggestForTaster } from "./taster-profile";

let n = 0;
function rec(name: string, ids: string[], styles: string[], ratings: Record<string, number | null> = {}, triedBy?: string[]): CocktailRecord {
  n += 1;
  return {
    name,
    slug: name.toLowerCase().replace(/\s+/g, "-"),
    diffordsRank: n,
    ingredientTexts: ids.map((id) => id),
    ingredientIds: ids,
    source: "diffords",
    diffordsGuideUrl: null,
    primarySpirits: [],
    styles,
    ratings,
    triedBy: triedBy ?? Object.keys(ratings),
    tried: Object.keys(ratings).length > 0,
    aRating: ratings.JB ?? null,
    bRating: ratings.GM ?? null,
  };
}

const records = [
  rec("Mai Tai", ["aged-jamaican-rum", "orgeat-almond-liqueur", "lime"], ["sour", "rum", "nutty"], { JB: 10, GM: 7 }),
  rec("Navy Grog", ["navy-rum", "orgeat-almond-liqueur", "lime"], ["sour", "rum", "nutty"], { JB: 9 }),
  rec("Gimlet", ["london-dry-gin", "lime"], ["sour", "gin"], { JB: 6 }),
  rec("Martinez", ["london-dry-gin", "maraschino-liqueur"], ["spirit-forward", "gin"], { JB: 7 }),
  rec("Zombie", ["aged-jamaican-rum", "falernum", "lime"], ["sour", "rum", "spiced"], { JB: null }, ["JB"]),
  rec("Fogcutter", ["navy-rum", "orgeat-almond-liqueur", "london-dry-gin"], ["sour", "rum", "gin", "nutty"]),
  rec("Last Word", ["london-dry-gin", "green-chartreuse", "maraschino-liqueur"], ["sour", "gin", "herbal"]),
];

describe("computeTasterProfile", () => {
  const p = computeTasterProfile(records, "JB");

  it("lists only that taster's rated drinks, best first, and the tried-but-unrated ones", () => {
    expect(p.drinks.map((d) => [d.name, d.rating])).toEqual([
      ["Mai Tai", 10],
      ["Navy Grog", 9],
      ["Martinez", 7],
      ["Gimlet", 6],
    ]);
    expect(p.average).toBe(8);
    expect(p.unrated.map((d) => d.name)).toEqual(["Zombie"]);
  });

  it("ranks base spirits, styles and ingredients by average with a lift vs their own average", () => {
    expect(p.bases).toEqual([
      { id: "rum", label: "Rum & cane", count: 2, average: 9.5, lift: 1.5 },
      { id: "gin", label: "Gin", count: 2, average: 6.5, lift: -1.5 },
    ]);
    expect(p.styles.map((s) => s.id)).toEqual(["nutty", "sour"]); // spirit-forward has one drink only
    // Lime is a staple: never a preference.
    expect(p.ingredients.map((i) => i.id)).toEqual(["orgeat-almond-liqueur", "london-dry-gin"]);
  });

  it("is empty for someone with no ratings", () => {
    const empty = computeTasterProfile(records, "ZZ");
    expect(empty).toMatchObject({ ratedCount: 0, average: null, drinks: [], styles: [] });
  });

  it("uses only the ratings it was given (another taster's ratings don't leak in)", () => {
    const gm = computeTasterProfile(records, "GM");
    expect(gm.drinks.map((d) => d.name)).toEqual(["Mai Tai"]);
  });
});

describe("suggestForTaster", () => {
  const p = computeTasterProfile(records, "JB");

  it("suggests their favorites and unrated drinks full of what they like, skipping ones they'd like less", () => {
    const s = suggestForTaster(records, p, "JB", null);
    expect(s.favorites.map((d) => d.name)).toEqual(["Mai Tai", "Navy Grog"]);
    // Zombie (rum, sour) beats Fogcutter (rum + orgeat but also gin); Last Word is all gin, so it's out.
    expect(s.newPicks.map((d) => d.name)).toEqual(["Zombie", "Fogcutter"]);
    expect(s.newPicks[0].reasons[0]).toBe("Rum & cane");
  });

  it("with a bar, keeps drinks at most one bottle away, ready ones first", () => {
    const missing = (r: CocktailRecord) => (r.name === "Mai Tai" ? ["orgeat-almond-liqueur"] : r.name === "Zombie" ? ["a", "b"] : []);
    const s = suggestForTaster(records, p, "JB", missing);
    expect(s.favorites.map((d) => [d.name, d.missing])).toEqual([
      ["Navy Grog", []],
      ["Mai Tai", ["orgeat-almond-liqueur"]],
    ]);
    expect(s.newPicks.map((d) => d.name)).toEqual(["Fogcutter"]);
  });
});
