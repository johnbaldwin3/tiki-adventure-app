"use client";

import Link from "next/link";
import { useState } from "react";

/**
 * "Can't decide?" -- picks one drink at random from the ones we can make
 * now (as listed on the page, so it follows the page's filters). Picks on
 * tap, never during render, and never the same drink twice in a row.
 */
export function PickForUs({ drinks }: { drinks: { slug: string; name: string }[] }) {
  const [picked, setPicked] = useState<{ slug: string; name: string } | null>(null);
  if (drinks.length < 2) return null;

  const pick = () => {
    const pool = picked ? drinks.filter((d) => d.slug !== picked.slug) : drinks;
    setPicked(pool[Math.floor(Math.random() * pool.length)]);
  };

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-teal/20 bg-sand-deep p-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-teal-deep">Can&apos;t decide?</p>
        <button
          type="button"
          onClick={pick}
          className="rounded-full bg-teal-deep px-4 py-2 text-sm font-bold text-white shadow-sm"
        >
          <span aria-hidden="true">🎲 </span>
          {picked ? "Pick another" : "Pick one for us"}
        </button>
      </div>
      <p role="status" aria-live="polite" className={picked ? "text-sm text-ink" : "sr-only"}>
        {picked && (
          <>
            Tonight:{" "}
            <Link href={`/cocktails/${picked.slug}`} prefetch={false} className="font-bold text-teal-deep underline underline-offset-2">
              {picked.name}
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
