import { MAX_SERVINGS } from "./amounts";
import { SLUG_PATTERN } from "./slug";

/**
 * "Back to the recipe" for ingredient pages: a recipe card links each
 * ingredient as /ingredients/<id>?from=<slug>[&serves=N], and the ingredient
 * page turns that back into a link to the card (same batch size). Pure, so
 * it can be tested; anything odd in the URL just drops the back link.
 */

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function cleanServes(v: string | number | string[] | undefined): number | null {
  const n = Number(typeof v === "number" ? v : first(v));
  return Number.isInteger(n) && n > 1 && n <= MAX_SERVINGS ? n : null;
}

/** The ingredient page link from a recipe card. */
export function ingredientHref(ingredientId: string, fromSlug?: string | null, serves?: number): string {
  const base = `/ingredients/${ingredientId}`;
  if (!fromSlug || !SLUG_PATTERN.test(fromSlug)) return base;
  const q = new URLSearchParams({ from: fromSlug });
  const s = cleanServes(serves);
  if (s) q.set("serves", String(s));
  return `${base}?${q}`;
}

export interface RecipeReturn {
  slug: string;
  /** Link back to the card, keeping the batch size. */
  href: string;
  /** The ingredient page's own URL with the same return info (for forms that redirect back). */
  query: string;
}

/** Reads ?from= / ?serves= on an ingredient page. Null when not from a recipe (or junk). */
export function recipeReturn(params: { from?: string | string[]; serves?: string | string[] }): RecipeReturn | null {
  const slug = first(params.from);
  if (!slug || slug.length > 200 || !SLUG_PATTERN.test(slug) || slug === "new") return null;
  const s = cleanServes(params.serves);
  const q = new URLSearchParams({ from: slug });
  if (s) q.set("serves", String(s));
  return { slug, href: `/cocktails/${slug}${s ? `?serves=${s}` : ""}`, query: `?${q}` };
}
