"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSignedInUser } from "@/lib/auth/current-taster";
import { safeNextPath } from "@/lib/auth/validate";
import { fetchCocktailBySlug } from "@/lib/cocktails-data";
import { getIngredient } from "@/lib/ingredients";
import type { DrinkVersions } from "@/lib/versions";
import { fetchCocktailVersions } from "@/lib/versions-data";
import { DEFAULT_SIZE, openNextBottle, parseLevel, parsePercentLeft, parseSize, parseSpares, pourLines } from "@/lib/inventory";
import { normalizeBottle } from "@/lib/cabinet";
import { withParam } from "@/lib/shopping";
import { SLUG_PATTERN } from "@/lib/slug";
import { MAX_SERVINGS } from "@/lib/amounts";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { normalizeBarcode } from "@/lib/barcode";
import { forgetBarcode, rememberBarcode } from "@/lib/server/barcode-lookup";
import { findOrCreateStyle, loadCustomStyles } from "@/lib/server/custom-styles";

/**
 * Bar inventory actions: set a bottle's size and level, record "We made
 * this", and undo it. Plain forms (no JavaScript needed). Server Actions
 * can be POSTed to directly, so inputs are re-checked; writes run as the
 * signed-in taster, so the RLS policies and SECURITY INVOKER functions of
 * migration 0009 apply.
 */

async function requireTaster(next: string) {
  const user = await getSignedInUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user.taster;
}

export async function setBottleLevel(formData: FormData): Promise<void> {
  const returnTo = safeNextPath(String(formData.get("returnTo") ?? "/cabinet/levels"));
  const id = String(formData.get("id") ?? "");
  await loadCustomStyles();
  const back = (status: string) => {
    if (!getIngredient(id)) return withParam(returnTo, "levels", status);
    return `${withParam(withParam(returnTo, "levels", status), "id", id)}#level-${id}`;
  };
  const taster = await requireTaster(returnTo);
  if (!taster || !getIngredient(id)) redirect(back("error"));

  const untrack = formData.get("level") === "untrack";
  const size = parseSize(formData.get("size")) ?? DEFAULT_SIZE;
  const level = parseLevel(formData.get("level"));
  if (!untrack && level === null) redirect(back("error"));

  const db = await createSupabaseServerClient();
  const { data, error } = await db
    .from("cabinet_items")
    .update({
      size_ml: size,
      remaining_ml: untrack ? null : Math.round(size * level! * 10) / 10,
      updated_by: taster.id,
    })
    .eq("ingredient_id", id)
    .select("ingredient_id");
  if (error || !data || data.length === 0) {
    console.error("setBottleLevel failed", error);
    redirect(back("error"));
  }
  revalidatePath("/cabinet");
  redirect(back("saved"));
}

/**
 * "Open the next bottle": one sealed spare becomes the open bottle (full,
 * same size) and the spares count goes down by one. The form sends the
 * spares count it showed, and the update only applies while that's still
 * the count, so a double tap (or both of us tapping) opens one bottle, not two.
 */
export async function openSpare(formData: FormData): Promise<void> {
  const returnTo = safeNextPath(String(formData.get("returnTo") ?? "/cabinet"));
  const id = String(formData.get("id") ?? "");
  const anchor = String(formData.get("anchor") ?? "");
  const back = (status: string) => {
    const url = withParam(withParam(returnTo, "spare", status), "id", id);
    return /^[a-z0-9-]{1,80}$/.test(anchor) ? `${url}#${anchor}` : url;
  };
  if (!getIngredient(id)) redirect(withParam(returnTo, "spare", "error"));
  const taster = await requireTaster(returnTo);
  if (!taster) redirect(back("error"));
  const expected = parseSpares(formData.get("spares"));
  if (expected === null || expected === 0) redirect(back("gone"));

  const db = await createSupabaseServerClient();
  const { data: row, error: readError } = await db
    .from("cabinet_items")
    .select("size_ml, remaining_ml, spares")
    .eq("ingredient_id", id)
    .maybeSingle();
  if (readError || !row) {
    console.error("openSpare: read failed", readError);
    redirect(back("error"));
  }
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  const current = num(row.spares) ?? 0;
  if (current !== expected) redirect(back("gone"));
  const next = openNextBottle({ sizeMl: num(row.size_ml), remainingMl: num(row.remaining_ml), spares: current });
  if (!next) redirect(back("gone"));
  const { data, error } = await db
    .from("cabinet_items")
    .update({ spares: next.spares, remaining_ml: next.remainingMl, updated_by: taster.id })
    .eq("ingredient_id", id)
    .eq("spares", expected)
    .select("ingredient_id");
  if (error) {
    console.error("openSpare failed", error);
    redirect(back("error"));
  }
  if (!data || data.length === 0) redirect(back("gone"));
  revalidatePath("/cabinet");
  revalidatePath("/shopping");
  revalidatePath("/");
  redirect(back("opened"));
}

/**
 * Saves one bottle from its edit page: what it is (its style), which
 * bottle, its size, and how much is left (a typed percent; blank stops
 * tracking). Changing the style moves the bottle to the new style's row;
 * we track one bottle per style, so a style already on the shelf is
 * refused rather than overwritten. A typed new style name (when nothing
 * in the list fits) wins over the list: it's reused if a style with that
 * name exists, or made for everyone.
 */
export async function saveBottle(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "");
  await loadCustomStyles();
  if (!getIngredient(id)) redirect("/cabinet");
  const page = `/cabinet/bottle/${encodeURIComponent(id)}`;
  const taster = await requireTaster(page);
  if (!taster) redirect(withParam(page, "bottle", "error"));

  let styleRaw = String(formData.get("style") ?? id);
  if (String(formData.get("newStyleName") ?? "").trim()) {
    const made = await findOrCreateStyle(formData.get("newStyleName"), formData.get("newStyleFamily"), taster.id);
    if (!made.ok) redirect(withParam(page, "bottle", made.reason === "error" ? "error" : `style-${made.reason}`));
    styleRaw = made.id;
  }
  const style = getIngredient(styleRaw);
  const size = parseSize(formData.get("size"));
  const left = parsePercentLeft(formData.get("percent"));
  if (!style || style.staple || size === null) redirect(withParam(page, "bottle", "error"));
  if (left === null) redirect(withParam(page, "bottle", "percent"));
  const spares = parseSpares(formData.get("spares"));
  if (spares === null) redirect(withParam(page, "bottle", "spares"));
  const rawBarcode = String(formData.get("barcode") ?? "").trim();
  const barcode = normalizeBarcode(rawBarcode);
  if (rawBarcode && !barcode) redirect(withParam(page, "bottle", "barcode"));
  const oldBarcode = normalizeBarcode(formData.get("oldBarcode"));

  const fields = {
    bottle: normalizeBottle(formData.get("bottle")),
    size_ml: size,
    remaining_ml: left === "untracked" ? null : Math.round(size * left * 10) / 10,
    spares,
    updated_by: taster.id,
  };
  const db = await createSupabaseServerClient();

  if (style.id === id) {
    const { data, error } = await db.from("cabinet_items").update(fields).eq("ingredient_id", id).select("ingredient_id");
    if (error || !data || data.length === 0) {
      console.error("saveBottle failed", error);
      redirect(withParam(page, "bottle", "error"));
    }
  } else {
    const { data: taken, error: readError } = await db.from("cabinet_items").select("ingredient_id").in("ingredient_id", [style.id, id]);
    const rows = (taken ?? []) as { ingredient_id: string }[];
    if (readError || !rows.some((r) => r.ingredient_id === id)) {
      console.error("saveBottle: move read failed", readError);
      redirect(withParam(page, "bottle", "error"));
    }
    if (rows.some((r) => r.ingredient_id === style.id)) redirect(withParam(withParam(page, "bottle", "taken"), "style", style.id));
    // A rum's Smuggler's Cove number belonged to the old style, so it isn't carried over.
    const { error: addError } = await db
      .from("cabinet_items")
      .upsert([{ ingredient_id: style.id, ...fields }], { onConflict: "household_id,ingredient_id", ignoreDuplicates: true });
    if (addError) {
      console.error("saveBottle: move insert failed", addError);
      redirect(withParam(page, "bottle", "error"));
    }
    const { error: removeError } = await db.from("cabinet_items").delete().in("ingredient_id", [id]);
    if (removeError) console.error("saveBottle: move cleanup failed", removeError);
  }
  // Its barcode (shared by everyone): kept in step with the bottle's name, style and size;
  // a changed or cleared one comes off (best effort -- the bottle itself is saved).
  if (barcode) {
    await rememberBarcode(barcode, { product: fields.bottle || style.name, ingredientId: style.id, sizeMl: size }, taster.id);
  }
  if (oldBarcode && oldBarcode !== barcode) await forgetBarcode(oldBarcode, id);
  revalidatePath("/cabinet");
  revalidatePath("/shopping");
  redirect(withParam(withParam("/cabinet", "bottle", "saved"), "id", style.id));
}

/** Takes one bottle off the shelf (from its edit page). */
export async function removeBottle(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "");
  await loadCustomStyles();
  if (!getIngredient(id)) redirect("/cabinet");
  const page = `/cabinet/bottle/${encodeURIComponent(id)}`;
  const taster = await requireTaster(page);
  if (!taster) redirect(withParam(page, "bottle", "error"));
  const db = await createSupabaseServerClient();
  const { error } = await db.from("cabinet_items").delete().in("ingredient_id", [id]);
  if (error) {
    console.error("removeBottle failed", error);
    redirect(withParam(page, "bottle", "error"));
  }
  revalidatePath("/cabinet");
  revalidatePath("/shopping");
  redirect(withParam(withParam("/cabinet", "bottle", "removed"), "id", id));
}

/**
 * Empties our household's bar to start fresh (after the confirm page).
 * RLS limits both the read and the delete to the signed-in taster's
 * household, so this can never touch anyone else's bar. The shopping list
 * and the "we made this" history are kept.
 */
export async function clearBar(formData: FormData): Promise<void> {
  const taster = await requireTaster("/cabinet/clear");
  if (!taster || formData.get("confirm") !== "yes") redirect(withParam("/cabinet/clear", "clear", "error"));
  const db = await createSupabaseServerClient();
  const { data, error: readError } = await db.from("cabinet_items").select("ingredient_id");
  if (readError) {
    console.error("clearBar: read failed", readError);
    redirect(withParam("/cabinet/clear", "clear", "error"));
  }
  const ids = ((data ?? []) as { ingredient_id: string }[]).map((r) => r.ingredient_id);
  if (ids.length > 0) {
    const { error } = await db.from("cabinet_items").delete().in("ingredient_id", ids);
    if (error) {
      console.error("clearBar: delete failed", error);
      redirect(withParam("/cabinet/clear", "clear", "error"));
    }
  }
  revalidatePath("/cabinet");
  revalidatePath("/shopping");
  redirect("/cabinet?cleared=1");
}

export async function madeThis(formData: FormData): Promise<void> {
  const slug = String(formData.get("slug") ?? "");
  if (!SLUG_PATTERN.test(slug)) redirect("/");
  const servingsRaw = Number(formData.get("servings"));
  const servings = Number.isInteger(servingsRaw) && servingsRaw >= 1 && servingsRaw <= MAX_SERVINGS ? servingsRaw : 1;
  const card = `/cocktails/${slug}${servings > 1 ? `?serves=${servings}` : ""}`;
  const taster = await requireTaster(card);
  if (!taster) redirect(withParam(card, "made", "error"));

  // A key made when the button was rendered: a double-submit records once.
  const pourId = String(formData.get("pourKey") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(pourId)) redirect(withParam(card, "made", "error"));
  const cocktail = await fetchCocktailBySlug(slug).catch(() => null);
  if (!cocktail) redirect(withParam(card, "made", "error"));
  // Our kept version of the drink, unless they made the original or the trial they're tasting.
  const recipe = formData.get("recipe");
  const versions = recipe === "original" ? {} : await fetchCocktailVersions(cocktail.id).catch(() => ({}) as DrinkVersions);
  const made = recipe === "trial" ? versions.trial : recipe === "original" ? undefined : versions.active;
  if (recipe === "trial" && !made) redirect(withParam(card, "made", "error"));
  const lines = pourLines(made?.ingredients ?? cocktail.ingredients, servings);

  const db = await createSupabaseServerClient();
  const { data: recorded, error } = await db.rpc("record_pour", {
    p_pour_id: pourId,
    p_cocktail_id: cocktail.id,
    p_servings: servings,
    p_lines: lines.map((l) => ({ ingredient_id: l.ingredientId, ml: l.ml })),
  });
  if (error || typeof recorded !== "string") {
    console.error("madeThis failed", error);
    redirect(withParam(card, "made", "error"));
  }
  revalidatePath("/cabinet");
  redirect(`${withParam(card, "made", recorded)}#made`);
}

export async function undoPour(formData: FormData): Promise<void> {
  const slug = String(formData.get("slug") ?? "");
  const pourId = String(formData.get("pourId") ?? "");
  if (!SLUG_PATTERN.test(slug)) redirect("/");
  const servingsRaw = Number(formData.get("servings"));
  const servings = Number.isInteger(servingsRaw) && servingsRaw > 1 && servingsRaw <= MAX_SERVINGS ? servingsRaw : 1;
  const card = `/cocktails/${slug}${servings > 1 ? `?serves=${servings}` : ""}`;
  const taster = await requireTaster(card);
  if (!taster || !/^[0-9a-f-]{36}$/i.test(pourId)) redirect(withParam(card, "made", "error"));
  const db = await createSupabaseServerClient();
  const { data, error } = await db.rpc("undo_pour", { p_pour_id: pourId });
  if (error) {
    console.error("undoPour failed", error);
    redirect(withParam(card, "made", "error"));
  }
  // false: it was already undone (e.g. by the other taster, or a second tap).
  if (data !== true) redirect(`${withParam(card, "made", "gone")}#made`);
  revalidatePath("/cabinet");
  redirect(`${withParam(card, "made", "undone")}#made`);
}
