import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { FocusMessage } from "@/components/focus-message";
import { BoughtIt, BoughtStatus } from "@/components/bought-it";
import { ShoppingButton, ShoppingStatus } from "@/components/shopping-button";
import { LevelMeter } from "@/components/level-meter";
import { PageShell } from "@/components/page-shell";
import { getSignedInUser } from "@/lib/auth/current-taster";
import { BOTTLE_MAX_LENGTH } from "@/lib/cabinet";
import { fetchBar, fetchShoppingList } from "@/lib/cabinet-data";
import { getIngredient, ingredientsByFamily } from "@/lib/ingredients";
import { defaultSizeFor, describeLeft, describeSpares, isLow, MAX_SPARES, percentLeft, sizeLabel, spareSizesOf, sparesOf } from "@/lib/inventory";
import { OpenSpareButton, SpareStatus } from "@/components/open-spare";
import { SizePicker } from "@/components/size-picker";
import { VolumeField } from "@/components/volume-field";
import { BarcodeField } from "@/components/barcode-field";
import { AlsoStylesField } from "@/components/also-styles";
import { NewStyleFields } from "@/components/new-style-fields";
import { barcodeForBottle, fetchBarcodeSizes } from "@/lib/server/barcode-lookup";
import { loadCustomStyles } from "@/lib/server/custom-styles";
import { removeBottle, removeSpare, saveBottle } from "../../inventory-actions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/cabinet/bottle/[id]">): Promise<Metadata> {
  const { id } = await params;
  await loadCustomStyles();
  return { title: `Edit ${getIngredient(id)?.name ?? "bottle"}`, robots: { index: false } };
}

const card = "rounded-2xl bg-card p-4 shadow-sm";
const field = "mt-1 w-full rounded-xl border border-teal bg-card px-3 py-2 text-base text-ink";

/** Edit one bottle on our shelf: what it is, which bottle, size, how much is left, or take it off. */
export default async function BottlePage({ params, searchParams }: PageProps<"/cabinet/bottle/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  await loadCustomStyles();
  const ingredient = getIngredient(id);
  if (!ingredient) notFound();
  const self = `/cabinet/bottle/${encodeURIComponent(id)}`;
  const user = await getSignedInUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(self)}`);
  if (!user.taster && !user.lookupFailed) redirect("/cabinet");

  const shell = { back: { href: "/cabinet#shelf-heading", label: "Our bar" }, eyebrow: "Our home bar", title: ingredient.name, icon: "🍾" };
  let bar: Awaited<ReturnType<typeof fetchBar>> = null;
  if (user.taster) {
    try {
      bar = await fetchBar();
    } catch (err) {
      unstable_rethrow(err);
      console.error("bottle: failed to load", err);
    }
  }
  if (!bar) {
    return (
      <PageShell {...shell}>
        <p role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          Couldn&apos;t load our bar right now. Please try refreshing the page.
        </p>
      </PageShell>
    );
  }
  if (!bar.cabinet.has(id)) {
    return (
      <PageShell {...shell}>
        <p className={`${card} text-sm text-ink-soft`}>
          {ingredient.name} isn&apos;t on our shelf.{" "}
          <Link href="/cabinet/scan?type=1" className="font-semibold text-teal underline underline-offset-2">
            Add a bottle
          </Link>{" "}
          or go back to{" "}
          <Link href="/cabinet" className="font-semibold text-teal underline underline-offset-2">
            our bar
          </Link>
          .
        </p>
      </PageShell>
    );
  }

  const bottle = bar.cabinet.get(id) ?? "";
  const level = bar.inventory.get(id) ?? { sizeMl: null, remainingMl: null };
  const left = describeLeft(level);
  const spares = sparesOf(level);
  // Its saved barcode, if any (shared by everyone; a bottle with no name is saved under its style's name).
  const barcode = await barcodeForBottle(id, bottle || ingredient.name, level.sizeMl).catch((err) => {
    unstable_rethrow(err);
    console.error("bottle: failed to load barcode", err);
    return null;
  });
  // Extra: if the list can't load, its button is just left out.
  const list = await fetchShoppingList().catch((err) => {
    unstable_rethrow(err);
    console.error("bottle: failed to load shopping list", err);
    return null;
  });
  const barcodeSizes = (await fetchBarcodeSizes())(id, bottle);
  const takenStyle = sp.bottle === "taken" && typeof sp.style === "string" ? getIngredient(sp.style) : null;
  // Staples are assumed on hand, so they aren't offered as styles.
  const groups = ingredientsByFamily().map((g) => ({ family: g.family, items: g.items.filter((i) => !i.staple) })).filter((g) => g.items.length > 0);

  return (
    <PageShell {...shell} intro={level.byVolume ? "We count everything we have of this together. Change anything, then save." : "Change anything about this bottle, then save. Leave “how much is left” blank to stop tracking it."}>
      {sp.bottle === "error" && (
        <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          Couldn&apos;t save that. Please try again.
        </FocusMessage>
      )}
      {sp.bottle === "barcode" && (
        <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          That barcode isn&apos;t valid. Check the numbers under the bars (12 or 13 digits), or clear it.
        </FocusMessage>
      )}
      {sp.bottle === "style-name" && (
        <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          The new style needs a name with at least two letters.
        </FocusMessage>
      )}
      {sp.bottle === "style-family" && (
        <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          Pick a group for the new style (for a ginger liqueur, that&apos;s Liqueurs).
        </FocusMessage>
      )}
      {sp.bottle === "percent" && (
        <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          “How much is left” needs a number from 0 to 100 (or leave it blank).
        </FocusMessage>
      )}
      {sp.bottle === "amount" && (
        <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          “How much we have” needs a number (or leave it blank).
        </FocusMessage>
      )}
      {sp.bottle === "spares" && (
        <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          Spare bottles needs a whole number from 0 to {MAX_SPARES}.
        </FocusMessage>
      )}
      <SpareStatus status={sp.spare} id={sp.id} />
      <ShoppingStatus status={sp.shopping} />
      <BoughtStatus status={sp.bought} id={id} count={sp.count} level={level} />
      {takenStyle && (
        <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          {takenStyle.name} is already on our shelf, and we track one bottle per style.{" "}
          <Link href={`/cabinet/bottle/${encodeURIComponent(takenStyle.id)}`} className="font-semibold underline underline-offset-2">
            Edit that one
          </Link>{" "}
          or remove it first.
        </FocusMessage>
      )}

      <div className={`${card} flex flex-col gap-2`}>
        <p className="flex items-center gap-2 text-sm text-ink-soft">
          <LevelMeter level={level} />
          {left ?? "Level not tracked"}
          {isLow(level) && <span className="font-semibold text-coral-deep"> · running low</span>}
        </p>
        {spares > 0 && (
          <>
            <p className="text-xs text-teal-deep">
              Plus {describeSpares(level)}, sealed, on the shelf.
              {isLow(level) ? " This one's nearly done: open the next when it's finished." : ""}
            </p>
            <OpenSpareButton id={id} level={level} returnTo={self} />
            <ul aria-label="Spare bottles" className="flex flex-col">
              {[...new Set(spareSizesOf(level))].map((s) => {
                const n = spareSizesOf(level).filter((x) => x === s).length;
                const what = s === null ? "Size not set" : sizeLabel(s);
                return (
                  <li key={s ?? "unknown"} className="flex items-center justify-between gap-3 border-t border-teal/10 py-1 text-xs text-ink-soft">
                    <span>
                      {n} × {what}, sealed
                    </span>
                    <form action={removeSpare}>
                      <input type="hidden" name="id" value={id} />
                      <input type="hidden" name="spares" value={spares} />
                      <input type="hidden" name="size" value={s ?? ""} />
                      <button
                        type="submit"
                        aria-label={`Remove one spare: ${what}`}
                        className="min-h-8 px-1 font-semibold text-coral-deep underline underline-offset-2"
                      >
                        Remove one
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {list && <ShoppingButton ids={[id]} onList={list.has(id)} returnTo={self} />}
          <BoughtIt id={id} level={level} barcodeSizes={barcodeSizes} returnTo={self} itemName={ingredient.name} />
        </div>
      </div>

      <form action={saveBottle} className={`${card} flex flex-col gap-4`}>
        <input type="hidden" name="id" value={id} />
        {barcode && <input type="hidden" name="oldBarcode" value={barcode} />}
        <div>
          <label htmlFor="style" className="text-xs font-semibold text-ink-soft">
            What it is
          </label>
          <select id="style" name="style" defaultValue={id} className={field}>
            {groups.map((g) => (
              <optgroup key={g.family} label={g.family}>
                {g.items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                    {i.id !== id && bar!.cabinet.has(i.id) ? " (on the shelf)" : ""}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <details className="mt-2 rounded-xl border border-teal/20 px-3 py-2" open={sp.bottle === "style-name" || sp.bottle === "style-family"}>
            <summary className="cursor-pointer text-sm font-semibold text-teal-deep">Not in the list? Make a new style</summary>
            <div className="mt-3">
              <NewStyleFields idPrefix="new-style" />
            </div>
          </details>
        </div>
        <AlsoStylesField
          groups={groups.map((g) => ({ family: g.family, items: g.items.map((i) => ({ id: i.id, name: i.name })) }))}
          mainId={id}
          initial={bar.also.get(id) ?? []}
        />
        <div>
          <label htmlFor="bottle" className="text-xs font-semibold text-ink-soft">
            Which bottle <span className="font-normal">(brand and name, optional)</span>
          </label>
          <input
            id="bottle"
            name="bottle"
            type="text"
            maxLength={BOTTLE_MAX_LENGTH}
            autoComplete="off"
            defaultValue={bottle}
            list={ingredient.brands.length > 0 ? "bottle-brands" : undefined}
            className={field}
          />
          {ingredient.brands.length > 0 && (
            <datalist id="bottle-brands">
              {ingredient.brands.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          )}
        </div>
        <div>
          <label htmlFor="size" className="text-xs font-semibold text-ink-soft">
            {level.byVolume ? "Size we usually buy" : "Bottle size"}
          </label>
          <SizePicker id="size" name="size" required value={level.sizeMl ?? defaultSizeFor(id)} className={field} />
        </div>
        {level.byVolume ? (
          <VolumeField id="amount" level={level} label="How much we have in all" />
        ) : (
          <>
            <div>
              <label htmlFor="percent" className="text-xs font-semibold text-ink-soft">
                How much is left, in % <span className="font-normal">(100 = full, blank = not tracked)</span>
              </label>
              <input
                id="percent"
                name="percent"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                step="any"
                defaultValue={percentLeft(level)}
                className={field}
              />
              <p className="mt-1 text-xs text-ink-faint">
                Not sure?{" "}
                <Link href="/cabinet/scan" className="font-semibold text-teal underline underline-offset-2">
                  Snap a photo
                </Link>{" "}
                and we&apos;ll estimate it.
              </p>
            </div>
            <div>
              <label htmlFor="spares" className="text-xs font-semibold text-ink-soft">
                Spare bottles <span className="font-normal">(sealed, of the same thing)</span>
              </label>
              <input
                id="spares"
                name="spares"
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_SPARES}
                step={1}
                defaultValue={spares}
                aria-describedby="spares-hint"
                className={field}
              />
              <p id="spares-hint" className="mt-1 text-xs text-ink-faint">
                When the open bottle runs low we&apos;ll remind you a spare is waiting, and keep it off the shopping list.
              </p>
            </div>
          </>
        )}
        <BarcodeField
          defaultValue={barcode ?? ""}
          hint={
            barcode
              ? "Scanning this barcode fills this bottle in at once, for everyone. Change it if it's wrong, or clear it to take it off."
              : "Optional. Each bottle size has its own. Add it so scanning this bottle next time fills everything in at once, for everyone, with no AI needed."
          }
        />
        <button type="submit" className="rounded-full bg-teal-deep px-4 py-3 text-base font-bold text-white shadow-sm">
          Save this bottle
        </button>
      </form>

      <form action={removeBottle} className={`${card} flex flex-col gap-2`}>
        <input type="hidden" name="id" value={id} />
        <p className="text-sm text-ink-soft">
          {spares > 0
            ? `Gave it all away? This takes it off our shelf, spares too. (Just finished the open bottle? Open the next one above instead.)`
            : "Finished it, or gave it away? This takes it off our shelf."}
        </p>
        <button
          type="submit"
          className="w-fit rounded-full border border-coral/40 bg-card px-4 py-2.5 text-sm font-bold text-coral-deep"
        >
          Remove {ingredient.name} from our bar
        </button>
      </form>
    </PageShell>
  );
}
