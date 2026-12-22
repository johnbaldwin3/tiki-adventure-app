import Link from "next/link";
import { boughtMore } from "@/app/cabinet/inventory-actions";
import { getIngredient } from "@/lib/ingredients";
import { MAX_BOUGHT, MAX_SPARES, opensWhenBought, sparesLabel, sparesOf, type BottleLevel } from "@/lib/inventory";
import { FocusMessage } from "./focus-message";
import { quietLink } from "./shopping-button";
import { SubmitButton } from "./submit-button";

const NOT_TRACKED: BottleLevel = { sizeMl: null, remainingMl: null };

/**
 * "Bought it" for a bottle on our shelf. The first tap only opens a small
 * "how many?" step (a <details>, so it works without JavaScript); nothing
 * is added until "Add to our bar". Sends the stock it shows, so a double
 * tap counts the bottles once.
 */
export function BoughtIt({
  id,
  level = NOT_TRACKED,
  returnTo,
  itemName,
  quiet = false,
}: {
  id: string;
  level?: BottleLevel;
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
      <form action={boughtMore} className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-teal/30 bg-sand p-3">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="spares" value={spares} />
        {opensWhenBought(level) && <input type="hidden" name="opens" value="1" />}
        <input type="hidden" name="returnTo" value={returnTo} />
        <label className="flex items-center gap-2 text-xs font-semibold text-ink">
          How many bottles?
          <select name="count" defaultValue="1" className="rounded-xl border border-teal bg-card px-2 py-1.5 text-base text-ink">
            {Array.from({ length: MAX_BOUGHT }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <SubmitButton
          pendingText="Adding…"
          aria-label={`Add to our bar: ${itemName}`}
          className="min-h-8 rounded-full bg-teal-deep px-3 py-1.5 text-xs font-bold text-white shadow-sm"
        >
          Add to our bar
        </SubmitButton>
      </form>
    </details>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** The result of "Bought it" (?bought=&id=&count= on the page it returns to). */
export function BoughtStatus({
  status,
  id,
  count,
  level = NOT_TRACKED,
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
        Added {n} {n === 1 ? "bottle" : "bottles"} of {name}.{" "}
        {s === "opened" ? "Ours was finished, so a new one is open and full. " : ""}
        {spares > 0 ? `${sparesLabel(spares)} on the shelf now. ` : ""}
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
  if (s === "max" || s === "error") {
    return (
      <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
        {s === "max" ? `We keep count of up to ${MAX_SPARES} spares, and that would be more.` : "Couldn't add that to our bar. Please try again."}
      </FocusMessage>
    );
  }
  return null;
}
