import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { PageShell, SectionHeading } from "@/components/page-shell";
import { PickForUs } from "@/components/pick-for-us";
import { ShoppingButton, ShoppingStatus } from "@/components/shopping-button";
import { shortIngredientName } from "@/components/suggestion-card";
import { getSignedInUser } from "@/lib/auth/current-taster";
import { fetchCabinet, fetchOnHand, fetchShoppingList, type Cabinet } from "@/lib/cabinet-data";
import { type CocktailRecord } from "@/lib/cocktails";
import { fetchCocktailRecords } from "@/lib/cocktails-data";
import { shortIngredientNames } from "@/lib/ingredients";
import { parsePickBase, parsePickShow, pickDrinks, pickHref, type PickDrink, type PickGroup, type PickShow } from "@/lib/pick";
import { getStyleTag, STYLE_TAGS } from "@/lib/styles";
import { rankCocktails } from "@/lib/tasting";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Pick a drink",
  robots: { index: false },
};

const card = "rounded-2xl bg-card p-4 shadow-sm";
const BASES = STYLE_TAGS.filter((t) => t.group === "base");
const isBase = (id: string) => getStyleTag(id)?.group === "base";
/** Near-misses can run long with a small bar; the rest sit behind "Show all". */
const NEAR_LIMIT = 12;

const SHOW_OPTIONS: { value: PickShow; label: string }[] = [
  { value: "all", label: "All" },
  { value: "untasted", label: "Not tried yet" },
  { value: "tasted", label: "Ones we've tried" },
];

const GROUP_TITLES = ["Make it now", "One bottle away", "Two bottles away"];

type Drink = CocktailRecord & PickDrink;

function Chip({ href, on, children }: { href: string; on: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={on ? "page" : undefined}
      className={`inline-block rounded-full px-3 py-1.5 text-xs font-semibold ${
        on ? "bg-teal-deep text-white" : "border border-teal/30 text-teal-deep hover:bg-sand-deep"
      }`}
    >
      {on && <span aria-hidden="true">✓ </span>}
      {children}
    </Link>
  );
}

function DrinkRow({ drink, missing, list, here }: { drink: Drink; missing: string[]; list: Set<string> | null; here: string }) {
  const missingNames = missing.map(shortIngredientName);
  return (
    <li className="flex flex-col gap-1 rounded-xl bg-card p-3 shadow-sm">
      <div className="flex items-baseline justify-between gap-2">
        <Link
          href={`/cocktails/${drink.slug}`}
          prefetch={false}
          className="text-sm font-semibold text-teal-deep underline-offset-2 hover:underline"
        >
          {drink.name} <span aria-hidden="true">›</span>
        </Link>
        {drink.avgRating !== null ? (
          <span className="shrink-0 text-xs font-semibold text-ink-soft">Our {drink.avgRating}</span>
        ) : (
          !drink.tried && (
            <span className="shrink-0 rounded-full border border-coral/40 px-2 py-0.5 text-[11px] font-semibold text-coral-deep">
              Not tried yet
            </span>
          )
        )}
      </div>
      <p className="text-xs text-ink-soft">{shortIngredientNames(drink.ingredientTexts, drink.ingredientIds).join(", ")}</p>
      {missing.length > 0 && (
        <>
          <p className="text-xs font-semibold text-coral-deep">Need: {missingNames.join(" and ")}</p>
          {list && (
            <div>
              <ShoppingButton
                ids={missing}
                onList={missing.every((id) => list.has(id))}
                returnTo={here}
                label={missing.length === 1 ? "Add to shopping list" : "Add both to shopping list"}
                itemName={`${missingNames.join(" and ")} for ${drink.name}`}
              />
            </div>
          )}
        </>
      )}
    </li>
  );
}

function Group({
  group,
  list,
  showAll,
  allHref,
  here,
}: {
  group: PickGroup<Drink>;
  list: Set<string> | null;
  showAll: boolean;
  allHref: string;
  here: string;
}) {
  const id = `pick-${group.missingCount}`;
  const limit = group.missingCount === 0 || showAll ? Infinity : NEAR_LIMIT;
  const rows = group.rows.slice(0, limit);
  return (
    <section aria-labelledby={`${id}-heading`} id={id} className="flex scroll-mt-4 flex-col gap-2">
      <SectionHeading id={`${id}-heading`}>
        {GROUP_TITLES[group.missingCount]} ({group.rows.length})
      </SectionHeading>
      <ol aria-label={GROUP_TITLES[group.missingCount]} className="flex flex-col gap-2">
        {rows.map((r) => (
          <DrinkRow key={r.drink.slug} drink={r.drink} missing={r.missing} list={list} here={here} />
        ))}
      </ol>
      {group.rows.length > rows.length && (
        <Link href={`${allHref}#${id}`} scroll={false} className="w-fit px-1 text-sm font-semibold text-teal underline-offset-2 hover:underline">
          Show all {group.rows.length} <span aria-hidden="true">→</span>
        </Link>
      )}
    </section>
  );
}

export default async function PickPage({ searchParams }: PageProps<"/pick">) {
  const sp = await searchParams;
  const show = parsePickShow(sp.show);
  const base = parsePickBase(sp.base, isBase);
  const showAll = sp.all === "1";
  const shell = { eyebrow: "From our bar", title: "Pick a drink", icon: "🎲", back: { href: "/cabinet", label: "Our bar" } };

  const user = await getSignedInUser();
  if (!user) {
    return (
      <PageShell {...shell}>
        <p className={`${card} text-sm text-ink-soft`}>
          <Link href="/login?next=%2Fpick" className="font-semibold text-teal underline underline-offset-2">
            Sign in
          </Link>{" "}
          to pick from our bar.
        </p>
      </PageShell>
    );
  }
  if (!user.taster && !user.lookupFailed) {
    return (
      <PageShell {...shell}>
        <p className={`${card} text-sm text-ink-soft`}>
          You&apos;re signed in as {user.email}, which isn&apos;t linked to a taster, so there&apos;s no bar to pick from.
        </p>
      </PageShell>
    );
  }

  let cabinet: Cabinet | null = null;
  let records: CocktailRecord[] | null = null;
  let list: Set<string> | null = null;
  if (user.taster) {
    try {
      // The shopping list is extra: if it can't load, the picks still show.
      [cabinet, records, list] = await Promise.all([
        fetchCabinet(),
        fetchCocktailRecords(),
        fetchShoppingList().catch((err) => {
          unstable_rethrow(err);
          console.error("pick: failed to load shopping list", err);
          return null;
        }),
      ]);
    } catch (err) {
      unstable_rethrow(err);
      console.error("pick: failed to load", err);
    }
  }

  if (!cabinet || !records) {
    return (
      <PageShell {...shell}>
        <p role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          Couldn&apos;t load our bar right now. Please try refreshing the page.
        </p>
      </PageShell>
    );
  }

  const avgByName = new Map(rankCocktails(records).map((r) => [r.name, r.avgRating]));
  const drinks: Drink[] = records.map((r) => ({ ...r, avgRating: avgByName.get(r.name) ?? null }));
  const have = (await fetchOnHand()) ?? new Set(cabinet.keys());
  const groups = pickDrinks(drinks, have, { show, base });

  // Base-spirit chips: only bases that some drink in view (ignoring the base pick) has.
  const baseCounts = new Map<string, number>();
  for (const g of pickDrinks(drinks, have, { show })) {
    for (const r of g.rows) for (const s of r.drink.styles ?? []) if (isBase(s)) baseCounts.set(s, (baseCounts.get(s) ?? 0) + 1);
  }
  const ready = groups[0].rows;
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  const allHref = pickHref({ show, base, all: true });
  const here = pickHref({ show, base, all: showAll });

  return (
    <PageShell
      {...shell}
      intro={
        cabinet.size === 0
          ? "Tell the app what's on our shelf, and it picks drinks we can make."
          : `${ready.length} ${ready.length === 1 ? "drink" : "drinks"} we can make right now, favourites first.`
      }
    >
      <ShoppingStatus status={sp.shopping} />

      {cabinet.size === 0 ? (
        <p className={`${card} text-sm text-ink-soft`}>
          Our bar is empty.{" "}
          <Link href="/cabinet/edit" className="font-semibold text-teal underline underline-offset-2">
            Add what we have
          </Link>{" "}
          and this fills in. Fresh citrus, water, soda, salt and Angostura are assumed on hand.
        </p>
      ) : (
        <>
          <nav aria-label="Pick filters" className={`${card} flex flex-col gap-2 p-3`}>
            <div role="group" aria-labelledby="pick-show-label" className="flex flex-col gap-1">
              <p id="pick-show-label" className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Show
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {SHOW_OPTIONS.map((o) => (
                  <li key={o.value}>
                    <Chip href={pickHref({ show: o.value, base })} on={show === o.value}>
                      {o.label}
                    </Chip>
                  </li>
                ))}
              </ul>
            </div>
            {baseCounts.size > 0 && (
              <div role="group" aria-labelledby="pick-base-label" className="flex flex-col gap-1">
                <p id="pick-base-label" className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  In the mood for
                </p>
                <ul className="flex flex-wrap gap-1.5">
                  <li>
                    <Chip href={pickHref({ show })} on={base === null}>
                      Anything
                    </Chip>
                  </li>
                  {BASES.filter((t) => baseCounts.has(t.id) || t.id === base).map((t) => (
                    <li key={t.id}>
                      <Chip href={pickHref({ show, base: t.id })} on={base === t.id}>
                        {t.label}
                      </Chip>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </nav>

          <PickForUs drinks={ready.map((r) => ({ slug: r.drink.slug, name: r.drink.name }))} />

          {total === 0 ? (
            <p className={`${card} text-sm italic text-ink-faint`}>
              Nothing within two bottles{show !== "all" || base ? " with these filters" : ""}.{" "}
              {(show !== "all" || base) && (
                <Link href="/pick" className="font-semibold not-italic text-teal underline underline-offset-2">
                  Clear filters
                </Link>
              )}
            </p>
          ) : (
            <>
              {ready.length === 0 && (
                <p className={`${card} text-sm italic text-ink-faint`}>
                  Nothing we can make with everything on hand{show !== "all" || base ? " with these filters" : ""}. These are close:
                </p>
              )}
              {groups
                .filter((g) => g.rows.length > 0)
                .map((g) => (
                  <Group key={g.missingCount} group={g} list={list} showAll={showAll} allHref={allHref} here={here} />
                ))}
            </>
          )}
        </>
      )}

      <details className={`${card} text-sm`}>
        <summary className="cursor-pointer font-semibold text-teal">How this works</summary>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-ink-soft">
          <li>
            Drinks we have every ingredient for come first, then ones a single bottle away, then two. Fresh citrus, water,
            soda, salt and Angostura are assumed on hand, and optional lines don&apos;t count.
          </li>
          <li>
            Within each group our favourites lead, by our average rating. Drinks we haven&apos;t rated count as our overall
            average, so they sit between the ones we loved and the ones we didn&apos;t.
          </li>
          <li>A drink with an ingredient the app doesn&apos;t recognise is left out, since it can&apos;t tell if we have it.</li>
          <li>
            &quot;In the mood for&quot; uses each drink&apos;s base spirit tag
            {base ? <> (now: {getStyleTag(base)?.label})</> : null}.
          </li>
        </ul>
      </details>
    </PageShell>
  );
}
