"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { getSignedInUser } from "@/lib/auth/current-taster";
import { safeNextPath } from "@/lib/auth/validate";
import { fetchCocktailBySlug } from "@/lib/cocktails-data";
import { getIngredient, isMixer } from "@/lib/ingredients";
import type { DrinkVersions } from "@/lib/versions";
import { fetchCocktailVersions } from "@/lib/versions-data";
import { asVolume, buyMore, editSpareSizes, levelFor, MAX_BOUGHT, MAX_MIXER_BOUGHT, MAX_SPARES, needsRestock, openNextBottle, opensWhenBought, parseBought, parseLevel, removeOneSpare, type BottleLevel, parsePercentLeft, parseSize, parseSpares, parseVolume, pourLines, stockFields } from "@/lib/inventory";
import { cleanAlso, pourFromBar } from "@/lib/also-styles";
import { fetchBar } from "@/lib/cabinet-data";
import { normalizeBottle } from "@/lib/cabinet";
import { withParam } from "@/lib/shopping";
import { SLUG_PATTERN } from "@/lib/slug";
import { MAX_SERVINGS } from "@/lib/amounts";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { normalizeBarcode } from "@/lib/barcode";
import { forgetBarcode, lookupOurs, rememberBarcode } from "@/lib/server/barcode-lookup";
import { todayInEastern } from "@/lib/tasting-form";
import { findOrCreateStyle, loadCustomStyles } from "@/lib/server/custom-styles";

/**
 * Bar inventory actions: set a bottle's size and level, record "We made
 * this", and undo it. Plain forms (no JavaScript needed). Server Actions
 * can be POSTed to directly, so inputs are re-checked; writes run as the
 * signed-in taster, so the RLS policies and SECURITY INVOKER functions of
 * migration 0009 apply.
 */

type ServerDb = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/** The stock columns exactly as saved, to update a row only while they still hold. */
type RawStock = { remaining_ml: number | string | null; spares: number };

/** One bottle's name, size, level and spares as saved now; level is null when it's not on the shelf. */
async function readLevel(db: ServerDb, id: string): Promise<{ level: BottleLevel | null; bottle: string | null; raw: RawStock | null; error: unknown }> {
  const { data, error } = await db
    .from("cabinet_items")
    .select("bottle, size_ml, pack_ml, remaining_ml, spares, spare_sizes")
    .eq("ingredient_id", id)
    .maybeSingle();
  if (error || !data) return { level: null, bottle: null, raw: null, error };
  return { level: levelFor(id, data), bottle: data.bottle as string | null, raw: data as RawStock, error: null };
}

/** Saves a mixer's new total, only while its stock is still what we read (raw; null: not on our shelf yet), so no purchase or pour gets lost. */
async function saveMixer(db: ServerDb, id: string, raw: RawStock | null, level: BottleLevel, tasterId: string) {
  const fields = { ...stockFields(level), updated_by: tasterId };
  if (!raw) {
    return db
      .from("cabinet_items")
      .upsert([{ ingredient_id: id, bottle: null, ...fields }], { onConflict: "household_id,ingredient_id", ignoreDuplicates: true })
      .select("ingredient_id");
  }
  const update = db.from("cabinet_items").update(fields).eq("ingredient_id", id).eq("spares", raw.spares);
  return (raw.remaining_ml === null ? update.is("remaining_ml", null) : update.eq("remaining_ml", raw.remaining_ml)).select("ingredient_id");
}

/** Takes something off the shopping list (best effort: the bar itself is already saved). */
async function takeOffList(db: ServerDb, id: string): Promise<void> {
  const { error } = await db.from("shopping_items").delete().in("ingredient_id", [id]);
  if (error) console.error("inventory: shopping list tidy-up failed", error);
}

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

  if (isMixer(id)) {
    const db = await createSupabaseServerClient();
    const { level: before } = await readLevel(db, id);
    const total = parseVolume(formData.get("amount"), formData.get("unit"), before?.sizeMl ?? null);
    if (!before || total === null) redirect(back(before ? "amount" : "error"));
    const after: BottleLevel = { sizeMl: before.sizeMl, remainingMl: total === "untracked" ? null : total, byVolume: true };
    const { data, error } = await db
      .from("cabinet_items")
      .update({ ...stockFields(after), updated_by: taster.id })
      .eq("ingredient_id", id)
      .select("ingredient_id");
    if (error || !data || data.length === 0) {
      console.error("setBottleLevel (mixer) failed", error);
      redirect(back("error"));
    }
    if (needsRestock(before) && !needsRestock(after)) await takeOffList(db, id);
    revalidatePath("/cabinet");
    revalidatePath("/shopping");
    redirect(back("saved"));
  }

  const untrack = formData.get("level") === "untrack";
  const size = parseSize(formData.get("size"));
  const level = parseLevel(formData.get("level"));
  if (size === null || (!untrack && level === null)) redirect(back("error"));

  const db = await createSupabaseServerClient();
  const { level: before } = await readLevel(db, id);
  const after = levelFor(id, { size_ml: size, remaining_ml: untrack ? null : size * level!, spares: before?.spares });
  const { data, error } = await db
    .from("cabinet_items")
    .update({
      size_ml: size,
      remaining_ml: untrack ? null : Math.round(size * level! * 10) / 10,
      ...(before ? { spare_sizes: editSpareSizes(before, size, before.spares ?? 0) } : {}),
      updated_by: taster.id,
    })
    .eq("ingredient_id", id)
    .select("ingredient_id");
  if (error || !data || data.length === 0) {
    console.error("setBottleLevel failed", error);
    redirect(back("error"));
  }
  // It was low and now it isn't: restocked, so it comes off the shopping list.
  if (before && needsRestock(before) && !needsRestock(after)) await takeOffList(db, id);
  revalidatePath("/cabinet");
  revalidatePath("/shopping");
  redirect(back("saved"));
}

/**
 * "Open the next bottle": one sealed spare becomes the open bottle (full,
 * at its own size) and the spares count goes down by one. The form sends the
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
  const { level, error: readError } = await readLevel(db, id);
  if (!level) {
    console.error("openSpare: read failed", readError);
    redirect(back("error"));
  }
  if (level.spares !== expected) redirect(back("gone"));
  const next = openNextBottle(level);
  if (!next) redirect(back("gone"));
  const { data, error } = await db
    .from("cabinet_items")
    .update({ size_ml: next.sizeMl, remaining_ml: next.remainingMl, spares: next.spares, spare_sizes: next.spareSizes, updated_by: taster.id })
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
 * "Bought it": adds one or more bottles of something already on the shelf
 * (see buyMore) and takes it off the shopping list. The form sends the
 * spares count it showed and whether the open bottle was finished, and
 * nothing is added unless both still hold, so a double tap (or both of us
 * tapping) counts the bottles once. Each size has its own barcode: one
 * sent along is saved for the size bought, and refused if it's already
 * saved for another bottle or size.
 *
 * A mixer's volume goes up instead (the form sends the total it showed),
 * and one we didn't have yet goes on the shelf with what was bought.
 */
export async function boughtMore(formData: FormData): Promise<void> {
  const returnTo = safeNextPath(String(formData.get("returnTo") ?? "/cabinet"));
  const id = String(formData.get("id") ?? "");
  if (!getIngredient(id)) redirect(withParam(returnTo, "bought", "error"));
  const back = (status: string) => withParam(withParam(returnTo, "bought", status), "id", id);
  const taster = await requireTaster(returnTo);
  const mixer = isMixer(id);
  const count = parseBought(formData.get("count"), mixer ? MAX_MIXER_BOUGHT : MAX_BOUGHT);
  const expected = parseSpares(formData.get("spares"));
  if (!taster || count === null || expected === null) redirect(back("error"));
  const size = parseSize(formData.get("size"));
  if (size === null) redirect(back("size"));
  const rawBarcode = String(formData.get("barcode") ?? "").trim();
  const barcode = normalizeBarcode(rawBarcode);
  if (rawBarcode && !barcode) redirect(back("barcode"));

  const db = await createSupabaseServerClient();
  const { level: saved, bottle, raw, error: readError } = await readLevel(db, id);
  const level = saved ?? (mixer && !readError ? levelFor(id, {}) : null);
  if (!level) {
    console.error("boughtMore: read failed", readError);
    redirect(back("error"));
  }
  const opens = opensWhenBought(level);
  const stale = mixer
    ? String(formData.get("have") ?? "") !== String(level.remainingMl ?? "")
    : level.spares !== expected || opens !== (formData.get("opens") === "1");
  if (stale) redirect(back("changed"));
  const next = buyMore(level, count, size);
  if (!next) redirect(back("max"));
  if (barcode) {
    const known = await lookupOurs(barcode);
    if (known && (known.catalogId !== id || (known.sizeMl !== null && known.sizeMl !== size))) redirect(back("taken"));
  }
  const { data, error } = mixer
    ? await saveMixer(db, id, raw, next, taster.id)
    : await db
        .from("cabinet_items")
        .update({
          ...(opens ? { size_ml: next.sizeMl, remaining_ml: next.remainingMl } : {}),
          spares: next.spares,
          spare_sizes: next.spareSizes,
          updated_by: taster.id,
        })
        .eq("ingredient_id", id)
        .eq("spares", expected)
        .select("ingredient_id");
  if (error) {
    console.error("boughtMore failed", error);
    redirect(back("error"));
  }
  if (!data || data.length === 0) redirect(back("changed"));
  await takeOffList(db, id);
  if (barcode) {
    await rememberBarcode(barcode, { product: bottle || getIngredient(id)!.name, ingredientId: id, sizeMl: size }, taster.id);
  }
  revalidatePath("/cabinet");
  revalidatePath("/shopping");
  revalidatePath("/");
  redirect(withParam(back(opens ? "opened" : "added"), "count", String(count)));
}

/**
 * "Remove one" on the bottle's edit page: takes one sealed spare of that
 * size off, leaving the open bottle alone. Like opening one, it only
 * applies while the count is still what the page showed.
 */
export async function removeSpare(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "");
  if (!getIngredient(id)) redirect("/cabinet");
  const page = `/cabinet/bottle/${encodeURIComponent(id)}`;
  const back = (status: string) => withParam(withParam(page, "spare", status), "id", id);
  const taster = await requireTaster(page);
  const expected = parseSpares(formData.get("spares"));
  if (!taster || !expected) redirect(back("removeerror"));
  const db = await createSupabaseServerClient();
  const { level, error: readError } = await readLevel(db, id);
  if (!level) {
    console.error("removeSpare: read failed", readError);
    redirect(back("removeerror"));
  }
  // Blank: a spare whose size was never set.
  const next = level.spares === expected ? removeOneSpare(level, Number(formData.get("size")) || null) : null;
  if (!next) redirect(back("changed"));
  const { data, error } = await db
    .from("cabinet_items")
    .update({ spares: next.spares, spare_sizes: next.spareSizes, updated_by: taster.id })
    .eq("ingredient_id", id)
    .eq("spares", expected)
    .select("ingredient_id");
  if (error) {
    console.error("removeSpare failed", error);
    redirect(back("removeerror"));
  }
  if (!data || data.length === 0) redirect(back("changed"));
  revalidatePath("/cabinet");
  revalidatePath("/shopping");
  revalidatePath("/");
  redirect(back("removed"));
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
  // A mixer's form has its total (an amount and unit) in place of a percent and spares.
  const mixer = isMixer(id);
  const left = mixer ? parseVolume(formData.get("amount"), formData.get("unit"), size) : parsePercentLeft(formData.get("percent"));
  if (!style || style.staple || size === null) redirect(withParam(page, "bottle", "error"));
  if (left === null) redirect(withParam(page, "bottle", mixer ? "amount" : "percent"));
  const spares = parseSpares(formData.get("spares"));
  if (spares === null) redirect(withParam(page, "bottle", "spares"));
  const rawBarcode = String(formData.get("barcode") ?? "").trim();
  const barcode = normalizeBarcode(rawBarcode);
  if (rawBarcode && !barcode) redirect(withParam(page, "bottle", "barcode"));
  const oldBarcode = normalizeBarcode(formData.get("oldBarcode"));

  const db = await createSupabaseServerClient();
  const { level: before } = await readLevel(db, id);
  let after: BottleLevel;
  if (mixer) {
    const total = left === "untracked" ? null : left;
    after = { sizeMl: size, remainingMl: total, byVolume: true };
    if (!isMixer(style.id)) {
      // Now a bottle: one open, and any whole ones beyond it are spares.
      const open = total === null ? null : Math.min(total, size);
      after = { sizeMl: size, remainingMl: open, spares: Math.min(MAX_SPARES, Math.floor(((total ?? 0) - (open ?? 0)) / size)) };
    }
  } else {
    after = { sizeMl: size, remainingMl: left === "untracked" ? null : size * left, spares, spareSizes: editSpareSizes(before, size, spares) };
    if (isMixer(style.id)) after = asVolume(after);
  }
  const fields = {
    bottle: normalizeBottle(formData.get("bottle")),
    ...stockFields(after),
    also_styles: cleanAlso(formData.getAll("also"), style.id),
    updated_by: taster.id,
  };

  if (style.id === id) {
    const { data, error } = await db.from("cabinet_items").update(fields).eq("ingredient_id", id).select("ingredient_id");
    if (error || !data || data.length === 0) {
      console.error("saveBottle failed", error);
      redirect(withParam(page, "bottle", "error"));
    }
    if (before && needsRestock(before) && !needsRestock(levelFor(id, fields))) await takeOffList(db, id);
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
  // Its barcode (shared by everyone): kept in step with the bottle's name and style;
  // a changed or cleared one comes off (best effort -- the bottle itself is saved).
  // Another size has another barcode, so after a size change the old one stays
  // with the old size, and we ask for the new one.
  const sizeChanged = !!oldBarcode && !!before?.sizeMl && before.sizeMl !== size;
  const needsBarcode = sizeChanged && (!barcode || barcode === oldBarcode);
  if (barcode && !needsBarcode) {
    await rememberBarcode(barcode, { product: fields.bottle || style.name, ingredientId: style.id, sizeMl: size }, taster.id);
  }
  if (oldBarcode && oldBarcode !== barcode && !sizeChanged) await forgetBarcode(oldBarcode, id);
  revalidatePath("/cabinet");
  revalidatePath("/shopping");
  const saved = withParam(withParam("/cabinet", "bottle", "saved"), "id", style.id);
  redirect(needsBarcode ? withParam(saved, "newsize", "1") : saved);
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
  // Each pour comes out of the bottle we'd use: one that also counts as the style, if we don't have the style itself.
  const bar = await fetchBar().catch((err) => {
    unstable_rethrow(err);
    console.error("madeThis: failed to load bar", err);
    return null;
  });
  if (!bar) redirect(withParam(card, "made", "error"));
  const lines = pourFromBar(pourLines(made?.ingredients ?? cocktail.ingredients, servings), bar.inventory, bar.also);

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
  // Making it means we've tried it: mark everyone in the household who
  // hadn't yet, so the card stops saying "Not tasted yet" and asks for
  // ratings. Best effort: the pour is already recorded either way.
  const marked = await markHouseholdTried(db, cocktail.id, taster.id);
  revalidatePath("/cabinet");
  revalidatePath("/");
  revalidatePath("/stats");
  const back = withParam(card, "made", recorded);
  redirect(`${marked.length > 0 ? withParam(back, "tried", marked.join(".")) : back}#made`);
}

type Db = Awaited<ReturnType<typeof createSupabaseServerClient>>;
type HouseTaster = { id: string; initials: string };

/** The signed-in taster's household (RLS lets them write these tastings, migration 0017). */
async function householdTasters(db: Db, tasterId: string): Promise<HouseTaster[] | null> {
  const { data, error } = await db.from("tasters").select("id, initials, household_id");
  if (error) return null;
  const rows = (data ?? []) as (HouseTaster & { household_id: string | null })[];
  const house = rows.find((t) => t.id === tasterId)?.household_id ?? null;
  return house === null ? [] : rows.filter((t) => t.household_id === house);
}

/**
 * Marks each household taster who hasn't tried the drink as having tried it
 * today, leaving any rating, notes or earlier date alone (like "we both
 * tried it"). Returns the initials it marked, so Undo can put them back.
 */
async function markHouseholdTried(db: Db, cocktailId: string, tasterId: string): Promise<string[]> {
  const house = await householdTasters(db, tasterId);
  if (!house || house.length === 0) return [];
  const { data, error } = await db.from("tastings").select("taster_id, tried, tasted_at").eq("cocktail_id", cocktailId);
  if (error) {
    console.error("madeThis: reading tastings failed", error);
    return [];
  }
  const rows = (data ?? []) as { taster_id: string; tried: boolean; tasted_at: string | null }[];
  const today = todayInEastern();
  const marked: string[] = [];
  for (const t of house) {
    const row = rows.find((r) => r.taster_id === t.id);
    if (row?.tried) continue;
    const { error: upsertError } = await db
      .from("tastings")
      .upsert(
        { cocktail_id: cocktailId, taster_id: t.id, tried: true, ...(row?.tasted_at ? {} : { tasted_at: today }) },
        { onConflict: "cocktail_id,taster_id" }
      );
    if (upsertError) console.error("madeThis: marking tried failed", upsertError);
    else marked.push(t.initials);
  }
  return marked;
}

/**
 * Undo of a pour also takes back the "tried" it marked, but only for
 * tasters who still have no rating or notes on it (else they did try it).
 */
async function unmarkHouseholdTried(db: Db, cocktailId: string, tasterId: string, initials: string[]): Promise<void> {
  if (initials.length === 0) return;
  const house = await householdTasters(db, tasterId);
  const targets = (house ?? []).filter((t) => initials.includes(t.initials));
  if (targets.length === 0) return;
  const { data, error } = await db.from("tastings").select("taster_id, tried, rating, notes").eq("cocktail_id", cocktailId);
  if (error) {
    console.error("undoPour: reading tastings failed", error);
    return;
  }
  const rows = (data ?? []) as { taster_id: string; tried: boolean; rating: number | string | null; notes: string | null }[];
  for (const t of targets) {
    const row = rows.find((r) => r.taster_id === t.id);
    if (!row?.tried || row.rating !== null || (row.notes ?? "").trim() !== "") continue;
    const { error: upsertError } = await db
      .from("tastings")
      .upsert({ cocktail_id: cocktailId, taster_id: t.id, tried: false, tasted_at: null }, { onConflict: "cocktail_id,taster_id" });
    if (upsertError) console.error("undoPour: unmarking tried failed", upsertError);
  }
}

/** "JB.GM" -> ["JB", "GM"]; anything odd is dropped. */
function parseInitialsList(raw: FormDataEntryValue | null): string[] {
  return String(raw ?? "")
    .split(".")
    .map((s) => s.toUpperCase())
    .filter((s) => /^[A-Z]{2,3}$/.test(s))
    .slice(0, 10);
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
  const untry = parseInitialsList(formData.get("untry"));
  if (untry.length > 0) {
    const cocktail = await fetchCocktailBySlug(slug).catch(() => null);
    if (cocktail) await unmarkHouseholdTried(db, cocktail.id, taster.id, untry);
    revalidatePath("/");
    revalidatePath("/stats");
  }
  revalidatePath("/cabinet");
  redirect(`${withParam(card, "made", "undone")}#made`);
}
