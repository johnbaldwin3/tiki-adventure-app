import { describe, expect, it } from "vitest";
import {
  filterCocktails,
  foldForSearch,
  listHref,
  matchesSearch,
  parseSearch,
  searchText,
  matchesExclusions,
  matchesIngredients,
  parseIngredientFilter,
  parseIngredientMatch,
  parseListFilter,
  parseListSort,
  sortAlphabetically,
  groupByLetter,
  indexLetter,
  type ListedCocktail,
} from "./list";

function make(name: string, diffordsRank: number, tried: boolean, rank: number | null): ListedCocktail {
  return {
    name,
    slug: name.toLowerCase(),
    diffordsRank,
    ingredientIds: [],
    source: "diffords",
    diffordsGuideUrl: "https://example.com",
    primarySpirits: [],
    ingredientTexts: [],
    tried,
    aRating: null,
    bRating: null,
    avgRating: rank === null ? null : 10 - rank,
    rank,
  };
}

const records = [
  make("C", 3, true, 1),
  make("A", 1, false, null),
  make("D", 4, true, null), // tried but unrated
  make("B", 2, true, 2),
  make("E", 5, false, null),
];

describe("parseListFilter", () => {
  it("accepts the known values", () => {
    expect(parseListFilter("tasted")).toBe("tasted");
    expect(parseListFilter("untasted")).toBe("untasted");
    expect(parseListFilter("all")).toBe("all");
    expect(parseListFilter("originals")).toBe("originals");
  });
  it("falls back to 'all' for missing or unknown values", () => {
    expect(parseListFilter(undefined)).toBe("all");
    expect(parseListFilter("bogus")).toBe("all");
    expect(parseListFilter(["tasted", "all"])).toBe("tasted");
  });
});

describe("filterCocktails", () => {
  it("'all' returns every cocktail in Difford's order without mutating the input", () => {
    const before = records.map((r) => r.name);
    expect(filterCocktails(records, "all").map((r) => r.name)).toEqual(["A", "B", "C", "D", "E"]);
    expect(records.map((r) => r.name)).toEqual(before);
  });
  it("'tasted' returns tried cocktails best-first, unrated ones last", () => {
    expect(filterCocktails(records, "tasted").map((r) => r.name)).toEqual(["C", "B", "D"]);
  });
  it("'untasted' returns untried cocktails in Difford's order", () => {
    expect(filterCocktails(records, "untasted").map((r) => r.name)).toEqual(["A", "E"]);
  });
  it("'originals' returns only members' own creations, tried or not", () => {
    const own = (name: string, tried: boolean): ListedCocktail => ({
      ...make(name, 0, tried, null),
      diffordsRank: null,
      source: "ours",
      isOriginal: true,
    });
    const mixed = [...records, own("Zed", false), { ...make("Ours", 0, false, null), diffordsRank: null, source: "ours" as const }, own("Moa", true)];
    expect(filterCocktails(mixed, "originals").map((r) => r.name)).toEqual(["Moa", "Zed"]);
    expect(listHref({ show: "originals", sort: "az" })).toBe("/?show=originals&sort=az");
  });
});

describe("ingredient filter helpers", () => {
  const known = (id: string) => ["navy-rum", "falernum", "lime"].includes(id);

  it("parses ?ing= and ?add=, dropping unknown ids and duplicates, keeping order", () => {
    expect(parseIngredientFilter("navy-rum,bogus,falernum", undefined, known)).toEqual(["navy-rum", "falernum"]);
    expect(parseIngredientFilter("navy-rum", "falernum", known)).toEqual(["navy-rum", "falernum"]);
    expect(parseIngredientFilter(["navy-rum", "lime"], "navy-rum", known)).toEqual(["navy-rum", "lime"]);
    expect(parseIngredientFilter(undefined, "", known)).toEqual([]);
    expect(parseIngredientFilter("navy-rum", "unicorn-tears", known)).toEqual(["navy-rum"]);
    expect(parseIngredientFilter(undefined, ["falernum", "lime"], known)).toEqual(["falernum", "lime"]);
  });

  it("defaults match to 'all'", () => {
    expect(parseIngredientMatch(undefined)).toBe("all");
    expect(parseIngredientMatch("any")).toBe("any");
    expect(parseIngredientMatch("nope")).toBe("all");
  });

  it("matches all or any selected ingredients", () => {
    const has = new Set(["navy-rum", "lime"]);
    expect(matchesIngredients(has, [], "all")).toBe(true);
    expect(matchesIngredients(has, ["navy-rum", "lime"], "all")).toBe(true);
    expect(matchesIngredients(has, ["navy-rum", "falernum"], "all")).toBe(false);
    expect(matchesIngredients(has, ["navy-rum", "falernum"], "any")).toBe(true);
    expect(matchesIngredients(has, ["falernum"], "any")).toBe(false);
  });

  it("matches a broad spirit pick against any bottle of that kind", () => {
    const has = new Set(["navy-rum", "lime"]);
    expect(matchesIngredients(has, ["any-rum"], "all")).toBe(true);
    expect(matchesIngredients(has, ["any-gin"], "all")).toBe(false);
    expect(matchesIngredients(has, ["any-rum", "lime"], "all")).toBe(true);
    expect(matchesIngredients(has, ["any-gin", "any-rum"], "all")).toBe(false);
    expect(matchesIngredients(has, ["any-gin", "any-rum"], "any")).toBe(true);
  });

  it("builds canonical list URLs", () => {
    expect(listHref({})).toBe("/");
    expect(listHref({ show: "tasted" })).toBe("/?show=tasted");
    expect(listHref({ ing: ["navy-rum", "falernum"] })).toBe("/?ing=navy-rum,falernum");
    expect(listHref({ show: "untasted", ing: ["navy-rum", "falernum"], match: "any" })).toBe(
      "/?show=untasted&ing=navy-rum,falernum&match=any"
    );
    // "any" is meaningless with a single ingredient, so it's dropped.
    expect(listHref({ ing: ["navy-rum"], match: "any" })).toBe("/?ing=navy-rum");
    expect(listHref({ ing: ["any-rum"], not: ["lime", "any-gin"], style: ["sour"] })).toBe(
      "/?ing=any-rum&not=lime,any-gin&style=sour"
    );
  });

  it("leaves out drinks that need an excluded ingredient", () => {
    const daiquiri = new Set(["light-white-rum", "lime", "rich-sugar-syrup"]);
    expect(matchesExclusions(daiquiri, [])).toBe(true);
    expect(matchesExclusions(daiquiri, ["lime"])).toBe(false);
    expect(matchesExclusions(daiquiri, ["falernum"])).toBe(true);
    expect(matchesExclusions(daiquiri, ["falernum", "lime"])).toBe(false);
    // Broad picks leave out every bottle of that kind.
    expect(matchesExclusions(daiquiri, ["any-rum"])).toBe(false);
    expect(matchesExclusions(daiquiri, ["any-gin"])).toBe(true);
  });
});

describe("search", () => {
  const zombie = searchText({
    name: "Zombie",
    primarySpirits: ["Jamaican Rum", "Demerara Rum"],
    ingredients: ["Falernum liqueur", "Aged Jamaican rum (funky)", "Pernod anise"],
  });
  const pina = searchText({ name: "Piña Colada", primarySpirits: ["Light White Rum"], ingredients: ["Pineapple juice"] });
  const mai = searchText({ name: "Mai-Tai (Trader Vic's)", primarySpirits: [], ingredients: [] });

  it.each([
    [zombie, "zombie", true],
    [zombie, "ZOM", true],
    [zombie, "jamaican falernum", true],
    [zombie, "falernum gin", false],
    [zombie, "rum", true],
    [pina, "pina", true],
    [pina, "piña colada", true],
    [pina, "ina", false], // matches from the start of a word only
    [mai, "mai tai", true],
    [mai, "trader vics", true],
    [mai, "", true],
  ])("%s ~ %s -> %s", (hay, q, expected) => {
    expect(matchesSearch(hay, q)).toBe(expected);
  });

  it("parses ?q= safely", () => {
    expect(parseSearch(undefined)).toBe("");
    expect(parseSearch(["  mai   tai ", "x"])).toBe("mai tai");
    expect(parseSearch("a".repeat(80))).toHaveLength(60);
    expect(parseSearch("🍹 ---")).toBe("");
  });

  it("folds accents, case and punctuation", () => {
    expect(foldForSearch("Piña Colada")).toBe("pina colada");
    expect(foldForSearch("Difford's")).toBe("diffords");
  });

  it("keeps the search in list links", () => {
    expect(listHref({ q: "mai tai", show: "untasted" })).toBe("/?q=mai+tai&show=untasted");
  });
});

describe("A–Z sort", () => {
  it("reads ?sort=", () => {
    expect(parseListSort("az")).toBe("az");
    expect(parseListSort(undefined)).toBe("ranked");
    expect(parseListSort("zz")).toBe("ranked");
    expect(parseListSort(["az", "ranked"])).toBe("az");
  });

  it("keeps the sort in list links", () => {
    expect(listHref({ sort: "az" })).toBe("/?sort=az");
    expect(listHref({ show: "tasted", sort: "ranked" })).toBe("/?show=tasted");
    expect(listHref({ q: "rum", style: ["sour"], sort: "az" })).toBe("/?q=rum&style=sour&sort=az");
  });

  it("sorts by name ignoring case and accents, and groups by letter", () => {
    const sorted = sortAlphabetically([{ name: "zombie" }, { name: "Ángel's Share" }, { name: "Mai Tai" }, { name: "18th Century" }, { name: "apple Toddy" }]);
    expect(sorted.map((d) => d.name)).toEqual(["18th Century", "Ángel's Share", "apple Toddy", "Mai Tai", "zombie"]);
    expect(groupByLetter(sorted).map((g) => [g.letter, g.items.length])).toEqual([
      ["#", 1],
      ["A", 2],
      ["M", 1],
      ["Z", 1],
    ]);
    expect(indexLetter("Élan")).toBe("E");
  });
});
