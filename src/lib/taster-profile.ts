import type { CocktailRecord } from "./cocktails";
import { getIngredient, lineIds } from "./ingredients";
import { byListOrder } from "./order";
import { getStyleTag, type StyleGroup } from "./styles";

/**
 * One taster's profile (/tasters/[initials]): every drink they've rated,
 * and what those ratings say about their taste -- which styles, base
 * spirits and ingredients they score above or below their own average.
 * Pure: it reads only the ratings already on the records, so it shows
 * exactly what the viewer may see (RLS decides whose tastings load).
 */

export interface ProfileDrink {
  name: string;
  slug: string;
  rating: number;
  styles: string[];
  isOriginal: boolean;
  diffordsRank: number | null;
}

export interface Preference {
  /** Style tag id or catalog ingredient id. */
  id: string;
  label: string;
  /** Drinks rated that have it. */
  count: number;
  /** The taster's average for those drinks. */
  average: number;
  /** average minus the taster's overall average (positive: they like it more than usual). */
  lift: number;
}

export interface TasterProfile {
  ratedCount: number;
  average: number | null;
  /** Tried (or marked tried) but no rating yet. */
  unrated: { name: string; slug: string }[];
  /** Highest first; ties in list order. */
  drinks: ProfileDrink[];
  /** Build and flavor styles, best first. */
  styles: Preference[];
  /** Base spirits (the "base" style group), best first. */
  bases: Preference[];
  /** Non-staple catalog ingredients, best first. */
  ingredients: Preference[];
}

/** A preference needs at least this many rated drinks before it's shown (one drink isn't a pattern). */
export const MIN_DRINKS = 2;

const round2 = (n: number) => Math.round(n * 100) / 100;
const isNum = (v: unknown): v is number => typeof v === "number" && !Number.isNaN(v);

function rank(groups: Map<string, { label: string; ratings: number[] }>, overall: number): Preference[] {
  return [...groups]
    .filter(([, g]) => g.ratings.length >= MIN_DRINKS)
    .map(([id, g]) => {
      const average = round2(g.ratings.reduce((s, r) => s + r, 0) / g.ratings.length);
      return { id, label: g.label, count: g.ratings.length, average, lift: round2(average - overall) };
    })
    .sort((a, b) => b.average - a.average || b.count - a.count || a.label.localeCompare(b.label));
}

function add(groups: Map<string, { label: string; ratings: number[] }>, id: string, label: string, rating: number) {
  const g = groups.get(id) ?? { label, ratings: [] };
  g.ratings.push(rating);
  groups.set(id, g);
}

export function computeTasterProfile(records: CocktailRecord[], initials: string): TasterProfile {
  const drinks: ProfileDrink[] = [];
  const unrated: { name: string; slug: string }[] = [];
  for (const r of records) {
    const rating = r.ratings?.[initials];
    if (isNum(rating)) {
      drinks.push({
        name: r.name,
        slug: r.slug,
        rating,
        styles: r.styles ?? [],
        isOriginal: r.isOriginal === true,
        diffordsRank: r.diffordsRank,
      });
    } else if (r.triedBy?.includes(initials)) {
      unrated.push({ name: r.name, slug: r.slug });
    }
  }
  drinks.sort((a, b) => b.rating - a.rating || byListOrder(a, b));

  const empty = { styles: [], bases: [], ingredients: [] };
  if (drinks.length === 0) return { ratedCount: 0, average: null, unrated, drinks, ...empty };
  const overall = round2(drinks.reduce((s, d) => s + d.rating, 0) / drinks.length);

  const styleGroups = new Map<string, { label: string; ratings: number[] }>();
  const baseGroups = new Map<string, { label: string; ratings: number[] }>();
  const ingredientGroups = new Map<string, { label: string; ratings: number[] }>();
  const bySlug = new Map(records.map((r) => [r.slug, r]));
  for (const d of drinks) {
    for (const id of new Set(d.styles)) {
      const tag = getStyleTag(id);
      if (!tag) continue;
      add((tag.group as StyleGroup) === "base" ? baseGroups : styleGroups, id, tag.label, d.rating);
    }
    const r = bySlug.get(d.slug)!;
    // Each ingredient once per drink; staples (lime, sugar, bitters...) are in
    // nearly everything, so they say nothing about taste.
    for (const id of new Set(lineIds(r.ingredientTexts, r.ingredientIds))) {
      const ing = id ? getIngredient(id) : undefined;
      if (!ing || ing.staple) continue;
      add(ingredientGroups, ing.id, ing.name, d.rating);
    }
  }

  return {
    ratedCount: drinks.length,
    average: overall,
    unrated,
    drinks,
    styles: rank(styleGroups, overall),
    bases: rank(baseGroups, overall),
    ingredients: rank(ingredientGroups, overall),
  };
}

// ---------------------------------------------------------------------------
// Suggestions: what to make for this taster
// ---------------------------------------------------------------------------

export interface Suggestion {
  name: string;
  slug: string;
  /** Their rating (favorites) or our guess at it (new drinks), 2 decimals. */
  score: number;
  /** Labels of the liked styles/ingredients that put it here, best first (at most 3). */
  reasons: string[];
  /** Catalog ids the viewer's bar is missing (empty: can make it now). Null when the bar is unknown. */
  missing: string[] | null;
}

export interface TasterSuggestions {
  /** Drinks they've rated at or above their average. */
  favorites: Suggestion[];
  /** Drinks they haven't rated, scored by how much they like what's in them. */
  newPicks: Suggestion[];
}

/** Catalog ids per drink, minus staples (the same "says something about taste" set the preferences use). */
function tasteIds(r: CocktailRecord): string[] {
  return [...new Set(lineIds(r.ingredientTexts, r.ingredientIds))].filter(
    (id): id is string => !!id && !!getIngredient(id) && !getIngredient(id)!.staple
  );
}

/**
 * Drinks to make for this taster. A new drink's guess is their overall
 * average plus the average "lift" of the liked or disliked things in it
 * (its base spirits, styles and ingredients that have a preference), so a
 * rum-and-orgeat drink scores high for someone who loves both. Drinks with
 * fewer than two of those to go on are left out rather than guessed. With a bar (`missing`
 * gives what the viewer's bar lacks; null for unmakeable), only drinks at
 * most `maxMissing` bottles away are kept, ready ones first.
 */
export function suggestForTaster(
  records: CocktailRecord[],
  profile: TasterProfile,
  initials: string,
  missing: ((r: CocktailRecord) => string[] | null) | null,
  { limit = 6, maxMissing = 1 }: { limit?: number; maxMissing?: number } = {}
): TasterSuggestions {
  if (profile.average === null) return { favorites: [], newPicks: [] };
  const overall = profile.average;
  const prefs = new Map([...profile.bases, ...profile.styles, ...profile.ingredients].map((p) => [p.id, p]));

  const withBar = (r: CocktailRecord): string[] | null | undefined => {
    if (!missing) return null;
    const m = missing(r);
    return m === null || m.length > maxMissing ? undefined : m;
  };
  const order = (a: Suggestion, b: Suggestion) =>
    (a.missing?.length ?? 0) - (b.missing?.length ?? 0) || b.score - a.score || a.name.localeCompare(b.name);
  const reasonsFor = (r: CocktailRecord) =>
    [...new Set([...(r.styles ?? []), ...tasteIds(r)])]
      .map((id) => prefs.get(id))
      .filter((p): p is Preference => !!p);

  const favorites: Suggestion[] = [];
  const newPicks: Suggestion[] = [];
  for (const r of records) {
    const m = withBar(r);
    if (m === undefined) continue;
    const rating = r.ratings?.[initials];
    const matched = reasonsFor(r);
    const liked = matched.filter((p) => p.lift > 0).sort((a, b) => b.lift - a.lift).map((p) => p.label).slice(0, 3);
    if (isNum(rating)) {
      if (rating >= overall) favorites.push({ name: r.name, slug: r.slug, score: rating, reasons: liked, missing: m });
      continue;
    }
    // One matching tag is too thin to go on (a Bloody Mary isn't a pick just for being spiced).
    if (matched.length < 2) continue;
    const guess = round2(Math.min(10, overall + matched.reduce((s, p) => s + p.lift, 0) / matched.length));
    // Only drinks we expect them to like at least as much as usual.
    if (guess < overall || liked.length === 0) continue;
    newPicks.push({ name: r.name, slug: r.slug, score: guess, reasons: liked, missing: m });
  }
  return { favorites: favorites.sort(order).slice(0, limit), newPicks: newPicks.sort(order).slice(0, limit) };
}
