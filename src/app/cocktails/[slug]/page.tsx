import { BackToList } from "@/components/back-to-list";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { cookies } from "next/headers";
import { cache } from "react";
import { AmountControls } from "@/components/amount-controls";
import { displayAmount, parseServings, parseUnitMode, UNITS_COOKIE } from "@/lib/amounts";
import type { CocktailDetail, TasterEntry } from "@/lib/cocktails";
import { fetchCocktailBySlug, fetchCocktailRecords } from "@/lib/cocktails-data";
import { getSignedInUser } from "@/lib/auth/current-taster";
import { drinkAvailability, requiredIngredientIds } from "@/lib/cabinet";
import { bottleFor, pourFromBar, stylesOnHand } from "@/lib/also-styles";
import { fetchBar, fetchPour, fetchShoppingList } from "@/lib/cabinet-data";
import { MadeThis } from "@/components/made-this";
import { CollectionsPanel } from "@/components/collections-panel";
import { StylePanel } from "@/components/style-panel";
import { CritiquePanel } from "@/components/critique-panel";
import { VersionPanel } from "@/components/version-panel";
import type { DrinkVersions } from "@/lib/versions";
import { fetchCocktailVersions } from "@/lib/versions-data";
import { applyStyleOverrides, computeStyles } from "@/lib/styles";
import { fetchStyleOverrides } from "@/lib/styles-data";
import { TIKI_SLUG } from "@/lib/collections";
import { fetchCocktailCollections } from "@/lib/collections-data";
import { pourLines } from "@/lib/inventory";
import { FocusMessage } from "@/components/focus-message";
import { ShoppingButton, ShoppingStatus } from "@/components/shopping-button";
import { getIngredient, resolveLine } from "@/lib/ingredients";
import { RumBadge } from "@/components/rum-badge";
import { findBottle, styleCategory } from "@/lib/rum-numbers";
import { SLUG_PATTERN } from "@/lib/slug";
import { ingredientHref } from "@/lib/recipe-return";
import { OrderDrink } from "@/components/order-drink";
import { appLinkOrigin } from "@/lib/site-origin";
import { averageRating, rankCocktails } from "@/lib/tasting";

// Always-fresh reads, same reasoning as the home page (src/app/page.tsx):
// tasters edit ratings/notes, and a cached card would show stale data.
export const dynamic = "force-dynamic";

// generateMetadata and the page both need the cocktail; cache() dedupes
// the Supabase round-trip within a single request.
const getCocktail = cache((slug: string) => fetchCocktailBySlug(slug));

export async function generateMetadata({
  params,
}: PageProps<"/cocktails/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  if (!SLUG_PATTERN.test(slug)) return { title: "Cocktail not found" };
  try {
    const cocktail = await getCocktail(slug);
    if (cocktail) return { title: cocktail.name };
    return { title: "Cocktail not found" };
  } catch (err) {
    console.error("cocktail metadata: failed to load", slug, err);
    // Fall through to the default title; the page itself shows the error.
  }
  return {};
}

function formatDate(iso: string): string {
  // tasted_at is a plain date ("2026-06-01"); parse as UTC so it doesn't
  // shift a day in US timezones.
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Recipe wording, linked to its ingredient page (style, brands to buy, other drinks). */
function IngredientText({ text, catalogId, from, serves }: { text: string; catalogId: string | null; from: string; serves: number }) {
  const resolved = resolveLine(text, catalogId);
  if (!resolved) return <span className="text-ink">{text}</span>;
  return (
    <Link
      href={ingredientHref(resolved.ingredient.id, from, serves)}
      prefetch={false}
      className="text-ink underline decoration-teal/40 decoration-1 underline-offset-4 hover:decoration-teal"
    >
      {text}
    </Link>
  );
}

/** Where one of our recipes came from, plus edit/delete for tasters. */
function OurRecipeFooter({ cocktail, canEdit }: { cocktail: CocktailDetail; canEdit: boolean }) {
  let host: string | null = null;
  try {
    host = cocktail.sourceUrl ? new URL(cocktail.sourceUrl).hostname.replace(/^www\./, "") : null;
  } catch {
    host = null;
  }
  return (
    <div className="flex flex-col items-center gap-2 pt-2 text-center text-xs text-ink-faint">
      <p>
        {cocktail.isOriginal
          ? `An original by ${cocktail.creatorName ?? "a former member"}, shared with everyone in the app`
          : "Added by us"}
        {cocktail.sourceNote ? ` — from ${cocktail.sourceNote}` : ""}
        {host && cocktail.sourceUrl && (
          <>
            {cocktail.sourceNote ? " (" : " — from "}
            <a
              href={cocktail.sourceUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="font-semibold text-teal underline underline-offset-2"
            >
              {host}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            {cocktail.sourceNote ? ")" : ""}
          </>
        )}
        .
      </p>
      {cocktail.isGuess && (
        <p className="max-w-prose">
          This is our best guess at the amounts (worked out from a menu), not a tested recipe — adjust it after tasting, then
          untick &ldquo;best guess&rdquo; in the editor.
        </p>
      )}
      {canEdit && (
        <Link
          href={`/cocktails/${cocktail.slug}/edit`}
          className="rounded-full border border-teal/30 bg-card px-3 py-1.5 font-semibold text-teal-deep"
        >
          Edit or delete this recipe
        </Link>
      )}
    </div>
  );
}

function BackLink() {
  return (
    <BackToList className="inline-flex w-fit items-center gap-1 rounded-full px-1 text-sm font-semibold text-teal underline-offset-2 hover:underline" />
  );
}

function TasterCard({
  taster,
  slug,
  canEdit,
  isMe,
}: {
  taster: TasterEntry;
  slug: string;
  canEdit: boolean;
  /** Your own tasting (else you'd be entering the other taster's). */
  isMe: boolean;
}) {
  const status = taster.rating !== null
    ? null
    : taster.tried
      ? "Tried — not rated yet"
      : "Not tasted yet";
  return (
    <li className="rounded-xl border border-teal/15 bg-card p-3 shadow-sm">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-deep text-xs font-bold text-white"
        >
          {taster.initials}
        </span>
        <div className="flex flex-1 flex-col">
          <span className="text-sm font-semibold text-ink">{taster.displayName}</span>
          {taster.tastedAt && (
            <span className="text-xs text-ink-faint">Tasted {formatDate(taster.tastedAt)}</span>
          )}
          {taster.enteredBy && <span className="text-xs text-ink-faint">Entered by {taster.enteredBy}</span>}
        </div>
        {taster.rating !== null ? (
          <span className="rounded-full bg-coral-deep px-3 py-1 text-sm font-bold text-white">
            <span className="sr-only">Rating </span>
            {taster.rating}
            <span className="font-normal text-white/80"> / 10</span>
          </span>
        ) : (
          <span className="text-xs font-semibold text-ink-soft">{status}</span>
        )}
      </div>
      <p
        className={`mt-2 whitespace-pre-line text-sm ${taster.notes ? "text-ink" : "italic text-ink-faint"}`}
      >
        {taster.notes ?? "No notes yet."}
      </p>
      {canEdit && (
        <Link
          href={`/cocktails/${slug}/tasting/${taster.initials.toLowerCase()}`}
          className="mt-3 inline-flex items-center gap-1 rounded-full border border-teal/30 px-3 py-1.5 text-sm font-semibold text-teal-deep hover:bg-sand-deep"
        >
          {isMe
            ? taster.rating !== null || taster.notes
              ? "Edit"
              : "Add rating & notes"
            : taster.rating !== null || taster.notes
              ? `Edit ${taster.displayName}'s`
              : `Add ${taster.displayName}'s rating`}
          {isMe && <span className="sr-only"> for {taster.displayName}</span>}
        </Link>
      )}
    </li>
  );
}

export default async function CocktailPage({ params, searchParams }: PageProps<"/cocktails/[slug]">) {
  const { slug } = await params;
  const sp = await searchParams;
  const { shopping, recipe } = sp;
  const servings = parseServings(sp.serves);
  // The unit in the URL wins; otherwise the one last picked (cookie); else as written.
  const urlUnits = parseUnitMode(sp.units);
  const units = urlUnits ?? parseUnitMode((await cookies()).get(UNITS_COOKIE)?.value) ?? "original";
  // Junk/bot URLs 404 without touching the database.
  if (!SLUG_PATTERN.test(slug)) notFound();

  // "Our #N" needs every cocktail's ratings; it's a nice-to-have, so a
  // failure there shouldn't take down an otherwise-loaded recipe card.
  const recordsPromise = fetchCocktailRecords().catch((err) => {
    console.error("recipe card: failed to load rankings", err);
    return null;
  });
  const userPromise = getSignedInUser().catch((err) => {
    unstable_rethrow(err);
    console.error("recipe card: failed to load signed-in user", err);
    return null;
  });

  let cocktail: Awaited<ReturnType<typeof fetchCocktailBySlug>>;
  try {
    cocktail = await getCocktail(slug);
  } catch (err) {
    console.error("recipe card: failed to load", slug, err);
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pb-8 pt-6 sm:max-w-lg">
        <BackLink />
        <p
          role="alert"
          className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm"
        >
          Couldn&apos;t load this recipe right now. Please try refreshing the page.
        </p>
      </main>
    );
  }

  if (!cocktail) notFound();

  const barPromise = fetchBar().catch((err) => {
    unstable_rethrow(err);
    console.error("recipe card: failed to load bar levels", err);
    return null;
  });
  const pourPromise = typeof sp.made === "string" && /^[0-9a-f-]{36}$/i.test(sp.made) ? fetchPour(sp.made, cocktail.id) : Promise.resolve(null);
  const listPromise = fetchShoppingList().catch((err) => {
    unstable_rethrow(err);
    console.error("recipe card: failed to load shopping list", err);
    return null;
  });
  const collectionsPromise = fetchCocktailCollections(cocktail.id).catch((err) => {
    console.error("recipe card: failed to load collections", err);
    return null;
  });
  const overridesPromise = fetchStyleOverrides()
    .then((m) => m.get(cocktail.id) ?? [])
    .catch((err) => {
      console.error("recipe card: failed to load style fixes", err);
      return [];
    });
  const versionsPromise = fetchCocktailVersions(cocktail.id).catch((err): DrinkVersions => {
    console.error("recipe card: failed to load our versions", err);
    return {};
  });
  const [records, user, list, bar, pour, cols, styleFixes, versions] = await Promise.all([
    recordsPromise,
    userPromise,
    listPromise,
    barPromise,
    pourPromise,
    collectionsPromise,
    overridesPromise,
    versionsPromise,
  ]);
  // "Our version" (a kept critique tweak) is what the card shows by default;
  // ?version=original shows the verified recipe it came from.
  const active = versions.active;
  const showingOriginal = !!active && sp.version === "original";
  const ours = active && !showingOriginal ? active : null;
  const lines = ours ? ours.ingredients : cocktail.ingredients;
  const method = ours ? (ours.methodSummary ?? cocktail.methodSummary) : cocktail.methodSummary;
  const currentMethod = active ? (active.methodSummary ?? cocktail.methodSummary) : cocktail.methodSummary;
  // Tags follow our version (as in the list), whichever recipe is showing.
  const computedStyles = computeStyles(active ? active.ingredients : cocktail.ingredients);
  const styles = applyStyleOverrides(computedStyles, styleFixes);
  // The tiki look for tiki drinks (and when collections couldn't load, for Difford's tiki list).
  const tikiLook = cols ? cols.mine.some((c) => c.slug === TIKI_SLUG) : cocktail.source === "diffords";
  // Only for signed-in tasters (RLS); null otherwise.
  const availability = bar
    ? drinkAvailability(
        {
          ...cocktail,
          tried: false,
          ingredientTexts: lines.map((i) => i.ingredient),
          ingredientIds: lines.map((i) => i.catalogId),
        },
        stylesOnHand(bar.cabinet.keys(), bar.also)
      )
    : null;
  const missing = availability?.missing ?? null;
  // Styles we don't have a bottle of, but another bottle counts as.
  const standIns = bar
    ? [...requiredIngredientIds(lines.map((i) => i.ingredient), lines.map((i) => i.catalogId))].flatMap((id) => {
        const from = bar.cabinet.has(id) ? null : bottleFor(id, bar.inventory, bar.also);
        return from ? [{ id, bottle: bar.cabinet.get(from) || (getIngredient(from)?.name ?? from) }] : [];
      })
    : [];
  const notListed = missing && list ? missing.filter((id) => !list.has(id)) : null;
  const missingNames = (missing ?? []).map((id) => getIngredient(id)?.name ?? id).join(", ");
  const myInitials = user?.taster?.initials ?? null;
  const ourRank = records
    ? (rankCocktails(records).find((r) => r.name === cocktail.name)?.rank ?? null)
    : null;

  // The household's average (its first two members, as in the list's ranks).
  const [a, b] = cocktail.tasters.filter((t) => t.household);
  const avg = averageRating(a?.rating, b?.rating);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-4 pb-8 pt-6 sm:max-w-lg">
      <BackLink />

      {(recipe === "added" || recipe === "saved") && (
        <FocusMessage role="status" className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm">
          {recipe === "added"
            ? cocktail.isOriginal
              ? "Your original is saved and shared with every member, with your name on it."
              : "Recipe added to our list."
            : "Recipe saved."}
          {servings > 1 && ` Shown for ${servings} drinks, as written. Pick 1× for a single drink.`}
        </FocusMessage>
      )}

      <header
        className={`${tikiLook ? "tiki-header" : "bar-header"} relative overflow-hidden rounded-3xl px-5 py-6 text-white shadow-lg`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-4 -top-6 text-8xl opacity-20"
        >
          {tikiLook ? "🍹" : "🍸"}
        </span>
        <p className="relative text-xs font-semibold uppercase tracking-[0.2em] text-white/80">
          {cocktail.isOriginal
            ? `✦ Original · by ${cocktail.creatorName ?? "a former member"}`
            : cocktail.source === "ours"
            ? `Our recipe${cocktail.addedBy ? ` · added by ${cocktail.addedBy}` : ""}`
            : cocktail.source === "iba"
              ? (cocktail.sourceNote ?? "IBA official cocktail")
              : `Difford's Top 100 · #${cocktail.diffordsRank}`}
        </p>
        <h1 className="relative mt-1 text-3xl font-extrabold tracking-tight">{cocktail.name}</h1>
        {cocktail.isGuess && (
          <p className="relative mt-2">
            <span className="inline-block rounded-full bg-sand-deep px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide text-ink">
              Best guess
            </span>
          </p>
        )}
        {cocktail.primarySpirits.length > 0 && (
          <p className="relative mt-2 text-sm text-white/90">
            {cocktail.primarySpirits.join(" · ")}
          </p>
        )}
        <div className="relative mt-4 flex flex-wrap items-center gap-2">
          {avg !== null && (
            <span className="rounded-full bg-white px-3 py-1 text-sm font-bold text-teal-deep">
              <span aria-hidden="true">★ </span>
              <span className="sr-only">Average rating </span>
              {avg} avg{ourRank ? ` · our #${ourRank}` : ""}
            </span>
          )}
          <a
            href="#tasting"
            className="rounded-full border border-white/60 px-3 py-1 text-sm font-semibold text-white hover:bg-white/10"
          >
            Our tasting notes ↓
          </a>
          <OrderDrink name={cocktail.name} url={`${await appLinkOrigin()}/cocktails/${cocktail.slug}`} />
        </div>
      </header>

      <VersionPanel
        slug={cocktail.slug}
        name={cocktail.name}
        current={active ? active.ingredients : cocktail.ingredients}
        currentMethod={currentMethod}
        trial={versions.trial}
        active={active}
        showingOriginal={showingOriginal}
        canEdit={!!user?.isAdmin}
        status={sp.tweak}
      />

      <section aria-labelledby="ingredients-heading" className="rounded-2xl bg-card p-4 shadow-sm">
        <h2
          id="ingredients-heading"
          className="text-sm font-bold uppercase tracking-wide text-ink-soft"
        >
          Ingredients
          {servings > 1 && <span className="font-normal normal-case tracking-normal"> · for {servings} drinks</span>}
        </h2>
        {lines.length > 0 && <AmountControls slug={cocktail.slug} servings={servings} units={units} urlUnits={urlUnits} original={showingOriginal} />}
        {lines.length > 0 ? (
          <ul className="mt-3 flex flex-col divide-y divide-teal/10">
            {lines.map((ing, i) => {
              const shown = displayAmount(ing.amount, ing.unit, servings, units);
              return (
                <li key={`${i}-${ing.ingredient}`} className="flex gap-3 py-2 text-sm">
                  <span className="flex min-w-20 shrink-0 flex-col font-bold text-teal-deep">
                    <span className="whitespace-nowrap">{[shown.amount, shown.unit].filter(Boolean).join(" ")}</span>
                    {shown.note && <span className="text-xs font-normal text-ink-soft">{shown.note}</span>}
                  </span>
                  <span className="flex flex-wrap items-baseline gap-1.5">
                    <IngredientText text={ing.ingredient} catalogId={ing.catalogId} from={cocktail.slug} serves={servings} />
                    {(() => {
                      // A bottle named in the recipe that the book lists; else the line's style.
                      const listed = findBottle(ing.ingredient);
                      if (listed) return <RumBadge category={listed.category} compact />;
                      const rum = styleCategory(resolveLine(ing.ingredient, ing.catalogId)?.ingredient.id);
                      return rum ? <RumBadge category={rum.category} compact approx={rum.basis === "closest"} /> : null;
                    })()}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-2 text-sm italic text-ink-faint">No ingredients listed.</p>
        )}
        {lines.some((ing) => displayAmount(ing.amount, ing.unit, servings, units).converted) && (
          <p className="mt-2 text-xs text-ink-faint">Converted at the bar standard 1 fl oz = 30 ml (1 cup = 8 fl oz).</p>
        )}
        {missing && (
          <>
          <p className="mt-3 rounded-xl bg-sand-deep px-3 py-2 text-sm text-teal-deep">
            {missing.length === 0 && availability!.unknown.length > 0 ? (
              <>
                Can&apos;t tell if we can make this:{" "}
                <Link href="/cabinet" className="font-semibold underline underline-offset-2">
                  our bar
                </Link>{" "}
                doesn&apos;t track {availability!.unknown.join(", ")}.
              </>
            ) : missing.length === 0 ? (
              <>
                <span aria-hidden="true">✓ </span>We can make this with what&apos;s in{" "}
                <Link href="/cabinet" className="font-semibold underline underline-offset-2">
                  our bar
                </Link>
                .
              </>
            ) : (
              <>
                Missing from{" "}
                <Link href="/cabinet" className="font-semibold underline underline-offset-2">
                  our bar
                </Link>
                :{" "}
                {missing.map((id, i) => (
                  <span key={id}>
                    {i > 0 && ", "}
                    <Link href={ingredientHref(id, cocktail.slug, servings)} prefetch={false} className="font-semibold underline underline-offset-2">
                      {getIngredient(id)?.name ?? id}
                    </Link>
                  </span>
                ))}
              </>
            )}
          </p>
          {standIns.length > 0 && (
            <p className="mt-2 text-xs text-ink-soft">
              From our bar: {standIns.map((s) => `${s.bottle} for the ${getIngredient(s.id)?.name ?? s.id}`).join(", ")}.
            </p>
          )}
          {missing.length > 0 && notListed && (
            <div className="mt-2">
              {notListed.length === 0 ? (
                <ShoppingButton
                  ids={missing}
                  onList
                  returnTo={`/cocktails/${slug}`}
                  itemName={missingNames}
                />
              ) : (
                <ShoppingButton
                  ids={notListed}
                  onList={false}
                  returnTo={`/cocktails/${slug}`}
                  label={
                    notListed.length === 1
                      ? missing.length === 1
                        ? "Add to shopping list"
                        : `Add ${getIngredient(notListed[0])?.name ?? notListed[0]} to shopping list`
                      : notListed.length === missing.length
                        ? `Add all ${missing.length} to shopping list`
                        : `Add the ${notListed.length} not on the shopping list`
                  }
                />
              )}
            </div>
          )}
          </>
        )}
        {typeof shopping === "string" && (
          <div className="mt-2">
            <ShoppingStatus status={shopping} />
          </div>
        )}
      </section>

      {bar && user?.taster && (
        <MadeThis
          slug={cocktail.slug}
          servings={servings}
          lines={pourFromBar(pourLines(lines, servings), bar.inventory, bar.also)}
          original={showingOriginal}
          inventory={bar.inventory}
          made={typeof sp.made === "string" ? sp.made : undefined}
          pour={pour}
          newlyTried={
            pour && typeof sp.tried === "string"
              ? sp.tried.split(".").filter((s) => /^[A-Z]{2,3}$/.test(s)).slice(0, 10)
              : []
          }
          rateHref={
            myInitials && cocktail.tasters.find((t) => t.initials === myInitials)?.rating == null
              ? `/cocktails/${cocktail.slug}/tasting/${myInitials.toLowerCase()}`
              : null
          }
        />
      )}

      <section aria-label="Glass and garnish" className="grid grid-cols-2 gap-3">
        {[
          { icon: "🥃", label: "Glass", value: cocktail.glass },
          { icon: "🍍", label: "Garnish", value: cocktail.garnish },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-2xl border border-teal/15 bg-sand-deep p-3 shadow-sm"
          >
            <p aria-hidden="true" className="text-lg leading-none">{item.icon}</p>
            <h2 className="mt-1.5 text-xs font-semibold uppercase tracking-wide text-teal">
              {item.label}
            </h2>
            <p className="text-sm font-semibold text-teal-deep">{item.value ?? "—"}</p>
          </div>
        ))}
      </section>

      {method && (
        <section aria-labelledby="method-heading" className="rounded-2xl bg-card p-4 shadow-sm">
          <h2 id="method-heading" className="text-sm font-bold uppercase tracking-wide text-ink-soft">
            Method
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-ink">{method}</p>
        </section>
      )}

      {user?.isAdmin && !showingOriginal && (
        <section id="critique" aria-labelledby="critique-heading" className="scroll-mt-4 rounded-2xl bg-card p-4 shadow-sm">
          <details>
            <summary id="critique-heading" className="cursor-pointer text-sm font-bold uppercase tracking-wide text-ink-soft">
              Critique this recipe
            </summary>
            <p className="mt-2 text-xs text-ink-soft">
              Too sweet? Too boozy? Say what was off and the recipe helper suggests small changes to try.
              {cocktail.source !== "ours" && " The original recipe is never changed — tweaks we keep become our version."}
            </p>
            <div className="mt-3">
              <CritiquePanel
                key={`${versions.trial?.id ?? "-"}:${active?.id ?? "-"}`}
                slug={cocktail.slug}
                name={cocktail.name}
                method={currentMethod}
                base="current"
                trialId={versions.trial?.id ?? null}
              />
            </div>
          </details>
        </section>
      )}

      {sp.tasting === "partial" && (
        <FocusMessage role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          Your tasting was saved, but marking the other taster as having tried it didn&apos;t. Please try that again.
        </FocusMessage>
      )}

      <section
        id="tasting"
        aria-labelledby="tasting-heading"
        className="flex scroll-mt-4 flex-col gap-3"
      >
        <div className="flex items-center gap-2">
          <h2 id="tasting-heading" className="text-sm font-bold uppercase tracking-wide text-ink-soft">
            Our tasting
          </h2>
          <span aria-hidden="true" className="h-px flex-1 bg-teal/20" />
        </div>
        {cocktail.tasters.some((t) => t.household) && (
          <ul className="flex flex-col gap-2">
            {cocktail.tasters
              .filter((t) => t.household)
              .map((t) => (
                <TasterCard key={t.initials} taster={t} slug={cocktail.slug} canEdit={!!myInitials} isMe={t.initials === myInitials} />
              ))}
          </ul>
        )}
        {cocktail.tasters.some((t) => !t.household) && (
          <>
            <h3 className="text-xs font-bold uppercase tracking-wide text-ink-soft">Friends</h3>
            <ul aria-label="Friends' tasting" className="flex flex-col gap-2">
              {cocktail.tasters
                .filter((t) => !t.household)
                .map((t) => (
                  <TasterCard key={t.initials} taster={t} slug={cocktail.slug} canEdit={false} isMe={false} />
                ))}
            </ul>
          </>
        )}
        {user && !user.taster && (
          <p className="text-center text-sm text-ink-soft">
            You&apos;re signed in as {user.email}, which isn&apos;t linked to a taster.
          </p>
        )}
        {!user && (
          <p className="text-center text-sm text-ink-soft">
            <Link
              href={`/login?next=${encodeURIComponent(`/cocktails/${cocktail.slug}`)}`}
              className="font-semibold text-teal underline-offset-2 hover:underline"
            >
              Sign in
            </Link>{" "}
            to see our ratings and add yours.
          </p>
        )}
      </section>

      <StylePanel
        slug={cocktail.slug}
        name={cocktail.name}
        tags={styles}
        computed={computedStyles}
        canEdit={!!user?.isAdmin}
        status={sp.styles}
      />

      {cols && (
        <CollectionsPanel
          slug={cocktail.slug}
          name={cocktail.name}
          all={cols.all}
          mine={cols.mine}
          canEdit={!!user?.isAdmin}
          status={sp.collections}
        />
      )}

      {cocktail.source === "ours" ? (
        <OurRecipeFooter cocktail={cocktail} canEdit={!!user?.taster && cocktail.canEdit} />
      ) : cocktail.source === "iba" ? (
        <p className="pt-2 text-center text-xs text-ink-faint">
          Recipe from the IBA official cocktail list (method in our own words) —{" "}
          <a
            href={cocktail.sourceUrl ?? "https://iba-world.com/cocktails/all-cocktails/"}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-teal underline underline-offset-2"
          >
            see IBA&apos;s page<span className="sr-only"> (opens in a new tab)</span>
          </a>
          .
        </p>
      ) : (
        <p className="pt-2 text-center text-xs text-ink-faint">
          Recipe adapted from Difford&apos;s Guide —{" "}
          <a
            href={cocktail.diffordsGuideUrl ?? "https://www.diffordsguide.com/"}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-teal underline underline-offset-2"
          >
            see the original recipe<span className="sr-only"> (opens in a new tab)</span>
          </a>
          .
        </p>
      )}
    </main>
  );
}
