import "server-only";
import { cache } from "react";
import type { Family, Ingredient } from "@/data/ingredients";
import { customStyleId, findStyleByName, normalizeStyleName, parseFamily, CUSTOM_ID_PATTERN } from "../custom-styles";
import { allIngredients, setCustomIngredients } from "../ingredients";
import { createSupabaseServerClient } from "../supabase-server";

/**
 * Styles members made (table custom_styles, migration 0026): read once per
 * request into the shared style list (see setCustomIngredients), and made
 * from the bottle forms when nothing in the catalog fits.
 */

/**
 * Refreshes the members' styles for this request. Best effort: if the read
 * fails (signed out, or the migration isn't on this database yet), the
 * styles known so far are kept and the catalog still works.
 */
async function readStyles(): Promise<Ingredient[] | null> {
  try {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.from("custom_styles").select("id, name, family");
    if (error) {
      console.error("custom styles: read failed", error.message);
      return null;
    }
    return ((data ?? []) as { id: unknown; name: unknown; family: unknown }[]).flatMap((r) => {
      const family = parseFamily(r.family);
      const name = normalizeStyleName(r.name);
      return typeof r.id === "string" && CUSTOM_ID_PATTERN.test(r.id) && family && name
        ? [{ id: r.id, name, family, brands: [], custom: true } satisfies Ingredient]
        : [];
    });
  } catch (err) {
    console.error("custom styles: read failed", err);
    return null;
  }
}

async function refresh(): Promise<void> {
  const list = await readStyles();
  if (list) setCustomIngredients(list);
}

/**
 * Refreshes the members' styles for this request. Best effort: if the read
 * fails (signed out, or the migration isn't on this database yet), the
 * styles known so far are kept and the catalog still works.
 */
export const loadCustomStyles = cache(refresh);

export type NewStyleResult = { ok: true; id: string } | { ok: false; reason: "name" | "family" | "error" };

/**
 * The style for a typed name: an existing one with that name (catalog or a
 * member's, ignoring case) if there is one, else a new shared style in
 * that group. Runs as the signed-in taster (RLS: created_by must be them).
 */
export async function findOrCreateStyle(rawName: unknown, rawFamily: unknown, tasterId: string): Promise<NewStyleResult> {
  const name = normalizeStyleName(rawName);
  if (!name) return { ok: false, reason: "name" };
  await loadCustomStyles();
  const existing = findStyleByName(name, allIngredients());
  if (existing) return { ok: true, id: existing.id };
  const family: Family | null = parseFamily(rawFamily);
  if (!family) return { ok: false, reason: "family" };
  const base = customStyleId(name);
  if (!base) return { ok: false, reason: "name" };

  const db = await createSupabaseServerClient();
  // A different name can make the same id ("Rhum X" / "Rhum-X"): number the next one.
  for (let n = 1; n <= 5; n++) {
    const id = n === 1 ? base : `${base.slice(0, 61)}-${n}`;
    const { error } = await db.from("custom_styles").insert({ id, name, family, created_by: tasterId });
    if (!error) {
      await refresh(); // the cached read already ran this request
      return { ok: true, id };
    }
    if (error.code !== "23505") {
      console.error("custom styles: insert failed", error);
      return { ok: false, reason: "error" };
    }
    // Taken: maybe someone just made this very name at the same moment.
    const { data } = await db.from("custom_styles").select("id").ilike("name", name.replace(/[\\%_]/g, "\\$&")).limit(1);
    const same = (data ?? [])[0] as { id?: unknown } | undefined;
    if (typeof same?.id === "string") {
      await refresh();
      return { ok: true, id: same.id };
    }
  }
  return { ok: false, reason: "error" };
}
