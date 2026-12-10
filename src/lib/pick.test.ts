import { describe, expect, it } from "vitest";
import { averageOfRatings, parsePickBase, parsePickShow, pickDrinks, pickHref, type PickDrink } from "./pick";

function drink(name: string, ingredientTexts: string[], extra: Partial<PickDrink> = {}): PickDrink {
  return { slug: name.toLowerCase().replace(/\s+/g, "-"), name, diffordsRank: null, tried: false, avgRating: null, ingredientTexts, ...extra };
}

const painkiller = drink("Painkiller", ["Navy rum (ideally circa 55% alc./vol.)", "Pineapple juice", "Orange juice (freshly squeezed)", "Cream of coconut", "Difford's Daiquiri Bitters (optional)"], {
  tried: true,
  avgRating: 7,
  styles: ["rum"],
});
const jungleBird = drink("Jungle Bird", ["Dark/black/blackstrap rum", "Italian red bitter liqueur", "Pineapple juice", "Lime juice (freshly squeezed)"], {
  tried: true,
  avgRating: 9,
  styles: ["rum", "bitter"],
});
const navyGrog = drink("Navy Grog", ["Navy rum (ideally circa 55% alc./vol.)", "Lime juice (freshly squeezed)"], { styles: ["rum"] });
const gimlet = drink("Gimlet", ["London dry Gin", "Lime juice (freshly squeezed)"], { styles: ["gin"], tried: true, avgRating: 5 });
const mystery = drink("Mystery", ["Navy rum (ideally circa 55% alc./vol.)", "Unicorn tears"], { styles: ["rum"] });
const farAway = drink("Far Away", ["Navy rum (ideally circa 55% alc./vol.)", "Falernum liqueur", "Orgeat syrup", "Cream of coconut", "Italian red bitter liqueur"]);

const all = [painkiller, jungleBird, navyGrog, gimlet, mystery, farAway];
const names = (rows: { drink: PickDrink }[]) => rows.map((r) => r.drink.name);

describe("pickDrinks", () => {
  it("groups by how many bottles are missing, ignoring staples and optional lines", () => {
    const groups = pickDrinks(all, new Set(["navy-rum", "pineapple-juice", "cream-of-coconut"]));
    expect(groups.map((g) => g.missingCount)).toEqual([0, 1, 2]);
    // Navy Grog is untried, so it counts as our average (7), tying Painkiller; name breaks the tie.
    expect(names(groups[0].rows)).toEqual(["Navy Grog", "Painkiller"]);
    expect(names(groups[1].rows)).toEqual(["Gimlet"]);
    expect(groups[1].rows[0].missing).toEqual(["london-dry-gin"]);
    expect(names(groups[2].rows)).toEqual(["Jungle Bird"]);
    expect(groups[2].rows[0].missing.sort()).toEqual(["dark-rum", "italian-red-bitter"].sort());
  });

  it("leaves out drinks with lines the catalog doesn't know, and ones more than two away", () => {
    const shown = pickDrinks(all, new Set(["navy-rum"])).flatMap((g) => names(g.rows));
    expect(shown).not.toContain("Mystery");
    expect(shown).not.toContain("Far Away");
  });

  it("puts favourites first, with untried drinks counted as our average", () => {
    // Average of 7, 9 and 5 is 7: Navy Grog (untried) ties Painkiller and wins on name.
    const groups = pickDrinks(all, new Set(["navy-rum", "pineapple-juice", "cream-of-coconut", "dark-rum", "italian-red-bitter", "london-dry-gin"]));
    expect(names(groups[0].rows)).toEqual(["Jungle Bird", "Navy Grog", "Painkiller", "Gimlet"]);
  });

  it("filters by tried and by base spirit", () => {
    const have = new Set(["navy-rum", "pineapple-juice", "cream-of-coconut", "london-dry-gin"]);
    expect(pickDrinks(all, have, { show: "untasted" }).flatMap((g) => names(g.rows))).toEqual(["Navy Grog"]);
    expect(pickDrinks(all, have, { show: "tasted" })[0].rows.map((r) => r.drink.name)).toEqual(["Painkiller", "Gimlet"]);
    expect(pickDrinks(all, have, { base: "gin" }).flatMap((g) => names(g.rows))).toEqual(["Gimlet"]);
  });

  it("works with an empty bar", () => {
    const groups = pickDrinks(all, new Set());
    expect(groups[0].rows).toEqual([]);
    expect(names(groups[1].rows)).toEqual(["Navy Grog", "Gimlet"]);
  });
});

describe("averageOfRatings", () => {
  it("averages only rated drinks, 0 with none", () => {
    expect(averageOfRatings([{ avgRating: 6 }, { avgRating: null }, { avgRating: 8 }])).toBe(7);
    expect(averageOfRatings([{ avgRating: null }])).toBe(0);
  });
});

describe("URL helpers", () => {
  it("reads ?show= and ?base= loosely", () => {
    expect(parsePickShow("untasted")).toBe("untasted");
    expect(parsePickShow(["tasted", "x"])).toBe("tasted");
    expect(parsePickShow("nope")).toBe("all");
    expect(parsePickBase("gin", (id) => id === "gin")).toBe("gin");
    expect(parsePickBase("sparkling", (id) => id === "gin")).toBeNull();
    expect(parsePickBase(undefined, () => true)).toBeNull();
  });

  it("builds short links", () => {
    expect(pickHref()).toBe("/pick");
    expect(pickHref({ show: "untasted", base: "rum" })).toBe("/pick?base=rum&show=untasted");
    expect(pickHref({ all: true })).toBe("/pick?all=1");
  });
});
