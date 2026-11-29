"use client";

import { useState, useSyncExternalStore } from "react";
import { drinkMailtoHref, drinkShareText, drinkSmsHref } from "@/lib/share-drink";

const noSubscribe = () => () => {};

const optionClass =
  "rounded-full border border-white/60 px-3 py-1 text-sm font-semibold text-white hover:bg-white/10";

/**
 * "Order this drink": send another member a link to this recipe by the
 * phone's share sheet (where there is one), a text, an email, or a copied
 * link. Whoever opens it signs in first and lands right on the recipe.
 */
export function OrderDrink({ name, url }: { name: string; url: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  // false on the server and during hydration, then the real answer.
  const canShare = useSyncExternalStore(noSubscribe, () => typeof navigator.share === "function", () => false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="order-drink-options"
        onClick={() => setOpen((o) => !o)}
        className="rounded-full bg-white px-3 py-1 text-sm font-bold text-teal-deep shadow-sm hover:bg-sand"
      >
        <span aria-hidden="true">🛎️ </span>Order this drink
      </button>
      {open && (
        <div id="order-drink-options" className="flex w-full flex-wrap items-center gap-2">
          <span className="text-sm text-white/90">Send it to someone:</span>
          {canShare && (
            <button
              type="button"
              onClick={() => navigator.share({ title: name, text: drinkShareText(name), url }).catch(() => {})}
              className={optionClass}
            >
              Share…
            </button>
          )}
          <a href={drinkSmsHref(name, url)} className={optionClass}>
            Text
          </a>
          <a href={drinkMailtoHref(name, url)} className={optionClass}>
            Email
          </a>
          <button type="button" onClick={copy} className={optionClass}>
            Copy link
          </button>
          <span role="status" className="text-sm font-semibold text-white">
            {copied ? "Link copied!" : ""}
          </span>
        </div>
      )}
    </>
  );
}
