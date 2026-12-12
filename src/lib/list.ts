import type { CocktailRecord } from "./cocktails";
import { byListOrder } from "./order";
import { hasIngredientOrGroup } from "./spirit-groups";
import type { RankedTastingRecord } from "./tasting";

export type ListFilter = "all" | "tasted" | "untasted" | "originals";

export const LIST_FILTERS: { value: ListFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "tasted", label: "Tasted" },
  { value: "untasted", label: "Not yet" },
  { value: "originals", label: "Originals" },
];

/**
 * Reads the ?show= search param. Anything missing or unrecognized falls
 * back to "all" rather than erroring, so a mistyped URL still shows the list.
 */
export function parseListFilter(value: string | string[] | undefined): ListFilter {
  const v = Array.isArray(value) ? value[0] : value;
  return v === "tasted" || v === "untasted" || v === "originals" ? v : "all";
}

export type ListSort = "ranked" | "az";

/** Reads ?sort=: "az" for A–Z by name; anything else keeps the usual ranked order. */
export function parseListSort(value: string | string[] | undefined): ListSort {
  const v = Array.isArray(value) ? value[0] : value;
  return v === "az" ? "az" : "ranked";
}

/** A–Z by name (accents and case ignored), for ?sort=az. */
export function sortAlphabetically<T extends { name: string }>(records: T[]): T[] {
  return records.slice().sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

/** The letter a drink files under in the A–Z list ("#" for names not starting with a letter). */
export function indexLetter(name: string): string {
  const first = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .charAt(0)
    .toUpperCase();
  return /[A-Z]/.test(first) ? first : "#";
}

/** Splits an A–Z sorted list into letter sections, in order. */
export function groupByLetter<T extends { name: string }>(records: T[]): { letter: string; items: T[] }[] {
  const groups: { letter: string; items: T[] }[] = [];
  for (const r of records) {
    const letter = indexLetter(r.name);
    const last = groups[groups.length - 1];
    if (last && last.letter === letter) last.items.push(r);
    else groups.push({ letter, items: [r] });
  }
  return groups;
}

export type ListedCocktail = CocktailRecord & Pick<RankedTastingRecord, "avgRating" | "rank">;

/**
 * Filters and orders the cocktail list:
 *  - "tasted": only tried cocktails, best-rated first (our rank), with
 *    tried-but-unrated ones after, in Difford's order
 *  - "untasted": only untried cocktails, in Difford's order
 *  - "originals": only members' own creations (shared with everyone), in list order
 *  - "all": everything, in list order (Difford's rank, then our recipes)
 */
export function filterCocktails(records: ListedCocktail[], filter: ListFilter): ListedCocktail[] {
  const byDiffords = byListOrder;

  if (filter === "originals") {
    return records.filter((r) => r.isOriginal).sort(byDiffords);
  }
  if (filter === "untasted") {
    return records.filter((r) => !r.tried).sort(byDiffords);
  }
  if (filter === "tasted") {
    return records
      .filter((r) => r.tried)
      .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || byDiffords(a, b));
  }
  return records.slice().sort(byDiffords);
}

// ---------------------------------------------------------------------------
// Ingredient filter (?ing=navy-rum,falernum&match=any)
// ---------------------------------------------------------------------------

export type IngredientMatch = "all" | "any";

/**
 * Reads ?ing= (comma-separated catalog ids, possibly repeated) plus an
 * optional ?add= from the picker form. Unknown ids are dropped; order is
 * kept (first chosen first) and duplicates removed.
 */
export function parseIngredientFilter(
  ing: string | string[] | undefined,
  add: string | string[] | undefined,
  isKnown: (id: string) => boolean
): string[] {
  const parts = [ing, add]
    .flat()
    .filter((v): v is string => typeof v === "string")
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter((v) => v !== "" && isKnown(v));
  return [...new Set(parts)];
}

export function parseIngredientMatch(value: string | string[] | undefined): IngredientMatch {
  const v = Array.isArray(value) ? value[0] : value;
  return v === "any" ? "any" : "all";
}

/**
 * Does a cocktail (given its catalog ingredient ids) satisfy the ingredient
 * filter? A selected id can also be a broad spirit pick ("any-rum"), which
 * any bottle of that kind satisfies.
 */
export function matchesIngredients(cocktailIds: Set<string>, selected: string[], match: IngredientMatch): boolean {
  if (selected.length === 0) return true;
  const has = (id: string) => hasIngredientOrGroup(cocktailIds, id);
  return match === "all" ? selected.every(has) : selected.some(has);
}

/**
 * The "without" filter (?not=lime,any-gin): a drink passes only if it uses
 * none of these (an id can be a broad spirit pick, so "any-gin" leaves out
 * every gin drink). Pass the ids of the drink's required lines, so a drink
 * where the ingredient is only optional still shows. Kept separate from the
 * "with" filter so other "leave these out" lists (an allergy filter, say)
 * can reuse it with their own id sets.
 */
export function matchesExclusions(cocktailIds: Set<string>, excluded: string[]): boolean {
  return excluded.every((id) => !hasIngredientOrGroup(cocktailIds, id));
}

/** Builds a home-list URL, omitting defaults so links stay short and canonical. */
export function listHref({
  show = "all",
  ing = [],
  match = "all",
  q = "",
  c = null,
  style = [],
  not = [],
  sort = "ranked",
}: {
  show?: ListFilter;
  ing?: string[];
  match?: IngredientMatch;
  q?: string;
  /** Collection slug (null = all drinks). */
  c?: string | null;
  /** Style tag ids (all of them). */
  style?: string[];
  /** Ingredient ids the drinks must not use. */
  not?: string[];
  /** List order ("az" adds ?sort=az). */
  sort?: ListSort;
}): string {
  const params = new URLSearchParams();
  if (c) params.set("c", c);
  if (q !== "") params.set("q", q);
  if (show !== "all") params.set("show", show);
  if (ing.length > 0) params.set("ing", ing.join(","));
  if (ing.length > 1 && match === "any") params.set("match", "any");
  if (not.length > 0) params.set("not", not.join(","));
  if (style.length > 0) params.set("style", style.join(","));
  if (sort === "az") params.set("sort", "az");
  const qs = params.toString().replace(/%2C/g, ",");
  return qs ? `/?${qs}` : "/";
}

// ---------------------------------------------------------------------------
// Search (?q=mai tai)
// ---------------------------------------------------------------------------

export const SEARCH_MAX_LENGTH = 60;

/** Reads ?q=: collapsed spaces, trimmed, capped at 60 characters; "" when absent or unsearchable. */
export function parseSearch(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  if (typeof v !== "string") return "";
  const q = Array.from(v.replace(/\s+/g, " ").trim()).slice(0, SEARCH_MAX_LENGTH).join("").trim();
  // Nothing searchable (e.g. only emoji or punctuation) counts as no search.
  return foldForSearch(q) === "" ? "" : q;
}

/** Lowercase, accents and punctuation folded away: "Piña" -> "pina", "Mai-Tai" -> "mai tai". */
export function foldForSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/['‘’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Does a cocktail match the search? Every word must appear (as the start of
 * a word) somewhere in its name, primary spirits or ingredients -- so
 * "jamaican falernum" finds drinks with both, and "rum" doesn't match
 * "drum". `haystack` is the pre-folded searchable text.
 */
export function matchesSearch(haystack: string, q: string): boolean {
  const words = foldForSearch(q).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const padded = ` ${haystack} `;
  return words.every((w) => padded.includes(` ${w}`));
}

/** The folded text a cocktail is searched by. */
export function searchText(parts: { name: string; primarySpirits: string[]; ingredients: string[] }): string {
  return foldForSearch([parts.name, ...parts.primarySpirits, ...parts.ingredients].join(" | "));
}
