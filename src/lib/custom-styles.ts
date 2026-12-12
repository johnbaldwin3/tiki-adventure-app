import { FAMILIES, type Family } from "@/data/families";
import type { Ingredient } from "@/data/ingredients";
import { slugify } from "./slug";

/**
 * Styles members make when nothing in the catalog fits a bottle (table
 * custom_styles, migration 0026). Pure helpers; the database side is in
 * src/lib/server/custom-styles.ts.
 */

export const NEW_STYLE_NAME_MAX = 60;
export const CUSTOM_PREFIX = "custom-";
/** Mirrors the DB's custom_styles id check. */
export const CUSTOM_ID_PATTERN = /^custom-[a-z0-9]+(-[a-z0-9]+)*$/;

/** A typed style name, tidied (spaces collapsed, trimmed, capped); "" if too short to be a name. */
export function normalizeStyleName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const name = Array.from(raw.replace(/\s+/g, " ").trim()).slice(0, NEW_STYLE_NAME_MAX).join("").trim();
  return name.length >= 2 && /[\p{L}\p{N}]/u.test(name) ? name : "";
}

export function parseFamily(raw: unknown): Family | null {
  return typeof raw === "string" && (FAMILIES as readonly string[]).includes(raw) ? (raw as Family) : null;
}

/** The id a new style gets: "custom-" + its name as a slug (null if the name has no letters or digits to use). */
export function customStyleId(name: string): string | null {
  const slug = slugify(name).slice(0, 64 - CUSTOM_PREFIX.length).replace(/-+$/, "");
  return slug ? `${CUSTOM_PREFIX}${slug}` : null;
}

const key = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * A style (catalog or one a member made) with this name, ignoring case and
 * accents, so typing "ginger liqueur" again reuses the one we have instead
 * of making a twin. Staples aren't offered as bottle styles, so they're skipped.
 */
export function findStyleByName(name: string, styles: Ingredient[]): Ingredient | undefined {
  const k = key(name);
  return styles.find((s) => !s.staple && key(s.name) === k);
}
