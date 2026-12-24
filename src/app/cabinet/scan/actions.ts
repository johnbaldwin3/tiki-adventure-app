"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSignedInUser } from "@/lib/auth/current-taster";
import { getIngredient, isMixer } from "@/lib/ingredients";
import { isLow, levelFor, stockFields } from "@/lib/inventory";
import { planBottleSaves, readBottleForm, readReceiptForm, type BottleDraft, type BottleSave, type ReceiptDraft, type RowProblem } from "@/lib/scan";
import { ImportError } from "@/lib/server/recipe-ai";
import { normalizeBarcode } from "@/lib/barcode";
import { lookupBarcode, rememberBarcode, type BarcodeSource } from "@/lib/server/barcode-lookup";
import { findOrCreateStyle, loadCustomStyles } from "@/lib/server/custom-styles";
import { autofillBottleName, scanBottlePhoto, scanReceiptPhoto } from "@/lib/server/scan-ai";
import { createSupabaseServerClient } from "@/lib/supabase-server";

/**
 * The bar scanner: read a bottle or receipt photo (returns a draft to
 * check -- nothing is saved), then save what the taster confirmed into our
 * bar with sizes and levels. Inputs are re-checked here; writes run as the
 * signed-in taster (cabinet RLS, migrations 0006/0009).
 */

const MAX_IMAGE_CHARS = 4_000_000;
const IMAGE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export type ScanKind = "bottle" | "receipt";

export interface ScanState {
  submission: number;
  kind: ScanKind;
  status: "idle" | "bottle" | "receipt" | "none" | "error";
  message: string | null;
  bottle: BottleDraft | null;
  receipt: ReceiptDraft | null;
}

async function requireTaster() {
  const user = await getSignedInUser();
  if (!user) redirect("/login?next=%2Fcabinet%2Fscan");
  return user.taster;
}

export async function scanPhoto(prev: ScanState, formData: FormData): Promise<ScanState> {
  const submission = (prev?.submission ?? 0) + 1;
  const kind: ScanKind = formData.get("kind") === "receipt" ? "receipt" : "bottle";
  const base = { submission, kind, bottle: null, receipt: null };
  const fail = (message: string): ScanState => ({ ...base, status: "error", message });

  if (!(await requireTaster())) return fail("Only members can add to our bar.");
  const image = String(formData.get("image") ?? "");
  if (image.length > MAX_IMAGE_CHARS) return fail("That photo is too large. Try a smaller one.");
  if (!IMAGE.test(image)) return fail("Take or choose a photo first.");

  try {
    if (kind === "bottle") {
      const bottle = await scanBottlePhoto(image);
      return bottle
        ? { ...base, status: "bottle", message: null, bottle }
        : { ...base, status: "none", message: "Couldn't find a bottle in that photo." };
    }
    const receipt = await scanReceiptPhoto(image);
    return receipt
      ? { ...base, status: "receipt", message: null, receipt }
      : { ...base, status: "none", message: "Couldn't read a receipt in that photo." };
  } catch (err) {
    console.error("scanPhoto failed", err);
    return fail(err instanceof ImportError ? err.userMessage : "Something went wrong. Please try again.");
  }
}

export interface SaveScanState {
  submission: number;
  message: string | null;
  problems: RowProblem[];
}

async function saveBottles(saves: BottleSave[], tasterId: string): Promise<boolean> {
  const db = await createSupabaseServerClient();
  // What we have now (and its spares), so a bottle of something already on the shelf can be added as a spare.
  const { data: rows, error: readError } = await db
    .from("cabinet_items")
    .select("ingredient_id, size_ml, pack_ml, remaining_ml, spares, spare_sizes")
    .in("ingredient_id", saves.map((s) => s.ingredientId));
  if (readError) {
    console.error("scan save: read failed", readError);
    return false;
  }
  const have = new Map((rows ?? []).map((r) => [r.ingredient_id as string, levelFor(r.ingredient_id, r)]));
  const plan = planBottleSaves(saves, have);
  if (plan.upserts.length > 0) {
    const { error } = await db.from("cabinet_items").upsert(
      plan.upserts.map((u) => ({ ...u, updated_by: tasterId })),
      { onConflict: "household_id,ingredient_id" }
    );
    if (error) {
      console.error("scan save failed", error);
      return false;
    }
  }
  for (const add of plan.spareAdds) {
    // Only while the count is still what we read (so two saves at once can't lose a bottle).
    const { data, error } = await db
      .from("cabinet_items")
      .update({ spares: add.to, spare_sizes: add.sizes, updated_by: tasterId })
      .eq("ingredient_id", add.ingredientId)
      .eq("spares", add.from)
      .select("ingredient_id");
    if (error || !data || data.length === 0) {
      console.error("scan save: adding a spare failed", error);
      return false;
    }
  }
  for (const add of plan.mixerAdds) {
    const was = rows!.find((r) => r.ingredient_id === add.ingredientId)!;
    const update = db
      .from("cabinet_items")
      .update({ ...stockFields(add.level), updated_by: tasterId })
      .eq("ingredient_id", add.ingredientId)
      .eq("spares", was.spares);
    // Only while the total is still what we read, as above.
    const { data, error } = await (was.remaining_ml === null ? update.is("remaining_ml", null) : update.eq("remaining_ml", was.remaining_ml)).select("ingredient_id");
    if (error || !data || data.length === 0) {
      console.error("scan save: adding to a mixer failed", error);
      return false;
    }
  }
  // In the bar now: off the shopping list (best effort) -- unless it's
  // running low, then it stays there to restock.
  const spared = new Set(plan.spareAdds.map((a) => a.ingredientId));
  const mixerLevels = new Map(plan.mixerAdds.map((a) => [a.ingredientId, a.level]));
  for (const u of plan.upserts) if (isMixer(u.ingredient_id)) mixerLevels.set(u.ingredient_id, levelFor(u.ingredient_id, u));
  const stocked = saves
    .filter((s) => mixerLevels.has(s.ingredientId) ? !isLow(mixerLevels.get(s.ingredientId)!) : spared.has(s.ingredientId) || s.count > 1 || !isLow(levelFor(s.ingredientId, { size_ml: s.sizeMl, remaining_ml: s.remainingMl })))
    .map((s) => s.ingredientId);
  if (stocked.length > 0) {
    const { error: listError } = await db.from("shopping_items").delete().in("ingredient_id", stocked);
    if (listError) console.error("scan: shopping list tidy-up failed", listError);
  }
  revalidatePath("/cabinet");
  revalidatePath("/shopping");
  return true;
}

export async function saveScannedBottle(prev: SaveScanState, formData: FormData): Promise<SaveScanState> {
  const submission = (prev?.submission ?? 0) + 1;
  const taster = await requireTaster();
  if (!taster) return { submission, message: "Only members can add to our bar.", problems: [] };
  await loadCustomStyles();
  // Nothing in the list fit, so they typed a new style: reuse one with that name, or make it for everyone.
  if (String(formData.get("newStyleName") ?? "").trim()) {
    const made = await findOrCreateStyle(formData.get("newStyleName"), formData.get("newStyleFamily"), taster.id);
    if (!made.ok) {
      const message = {
        name: "The new style needs a name with at least two letters.",
        family: "Pick a group for the new style (for a ginger liqueur, that's Liqueurs).",
        error: "Couldn't make that style. Please try again.",
      }[made.reason];
      return { submission, message, problems: [] };
    }
    formData.set("catalogId", made.id);
  }
  const save = readBottleForm(formData);
  if (!save) return { submission, message: "Pick what it is and its size, then save.", problems: [] };
  // A barcode (scanned, or typed in by hand) is optional, but a mistyped one is caught before saving.
  const rawBarcode = String(formData.get("barcode") ?? "").trim();
  const barcode = normalizeBarcode(rawBarcode);
  if (rawBarcode && !barcode) {
    return { submission, message: "That barcode isn't valid. Check the numbers under the bars, or clear it.", problems: [] };
  }
  if (!(await saveBottles([save], taster.id))) return { submission, message: "Saving failed. Please try again.", problems: [] };
  // Remember the barcode, so the next scan of this bottle (by anyone) is instant -- no AI needed.
  if (barcode) {
    const product = save.bottle || getIngredient(save.ingredientId)?.name || "";
    if (product) await rememberBarcode(barcode, { product, ingredientId: save.ingredientId, sizeMl: save.sizeMl }, taster.id);
  }
  redirect(`/cabinet/levels?levels=saved&id=${save.ingredientId}#level-${save.ingredientId}`);
}

export async function saveReceipt(prev: SaveScanState, formData: FormData): Promise<SaveScanState> {
  const submission = (prev?.submission ?? 0) + 1;
  const taster = await requireTaster();
  if (!taster) return { submission, message: "Only members can add to our bar.", problems: [] };
  await loadCustomStyles();
  const { saves, problems } = readReceiptForm(formData);
  if (problems.length > 0) {
    const message = problems.some((p) => p.duplicate)
      ? "Fix the highlighted items: each needs a style and size, and we track one bottle per style (untick the extra)."
      : "Each ticked item needs what it is and its size.";
    return { submission, message, problems };
  }
  if (saves.length === 0) return { submission, message: "Tick at least one item to add.", problems: [] };
  if (!(await saveBottles(saves, taster.id))) return { submission, message: "Saving failed. Please try again.", problems: [] };
  redirect(`/cabinet?scanned=${saves.length}`);
}

export interface BarcodeResult {
  status: "found" | "unknown" | "invalid" | "error";
  barcode: string;
  source: BarcodeSource | null;
  bottle: BottleDraft | null;
  message: string | null;
}

/** A scanned or typed barcode -> a bottle to check (ours first, then the free product databases). */
export async function findBarcode(raw: string): Promise<BarcodeResult> {
  const none = { source: null, bottle: null };
  if (!(await requireTaster())) return { status: "error", barcode: "", ...none, message: "Only members can add to our bar." };
  const barcode = normalizeBarcode(raw);
  if (!barcode) {
    return { status: "invalid", barcode: "", ...none, message: "That isn't a valid barcode. Check the numbers under the bars (12 or 13 digits)." };
  }
  try {
    const hit = await lookupBarcode(barcode);
    if (!hit) return { status: "unknown", barcode, ...none, message: null };
    return {
      status: "found",
      barcode,
      source: hit.source,
      bottle: { product: hit.product, catalogId: hit.catalogId, sizeMl: hit.sizeMl, fillPercent: 100, warnings: [] },
      message: null,
    };
  } catch (err) {
    console.error("findBarcode failed", err);
    return { status: "error", barcode, ...none, message: "Couldn't look that up. Type the bottle's name instead." };
  }
}

export interface AutofillResult {
  bottle: BottleDraft | null;
  message: string | null;
}

/** AI fill-in for a typed bottle name: its full name, style and usual size (one short model call). */
export async function autofillBottle(raw: string): Promise<AutofillResult> {
  if (!(await requireTaster())) return { bottle: null, message: "Only members can add to our bar." };
  const name = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (name.length < 3) return { bottle: null, message: "Type a bit more of the bottle's name first." };
  try {
    const bottle = await autofillBottleName(name);
    return bottle
      ? { bottle, message: null }
      : { bottle: null, message: "The AI helper didn't recognise that bottle. Pick the style yourself." };
  } catch (err) {
    console.error("autofillBottle failed", err);
    return { bottle: null, message: err instanceof ImportError ? err.userMessage : "Something went wrong. Please try again." };
  }
}
