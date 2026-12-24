"use client";

import { useId, useState } from "react";
import { boughtMore } from "@/app/cabinet/inventory-actions";
import { describeVolume, MAX_BOUGHT, MAX_MIXER_BOUGHT, opensWhenBought, sizeLabel, spareSizesOf, type BottleLevel } from "@/lib/inventory";
import { BarcodeField } from "./barcode-field";
import { SizePicker } from "./size-picker";
import { SubmitButton } from "./submit-button";

const select = "rounded-xl border border-teal bg-card px-2 py-1.5 text-base text-ink";

/**
 * The "Bought it" step: how many, and which size (ours, unless changed). A
 * different size has its own barcode, so picking one we have no barcode
 * for asks for it. A mixer (cans, cartons, bottles) shows the volume it adds.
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
  const [count, setCount] = useState("1");
  const sizeId = useId();
  const n = Number(count);
  const spareSizes = spareSizesOf(level);
  const newSize = size !== null && level.sizeMl !== null && size !== level.sizeMl && !barcodeSizes.includes(size);
  return (
    <form action={boughtMore} className="mt-2 flex flex-col gap-3 rounded-xl border border-teal/30 bg-sand p-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="spares" value={spareSizes.length} />
      {level.byVolume && <input type="hidden" name="have" value={level.remainingMl ?? ""} />}
      {opensWhenBought(level) && <input type="hidden" name="opens" value="1" />}
      <input type="hidden" name="returnTo" value={returnTo} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2 text-xs font-semibold text-ink">
          {level.byVolume ? "How many (cans, cartons, bottles)?" : "How many bottles?"}
          {level.byVolume ? (
            <input
              name="count"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_MIXER_BOUGHT}
              required
              value={count}
              onChange={(e) => setCount(e.target.value)}
              className={`${select} w-16`}
            />
          ) : (
            <select name="count" defaultValue="1" className={select}>
              {Array.from({ length: MAX_BOUGHT }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          )}
        </label>
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink">
          <label htmlFor={sizeId}>{level.byVolume ? "What size is each?" : "What size?"}</label>
          <SizePicker id={sizeId} name="size" required value={size} onChange={setSize} also={[level.sizeMl, ...spareSizes]} className={select} />
        </div>
      </div>
      {level.byVolume && size !== null && Number.isInteger(n) && n >= 1 && n <= MAX_MIXER_BOUGHT && (
        <p className="text-xs text-ink-soft">Adds {describeVolume(n, size)} to what we have.</p>
      )}
      {newSize && (
        <BarcodeField
          key={size}
          label={`Barcode for the ${sizeLabel(size)} ${level.byVolume ? "size" : "bottle"}`}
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
