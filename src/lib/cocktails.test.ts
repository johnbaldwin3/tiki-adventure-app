import { describe, expect, it } from "vitest";
import { mapRowsToCocktailDetail, mapRowsToCocktailRecords, parseIngredients } from "./cocktails";

// John & Genny's household: the a/b rating columns.
const HOUSE = ["JB", "GM"];

describe("mapRowsToCocktailRecords", () => {
  it("joins tastings onto their cocktail by taster initials, sorted by diffords_rank", () => {
    const cocktailRows = [
      {
        id: "c2",
        name: "Painkiller",
        slug: "painkiller",
        diffords_rank: 7,
        diffords_guide_url: "https://example.com/painkiller",
        primary_spirits: ["Rum"],
      },
      {
        id: "c1",
        name: "Tiki Max",
        slug: "tiki-max",
        diffords_rank: 13,
        diffords_guide_url: "https://example.com/tiki-max",
        primary_spirits: ["Rum", "Amaro"],
      },
    ];
    const tastingRows = [
      { cocktail_id: "c1", rating: null, tried: true, tasters: { initials: "JB" } },
      { cocktail_id: "c1", rating: 9.41, tried: true, tasters: { initials: "GM" } },
      { cocktail_id: "c2", rating: 8.59, tried: true, tasters: { initials: "JB" } },
    ];

    const records = mapRowsToCocktailRecords(cocktailRows, tastingRows, { slots: HOUSE });

    // Sorted by diffords_rank ascending (Painkiller #7 before Tiki Max #13).
    expect(records.map((r) => r.name)).toEqual(["Painkiller", "Tiki Max"]);

    const tikiMax = records.find((r) => r.name === "Tiki Max")!;
    expect(tikiMax.aRating).toBeNull();
    expect(tikiMax.bRating).toBe(9.41);
    expect(tikiMax.tried).toBe(true);
    expect(tikiMax.primarySpirits).toEqual(["Rum", "Amaro"]);
    expect(tikiMax.diffordsGuideUrl).toBe("https://example.com/tiki-max");
    expect(tikiMax.slug).toBe("tiki-max");

    const painkiller = records.find((r) => r.name === "Painkiller")!;
    expect(painkiller.aRating).toBe(8.59);
    expect(painkiller.bRating).toBeNull();
  });

  it("marks a cocktail untried and unrated when it has no tastings row", () => {
    const cocktailRows = [
      {
        id: "c1",
        name: "Untasted Drink",
        slug: "untasted-drink",
        diffords_rank: 42,
        diffords_guide_url: "https://example.com/untasted",
        primary_spirits: ["Gin"],
      },
    ];

    const records = mapRowsToCocktailRecords(cocktailRows, []);

    expect(records).toHaveLength(1);
    expect(records[0].tried).toBe(false);
    expect(records[0].aRating).toBeNull();
    expect(records[0].bRating).toBeNull();
  });

  it("defaults primary_spirits to an empty array when null", () => {
    const cocktailRows = [
      {
        id: "c1",
        name: "Mystery Drink",
        slug: "mystery-drink",
        diffords_rank: 1,
        diffords_guide_url: "https://example.com/mystery",
        primary_spirits: null,
      },
    ];

    const records = mapRowsToCocktailRecords(cocktailRows, []);

    expect(records[0].primarySpirits).toEqual([]);
  });

  it("coerces a string-typed rating (how Postgres numeric columns actually come back via PostgREST) to a number", () => {
    const cocktailRows = [
      {
        id: "c1",
        name: "String Rating Drink",
        slug: "string-rating-drink",
        diffords_rank: 1,
        diffords_guide_url: "https://example.com/string-rating",
        primary_spirits: [],
      },
    ];
    const tastingRows = [
      { cocktail_id: "c1", rating: "8.59", tried: true, tasters: { initials: "JB" } },
      { cocktail_id: "c1", rating: "9.41", tried: true, tasters: { initials: "GM" } },
    ];

    const records = mapRowsToCocktailRecords(cocktailRows, tastingRows, { slots: HOUSE });

    expect(records[0].aRating).toBe(8.59);
    expect(records[0].bRating).toBe(9.41);
    expect(typeof records[0].aRating).toBe("number");
  });

  it("handles the tasters relation coming back as an array instead of an object", () => {
    const cocktailRows = [
      {
        id: "c1",
        name: "Array Relation Drink",
        slug: "array-relation-drink",
        diffords_rank: 1,
        diffords_guide_url: "https://example.com/array",
        primary_spirits: [],
      },
    ];
    const tastingRows = [
      { cocktail_id: "c1", rating: 7.5, tried: true, tasters: [{ initials: "JB" }] },
    ];

    const records = mapRowsToCocktailRecords(cocktailRows, tastingRows, { slots: HOUSE });

    expect(records[0].aRating).toBe(7.5);
  });

  it("ignores a tastings row with no resolvable taster", () => {
    const cocktailRows = [
      {
        id: "c1",
        name: "Orphan Tasting Drink",
        slug: "orphan-tasting-drink",
        diffords_rank: 1,
        diffords_guide_url: "https://example.com/orphan",
        primary_spirits: [],
      },
    ];
    const tastingRows = [{ cocktail_id: "c1", rating: 5, tried: true, tasters: null }];

    const records = mapRowsToCocktailRecords(cocktailRows, tastingRows, { slots: HOUSE });

    expect(records[0].aRating).toBeNull();
    expect(records[0].bRating).toBeNull();
    // tried stays false: the only tastings row for this cocktail had no
    // resolvable taster, so it was skipped entirely rather than counted.
    expect(records[0].tried).toBe(false);
  });

  it("counts only the household toward the columns and tried; friends are in ratings and triedBy", () => {
    const cocktailRows = [
      { id: "c1", name: "Zombie", slug: "zombie", diffords_rank: 1, diffords_guide_url: null, primary_spirits: [] },
    ];
    const tastingRows = [{ cocktail_id: "c1", rating: 7, tried: true, tasters: { initials: "FR" } }];

    const [mine] = mapRowsToCocktailRecords(cocktailRows, tastingRows, { slots: HOUSE });
    expect(mine.aRating).toBeNull();
    expect(mine.bRating).toBeNull();
    expect(mine.tried).toBe(false);
    expect(mine.triedBy).toEqual(["FR"]);
    expect(mine.ratings).toEqual({ FR: 7 });

    // FR's own (one-person) household: one column, no second.
    const [theirs] = mapRowsToCocktailRecords(cocktailRows, tastingRows, { slots: ["FR"] });
    expect(theirs.aRating).toBe(7);
    expect(theirs.bRating).toBeNull();
    expect(theirs.tried).toBe(true);
  });

  it("has no columns when signed out (no slots)", () => {
    const cocktailRows = [
      { id: "c1", name: "Zombie", slug: "zombie", diffords_rank: 1, diffords_guide_url: null, primary_spirits: [] },
    ];
    const [r] = mapRowsToCocktailRecords(cocktailRows, [{ cocktail_id: "c1", rating: 9, tried: true, tasters: { initials: "JB" } }]);
    expect(r.aRating).toBeNull();
    expect(r.tried).toBe(false);
  });
});

describe("mapRowsToCocktailRecords ingredientTexts", () => {
  it("lists each recipe line's ingredient wording in pour order, or [] when absent", () => {
    const [withLines, without] = mapRowsToCocktailRecords(
      [
        {
          id: "c1",
          name: "A",
          slug: "a",
          diffords_rank: 1,
          diffords_guide_url: "https://example.com",
          primary_spirits: [],
          ingredients: [
            { amount: "1", unit: "fl oz", ingredient: "Navy rum (ideally 54.5% alc./vol.)" },
            { amount: "1/2", unit: "fl oz", ingredient: "Lime juice (freshly squeezed)" },
          ],
        },
        { id: "c2", name: "B", slug: "b", diffords_rank: 2, diffords_guide_url: "https://example.com", primary_spirits: [] },
      ],
      []
    );
    expect(withLines.ingredientTexts).toEqual(["Navy rum (ideally 54.5% alc./vol.)", "Lime juice (freshly squeezed)"]);
    expect(without.ingredientTexts).toEqual([]);
  });
});

describe("parseIngredients", () => {
  it("keeps well-formed entries in order and drops malformed ones", () => {
    expect(
      parseIngredients([
        { amount: "1 1/2", unit: "fl oz", ingredient: "Rum" },
        null,
        { amount: 2, unit: "dash", ingredient: "Bitters" },
        { amount: "1", unit: "fl oz" },
        "junk",
        { ingredient: "Mint sprig" },
        { amount: "1", unit: "fl oz", ingredient: "   " },
        { amount: { bad: true }, unit: "fl oz", ingredient: "Lime juice" },
      ])
    ).toEqual([
      { amount: "1 1/2", unit: "fl oz", ingredient: "Rum", catalogId: null },
      { amount: "2", unit: "dash", ingredient: "Bitters", catalogId: null },
      { amount: "", unit: "", ingredient: "Mint sprig", catalogId: null },
      { amount: "", unit: "fl oz", ingredient: "Lime juice", catalogId: null },
    ]);
  });
  it("keeps a catalog id on our own recipes' lines", () => {
    expect(parseIngredients([{ amount: "2", unit: "fl oz", ingredient: "House rum", catalog_id: "navy-rum" }])).toEqual([
      { amount: "2", unit: "fl oz", ingredient: "House rum", catalogId: "navy-rum" },
    ]);
  });
  it("returns [] for a non-array value", () => {
    expect(parseIngredients(null)).toEqual([]);
    expect(parseIngredients({})).toEqual([]);
  });
});

describe("mapRowsToCocktailDetail", () => {
  const cocktailRow = {
    id: "c1",
    name: "Tiki Max",
    slug: "tiki-max",
    diffords_rank: 13,
    diffords_guide_url: "https://example.com/tiki-max",
    primary_spirits: ["Navy Rum"],
    glass: "Tiki mug",
    garnish: "Mint sprig",
    method_summary: "Shake and strain.",
    ingredients: [{ amount: "1", unit: "fl oz", ingredient: "Navy rum" }],
  };
  const tasterRows = [
    { id: "t-gm", initials: "GM", display_name: "Genny", household_id: "h1" },
    { id: "t-jb", initials: "JB", display_name: "John", household_id: "h1" },
    { id: "t-fr", initials: "FR", display_name: "Fran", household_id: "h2" },
  ];

  it("maps recipe fields and orders the household JB then GM", () => {
    const detail = mapRowsToCocktailDetail(cocktailRow, tasterRows, [
      { taster_id: "t-gm", rating: "9.41", notes: "  Loved it  ", tried: true, tasted_at: "2026-06-01", entered_by: "t-jb" },
      { taster_id: "t-jb", rating: null, notes: "", tried: true, tasted_at: null, entered_by: "t-jb" },
    ], "h1");

    expect(detail.slug).toBe("tiki-max");
    expect(detail.glass).toBe("Tiki mug");
    expect(detail.methodSummary).toBe("Shake and strain.");
    expect(detail.ingredients).toHaveLength(1);
    expect(detail.tasters.map((t) => t.initials)).toEqual(["JB", "GM"]);

    const [jb, gm] = detail.tasters;
    expect(jb).toEqual({
      initials: "JB",
      household: true,
      displayName: "John",
      enteredBy: null, // entered it himself
      tried: true,
      rating: null,
      notes: null, // blank notes normalize to null
      tastedAt: null,
    });
    expect(gm.rating).toBe(9.41); // numeric string coerced
    expect(gm.notes).toBe("Loved it");
    expect(gm.tastedAt).toBe("2026-06-01");
    expect(gm.enteredBy).toBe("JB"); // John entered Genny's tasting
  });

  it("credits an original and lets only the creator's household edit it", () => {
    const original = { ...cocktailRow, diffords_rank: null, diffords_guide_url: null, source: "ours", is_original: true, added_by: "t-fr" };
    // A friend's original: credited from the visible tasters, not editable here.
    const friends = mapRowsToCocktailDetail(original, tasterRows, [], "h1");
    expect([friends.isOriginal, friends.creatorName, friends.canEdit, friends.addedByHousehold]).toEqual([true, "Fran", false, false]);
    // A stranger's original: the name comes from the member list.
    const stranger = mapRowsToCocktailDetail({ ...original, added_by: "t-zz" }, tasterRows, [], "h1", new Map([["t-zz", "Zoe"]]));
    expect([stranger.creatorName, stranger.canEdit]).toEqual(["Zoe", false]);
    // Our own original (Genny's, viewed by her household): editable, and can be unmarked.
    const ours = mapRowsToCocktailDetail({ ...original, added_by: "t-gm" }, tasterRows, [], "h1");
    expect([ours.creatorName, ours.canEdit, ours.addedByHousehold]).toEqual(["Genny", true, true]);
    // A friend's ordinary recipe isn't ours to edit either (0017); Difford's never.
    expect(mapRowsToCocktailDetail({ ...original, is_original: false }, tasterRows, [], "h1").canEdit).toBe(false);
    expect(mapRowsToCocktailDetail(cocktailRow, tasterRows, [], "h1").canEdit).toBe(false);
  });

  it("includes a household member with no tastings row as untried and unrated", () => {
    const detail = mapRowsToCocktailDetail(cocktailRow, tasterRows, [], "h1");
    expect(detail.tasters).toHaveLength(2);
    expect(detail.tasters.every((t) => t.household && !t.tried && t.rating === null && t.notes === null)).toBe(true);
  });

  it("lists a friend after the household, only once they've tasted it", () => {
    const fr = { taster_id: "t-fr", rating: 6, notes: null, tried: true, tasted_at: null, entered_by: "t-fr" };
    const detail = mapRowsToCocktailDetail(cocktailRow, tasterRows, [fr], "h1");
    expect(detail.tasters.map((t) => [t.initials, t.household])).toEqual([
      ["JB", true],
      ["GM", true],
      ["FR", false],
    ]);
    // From the friend's side: they come first, John & Genny only if they've tasted it.
    expect(mapRowsToCocktailDetail(cocktailRow, tasterRows, [fr], "h2").tasters.map((t) => t.initials)).toEqual(["FR"]);
  });

  it("lists no one when signed out", () => {
    expect(mapRowsToCocktailDetail(cocktailRow, tasterRows, [], null).tasters).toEqual([]);
  });

  it("flags a best guess only when is_guess is true", () => {
    expect(mapRowsToCocktailDetail(cocktailRow, tasterRows, [], "h1").isGuess).toBe(false);
    expect(mapRowsToCocktailDetail({ ...cocktailRow, is_guess: null }, tasterRows, [], "h1").isGuess).toBe(false);
    expect(mapRowsToCocktailDetail({ ...cocktailRow, is_guess: true }, tasterRows, [], "h1").isGuess).toBe(true);
  });
});

describe("our own recipes", () => {
  it("sorts them after the Top 100 by name and keeps their catalog ids", () => {
    const records = mapRowsToCocktailRecords(
      [
        { id: "o2", name: "Zeta", slug: "zeta", diffords_rank: null, diffords_guide_url: null, primary_spirits: [], ingredients: [], source: "ours" },
        {
          id: "o1",
          name: "Alpha",
          slug: "alpha",
          diffords_rank: null,
          diffords_guide_url: null,
          primary_spirits: [],
          ingredients: [{ amount: "1", unit: "oz", ingredient: "House rum", catalog_id: "navy-rum" }],
          source: "ours",
        },
        { id: "d1", name: "Mai Tai", slug: "mai-tai", diffords_rank: 2, diffords_guide_url: "https://x", primary_spirits: [], ingredients: [] },
      ],
      []
    );
    expect(records.map((r) => r.name)).toEqual(["Mai Tai", "Alpha", "Zeta"]);
    expect(records[0].source).toBe("diffords");
    expect(records[1]).toMatchObject({ source: "ours", diffordsRank: null, ingredientIds: ["navy-rum"] });
  });
});

describe("originals in the list", () => {
  it("marks members' originals and credits them by name", () => {
    const row = { id: "o1", name: "Moa Moa", slug: "moa-moa", diffords_rank: null, diffords_guide_url: null, primary_spirits: [], source: "ours" };
    const [original, plain] = mapRowsToCocktailRecords(
      [
        { ...row, is_original: true, added_by: "t-zz" },
        { ...row, id: "o2", name: "Zz Ours", slug: "zz-ours", is_original: false, added_by: "t-zz" },
      ],
      [],
      { memberNames: new Map([["t-zz", "Zoe"]]) }
    );
    expect([original.isOriginal, original.creatorName]).toEqual([true, "Zoe"]);
    expect([plain.isOriginal, plain.creatorName]).toEqual([false, null]);
  });
});
