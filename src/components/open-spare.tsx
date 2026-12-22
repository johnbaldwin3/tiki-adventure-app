import { openSpare } from "@/app/cabinet/inventory-actions";
import { getIngredient } from "@/lib/ingredients";
import { describeSpares, sizeLabel, spareSizesOf, type BottleLevel } from "@/lib/inventory";
import { FocusMessage } from "./focus-message";

/**
 * "Open the next bottle": a plain form (works without JavaScript) that
 * turns one sealed spare into the open bottle. Sends the spares count it
 * shows, so a double tap opens one bottle, not two.
 */
export function OpenSpareButton({
  id,
  level,
  returnTo,
  anchor,
  itemName,
}: {
  id: string;
  level: BottleLevel | undefined;
  returnTo: string;
  /** Where to land back on the page, e.g. "low". */
  anchor?: string;
  /** For screen readers when several buttons share a page. */
  itemName?: string;
}) {
  const sizes = spareSizesOf(level);
  if (sizes.length === 0) return null;
  const nextSize = level?.sizeMl && sizes[0] !== level.sizeMl ? sizes[0] : null;
  return (
    <form action={openSpare} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="spares" value={sizes.length} />
      <input type="hidden" name="returnTo" value={returnTo} />
      {anchor && <input type="hidden" name="anchor" value={anchor} />}
      <button
        type="submit"
        className="inline-flex min-h-8 items-center gap-1 rounded-full bg-teal-deep px-3 py-1.5 text-xs font-semibold text-white shadow-sm"
      >
        <span aria-hidden="true">🍾 </span>Open the next bottle{nextSize ? ` (${sizeLabel(nextSize)})` : ""}{itemName && <span className="sr-only"> of {itemName}</span>}
      </button>
      <span className="text-xs text-ink-soft">
        {describeSpares(level)} on the shelf
      </span>
    </form>
  );
}

/** The result of "Open the next bottle" or removing a spare (?spare= on the page it returns to). */
export function SpareStatus({ status, id }: { status: string | string[] | undefined; id: string | string[] | undefined }) {
  const s = typeof status === "string" ? status : undefined;
  const name = typeof id === "string" ? getIngredient(id)?.name : undefined;
  if (!s) return null;
  if (s === "opened" && name) {
    return (
      <FocusMessage role="status" className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm">
        Opened the next bottle of {name}. It&apos;s full on our shelf now.
      </FocusMessage>
    );
  }
  if ((s === "removed" && name) || s === "changed") {
    return (
      <FocusMessage role="status" className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm">
        {s === "removed" ? `Took one spare ${name} off our shelf.` : "The spares had just changed, so nothing was removed. Check them and try again."}
      </FocusMessage>
    );
  }
  if (s === "gone") {
    return (
      <FocusMessage role="status" className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm">
        That bottle was already opened.
      </FocusMessage>
    );
  }
  if (s === "error" || s === "removeerror") {
    return (
      <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
        {s === "error" ? "Couldn't open the next bottle." : "Couldn't remove that spare."} Please try again.
      </FocusMessage>
    );
  }
  return null;
}
