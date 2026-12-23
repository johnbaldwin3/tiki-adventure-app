import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { PageShell, SectionHeading } from "@/components/page-shell";
import { getSignedInUser } from "@/lib/auth/current-taster";
import { summarizeCabinet } from "@/lib/cabinet";
import {
  fetchBar,
  fetchCabinet,
  fetchOnHand,
  fetchShoppingList,
  type Cabinet,
  type Inventory,
} from "@/lib/cabinet-data";
import { ShoppingButton, ShoppingStatus } from "@/components/shopping-button";
import { BoughtIt, BoughtStatus } from "@/components/bought-it";
import { LevelMeter } from "@/components/level-meter";
import { FocusMessage } from "@/components/focus-message";
import { describeLeft, describeSpares, isLow, sparesOf } from "@/lib/inventory";
import { OpenSpareButton, SpareStatus } from "@/components/open-spare";
import { type CocktailRecord } from "@/lib/cocktails";
import { fetchCocktailRecords } from "@/lib/cocktails-data";
import { getIngredient } from "@/lib/ingredients";
import { RumBadge } from "@/components/rum-badge";
import { fetchBarcodeSizes } from "@/lib/server/barcode-lookup";
import { fetchBarRums } from "@/lib/rum-bar-data";
import { barRumCategory } from "@/lib/rum-numbers";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Our bar",
  robots: { index: false },
};

const card = "rounded-2xl bg-card p-4 shadow-sm";

function DrinkLinks({ drinks }: { drinks: CocktailRecord[] }) {
  return (
    <>
      {drinks.map((d, i) => (
        <span key={d.slug}>
          {i > 0 && ", "}
          <Link
            href={`/cocktails/${d.slug}`}
            prefetch={false}
            className="font-semibold text-teal underline-offset-2 hover:underline"
          >
            {d.name}
          </Link>
        </span>
      ))}
    </>
  );
}

export default async function CabinetPage({
  searchParams,
}: PageProps<"/cabinet">) {
  const sp = await searchParams;
  const user = await getSignedInUser();

  if (!user) {
    return (
      <PageShell
        eyebrow="Members only"
        title="Our bar"
        icon="🍾"
        intro="What's on our shelf, what we can make tonight, and what to buy next."
      >
        <p className={`${card} text-sm text-ink-soft`}>
          <Link
            href="/login?next=%2Fcabinet"
            className="font-semibold text-teal underline underline-offset-2"
          >
            Sign in
          </Link>{" "}
          to see and update our bar.
        </p>
      </PageShell>
    );
  }
  if (!user.taster && !user.lookupFailed) {
    return (
      <PageShell eyebrow="Members only" title="Our bar" icon="🍾">
        <p className={`${card} text-sm text-ink-soft`}>
          You&apos;re signed in as {user.email}, which isn&apos;t linked to a
          taster, so the bar isn&apos;t available.
        </p>
      </PageShell>
    );
  }

  let cabinet: Cabinet | null = null;
  let records: CocktailRecord[] | null = null;
  let list: Set<string> | null = null;
  if (user.taster) {
    try {
      // The shopping list is extra: if it can't load, the bar still shows.
      [cabinet, records, list] = await Promise.all([
        fetchCabinet(),
        fetchCocktailRecords(),
        fetchShoppingList().catch((err) => {
          unstable_rethrow(err);
          console.error("cabinet: failed to load shopping list", err);
          return null;
        }),
      ]);
    } catch (err) {
      unstable_rethrow(err);
      console.error("cabinet: failed to load", err);
    }
  }

  if (!cabinet || !records) {
    return (
      <PageShell eyebrow="Our home bar" title="Our bar" icon="🍾">
        <p
          role="alert"
          className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm"
        >
          Couldn&apos;t load our bar right now. Please try refreshing the page.
        </p>
      </PageShell>
    );
  }

  const summary = summarizeCabinet(records, (await fetchOnHand()) ?? new Set(cabinet.keys()));
  const bar = await fetchBar().catch((err) => {
    unstable_rethrow(err);
    console.error("cabinet: failed to load levels", err);
    return null;
  });
  const inventory: Inventory = bar?.inventory ?? new Map();
  // Sizes we have a barcode for: buying another size asks for its barcode.
  const barcodeSizes = await fetchBarcodeSizes();
  const name = (id: string) => getIngredient(id)?.name ?? id;
  // Smuggler's Cove numbers for our rums (a nice-to-have: none if it can't load).
  const rumLabels = new Map(
    (
      (await fetchBarRums().catch((err) => {
        console.error("cabinet: failed to load rum labels", err);
        return null;
      })) ?? []
    ).map((r) => [r.ingredientId, r] as const)
  );
  const low = [...inventory.entries()]
    .filter(([id, level]) => cabinet!.has(id) && isLow(level))
    .sort((a, b) => name(a[0]).localeCompare(name(b[0])));
  const toBuy = list ? [...list].filter((id) => !getIngredient(id)?.staple).length : null;
  // A shelf row's own buttons come back to that row, with their message in it.
  const at = typeof sp.at === "string" && cabinet.has(sp.at) ? sp.at : null;

  return (
    <PageShell
      eyebrow="Our home bar"
      title="Our bar"
      icon="🍾"
      intro={`${cabinet.size} ${cabinet.size === 1 ? "ingredient" : "ingredients"} on the shelf · ${summary.ready.length} ${summary.ready.length === 1 ? "drink" : "drinks"} ready to make`}
    >
      {sp.saved === "1" && (
        <p
          role="status"
          className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm"
        >
          Our bar is saved.
        </p>
      )}
      {sp.cleared === "1" && (
        <FocusMessage role="status" className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm">
          Our bar is cleared. Add what we have to start fresh.
        </FocusMessage>
      )}
      {(sp.bottle === "saved" || sp.bottle === "removed") && typeof sp.id === "string" && getIngredient(sp.id) && (
        <FocusMessage role="status" className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm">
          {sp.bottle === "saved" ? `Saved ${name(sp.id)}.` : `Took ${name(sp.id)} off our shelf.`}
          {sp.bottle === "saved" && sp.newsize === "1" && (
            <>
              {" "}
              Its old barcode is for the old size, so it needs a new one.{" "}
              <Link href={`/cabinet/bottle/${encodeURIComponent(sp.id)}`} className="font-semibold underline underline-offset-2">
                Add the barcode
              </Link>
            </>
          )}
        </FocusMessage>
      )}

      <Link
        href="/cabinet/edit"
        className="w-fit rounded-full bg-teal-deep px-4 py-2.5 text-sm font-bold text-white shadow-sm"
      >
        {cabinet.size === 0 ? "Add what we have" : "Edit our bar"}
      </Link>
      {toBuy !== null && (
        <Link
          href="/shopping"
          className="w-fit px-1 text-sm font-semibold text-teal underline-offset-2 hover:underline"
        >
          <span aria-hidden="true">🛒 </span>Shopping list ({toBuy}){" "}
          <span aria-hidden="true">→</span>
        </Link>
      )}
      <Link href="/cabinet/scan" className="w-fit px-1 text-sm font-semibold text-teal underline-offset-2 hover:underline">
        <span aria-hidden="true">📷 </span>Scan a bottle or receipt <span aria-hidden="true">→</span>
      </Link>
      <Link href="/cabinet/scan?barcode=1" className="w-fit px-1 text-sm font-semibold text-teal underline-offset-2 hover:underline">
        <span aria-hidden="true">⚡ </span>Scan a barcode <span aria-hidden="true">→</span>
      </Link>
      <Link href="/cabinet/scan?type=1" className="w-fit px-1 text-sm font-semibold text-teal underline-offset-2 hover:underline">
        <span aria-hidden="true">✍️ </span>Type in a bottle <span aria-hidden="true">→</span>
      </Link>
      {typeof sp.scanned === "string" && /^\d{1,2}$/.test(sp.scanned) && (
        <FocusMessage role="status" className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm">
          Added {sp.scanned} {sp.scanned === "1" ? "bottle" : "bottles"} from the receipt.{" "}
          <Link href="/cabinet/levels" className="font-semibold underline underline-offset-2">
            Bottle levels
          </Link>
        </FocusMessage>
      )}
      {!at && <ShoppingStatus status={sp.shopping} />}
      {!at && <BoughtStatus status={sp.bought} id={sp.id} count={sp.count} level={typeof sp.id === "string" ? inventory.get(sp.id) : undefined} />}
      <SpareStatus status={sp.spare} id={sp.id} />

      {low.length > 0 && (
        <section aria-labelledby="low-heading" id="low" className="flex flex-col gap-2 scroll-mt-4">
          <SectionHeading id="low-heading">Running low ({low.length})</SectionHeading>
          <ul className="flex flex-col gap-2">
            {low.map(([id, level]) => (
              <li key={id} className={card}>
                <div className="flex items-baseline justify-between gap-2">
                  <Link href={`/ingredients/${id}`} prefetch={false} className="text-sm font-bold text-teal-deep underline-offset-2 hover:underline">
                    {name(id)}
                  </Link>
                  <span className="flex shrink-0 items-center gap-1.5 text-xs text-coral-deep">
                    <LevelMeter level={level} />
                    {describeLeft(level)}
                  </span>
                </div>
                {sparesOf(level) > 0 ? (
                  <div className="mt-2 flex flex-col gap-1.5">
                    <p className="text-xs text-teal-deep">
                      <span aria-hidden="true">✨ </span>We have {sparesOf(level) === 1 ? "a spare" : describeSpares(level)}: open{" "}
                      {sparesOf(level) === 1 ? "it" : "the next one"} when this bottle&apos;s done.
                    </p>
                    <OpenSpareButton id={id} level={level} returnTo="/cabinet" anchor="low" itemName={name(id)} />
                    <BoughtIt id={id} level={level} barcodeSizes={barcodeSizes(id, cabinet!.get(id))} returnTo="/cabinet" itemName={name(id)} />
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {list && <ShoppingButton ids={[id]} onList={list.has(id)} returnTo="/cabinet" itemName={name(id)} />}
                    <BoughtIt id={id} level={level} barcodeSizes={barcodeSizes(id, cabinet!.get(id))} returnTo="/cabinet" itemName={name(id)} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="ready-heading" className="flex flex-col gap-2">
        <SectionHeading id="ready-heading">
          Ready to make ({summary.ready.length})
        </SectionHeading>
        {cabinet.size > 0 && (
          <Link href="/pick" className="w-fit px-1 text-sm font-semibold text-teal underline-offset-2 hover:underline">
            <span aria-hidden="true">🎲 </span>Pick a drink: favourites first, plus near-misses <span aria-hidden="true">→</span>
          </Link>
        )}
        {summary.ready.length === 0 ? (
          <p className={`${card} text-sm italic text-ink-faint`}>
            {cabinet.size === 0
              ? "Nothing yet — add what we have, and this fills in. Fresh citrus, water, soda, salt and Angostura are assumed on hand."
              : summary.buyNext.length > 0
                ? "Nothing complete yet — see Buy next below."
                : "Nothing complete yet — add a few more ingredients."}
          </p>
        ) : (
          <ul aria-label="Ready to make" className="flex flex-col gap-2">
            {summary.ready.map((d) => (
              <li key={d.slug}>
                <Link
                  href={`/cocktails/${d.slug}`}
                  prefetch={false}
                  className="flex items-center gap-3 rounded-xl bg-card p-3 shadow-sm hover:shadow-md"
                >
                  <span aria-hidden="true">🍹</span>
                  <span className="flex-1 text-sm font-semibold text-ink">
                    {d.name}
                  </span>
                  {!d.tried && (
                    <span className="rounded-full border border-coral/40 px-2 py-0.5 text-[11px] font-semibold text-coral-deep">
                      Not tried yet
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {summary.buyNext.length > 0 && (
        <section aria-labelledby="buy-heading" className="flex flex-col gap-2">
          <SectionHeading id="buy-heading">Buy next</SectionHeading>
          <p className="text-xs text-ink-faint">
            One ingredient away: each of these would complete the drinks listed.
          </p>
          <ul className="flex flex-col gap-2">
            {summary.buyNext.map((b) => (
              <li key={b.ingredientId} className={card}>
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/ingredients/${b.ingredientId}`}
                    prefetch={false}
                    className="text-sm font-bold text-teal-deep underline-offset-2 hover:underline"
                  >
                    {name(b.ingredientId)}
                  </Link>
                  <span className="shrink-0 text-xs font-semibold text-ink-soft">
                    +{b.unlocks.length}{" "}
                    {b.unlocks.length === 1 ? "drink" : "drinks"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink-soft">
                  <DrinkLinks drinks={b.unlocks} />
                </p>
                {list && (
                  <div className="mt-2">
                    <ShoppingButton
                      ids={[b.ingredientId]}
                      onList={list.has(b.ingredientId)}
                      returnTo="/cabinet"
                      itemName={name(b.ingredientId)}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {cabinet.size > 0 && (
        <section
          aria-labelledby="shelf-heading"
          className="flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <SectionHeading id="shelf-heading">On the shelf</SectionHeading>
            <span className="flex shrink-0 gap-2">
              <Link href="/rums#our-rums" className="px-1 py-1 text-xs font-semibold text-teal underline-offset-2 hover:underline">
                Rum numbers <span aria-hidden="true">→</span>
              </Link>
              <Link href="/cabinet/levels" className="px-1 py-1 text-xs font-semibold text-teal underline-offset-2 hover:underline">
                Bottle levels <span aria-hidden="true">→</span>
              </Link>
            </span>
          </div>
          <ul className={`${card} flex flex-col divide-y divide-teal/10 py-1`}>
            {[...cabinet.entries()]
              .sort((a, b) => name(a[0]).localeCompare(name(b[0])))
              .map(([id, bottle]) => (
                <li
                  key={id}
                  id={`shelf-${id}`}
                  className="scroll-mt-4 py-2 text-sm"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="flex flex-wrap items-baseline gap-1.5">
                      <Link
                        href={`/ingredients/${id}`}
                        prefetch={false}
                        className="text-ink underline-offset-2 hover:underline"
                      >
                        {name(id)}
                      </Link>
                      {rumLabels.has(id) &&
                        (() => {
                          const r = rumLabels.get(id)!;
                          const c = barRumCategory(id, bottle, r.rumCategory, r.rumCategoryBasis);
                          return c ? <RumBadge category={c.category} compact approx={c.approx} /> : null;
                        })()}
                    </span>
                    <span className="flex flex-col items-end gap-0.5 text-right text-xs text-ink-soft">
                      {bottle && <span>{bottle}</span>}
                      {bar?.also.has(id) && <span>Also counts as {bar.also.get(id)!.map(name).join(", ")}</span>}
                      {sparesOf(inventory.get(id)) > 0 && (
                        <span className="font-semibold text-teal-deep">+ {describeSpares(inventory.get(id))}</span>
                      )}
                      {inventory.get(id)?.remainingMl != null && (
                        <span className="flex items-center gap-1.5">
                          <LevelMeter level={inventory.get(id)!} />
                          {describeLeft(inventory.get(id)!)}
                          {isLow(inventory.get(id)!) && <span className="font-semibold text-coral-deep"> (low)</span>}
                        </span>
                      )}
                      <Link
                        href={`/cabinet/bottle/${encodeURIComponent(id)}`}
                        prefetch={false}
                        className="py-1 font-semibold text-teal underline-offset-2 hover:underline"
                      >
                        Edit<span className="sr-only"> {name(id)}</span>
                      </Link>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {list && (
                      <ShoppingButton ids={[id]} onList={list.has(id)} returnTo={`/cabinet?at=${id}#shelf-${id}`} itemName={name(id)} quiet />
                    )}
                    <BoughtIt id={id} level={inventory.get(id)} barcodeSizes={barcodeSizes(id, bottle)} returnTo={`/cabinet?at=${id}#shelf-${id}`} itemName={name(id)} quiet />
                  </div>
                  {at === id && (
                    <div className="mt-1 empty:hidden">
                      <ShoppingStatus status={sp.shopping} />
                      <BoughtStatus status={sp.bought} id={id} count={sp.count} level={inventory.get(id)} />
                    </div>
                  )}
                </li>
              ))}
          </ul>
          <Link
            href="/cabinet/clear"
            className="w-fit px-1 py-1 text-xs font-semibold text-coral-deep underline-offset-2 hover:underline"
          >
            Clear our bar and start fresh
          </Link>
        </section>
      )}
    </PageShell>
  );
}
