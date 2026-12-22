"use client";

import { useState } from "react";
import { boughtMore } from "@/app/cabinet/inventory-actions";
import { MAX_BOUGHT, opensWhenBought, sizeLabel, spareSizesOf, type BottleLevel } from "@/lib/inventory";
import { BarcodeField } from "./barcode-field";
import { SizeOptions } from "./size-options";
import { SubmitButton } from "./submit-button";

const select = "rounded-xl border border-teal bg-card px-2 py-1.5 text-base text-ink";

/**
 * The "Bought it" step: how many, and which size (ours, unless changed). A
 * different size has its own barcode, so picking one we have no barcode
 * for asks for it.
 */
export function BoughtItForm({
  id,
  level,
  barcodeSizes,
  returnTo,
  itemName,
}: {
  id: string;
  level: BottleLevel;
  barcodeSizes: number[];
  returnTo: string;
  itemName: string;
}) {
  const [size, setSize] = useState<number | null>(level.sizeMl);
  const spareSizes = spareSizesOf(level);
  const newSize = size !== null && level.sizeMl !== null && size !== level.sizeMl && !barcodeSizes.includes(size);
  return (
    <form action={boughtMore} className="mt-2 flex flex-col gap-3 rounded-xl border border-teal/30 bg-sand p-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="spares" value={spareSizes.length} />
      {opensWhenBought(level) && <input type="hidden" name="opens" value="1" />}
      <input type="hidden" name="returnTo" value={returnTo} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2 text-xs font-semibold text-ink">
          How many bottles?
          <select name="count" defaultValue="1" className={select}>
            {Array.from({ length: MAX_BOUGHT }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-xs font-semibold text-ink">
          What size?
          <select name="size" required value={size ?? ""} onChange={(e) => setSize(Number(e.target.value) || null)} className={select}>
            {size === null && <option value="">Pick a size</option>}
            <SizeOptions also={[level.sizeMl, ...spareSizes]} />
          </select>
        </label>
      </div>
      {newSize && (
        <BarcodeField
          key={size}
          label={`Barcode for the ${sizeLabel(size)} bottle`}
          hint={`Ours is ${sizeLabel(level.sizeMl!)}, and each size has its own barcode. Optional, but scanning this size next time then fills it in at once.`}
        />
      )}
      <SubmitButton
        pendingText="Adding…"
        aria-label={`Add to our bar: ${itemName}`}
        className="min-h-8 w-fit rounded-full bg-teal-deep px-4 py-1.5 text-xs font-bold text-white shadow-sm"
      >
        Add to our bar
      </SubmitButton>
    </form>
  );
}
