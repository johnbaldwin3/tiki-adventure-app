import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { type CocktailRecord } from "@/lib/cocktails";
import { fetchCocktailRecords } from "@/lib/cocktails-data";
import { fetchBar, fetchShoppingList } from "@/lib/cabinet-data";
import { BoughtIt, BoughtStatus } from "@/components/bought-it";
import { describeLeft, describeSpares, sparesOf } from "@/lib/inventory";
import { ShoppingButton, ShoppingStatus } from "@/components/shopping-button";
import { aliasesFor, getIngredient, resolveLine } from "@/lib/ingredients";
import { RumBadge } from "@/components/rum-badge";
import { barRumCategory, findBottle, styleCategory } from "@/lib/rum-numbers";
import { fetchBarRums } from "@/lib/rum-bar-data";
import { fetchBarcodeSizes } from "@/lib/server/barcode-lookup";
import { recipeReturn } from "@/lib/recipe-return";
import { listHref } from "@/lib/list";
import { byListOrder } from "@/lib/order";
import { totalWineSearchUrl, WINEXPRESS } from "@/lib/stores";
import { rankCocktails } from "@/lib/tasting";
import { standInsFor } from "@/lib/also-styles";
import { loadCustomStyles } from "@/lib/server/custom-styles";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/ingredients/[id]">): Promise<Metadata> {
  const { id } = await params;
  await loadCustomStyles();
  const ingredient = getIngredient(id);
  return { title: ingredient ? ingredient.name : "Ingredient not found" };
}

/** What to say when a style has no example bottles. */
function noBrandsNote(family: string): string {
  if (family === "Syrups") return "Easy to make at home — no particular brand needed.";
  if (["Juices & purées", "Mixers", "Other", "Wine, sherry & port"].includes(family)) {
    return "No particular brand needed — any good one works.";
  }
  return "Hard to find — check the original Difford's recipe for guidance.";
}

/** Other rums in our bar with this Smuggler's Cove number (a failed read just shows none). */
async function barRumsInCategory(id: string, categoryId: string) {
  try {
    const rums = (await fetchBarRums()) ?? [];
    return rums.flatMap((r) => {
      if (r.ingredientId === id) return [];
      const c = barRumCategory(r.ingredientId, r.bottle, r.rumCategory, r.rumCategoryBasis);
      return c && c.category.id === categoryId ? [{ ...r, category: c.category, approx: c.approx }] : [];
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("ingredient page: failed to load our rums", err);
    return [];
  }
}

export default async function IngredientPage({ params, searchParams }: PageProps<"/ingredients/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const { shopping } = sp;
  await loadCustomStyles();
  const ingredient = getIngredient(id);
  if (!ingredient) notFound();
  const back = recipeReturn(sp);

  // Started now so it loads alongside the drinks below.
  const barPromise = fetchBar().catch((err) => {
    unstable_rethrow(err);
    console.error("ingredient page: failed to load cabinet", err);
    return null;
  });
  const listPromise = fetchShoppingList().catch((err) => {
    unstable_rethrow(err);
    console.error("ingredient page: failed to load shopping list", err);
    return null;
  });

  let drinks: (CocktailRecord & { avgRating: number | null; optionalOnly: boolean })[] | null = null;
  try {
    const records = await fetchCocktailRecords();
    const avgByName = new Map(rankCocktails(records).map((r) => [r.name, r.avgRating]));
    drinks = records
      .map((r) => {
        const lines = r.ingredientTexts
          .map((t, i) => resolveLine(t, r.ingredientIds[i]))
          .filter((x) => x?.ingredient.id === id);
        return lines.length === 0
          ? null
          : { ...r, avgRating: avgByName.get(r.name) ?? null, optionalOnly: lines.every((l) => l!.optional) };
      })
      .filter((d): d is NonNullable<typeof d> => d !== null)
      .sort(byListOrder);
  } catch (err) {
    console.error("ingredient page: failed to load drinks", id, err);
  }
  const aliases = aliasesFor(id);
  const [bar, list] = await Promise.all([barPromise, listPromise]);
  const cabinet = bar?.cabinet ?? null;
  const level = bar?.inventory.get(id);
  const owned = cabinet?.has(id) ?? false;
  const self = `/ingredients/${id}${back?.query ?? ""}`;
  const barcodeSizes = owned ? (await fetchBarcodeSizes())(id, cabinet?.get(id)) : [];
  const stock = level && [describeLeft(level), sparesOf(level) > 0 ? `+ ${describeSpares(level)}` : null].filter(Boolean).join(" ");
  const rum = styleCategory(id);

  // What in our bar answers for this ingredient: the style itself, any
  // bottle we said also counts as it, plus (for
  // rums) any other bar rum with the same Smuggler's Cove number.
  const standIns = bar ? standInsFor(id, bar.also) : [];
  const sameNumber = rum && cabinet ? (await barRumsInCategory(id, rum.category.id)).filter((r) => !standIns.includes(r.ingredientId)) : [];
  const backDrink = back ? drinks?.find((d) => d.slug === back.slug) : undefined;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-4 pb-8 pt-6 sm:max-w-lg">
      <nav aria-label="Back" className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {back && (
          <Link
            href={back.href}
            className="inline-flex w-fit items-center gap-1 px-1 text-sm font-semibold text-teal underline-offset-2 hover:underline"
          >
            <span aria-hidden="true">←</span> Back to {backDrink ? backDrink.name : "the recipe"}
          </Link>
        )}
        <Link
          href="/ingredients"
          className={`inline-flex w-fit items-center gap-1 px-1 text-sm font-semibold underline-offset-2 hover:underline ${back ? "text-ink-soft" : "text-teal"}`}
        >
          {!back && <span aria-hidden="true">←</span>} All ingredients
        </Link>
      </nav>

      <header className="bar-header relative overflow-hidden rounded-3xl px-5 py-6 text-white shadow-lg">
        <p className="relative text-xs font-semibold uppercase tracking-[0.2em] text-white/80">{ingredient.family}</p>
        <h1 className="relative mt-1 text-3xl font-extrabold tracking-tight">{ingredient.name}</h1>
        {owned && (
          <p className="relative mt-3 w-fit rounded-full bg-white px-3 py-1 text-sm font-bold text-teal-deep">
            <span aria-hidden="true">✓ </span>In our bar{cabinet?.get(id) ? `: ${cabinet.get(id)}` : ""}
          </p>
        )}
        {ingredient.staple && (
          <p className="relative mt-3 w-fit rounded-full bg-white px-3 py-1 text-sm font-bold text-teal-deep">
            Staple: assumed always on hand
          </p>
        )}
      </header>

      <ShoppingStatus status={shopping} />
      <BoughtStatus status={sp.bought} id={id} count={sp.count} level={level} />
      {cabinet && !ingredient.staple && (list || owned) && (
        <div className="flex flex-wrap items-center gap-2">
          {list && <ShoppingButton ids={[id]} onList={list.has(id)} returnTo={self} />}
          {owned && <BoughtIt id={id} level={level} barcodeSizes={barcodeSizes} returnTo={self} itemName={ingredient.name} />}
        </div>
      )}

      {ingredient.description && (
        <p className="rounded-2xl bg-card p-4 text-sm leading-relaxed text-ink shadow-sm">{ingredient.description}</p>
      )}

      {rum && (
        <section aria-labelledby="rum-heading" className="rounded-2xl bg-card p-4 shadow-sm">
          <h2 id="rum-heading" className="text-sm font-bold uppercase tracking-wide text-ink-soft">
            Smuggler&apos;s Cove rum number
          </h2>
          <p className="mt-2">
            <RumBadge category={rum.category} approx={rum.basis === "closest"} />
          </p>
          <p className="mt-2 text-sm text-ink">{rum.note}</p>
          <p className="mt-2 text-xs text-ink-faint">
            {rum.basis === "closest" ? "Our closest match, not from the book. " : ""}
            <Link href="/rums" className="font-semibold text-teal underline underline-offset-2">
              All the rum numbers and the bottle checker
            </Link>
          </p>
        </section>
      )}

      {cabinet && !ingredient.staple && (
        <section aria-labelledby="bar-heading" className="rounded-2xl bg-card p-4 shadow-sm">
          <h2 id="bar-heading" className="text-sm font-bold uppercase tracking-wide text-ink-soft">
            In our bar
          </h2>
          {owned || standIns.length > 0 || sameNumber.length > 0 ? (
            <ul className="mt-2 flex flex-col divide-y divide-teal/10">
              {owned && (
                <li className="flex items-center gap-3 py-2 text-sm text-ink">
                  <span className="min-w-0 flex-1 font-semibold">
                    <span aria-hidden="true" className="text-teal">✓ </span>
                    {cabinet.get(id) ?? ingredient.name}
                    {stock && <span className="block text-xs font-normal text-ink-soft">{stock}</span>}
                  </span>
                  <span className="shrink-0 rounded-full bg-teal-deep px-2.5 py-1 text-xs font-bold text-white">Exact style</span>
                </li>
              )}
              {standIns.map((s) => (
                <li key={s} className="flex items-center gap-3 py-2 text-sm text-ink">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <Link
                      href={`/ingredients/${s}${back?.query ?? ""}`}
                      prefetch={false}
                      className="font-semibold underline decoration-teal/40 underline-offset-4 hover:decoration-teal"
                    >
                      {cabinet.get(s) || (getIngredient(s)?.name ?? s)}
                    </Link>
                    {cabinet.get(s) && <span className="text-xs text-ink-faint">{getIngredient(s)?.name ?? s}</span>}
                  </span>
                  <span className="shrink-0 rounded-full border border-teal/40 px-2.5 py-1 text-xs font-bold text-teal-deep">Also counts as this</span>
                </li>
              ))}
              {sameNumber.map((r) => (
                <li key={r.ingredientId} className="flex items-center gap-3 py-2 text-sm text-ink">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <Link
                      href={`/ingredients/${r.ingredientId}${back?.query ?? ""}`}
                      prefetch={false}
                      className="font-semibold underline decoration-teal/40 underline-offset-4 hover:decoration-teal"
                    >
                      {r.bottle ?? r.styleName}
                    </Link>
                    {r.bottle && <span className="text-xs text-ink-faint">{r.styleName}</span>}
                  </span>
                  <span className="shrink-0">
                    <RumBadge category={r.category} approx={r.approx} compact />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm italic text-ink-faint">Nothing in our bar matches this yet.</p>
          )}
          {sameNumber.length > 0 && (
            <p className="mt-3 text-xs text-ink-faint">
              {owned || standIns.length > 0 ? "Also in our bar with" : "Not this exact style, but in our bar with"} the same Smuggler&apos;s Cove number,
              so {sameNumber.length === 1 ? "it should" : "they should"} work in its place.
            </p>
          )}
        </section>
      )}

      <section aria-labelledby="brands-heading" className="rounded-2xl bg-card p-4 shadow-sm">
        <h2 id="brands-heading" className="text-sm font-bold uppercase tracking-wide text-ink-soft">
          Bottles to look for
        </h2>
        {ingredient.brands.length > 0 ? (
          <>
          <ul className="mt-2 flex flex-col divide-y divide-teal/10">
            {ingredient.brands.map((b) => (
              <li key={b} className="flex items-center gap-3 py-2 text-sm text-ink">
                <span className="min-w-0 flex-1">
                  {b}
                  {(() => {
                    const listed = rum ? findBottle(b) : null;
                    return listed ? (
                      <span className="ml-1.5 inline-block align-middle">
                        <RumBadge category={listed.category} compact />
                      </span>
                    ) : null;
                  })()}
                </span>
                <a
                  href={totalWineSearchUrl(b)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Search Total Wine for ${b} (opens in a new tab)`}
                  className="shrink-0 rounded-full border border-teal/30 px-2.5 py-1 text-xs font-semibold text-teal-deep hover:bg-sand-deep"
                >
                  Total Wine <span aria-hidden="true">↗</span>
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-faint">
            Total Wine shows stock for the store you&apos;ve picked on their site. Not online? Call{" "}
            <a href={WINEXPRESS.phoneHref} className="font-semibold text-teal underline underline-offset-2">
              {WINEXPRESS.name} at {WINEXPRESS.phoneDisplay}
            </a>
            .
          </p>
          </>
        ) : (
          <p className="mt-2 text-sm italic text-ink-faint">{ingredient.custom ? "A style one of us added for a bottle the catalog didn't have." : noBrandsNote(ingredient.family)}</p>
        )}
        {ingredient.brandsSource && (
          <p className="mt-3 text-xs text-ink-faint">
            Examples from{" "}
            <a
              href={ingredient.brandsSource}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-teal underline underline-offset-2"
            >
              Difford&apos;s Guide&apos;s list for this exact style<span className="sr-only"> (opens in a new tab)</span>
            </a>
            .
          </p>
        )}
      </section>

      <section aria-labelledby="drinks-heading" className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h2 id="drinks-heading" className="text-sm font-bold uppercase tracking-wide text-ink-soft">
            {drinks ? `Used in ${drinks.length} ${drinks.length === 1 ? "drink" : "drinks"}` : "Used in"}
          </h2>
          <span aria-hidden="true" className="h-px flex-1 bg-teal/20" />
          {drinks && drinks.length > 0 && (
            <Link
              href={listHref({ ing: [ingredient.id] })}
              className="shrink-0 text-xs font-semibold text-teal underline-offset-2 hover:underline"
            >
              Filter the list <span aria-hidden="true">→</span>
            </Link>
          )}
        </div>
        {!drinks ? (
          <p role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
            Couldn&apos;t load the drinks right now. Please try refreshing the page.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {drinks.map((d) => (
              <li key={d.slug}>
                <Link
                  href={`/cocktails/${d.slug}`}
                  prefetch={false}
                  className="flex items-center gap-3 rounded-xl bg-card p-3 shadow-sm hover:shadow-md"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-teal/30 bg-sand text-xs font-bold text-teal-deep">
                    {d.diffordsRank !== null ? (
                      <>
                        <span className="sr-only">Difford&apos;s rank </span>
                        {d.diffordsRank}
                      </>
                    ) : (
                      <>
                        <span aria-hidden="true">★</span>
                        <span className="sr-only">Our recipe</span>
                      </>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-semibold text-ink">{d.name}</span>
                    {d.optionalOnly && <span className="text-xs text-ink-faint">Optional in this recipe</span>}
                  </span>
                  {d.avgRating !== null ? (
                    <span className="rounded-full bg-teal-deep px-2.5 py-1 text-xs font-bold text-white">
                      <span className="sr-only">Average rating </span>
                      {d.avgRating}
                    </span>
                  ) : d.tried ? (
                    <span className="rounded-full border border-teal/30 px-2.5 py-1 text-xs font-semibold text-teal-deep">Tried</span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="rounded-2xl bg-card p-4 text-sm shadow-sm">
        <summary className="cursor-pointer font-semibold text-teal">Written in the recipes as ({aliases.length})</summary>
        <ul className="mt-2 flex flex-col gap-1 text-ink-soft">
          {aliases.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </details>
    </main>
  );
}
