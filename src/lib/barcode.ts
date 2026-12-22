import { ozSizeMl } from "./inventory";
import { normalizeName } from "./bottle-guess";

/**
 * Pure parts of the quicker ways to add a bottle: barcodes (UPC/EAN off a
 * bottle, checked and stored one way), bottle sizes read from a product
 * listing ("750 ml", "1.75 L", "70cl"), and the "as you type" bottle
 * suggestions. Network lookups: src/lib/server/barcode-lookup.ts.
 */

/** GTIN check digit (the last digit) of an 8-, 12-, 13- or 14-digit code. */
function checkDigitOk(code: string): boolean {
  const digits = [...code].map(Number);
  const check = digits.pop()!;
  // From the right (before the check digit): weights 3, 1, 3, 1...
  const sum = digits.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/**
 * A scanned or typed barcode in one stored form, or null if it isn't a
 * valid UPC/EAN. UPC-A (12 digits) and EAN-13 are the same code with or
 * without a leading 0, so both become 13 digits; a GTIN-14 with a leading 0
 * drops it. EAN-8 stays 8 digits. Spaces and dashes are ignored.
 */
export function normalizeBarcode(raw: unknown): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  let code = String(raw).replace(/[\s-]/g, "");
  if (!/^\d+$/.test(code)) return null;
  if (code.length === 14 && code.startsWith("0")) code = code.slice(1);
  if (code.length === 12) code = `0${code}`;
  if (code.length !== 8 && code.length !== 13) return null;
  if (/^0+$/.test(code) || !checkDigitOk(code)) return null;
  return code;
}

/** The code as UPC-A (12 digits) when it is one, for lookups that prefer it. */
export function asUpcA(code: string): string {
  return code.length === 13 && code.startsWith("0") ? code.slice(1) : code;
}

const UNIT_ML: Record<string, number> = { ml: 1, cl: 10, dl: 100, l: 1000, lt: 1000, ltr: 1000, liter: 1000, litre: 1000 };

/**
 * A bottle size in ml from a product listing's text ("750 ml", "1.75L",
 * "70 cl", "Rum 750ML 80 Proof"), or null. Only usual bottle-ish volumes
 * (50 ml to 5 L) count; fluid ounces are left alone (too often a mixer).
 */
export function parseVolumeMl(text: unknown): number | null {
  if (typeof text !== "string") return null;
  const m = text.toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(ml|cl|dl|ltr|lt|litre|liter|l)\b/);
  if (!m) {
    // Only ounces given ("46 fl oz"): juices and mixers.
    const oz = text.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(?:fl\.?\s*|fluid\s+)?(?:oz|ounces?)\b/);
    const ozMl = oz ? ozSizeMl(Number(oz[1])) : NaN;
    return ozMl >= 50 && ozMl <= 5000 ? ozMl : null;
  }
  const ml = Math.round(Number(m[1].replace(",", ".")) * UNIT_ML[m[2]]);
  return Number.isFinite(ml) && ml >= 50 && ml <= 5000 ? ml : null;
}

/** Whitespace tidied and cut to `max` characters (untrusted listing text). */
export function tidy(v: unknown, max = 120): string {
  return typeof v === "string" ? Array.from(v.replace(/\s+/g, " ").trim()).slice(0, max).join("").trim() : "";
}

/**
 * "Brand + product" for a listing that gives them apart, without saying the
 * brand twice ("Smith & Cross" + "Smith & Cross Traditional Jamaica Rum").
 * A listing's sizes ("750 ml") are dropped from the name.
 */
export function productName(brand: unknown, name: unknown): string {
  const b = tidy(brand, 60).split(",")[0].trim();
  const n = tidy(name, 160)
    .replace(/\b\d+(?:[.,]\d+)?\s*(ml|cl|dl|ltr|lt|litre|liter|l|(?:fl\.?\s*)?oz)\b\.?/gi, "")
    .replace(/\s+/g, " ")
    .replace(/[\s,–-]+$/, "")
    .trim();
  if (!n) return tidy(b);
  if (!b || normalizeName(n).includes(normalizeName(b))) return tidy(n);
  return tidy(`${b} ${n}`);
}

/** A bottle we can suggest while typing: from a scanned barcode, or a catalog style's example brand. */
export interface KnownBottle {
  product: string;
  catalogId: string;
  sizeMl: number | null;
  /** "scanned": someone in Equal Parts has saved this bottle; "catalog": an example brand. */
  from: "scanned" | "catalog";
}

/** Shortest typed text worth suggesting from. */
const MIN_SUGGEST = 2;

/**
 * Up to `limit` bottles that fit what's being typed: every typed word must
 * start a word of the bottle's name ("smith cr" -> "Smith & Cross"). Names
 * that start with the typed text come first, then scanned bottles (they
 * carry a size), then shorter names.
 */
export function suggestBottles(typed: string, known: KnownBottle[], limit = 6): KnownBottle[] {
  const words = normalizeName(typed).trim().split(" ").filter(Boolean);
  if (words.join("").length < MIN_SUGGEST) return [];
  const query = words.join(" ");
  const seen = new Set<string>();
  const hits: { bottle: KnownBottle; starts: boolean; name: string }[] = [];
  for (const bottle of known) {
    const name = normalizeName(bottle.product).trim();
    if (!name || seen.has(name)) continue;
    const nameWords = name.split(" ");
    if (!words.every((w) => nameWords.some((nw) => nw.startsWith(w)))) continue;
    seen.add(name);
    hits.push({ bottle, starts: name.startsWith(query), name });
  }
  hits.sort(
    (a, b) =>
      Number(b.starts) - Number(a.starts) ||
      Number(b.bottle.from === "scanned") - Number(a.bottle.from === "scanned") ||
      a.name.length - b.name.length ||
      a.name.localeCompare(b.name)
  );
  return hits.slice(0, limit).map((h) => h.bottle);
}
