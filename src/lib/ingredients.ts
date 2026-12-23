import { FAMILIES, INGREDIENT_ALIASES, INGREDIENTS, type Family, type Ingredient } from "@/data/ingredients";

export type { Family, Ingredient };

const BY_ID = new Map(INGREDIENTS.map((i) => [i.id, i]));

export function getIngredient(id: string): Ingredient | undefined {
  return BY_ID.get(id);
}

/** Liquids outside the juice and mixer families that are bought and used the same way. */
const MIXERS_ELSEWHERE = new Set(["cream-of-coconut", "milk", "cream"]);

/**
 * Juices, sodas and other mixers: we keep one running total of how much we
 * have, whatever it came in (a big bottle, a 24-pack of cans), instead of
 * an open bottle with sealed spares behind it.
 */
export function isMixer(id: string): boolean {
  const family = BY_ID.get(id)?.family;
  return family === "Juices & purées" || family === "Mixers" || MIXERS_ELSEWHERE.has(id);
}

export interface ResolvedIngredient {
  ingredient: Ingredient;
  /** The recipe marks this line "(optional)". */
  optional: boolean;
}

/**
 * Maps a recipe's ingredient wording (exactly as stored) to its catalog
 * entry. Returns null for wording the catalog doesn't know yet, so callers
 * can fall back to showing the plain text.
 */
export function resolveIngredient(text: string): ResolvedIngredient | null {
  const id = INGREDIENT_ALIASES[text.trim()];
  const ingredient = id ? BY_ID.get(id) : undefined;
  if (!ingredient) return null;
  return { ingredient, optional: /\(optional\)/i.test(text) };
}

/**
 * Resolves one recipe line: an explicit catalog id (set on lines of recipes
 * we added ourselves) wins; otherwise the exact wording is looked up.
 */
export function resolveLine(text: string, catalogId?: string | null): ResolvedIngredient | null {
  const explicit = catalogId ? BY_ID.get(catalogId) : undefined;
  if (explicit) return { ingredient: explicit, optional: /\(optional\)/i.test(text) };
  return resolveIngredient(text);
}

/** Catalog ids of a drink's lines (index-aligned with its texts; null where unknown). */
export function lineIds(texts: string[], ids?: (string | null | undefined)[]): (string | null)[] {
  return texts.map((t, i) => resolveLine(t, ids?.[i])?.ingredient.id ?? null);
}

/**
 * Short names for a drink's ingredient lines, in pour order, for the list
 * row ("Navy rum, Lime juice, Falernum"). Uses the catalog name when the
 * line resolves, else the recipe's own wording; notes in brackets
 * ("(freshly squeezed)", "(optional)") are dropped to keep it short.
 */
export function shortIngredientNames(texts: string[], ids?: (string | null | undefined)[]): string[] {
  return texts
    .map((t, i) => {
      const name = resolveLine(t, ids?.[i])?.ingredient.name ?? t;
      return name.replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
    })
    .filter((n) => n !== "");
}

/** Catalog grouped by family, in FAMILIES order, each family sorted by name. */
export function ingredientsByFamily(list: Ingredient[] = INGREDIENTS): { family: Family; items: Ingredient[] }[] {
  return FAMILIES.map((family) => ({
    family,
    items: list.filter((i) => i.family === family).sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((g) => g.items.length > 0);
}

export interface CocktailIngredientLines {
  slug: string;
  ingredientTexts: string[];
  /** Explicit catalog ids per line (our own recipes), index-aligned with ingredientTexts. */
  ingredientIds?: (string | null)[];
}

/**
 * For each catalog id, the slugs of cocktails that use it (a cocktail is
 * listed once even if it uses the ingredient on several lines).
 */
export function cocktailsByIngredient(cocktails: CocktailIngredientLines[]): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const c of cocktails) {
    const ids = new Set(lineIds(c.ingredientTexts, c.ingredientIds).filter((id): id is string => !!id));
    for (const id of ids) index.set(id, [...(index.get(id) ?? []), c.slug]);
  }
  return index;
}

/** Every original wording that maps to this catalog id (for "written in recipes as"). */
export function aliasesFor(id: string): string[] {
  return Object.entries(INGREDIENT_ALIASES)
    .filter(([, v]) => v === id)
    .map(([k]) => k)
    .sort((a, b) => a.localeCompare(b));
}
