import { drinkAvailability, type CabinetDrink } from "./cabinet";
import { byListOrder } from "./order";

/**
 * "Pick a drink": every drink our bar can make, or nearly make, grouped by
 * how many bottles we're missing (0, 1, 2 -- more than that isn't a pick
 * for tonight). Uses the same matching as the bar page (drinkAvailability):
 * staples (fresh citrus, water, soda, salt, Angostura) are assumed on hand,
 * "(optional)" lines don't count, and a drink with a line the catalog
 * doesn't recognise is left out, since we can't tell if we have it.
 *
 * Within a group, our favourites come first: drinks by our average rating,
 * with untried (or unrated) ones counted as our overall average, so a new
 * drink sits between the ones we loved and the ones we didn't. Ties go to
 * list order (Difford's rank, then our own recipes by name).
 */

export const MAX_MISSING = 2;

export interface PickDrink extends CabinetDrink {
  avgRating: number | null;
  styles?: string[];
}

export interface PickRow<D extends PickDrink = PickDrink> {
  drink: D;
  /** Catalog ids we don't have, in recipe order. */
  missing: string[];
}

export interface PickGroup<D extends PickDrink = PickDrink> {
  missingCount: number;
  rows: PickRow<D>[];
}

export type PickShow = "all" | "tasted" | "untasted";

export interface PickOptions {
  /** "tasted": only drinks we've tried; "untasted": only ones we haven't. */
  show?: PickShow;
  /** A base-spirit style id ("rum", "gin"…): only drinks tagged with it. */
  base?: string | null;
}

/** Our average rating across the drinks we've rated (0 if none yet). */
export function averageOfRatings(drinks: { avgRating: number | null }[]): number {
  const rated = drinks.filter((d): d is { avgRating: number } => typeof d.avgRating === "number");
  return rated.length > 0 ? rated.reduce((sum, d) => sum + d.avgRating, 0) / rated.length : 0;
}

export function pickDrinks<D extends PickDrink>(drinks: D[], have: Set<string>, { show = "all", base = null }: PickOptions = {}): PickGroup<D>[] {
  // The average is over every rated drink, not just the shown ones, so a
  // filter doesn't shift where untried drinks land.
  const mean = averageOfRatings(drinks);
  const score = (d: D) => d.avgRating ?? mean;

  const groups: PickRow<D>[][] = Array.from({ length: MAX_MISSING + 1 }, () => []);
  for (const d of drinks) {
    if (show === "tasted" && !d.tried) continue;
    if (show === "untasted" && d.tried) continue;
    if (base && !d.styles?.includes(base)) continue;
    const { missing, unknown } = drinkAvailability(d, have);
    if (unknown.length > 0 || missing.length > MAX_MISSING) continue;
    groups[missing.length].push({ drink: d, missing });
  }
  return groups.map((rows, missingCount) => ({
    missingCount,
    rows: rows.sort((a, b) => score(b.drink) - score(a.drink) || byListOrder(a.drink, b.drink)),
  }));
}

/** Reads ?show= for the pick page (same values as the home list's). */
export function parsePickShow(value: string | string[] | undefined): PickShow {
  const v = Array.isArray(value) ? value[0] : value;
  return v === "tasted" || v === "untasted" ? v : "all";
}

/** Reads ?base= against the known base-spirit style ids; anything else is "any". */
export function parsePickBase(value: string | string[] | undefined, isBase: (id: string) => boolean): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === "string" && isBase(v) ? v : null;
}

/** Builds a pick-page URL, leaving out defaults so links stay short. */
export function pickHref({ show = "all", base = null, all = false }: PickOptions & { all?: boolean } = {}): string {
  const params = new URLSearchParams();
  if (base) params.set("base", base);
  if (show !== "all") params.set("show", show);
  if (all) params.set("all", "1");
  const qs = params.toString();
  return qs ? `/pick?${qs}` : "/pick";
}
