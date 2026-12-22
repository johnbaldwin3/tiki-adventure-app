import { describe, expect, it } from "vitest";
import { asUpcA, normalizeBarcode, parseVolumeMl, productName, suggestBottles, type KnownBottle } from "./barcode";

describe("normalizeBarcode", () => {
  it("stores UPC-A and EAN-13 the same way (13 digits)", () => {
    expect(normalizeBarcode("080432400432")).toBe("0080432400432");
    expect(normalizeBarcode("0080432400432")).toBe("0080432400432");
    expect(normalizeBarcode("0 80432 40043 2")).toBe("0080432400432");
    expect(normalizeBarcode("00080432400432")).toBe("0080432400432");
  });
  it("keeps EAN-13 and EAN-8", () => {
    expect(normalizeBarcode("5010327000176")).toBe("5010327000176");
    expect(normalizeBarcode("96385074")).toBe("96385074");
  });
  it("rejects a wrong check digit, letters, odd lengths and zeros", () => {
    expect(normalizeBarcode("080432400433")).toBeNull();
    expect(normalizeBarcode("08043240043a")).toBeNull();
    expect(normalizeBarcode("12345")).toBeNull();
    expect(normalizeBarcode("0000000000000")).toBeNull();
    expect(normalizeBarcode(null)).toBeNull();
  });
  it("gives UPC-A back for lookups", () => {
    expect(asUpcA("0080432400432")).toBe("080432400432");
    expect(asUpcA("5010327000176")).toBe("5010327000176");
  });
});

describe("parseVolumeMl", () => {
  it("reads usual bottle sizes", () => {
    expect(parseVolumeMl("750 ml")).toBe(750);
    expect(parseVolumeMl("Rum 750ML 80 Proof")).toBe(750);
    expect(parseVolumeMl("70 cl")).toBe(700);
    expect(parseVolumeMl("1.75L")).toBe(1750);
    expect(parseVolumeMl("1,5 l")).toBe(1500);
    expect(parseVolumeMl("1 Liter")).toBe(1000);
  });
  it("ignores non-volumes and tiny or huge amounts", () => {
    expect(parseVolumeMl("12 fl oz")).toBe(355);
    expect(parseVolumeMl("Pineapple Juice 46 oz")).toBe(1360);
    expect(parseVolumeMl("32 FL. OZ. (946 ml)")).toBe(946);
    expect(parseVolumeMl("Lot 5")).toBeNull();
    expect(parseVolumeMl("5 ml")).toBeNull();
    expect(parseVolumeMl(undefined)).toBeNull();
  });
});

describe("productName", () => {
  it("puts the brand first without repeating it", () => {
    expect(productName("Smith & Cross", "Smith & Cross Traditional Jamaica Rum")).toBe("Smith & Cross Traditional Jamaica Rum");
    expect(productName("Plantation", "O.F.T.D. Overproof Rum")).toBe("Plantation O.F.T.D. Overproof Rum");
  });
  it("uses the first of several brands and drops sizes", () => {
    expect(productName("Bacardi, Bacardi Ltd", "Superior White Rum 750ml")).toBe("Bacardi Superior White Rum");
  });
  it("falls back to whichever is there", () => {
    expect(productName("", "Campari")).toBe("Campari");
    expect(productName("Campari", "")).toBe("Campari");
    expect(productName(undefined, undefined)).toBe("");
  });
});

describe("suggestBottles", () => {
  const known: KnownBottle[] = [
    { product: "Smith & Cross Traditional Jamaica Rum", catalogId: "overproof-aged-pot-rum", sizeMl: 750, from: "scanned" },
    { product: "Smith & Cross", catalogId: "overproof-aged-pot-rum", sizeMl: null, from: "catalog" },
    { product: "Plantation O.F.T.D.", catalogId: "overproof-rum", sizeMl: null, from: "catalog" },
    { product: "Hamilton Jamaican Pot Still Black", catalogId: "black-rum", sizeMl: null, from: "catalog" },
  ];
  it("matches the start of each typed word", () => {
    expect(suggestBottles("smith cr", known).map((b) => b.product)).toEqual(["Smith & Cross Traditional Jamaica Rum", "Smith & Cross"]); // scanned (has a size) first
    expect(suggestBottles("jam", known).map((b) => b.product)).toEqual([
      "Smith & Cross Traditional Jamaica Rum",
      "Hamilton Jamaican Pot Still Black",
    ]);
    expect(suggestBottles("oftd", known).map((b) => b.product)).toEqual(["Plantation O.F.T.D."]);
  });
  it("needs a couple of letters and dedupes names", () => {
    expect(suggestBottles("s", known)).toEqual([]);
    expect(suggestBottles("Smith", [...known, known[1]])).toHaveLength(2);
  });
});
