import { MAX_ALSO } from "./also-styles-limit";
import { getIngredient } from "./ingredients";
import type { BottleLevel, PourLine } from "./inventory";

/**
 * Extra styles a bottle counts as (cabinet_items.also_styles, migration
 * 0029): an aged rum can also be what we reach for when a recipe wants a
 * light gold rum. A bottle still has one main style, which is its row.
 */

/** main style id -> the other styles that bottle counts as (only bottles with some). */
export type AlsoStyles = Map<string, string[]>;

/** Extra styles as submitted or stored: known, not a staple, not the main style, no repeats, at most MAX_ALSO. */
export function cleanAlso(raw: unknown, mainId: string): string[] {
  if (!Array.isArray(raw)) return [];
  const known = raw.filter((v): v is string => {
    const i = typeof v === "string" ? getIngredient(v) : undefined;
    return !!i && !i.staple && i.id !== mainId;
  });
  return [...new Set(known)].slice(0, MAX_ALSO);
}

/** Every style we can pour: each bottle's own, plus what it also counts as. */
export function stylesOnHand(shelf: Iterable<string>, also: AlsoStyles): Set<string> {
  return new Set([...shelf, ...[...also.values()].flat()]);
}

/** The bottles (by main style) that also count as this style, by name. */
export function standInsFor(styleId: string, also: AlsoStyles): string[] {
  const name = (id: string) => getIngredient(id)?.name ?? id;
  return [...also].flatMap(([id, styles]) => (styles.includes(styleId) ? [id] : [])).sort((a, b) => name(a).localeCompare(name(b)));
}

/**
 * The bottle a recipe's style is poured from: its own if it's on the shelf,
 * else one that also counts as it (one with some left first). Null if none.
 */
export function bottleFor(styleId: string, inventory: Map<string, BottleLevel>, also: AlsoStyles): string | null {
  if (inventory.has(styleId)) return styleId;
  const standIns = standInsFor(styleId, also);
  return standIns.find((id) => (inventory.get(id)?.remainingMl ?? 0) > 0) ?? standIns[0] ?? null;
}

/** Points each pour at the bottle it comes from; two styles from one bottle are added up. */
export function pourFromBar(lines: PourLine[], inventory: Map<string, BottleLevel>, also: AlsoStyles): PourLine[] {
  const byBottle = new Map<string, number>();
  for (const l of lines) {
    const id = bottleFor(l.ingredientId, inventory, also) ?? l.ingredientId;
    byBottle.set(id, (byBottle.get(id) ?? 0) + l.ml);
  }
  return [...byBottle].map(([ingredientId, ml]) => ({ ingredientId, ml: Math.round(ml * 10) / 10 }));
}
