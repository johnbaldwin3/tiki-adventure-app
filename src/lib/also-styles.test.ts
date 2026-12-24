import { describe, expect, it } from "vitest";
import { bottleFor, cleanAlso, pourFromBar, standInsFor, stylesOnHand } from "./also-styles";
import { MAX_ALSO } from "./also-styles-limit";
import { drinkAvailability } from "./cabinet";
import { INGREDIENTS } from "@/data/ingredients";
import type { BottleLevel } from "./inventory";

const level = (remainingMl: number | null): BottleLevel => ({ sizeMl: 750, remainingMl });
const AGED = "aged-caribbean-rum";
const GOLD = "light-gold-rum";

describe("cleanAlso", () => {
  it("keeps known styles once each, without the bottle's own, staples or junk", () => {
    expect(cleanAlso([GOLD, "", AGED, GOLD, "nope", "lime", 3, "navy-rum"], AGED)).toEqual([GOLD, "navy-rum"]);
    expect(cleanAlso(null, AGED)).toEqual([]);
    expect(cleanAlso(GOLD, AGED)).toEqual([]);
  });

  it("caps how many", () => {
    const many = INGREDIENTS.filter((i) => !i.staple).map((i) => i.id);
    expect(cleanAlso(many, AGED)).toHaveLength(MAX_ALSO);
  });
});

describe("a bottle that counts as more than one style", () => {
  const also = new Map([[AGED, [GOLD]]]);

  it("makes drinks that ask for the extra style", () => {
    const drink = { slug: "d", name: "D", diffordsRank: 1, tried: false, ingredientTexts: ["Rum"], ingredientIds: [GOLD] };
    expect(drinkAvailability(drink, new Set([AGED])).missing).toEqual([GOLD]);
    expect(drinkAvailability(drink, stylesOnHand([AGED], also)).missing).toEqual([]);
  });

  it("is only a stand-in when the style itself isn't on the shelf", () => {
    expect(bottleFor(GOLD, new Map([[AGED, level(500)]]), also)).toBe(AGED);
    expect(bottleFor(GOLD, new Map([[AGED, level(500)], [GOLD, level(null)]]), also)).toBe(GOLD);
    expect(bottleFor("navy-rum", new Map([[AGED, level(500)]]), also)).toBeNull();
  });

  it("prefers a stand-in with some left", () => {
    const two = new Map([[AGED, [GOLD]], ["navy-rum", [GOLD]]]);
    expect(standInsFor(GOLD, two)).toHaveLength(2);
    expect(bottleFor(GOLD, new Map([[AGED, level(0)], ["navy-rum", level(300)]]), two)).toBe("navy-rum");
    expect(bottleFor(GOLD, new Map([[AGED, level(300)], ["navy-rum", level(0)]]), two)).toBe(AGED);
  });

  it("pours from that bottle, adding up two styles it covers", () => {
    const lines = [{ ingredientId: AGED, ml: 30 }, { ingredientId: GOLD, ml: 22.5 }, { ingredientId: "navy-rum", ml: 15 }];
    expect(pourFromBar(lines, new Map([[AGED, level(500)]]), also)).toEqual([
      { ingredientId: AGED, ml: 52.5 },
      { ingredientId: "navy-rum", ml: 15 },
    ]);
  });
});
