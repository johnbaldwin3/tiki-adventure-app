import "server-only";
import { cache } from "react";
import { unstable_rethrow } from "next/navigation";
import { INGREDIENTS } from "@/data/ingredients";
import { asUpcA, parseVolumeMl, productName, tidy } from "../barcode";
import { guessStyle, normalizeName } from "../bottle-guess";
import { getIngredient } from "../ingredients";
import { parseSize } from "../inventory";
import { createSupabaseServerClient } from "../supabase-server";
import { loadCustomStyles } from "./custom-styles";

/**
 * Looks up a bottle's barcode, quickest first:
 *  1. bottle_barcodes (migration 0022): a barcode someone in Equal Parts
 *     already saved, with its style and size -- instant and exact;
 *  2. Open Food Facts (free, no key; patchy for spirits);
 *  3. UPCitemdb's free trial API (no key, ~100 lookups a day).
 * A listing gives a name (and often a size); the style is guessed from the
 * catalog's example brands. Listing text is untrusted: it only pre-fills a
 * form the taster checks.
 */

export type BarcodeSource = "ours" | "openfoodfacts" | "upcitemdb";

export interface BarcodeHit {
  source: BarcodeSource;
  product: string;
  catalogId: string;
  sizeMl: number | null;
}

const LOOKUP_MS = 6000;
const HEADERS = { "User-Agent": "EqualParts/1.0 (home bar app)", Accept: "application/json" };
// Tests point these at the mock; never overridable in production.
const TEST_OVERRIDES = process.env.VERCEL_ENV !== "production";
const offBase = () => (TEST_OVERRIDES && process.env.OPEN_FOOD_FACTS_BASE_URL) || "https://world.openfoodfacts.org";
const upcBase = () => (TEST_OVERRIDES && process.env.UPCITEMDB_BASE_URL) || "https://api.upcitemdb.com";

const styles = () => INGREDIENTS.filter((i) => !i.staple).map((i) => ({ id: i.id, brands: i.brands }));
const knownId = (v: unknown) => (typeof v === "string" && getIngredient(v) && !getIngredient(v)!.staple ? v : "");

async function getJson(url: string): Promise<unknown> {
  try {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(LOOKUP_MS), cache: "no-store" });
    if (!res.ok) {
      if (res.status !== 404) console.error(`barcode lookup ${new URL(url).host}: HTTP ${res.status}`);
      return null;
    }
    return await res.json();
  } catch (err) {
    console.error(`barcode lookup ${new URL(url).host} failed`, err);
    return null;
  }
}

function fromListing(source: BarcodeSource, brand: unknown, name: unknown, ...sizeTexts: unknown[]): BarcodeHit | null {
  const product = productName(brand, name);
  if (!product) return null;
  const sizeMl = sizeTexts.map(parseVolumeMl).find((s) => s !== null) ?? null;
  return { source, product, catalogId: guessStyle(product, styles()), sizeMl };
}

/** Open Food Facts product API (v2). */
export async function lookupOpenFoodFacts(code: string): Promise<BarcodeHit | null> {
  const body = (await getJson(
    `${offBase()}/api/v2/product/${code}.json?fields=product_name,product_name_en,brands,quantity`
  )) as { status?: number; product?: Record<string, unknown> } | null;
  if (body?.status !== 1 || !body.product) return null;
  const p = body.product;
  return fromListing("openfoodfacts", p.brands, p.product_name_en || p.product_name, p.quantity, p.product_name);
}

/** UPCitemdb's free trial lookup. */
export async function lookupUpcItemDb(code: string): Promise<BarcodeHit | null> {
  const body = (await getJson(`${upcBase()}/prod/trial/lookup?upc=${asUpcA(code)}`)) as {
    code?: string;
    items?: Record<string, unknown>[];
  } | null;
  const item = body?.code === "OK" ? body.items?.[0] : undefined;
  if (!item) return null;
  return fromListing("upcitemdb", item.brand, item.title, item.size, item.title, item.description);
}

/** A barcode someone in Equal Parts already saved (null if none, or the table isn't there yet). */
export async function lookupOurs(code: string): Promise<BarcodeHit | null> {
  await loadCustomStyles();
  const db = await createSupabaseServerClient();
  const { data, error } = await db.from("bottle_barcodes").select("product, ingredient_id, size_ml").eq("barcode", code).limit(1);
  if (error) {
    console.error("bottle_barcodes read failed", error);
    return null;
  }
  const row = (data ?? [])[0] as { product: string; ingredient_id: string; size_ml: number | string | null } | undefined;
  if (!row) return null;
  return {
    source: "ours",
    product: tidy(row.product),
    catalogId: knownId(row.ingredient_id),
    sizeMl: parseSize(row.size_ml),
  };
}

/** Ours first, then the free databases in turn. Null when nobody knows it. */
export async function lookupBarcode(code: string): Promise<BarcodeHit | null> {
  return (await lookupOurs(code)) ?? (await lookupOpenFoodFacts(code)) ?? (await lookupUpcItemDb(code));
}

/** Remembers a saved bottle's barcode for everyone's next scan (best effort). */
export async function rememberBarcode(
  code: string,
  bottle: { product: string; ingredientId: string; sizeMl: number },
  tasterId: string
): Promise<void> {
  const db = await createSupabaseServerClient();
  const { error } = await db.from("bottle_barcodes").upsert(
    {
      barcode: code,
      product: bottle.product,
      ingredient_id: bottle.ingredientId,
      size_ml: bottle.sizeMl,
      updated_by: tasterId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "barcode" }
  );
  if (error) console.error("bottle_barcodes save failed", error);
}

/** Bottles saved by barcode, for suggestions while typing (empty if the table isn't there yet). */
export const fetchScannedBottles = cache(async (): Promise<{ product: string; catalogId: string; sizeMl: number | null }[]> => {
  await loadCustomStyles();
  const db = await createSupabaseServerClient();
  const { data, error } = await db
    .from("bottle_barcodes")
    .select("product, ingredient_id, size_ml")
    .order("updated_at", { ascending: false })
    .limit(1000);
  if (error) {
    console.error("bottle_barcodes list failed", error);
    return [];
  }
  return ((data ?? []) as { product: string; ingredient_id: string; size_ml: number | string | null }[])
    .map((r) => ({ product: tidy(r.product), catalogId: knownId(r.ingredient_id), sizeMl: parseSize(r.size_ml) }))
    .filter((r) => r.product && r.catalogId);
});

/** Which sizes of a bottle (its style and name) already have a barcode saved. Best effort: none if they can't load. */
export async function fetchBarcodeSizes(): Promise<(ingredientId: string, bottle: string | null | undefined) => number[]> {
  const saved = await fetchScannedBottles().catch((err) => {
    unstable_rethrow(err);
    console.error("failed to load barcode sizes", err);
    return [];
  });
  return (ingredientId, bottle) => {
    const want = normalizeName(bottle || getIngredient(ingredientId)?.name || "").trim();
    return saved.flatMap((b) => (b.catalogId === ingredientId && b.sizeMl && normalizeName(b.product).trim() === want ? [b.sizeMl] : []));
  };
}

/**
 * The barcode saved for one bottle in our bar (its style, name and size: a
 * different size has a different barcode), or null. A bottle with no name
 * of its own is saved under its style's name.
 */
export async function barcodeForBottle(ingredientId: string, product: string, sizeMl: number | null): Promise<string | null> {
  const db = await createSupabaseServerClient();
  const { data, error } = await db
    .from("bottle_barcodes")
    .select("barcode, product, size_ml")
    .eq("ingredient_id", ingredientId)
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("bottle_barcodes read for bottle failed", error);
    return null;
  }
  const want = normalizeName(product).trim();
  const row = ((data ?? []) as { barcode: string; product: string; size_ml: number | string | null }[]).find((r) => {
    const size = parseSize(r.size_ml);
    return normalizeName(r.product).trim() === want && (sizeMl === null || size === null || size === sizeMl);
  });
  return row?.barcode ?? null;
}

/** Takes a barcode off, if it still belongs to this style (best effort; migration 0023). */
export async function forgetBarcode(code: string, ingredientId: string): Promise<void> {
  const db = await createSupabaseServerClient();
  const { error } = await db.from("bottle_barcodes").delete().eq("barcode", code).eq("ingredient_id", ingredientId);
  if (error) console.error("bottle_barcodes remove failed", error);
}
