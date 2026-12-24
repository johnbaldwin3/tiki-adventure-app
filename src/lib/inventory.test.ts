import { describe, expect, it } from "vitest";
import { asVolume, buyMore, defaultSizeFor, describeVolume, levelFor, parseVolume, stockFields, volumeField, describeLeft, describeSpares, editSpareSizes, ozSizeMl, sizeLabel, spareSizesOf, fractionLeft, isLow, lowThresholdMl, needsRestock, openNextBottle, removeOneSpare, opensWhenBought, parseBought, parseLevel, parsePercentLeft, parseSize, parseSpares, percentLeft, pourLines, spareReady, sparesLabel, sparesOf } from "./inventory";

describe("pourLines", () => {
  const painkiller = [
    { amount: "1 1/2", unit: "fl oz", ingredient: "Navy rum (ideally circa 55% alc./vol.)" },
    { amount: "3", unit: "fl oz", ingredient: "Pineapple juice" },
    { amount: "3/4", unit: "fl oz", ingredient: "Orange juice (freshly squeezed)" },
    { amount: "1/2", unit: "fl oz", ingredient: "Cream of coconut (e.g. Coco Lopez, Re'al etc.)" },
    { amount: "4", unit: "drop", ingredient: "Difford's Daiquiri Bitters (optional)" },
  ];

  it("measures what's poured, per style, for the servings (not staples, optional or counted lines)", () => {
    expect(pourLines(painkiller, 2)).toEqual([
      { ingredientId: "navy-rum", ml: 90 },
      { ingredientId: "pineapple-juice", ml: 180 },
      { ingredientId: "cream-of-coconut", ml: 30 },
    ]);
  });

  it("adds up two lines of the same style, uses explicit catalog ids, and skips what it can't read", () => {
    expect(
      pourLines(
        [
          { amount: "1", unit: "fl oz", ingredient: "House rum", catalogId: "navy-rum" },
          { amount: "15", unit: "ml", ingredient: "Other navy", catalogId: "navy-rum" },
          { amount: "Top up", unit: "", ingredient: "Soda", catalogId: "navy-rum" },
          { amount: "1-2", unit: "fl oz", ingredient: "Falernum liqueur" },
          { amount: "1/4", unit: "barspoon", ingredient: "Xanthan", catalogId: "xanthan-gum" },
        ],
        1
      )
    ).toEqual([
      { ingredientId: "navy-rum", ml: 45 },
      { ingredientId: "falernum", ml: 45 },
    ]);
  });
});

describe("levels", () => {
  it("knows when a bottle is running low", () => {
    expect(lowThresholdMl(750)).toBe(150);
    expect(lowThresholdMl(50)).toBe(25);
    expect(lowThresholdMl(null)).toBe(60);
    expect(isLow({ sizeMl: 750, remainingMl: 150 })).toBe(true);
    expect(isLow({ sizeMl: 750, remainingMl: 151 })).toBe(false);
    expect(isLow({ sizeMl: null, remainingMl: 45 })).toBe(true);
    expect(isLow({ sizeMl: 750, remainingMl: null })).toBe(false);
  });
  it("describes what's left", () => {
    expect(describeLeft({ sizeMl: 750, remainingMl: 210 })).toBe("about 210 ml (7 fl oz) left");
    expect(describeLeft({ sizeMl: 750, remainingMl: 0 })).toBe("empty");
    expect(describeLeft({ sizeMl: 750, remainingMl: null })).toBeNull();
    expect(fractionLeft({ sizeMl: 700, remainingMl: 350 })).toBe(0.5);
    expect(fractionLeft({ sizeMl: null, remainingMl: 350 })).toBeNull();
  });
  it("validates form input", () => {
    expect(parseSize("750")).toBe(750);
    expect(parseSize("5")).toBeNull();
    expect(parseSize("abc")).toBeNull();
    expect(parseLevel("0.5")).toBe(0.5);
    expect(parseLevel("2")).toBeNull();
    expect(parseLevel("")).toBeNull();
  });
});

describe("edge cases", () => {
  it("small amounts and big bottles", () => {
    expect(describeLeft({ sizeMl: 750, remainingMl: 3 })).toBe("a few drops left");
    expect(describeLeft({ sizeMl: 750, remainingMl: 7 })).toBe("about 5 ml (1/4 fl oz) left");
    expect(lowThresholdMl(1750)).toBe(350);
    expect(lowThresholdMl(100)).toBe(50);
  });
  it("measures cl, tsp and litres, and big batches, to 0.1 ml", () => {
    expect(
      pourLines(
        [
          { amount: "4.5", unit: "cl", ingredient: "x", catalogId: "navy-rum" },
          { amount: "1", unit: "tsp", ingredient: "y", catalogId: "falernum" },
          { amount: "1/24", unit: "fl oz", ingredient: "z", catalogId: "orgeat-syrup" },
        ],
        12
      )
    ).toEqual([
      { ingredientId: "navy-rum", ml: 540 },
      { ingredientId: "falernum", ml: 60 },
      { ingredientId: "orgeat-syrup", ml: 15 },
    ]);
  });
});

describe("editing one bottle", () => {
  it("shows a tracked level as a whole percent, blank when not tracked", () => {
    expect(percentLeft({ sizeMl: 750, remainingMl: 375 })).toBe("50");
    expect(percentLeft({ sizeMl: 700, remainingMl: 233.3 })).toBe("33");
    expect(percentLeft({ sizeMl: 750, remainingMl: null })).toBe("");
    expect(percentLeft({ sizeMl: null, remainingMl: 100 })).toBe("");
  });
  it("reads a typed percent", () => {
    expect(parsePercentLeft("40")).toBe(0.4);
    expect(parsePercentLeft(" 12.5 % ")).toBe(0.125);
    expect(parsePercentLeft("0")).toBe(0);
    expect(parsePercentLeft("100")).toBe(1);
    expect(parsePercentLeft("")).toBe("untracked");
    expect(parsePercentLeft(null)).toBe("untracked");
    expect(parsePercentLeft("101")).toBeNull();
    expect(parsePercentLeft("-5")).toBeNull();
    expect(parsePercentLeft("half")).toBeNull();
  });
});

describe("spare bottles", () => {
  const low = { sizeMl: 750, remainingMl: 75 };
  const full = { sizeMl: 750, remainingMl: 750 };

  it("counts spares, treating missing or odd values as none", () => {
    expect(sparesOf(undefined)).toBe(0);
    expect(sparesOf(low)).toBe(0);
    expect(sparesOf({ ...low, spares: 2 })).toBe(2);
    expect(sparesOf({ ...low, spares: -1 })).toBe(0);
    expect(sparesLabel(1)).toBe("1 spare");
    expect(sparesLabel(3)).toBe("3 spares");
  });

  it("a low bottle with a spare doesn't need buying, but is ready to swap", () => {
    expect(needsRestock(low)).toBe(true);
    expect(spareReady(low)).toBe(false);
    expect(needsRestock({ ...low, spares: 1 })).toBe(false);
    expect(spareReady({ ...low, spares: 1 })).toBe(true);
    expect(spareReady({ ...full, spares: 1 })).toBe(false);
    expect(needsRestock({ sizeMl: 750, remainingMl: null, spares: 0 })).toBe(false);
  });

  it("opening the next bottle uses one spare and refills a tracked bottle", () => {
    expect(openNextBottle({ sizeMl: 750, remainingMl: 0, spares: 3 })).toEqual({ sizeMl: 750, spares: 2, remainingMl: 750, spareSizes: [750, 750] });
    expect(openNextBottle({ sizeMl: 750, remainingMl: null, spares: 1 })).toEqual({ sizeMl: 750, spares: 0, remainingMl: null, spareSizes: [] });
    expect(openNextBottle(low)).toBeNull();
  });

  it("parses a typed spares count", () => {
    expect(parseSpares("")).toBe(0);
    expect(parseSpares(null)).toBe(0);
    expect(parseSpares(" 2 ")).toBe(2);
    expect(parseSpares("99")).toBe(99);
    expect(parseSpares("100")).toBeNull();
    expect(parseSpares("-1")).toBeNull();
    expect(parseSpares("1.5")).toBeNull();
  });
});

describe("buying more", () => {
  it("adds sealed spares behind the open bottle, tracked or not", () => {
    expect(buyMore({ sizeMl: 750, remainingMl: 200, spares: 1 }, 3)).toMatchObject({ spares: 4, remainingMl: 200 });
    expect(buyMore({ sizeMl: null, remainingMl: null }, 1)).toMatchObject({ spares: 1, remainingMl: null });
  });

  it("opens the first one when ours is finished with no spare", () => {
    const empty = { sizeMl: 750, remainingMl: 0, spares: 0 };
    expect(opensWhenBought(empty)).toBe(true);
    expect(buyMore(empty, 1)).toMatchObject({ spares: 0, remainingMl: 750 });
    expect(buyMore(empty, 3)).toMatchObject({ spares: 2, remainingMl: 750 });
    // A spare is already next in line: the new one waits behind it.
    expect(buyMore({ ...empty, spares: 1 }, 1)).toMatchObject({ spares: 2, remainingMl: 0 });
  });

  it("refuses more spares than we count", () => {
    expect(buyMore({ sizeMl: 750, remainingMl: 750, spares: 98 }, 1)).toMatchObject({ spares: 99, remainingMl: 750 });
    expect(buyMore({ sizeMl: 750, remainingMl: 750, spares: 98 }, 2)).toBeNull();
  });

  it("parses how many were bought", () => {
    expect(parseBought(null)).toBe(1);
    expect(parseBought("12")).toBe(12);
    for (const bad of ["0", "13", "-1", "1.5", "lots"]) expect(parseBought(bad)).toBeNull();
  });
});

describe("spares of different sizes", () => {
  const level = { sizeMl: 750, remainingMl: 100, spares: 1 };

  it("each keeps its own size, and opens at it", () => {
    const more = buyMore(level, 2, 1000)!;
    expect(more).toEqual({ sizeMl: 750, remainingMl: 100, spares: 3, spareSizes: [750, 1000, 1000] });
    expect(describeSpares(more)).toBe("3 spares (1 × 750 ml, 2 × 1 L)");
    const second = openNextBottle(openNextBottle(more)!)!;
    expect(second).toEqual({ sizeMl: 1000, remainingMl: 1000, spares: 1, spareSizes: [1000] });
    expect(describeSpares(second)).toBe("1 spare");
  });

  it("a finished bottle is replaced at the size bought", () => {
    expect(buyMore({ sizeMl: 750, remainingMl: 0 }, 1, 1000)).toEqual({ sizeMl: 1000, remainingMl: 1000, spares: 0, spareSizes: [] });
  });

  it("removes one spare of the size picked", () => {
    const mixed = { ...level, spares: 3, spareSizes: [750, 1000, 750] };
    expect(removeOneSpare(mixed, 750)).toEqual({ spares: 2, spareSizes: [750, 1000] });
    expect(removeOneSpare(mixed, 1000)).toEqual({ spares: 2, spareSizes: [750, 750] });
    expect(removeOneSpare(mixed, 500)).toBeNull();
    expect(removeOneSpare({ sizeMl: null, remainingMl: null, spares: 1 }, null)).toEqual({ spares: 0, spareSizes: [] });
  });

  it("spares saved before sizes were kept count as the open bottle's size", () => {
    expect(spareSizesOf({ sizeMl: 750, remainingMl: null, spares: 2, spareSizes: [] })).toEqual([750, 750]);
    expect(spareSizesOf({ sizeMl: 750, remainingMl: null, spares: 1, spareSizes: [1000, 700] })).toEqual([1000]);
  });

  it("correcting the open bottle's size carries to its spares, not to other sizes", () => {
    const before = { sizeMl: 750, remainingMl: 100, spares: 2, spareSizes: [750, 1000] };
    expect(editSpareSizes(before, 700, 3)).toEqual([700, 1000, 700]);
    expect(editSpareSizes(before, 750, 1)).toEqual([750]);
    expect(editSpareSizes(null, 750, 1)).toEqual([750]);
  });
});

describe("sizes in ounces", () => {
  it("reads as ounces, with metric sizes left alone", () => {
    expect(sizeLabel(ozSizeMl(46))).toBe("46 oz");
    expect([375, 500, 750, 1000, 1750].map(sizeLabel)).toEqual(["375 ml", "500 ml", "750 ml", "1 L", "1.75 L"]);
  });

  it("levels say ounces first, by the label", () => {
    expect(describeLeft({ sizeMl: 946, remainingMl: 946 })).toBe("about 32 fl oz (945 ml) left");
    expect(describeLeft({ sizeMl: 946, remainingMl: 473 })).toBe("about 16 fl oz (475 ml) left");
  });

  it("snaps a near-miss to the ounce size", () => {
    expect(parseSize(1361)).toBe(1360);
    expect(parseSize(944.5)).toBe(946);
  });
});

describe("mixers: one running total", () => {
  const juice = (remainingMl: number | null, sizeMl: number | null = 237) => ({ sizeMl, remainingMl, byVolume: true });

  it("buying adds the volume, in any size", () => {
    expect(buyMore(juice(500, 1360), 24, 237)).toMatchObject({ sizeMl: 237, remainingMl: 6188, spares: 0 });
    expect(buyMore(juice(null, null), 1, 1360)).toMatchObject({ sizeMl: 1360, remainingMl: 1360 });
    expect(buyMore(juice(0), 2)).toMatchObject({ remainingMl: 474, spares: 0 }); // nothing to "open"
    expect(buyMore(juice(null, null), 1)).toBeNull();
    expect(buyMore(juice(99_900), 1)).toBeNull();
  });
  it("reads and saves rows, folding in spares from before", () => {
    const old = { size_ml: "1360", remaining_ml: "500", spares: 2, spare_sizes: [237] };
    expect(levelFor("pineapple-juice", old)).toEqual({ sizeMl: 1360, remainingMl: 2097, spares: 0, spareSizes: [], byVolume: true });
    expect(levelFor("navy-rum", old)).toMatchObject({ remainingMl: 500, spares: 2 });
    expect(stockFields(juice(5688))).toEqual({ size_ml: null, pack_ml: 237, remaining_ml: 5688, spares: 0, spare_sizes: [] });
    expect(levelFor("pineapple-juice", stockFields(juice(5688)))).toMatchObject(juice(5688));
    expect(asVolume({ sizeMl: null, remainingMl: null })).toMatchObject({ remainingMl: null });
  });
  it("runs low by what's left in all, not by the container", () => {
    expect(isLow(juice(241, 3785))).toBe(false);
    expect(isLow(juice(240, 3785))).toBe(true);
    expect(isLow(juice(177, 177))).toBe(false); // one new 6 oz can isn't low
    expect(isLow(juice(null))).toBe(false);
  });
  it("types and shows the total in ounces or ml", () => {
    expect(describeLeft(juice(5688))).toBe("about 192 fl oz (5690 ml) left");
    expect(describeVolume(24, 237)).toBe("192 fl oz (5688 ml)");
    expect(volumeField(juice(5688))).toEqual({ amount: "192", unit: "oz" });
    expect(volumeField(juice(1500, 1000))).toEqual({ amount: "1500", unit: "ml" });
    expect(parseVolume("192", "oz", 237)).toBe(5688);
    expect(parseVolume("10", "oz", null)).toBe(295.7);
    expect(parseVolume(" ", "oz", 237)).toBe("untracked");
    expect(parseVolume("lots", "oz", 237)).toBeNull();
    expect(parseVolume("100000", "ml", 237)).toBeNull();
    expect(parseBought("24", 48)).toBe(24);
    expect(parseBought("24")).toBeNull();
  });
});

describe("small and unusual sizes", () => {
  it("bitters start at 4 oz and aren't low at half", () => {
    expect(defaultSizeFor("orange-bitters")).toBe(118);
    expect(defaultSizeFor("navy-rum")).toBe(750);
    expect(isLow(levelFor("orange-bitters", { size_ml: 118, remaining_ml: 59 }))).toBe(false);
    expect(isLow(levelFor("orange-bitters", { size_ml: 118, remaining_ml: 20 }))).toBe(true);
  });
  it("any whole number of ounces reads in ounces", () => {
    expect(sizeLabel(ozSizeMl(4))).toBe("4 oz");
    expect(sizeLabel(ozSizeMl(9))).toBe("9 oz");
    expect(sizeLabel(330)).toBe("330 ml");
    for (const ml of [50, 100, 200, 375, 500, 700, 750, 1000, 1750]) expect(sizeLabel(ml)).not.toContain("oz");
  });
});
