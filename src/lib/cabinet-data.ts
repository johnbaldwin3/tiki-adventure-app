import "server-only";
import { cache } from "react";
import { getSignedInUser } from "./auth/current-taster";
import { cleanAlso, stylesOnHand, type AlsoStyles } from "./also-styles";
import { getIngredient } from "./ingredients";
import { levelFor, type BottleLevel, type RecordedPourLine } from "./inventory";
import { loadCustomStyles } from "./server/custom-styles";
import { createSupabaseServerClient } from "./supabase-server";

/** ingredient id -> exact bottle owned (or null if not specified). */
export type Cabinet = Map<string, string | null>;
/** ingredient id -> bottle size, how much is left (for tracked bottles) and sealed spares. */
export type Inventory = Map<string, BottleLevel>;

/**
 * The shared bar cabinet and bottle levels, read as the signed-in taster
 * (RLS: tasters only). Null when nobody (or a non-taster) is signed in. Ids
 * neither the catalog nor the members' styles know are ignored. Cached per request.
 */
export const fetchBar = cache(async (): Promise<{ cabinet: Cabinet; inventory: Inventory; also: AlsoStyles } | null> => {
  const user = await getSignedInUser();
  if (!user?.taster) return null;
  await loadCustomStyles();
  const db = await createSupabaseServerClient();
  const { data, error } = await db.from("cabinet_items").select("ingredient_id, bottle, size_ml, pack_ml, remaining_ml, spares, spare_sizes, also_styles");
  if (error) throw new Error(`Failed to fetch cabinet: ${error.message}`);
  const cabinet: Cabinet = new Map();
  const inventory: Inventory = new Map();
  const also: AlsoStyles = new Map();
  for (const row of (data ?? []) as {
    ingredient_id: string;
    bottle: string | null;
    size_ml: number | string | null;
    pack_ml: number | string | null;
    remaining_ml: number | string | null;
    spares?: number | string | null;
    spare_sizes?: unknown;
    also_styles?: unknown;
  }[]) {
    if (!getIngredient(row.ingredient_id)) continue;
    cabinet.set(row.ingredient_id, row.bottle);
    inventory.set(row.ingredient_id, levelFor(row.ingredient_id, row));
    const extra = cleanAlso(row.also_styles, row.ingredient_id);
    if (extra.length > 0) also.set(row.ingredient_id, extra);
  }
  return { cabinet, inventory, also };
});

/** Just the cabinet (see fetchBar). */
export const fetchCabinet = cache(async (): Promise<Cabinet | null> => (await fetchBar())?.cabinet ?? null);

/** Every style we can pour, counting what bottles also count as: what recipes are checked against. */
export const fetchOnHand = cache(async (): Promise<Set<string> | null> => {
  const bar = await fetchBar();
  return bar && stylesOnHand(bar.cabinet.keys(), bar.also);
});

export interface PourRecord {
  id: string;
  servings: number;
  lines: RecordedPourLine[];
}

/** One recorded pour of this drink (for the "we made this" confirmation), or null. */
export async function fetchPour(id: string, cocktailId: string): Promise<PourRecord | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const user = await getSignedInUser();
  if (!user?.taster) return null;
  const db = await createSupabaseServerClient();
  const { data, error } = await db
    .from("pours")
    .select("id, servings, lines")
    .eq("id", id)
    .eq("cocktail_id", cocktailId)
    .maybeSingle();
  if (error || !data) return null;
  const n = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v !== "" ? Number(v) : NaN);
  const lines = Array.isArray(data.lines)
    ? (data.lines as { ingredient_id?: unknown; ml?: unknown; taken_ml?: unknown }[])
        .filter((l) => typeof l.ingredient_id === "string" && Number.isFinite(n(l.ml)))
        .map((l) => ({
          ingredientId: l.ingredient_id as string,
          ml: n(l.ml),
          takenMl: Number.isFinite(n(l.taken_ml)) ? n(l.taken_ml) : 0,
        }))
    : [];
  return { id: data.id as string, servings: Number(data.servings), lines };
}

/**
 * The shared shopping list (ingredient ids), read as the signed-in taster
 * (RLS: tasters only). Null when nobody (or a non-taster) is signed in.
 * Unknown ids are ignored. Cached per request.
 */
export const fetchShoppingList = cache(async (): Promise<Set<string> | null> => {
  const user = await getSignedInUser();
  if (!user?.taster) return null;
  await loadCustomStyles();
  const db = await createSupabaseServerClient();
  const { data, error } = await db.from("shopping_items").select("ingredient_id");
  if (error) throw new Error(`Failed to fetch shopping list: ${error.message}`);
  return new Set(
    ((data ?? []) as { ingredient_id: string }[]).map((r) => r.ingredient_id).filter((id) => getIngredient(id))
  );
});
