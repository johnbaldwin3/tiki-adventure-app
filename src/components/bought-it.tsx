import Link from "next/link";
import { getIngredient, isMixer } from "@/lib/ingredients";
import { describeLeft, describeSpares, levelFor, MAX_SPARES, sizeLabel, sparesOf, type BottleLevel } from "@/lib/inventory";
import { BoughtItForm } from "./bought-it-form";
import { FocusMessage } from "./focus-message";
import { quietLink } from "./shopping-button";

/**
 * "Bought it" for a bottle on our shelf (or any mixer, on it or not). The first tap only opens a small
 * "how many, what size?" step (a <details>, so it works without JavaScript); nothing
 * is added until "Add to our bar". Sends the stock it shows, so a double
 * tap counts the bottles once.
 */
export function BoughtIt({
  id,
  level = levelFor(id, {}),
  barcodeSizes = [],
  returnTo,
  itemName,
  quiet = false,
}: {
  id: string;
  level?: BottleLevel;
  /** Sizes of this bottle that have a barcode saved. */
  barcodeSizes?: number[];
  returnTo: string;
  itemName: string;
  /** A plain text link instead of a pill, for rows in a long list. */
  quiet?: boolean;
}) {
  const spares = sparesOf(level);
  return (
    // Keyed by the stock, so the step closes again once the bottles are added.
    <details key={`${spares}/${level.remainingMl}`} className="group open:basis-full">
      <summary
        className={`w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden ${
          quiet
            ? quietLink
            : "rounded-full border border-teal-deep bg-card px-3 py-1.5 text-xs font-semibold text-teal-deep shadow-sm"
        }`}
      >
        <span className="group-open:hidden">
          <span aria-hidden="true">✓ </span>Bought it
        </span>
        <span className="hidden group-open:inline">Cancel</span>
        <span className="sr-only">: {itemName}</span>
      </summary>
      <BoughtItForm id={id} level={level} barcodeSizes={barcodeSizes} returnTo={returnTo} itemName={itemName} />
    </details>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

const PROBLEMS: Record<string, string | undefined> = {
  max: `Nothing was added: that would be more than we keep count of (${MAX_SPARES} spares, or about 100 litres of a mixer).`,
  size: "Nothing was added: pick the bottle size first.",
  barcode: "Nothing was added: that barcode isn't valid. Check the numbers under the bars (12 or 13 digits), or leave it out.",
  taken: "Nothing was added: that barcode is already saved for a different bottle or size. Check the size you picked and the barcode.",
  error: "Couldn't add that to our bar. Please try again.",
};

/** The result of "Bought it" (?bought=&id=&count= on the page it returns to). */
export function BoughtStatus({
  status,
  id,
  count,
  level = { sizeMl: null, remainingMl: null },
}: {
  status: string | string[] | undefined;
  id: string | string[] | undefined;
  count: string | string[] | undefined;
  level?: BottleLevel;
}) {
  const s = one(status);
  const itemId = one(id);
  const name = itemId ? getIngredient(itemId)?.name : undefined;
  const rawCount = one(count) ?? "";
  const n = /^\d{1,2}$/.test(rawCount) ? Number(rawCount) : 1;
  const spares = sparesOf(level);
  if (!s) return null;
  if ((s === "added" || s === "opened") && name) {
    return (
      // Keyed by the stock, so adding again brings the message (and focus) back.
      <FocusMessage
        key={`${spares}/${level.remainingMl}`}
        role="status"
        className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm"
      >
        {isMixer(itemId!) && level.sizeMl
          ? `Added ${n} × ${sizeLabel(level.sizeMl)} of ${name}. Now ${describeLeft(level)}. `
          : `Added ${n} ${n === 1 ? "bottle" : "bottles"} of ${name}. `}
        {s === "opened" ? "Ours was finished, so a new one is open and full. " : ""}
        {spares > 0 ? `${describeSpares(level)} on the shelf now. ` : ""}
        <Link href={`/cabinet/bottle/${encodeURIComponent(itemId!)}`} className="font-semibold underline underline-offset-2">
          Not right? Edit it
        </Link>
      </FocusMessage>
    );
  }
  if (s === "changed") {
    return (
      <FocusMessage role="status" className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm">
        This bottle&apos;s count had just changed, so nothing more was added. Check it, then try again if it&apos;s not right.
      </FocusMessage>
    );
  }
  const problem = PROBLEMS[s];
  if (problem) {
    return (
      <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
        {problem}
      </FocusMessage>
    );
  }
  return null;
}
