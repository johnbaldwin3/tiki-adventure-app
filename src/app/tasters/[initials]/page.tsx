import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageShell, SectionHeading } from "@/components/page-shell";
import { getSignedInUser } from "@/lib/auth/current-taster";
import { fetchCocktailRecords } from "@/lib/cocktails-data";
import { inCollection, parseCollection } from "@/lib/collections";
import { fetchCollections } from "@/lib/collections-data";
import type { Person } from "@/lib/people";
import { getPeople } from "@/lib/people-data";
import { getStyleTag } from "@/lib/styles";
import { shortIngredientName } from "@/components/suggestion-card";
import { fetchCabinet, fetchOnHand } from "@/lib/cabinet-data";
import { drinkAvailability } from "@/lib/cabinet";
import {
  computeTasterProfile,
  MIN_DRINKS,
  suggestForTaster,
  type Preference,
  type Suggestion,
  type TasterProfile,
  type TasterSuggestions,
} from "@/lib/taster-profile";

// Always fresh, like the home page: a rating saved a moment ago should show here.
export const dynamic = "force-dynamic";

const INITIALS_PATTERN = /^[a-z0-9]{1,8}$/i;

/** Who the page is about: anyone the viewer can see (household or friends; RLS decides). */
async function findTaster(initials: string): Promise<Person | null> {
  if (!INITIALS_PATTERN.test(initials)) return null;
  const people = await getPeople();
  const want = initials.toUpperCase();
  return [...people.household, ...people.friends].find((p) => p.initials.toUpperCase() === want) ?? null;
}

export async function generateMetadata({ params }: PageProps<"/tasters/[initials]">): Promise<Metadata> {
  const { initials } = await params;
  const person = await findTaster(initials).catch(() => null);
  return { title: person ? `${person.displayName}'s ratings` : "Taster", robots: { index: false } };
}

const signed = (n: number) => (n > 0 ? `+${n.toFixed(2)}` : n < 0 ? `−${Math.abs(n).toFixed(2)}` : "±0");

/** One preference: its average as a bar on a shared scale, the drink count, and how it compares to their overall average. */
function PreferenceRow({ p, lo }: { p: Preference; lo: number }) {
  const pct = Math.max(2, Math.round(((p.average - lo) / (10 - lo)) * 100));
  const tone = p.lift >= 0.25 ? "text-teal-deep" : p.lift <= -0.25 ? "text-coral-deep" : "text-ink-soft";
  return (
    <li className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="min-w-0 truncate font-semibold text-ink">{p.label}</span>
        <span className="shrink-0 tabular-nums">
          <strong className="text-teal-deep">{p.average.toFixed(2)}</strong>
          <span className="text-xs text-ink-faint">
            {" "}
            · {p.count} drinks · <span className={`font-semibold ${tone}`}>{signed(p.lift)}</span>
            <span className="sr-only"> compared with their average</span>
          </span>
        </span>
      </div>
      <div aria-hidden="true" className="h-2 w-full overflow-hidden rounded-full bg-chart-track">
        <div className="h-full rounded-full bg-teal-deep" style={{ width: `${pct}%` }} />
      </div>
    </li>
  );
}

/** A ranked preference list; the first `show` rows, the rest behind "Show all". */
function PreferenceList({ items, show, lo }: { items: Preference[]; show: number; lo: number }) {
  const head = items.slice(0, show);
  const rest = items.slice(show);
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-sm">
      <ul className="flex flex-col gap-3">
        {head.map((p) => (
          <PreferenceRow key={p.id} p={p} lo={lo} />
        ))}
      </ul>
      {rest.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-teal">Show all {items.length}</summary>
          <ul className="mt-3 flex flex-col gap-3">
            {rest.map((p) => (
              <PreferenceRow key={p.id} p={p} lo={lo} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function SuggestionRow({ s, label }: { s: Suggestion; label: string }) {
  return (
    <li>
      <Link
        href={`/cocktails/${s.slug}`}
        prefetch={false}
        className="flex items-center gap-3 rounded-xl bg-card p-3 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-semibold text-ink">{s.name}</span>
          {s.reasons.length > 0 && <span className="line-clamp-1 text-xs text-ink-faint">{s.reasons.join(" · ")}</span>}
          {s.missing && s.missing.length > 0 && (
            <span className="text-xs font-semibold text-coral-deep">Needs {s.missing.map(shortIngredientName).join(", ")}</span>
          )}
        </span>
        <span className="shrink-0 rounded-full border border-teal/30 px-2.5 py-1 text-xs font-bold text-teal-deep tabular-nums">
          <span className="sr-only">{label} </span>
          {s.score.toFixed(1)}
        </span>
        <span aria-hidden="true" className="text-lg leading-none text-ink-faint">
          ›
        </span>
      </Link>
    </li>
  );
}

/** A few drinks to make for them: their favorites, then new ones they'd likely enjoy. */
function MakeForThem({ picks, name, isMe, barKnown }: { picks: TasterSuggestions; name: string; isMe: boolean; barKnown: boolean }) {
  if (picks.favorites.length === 0 && picks.newPicks.length === 0) return null;
  return (
    <section aria-labelledby="make" className="flex flex-col gap-3">
      <SectionHeading id="make">Make something for {name}</SectionHeading>
      <p className="px-1 text-sm text-ink-soft">
        {barKnown ? "From what's in your bar (a bottle short at most). " : ""}
        New ones are scored by the styles and ingredients {isMe ? "you rate" : `${name} rates`} highest.
      </p>
      {picks.favorites.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="px-1 text-xs font-semibold uppercase tracking-wide text-teal">{isMe ? "Your" : `${name}'s`} favorites</h3>
          <ul className="flex flex-col gap-2">
            {picks.favorites.map((s) => (
              <SuggestionRow key={s.slug} s={s} label={`${name}'s rating`} />
            ))}
          </ul>
        </div>
      )}
      {picks.newPicks.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="px-1 text-xs font-semibold uppercase tracking-wide text-teal">Not rated yet, probably a hit</h3>
          <ul className="flex flex-col gap-2">
            {picks.newPicks.map((s) => (
              <SuggestionRow key={s.slug} s={s} label="Our guess at their rating" />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Tile({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-teal/15 bg-sand-deep p-3 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-teal">{label}</p>
      <p className="text-xl font-bold text-teal-deep">{value}</p>
      {children}
    </div>
  );
}

function Preferences({ profile, name }: { profile: TasterProfile; name: string }) {
  const all = [...profile.bases, ...profile.styles, ...profile.ingredients];
  if (all.length === 0) {
    return (
      <p className="rounded-2xl bg-card p-4 text-sm text-ink-soft shadow-sm">
        Rate a few more drinks and {name}&apos;s favorite styles and ingredients will show up here (each needs at least{" "}
        {MIN_DRINKS} rated drinks).
      </p>
    );
  }
  // One scale for every bar on the page, so bars compare across sections.
  const lo = Math.max(0, Math.floor(Math.min(...all.map((p) => p.average))) - 1);
  const ingredientsLow = profile.ingredients.length >= 8 ? profile.ingredients.slice(-3).reverse() : [];
  return (
    <>
      <p className="px-1 text-sm text-ink-soft">
        Average rating of the drinks that have each one, with how far that is from {name}&apos;s overall average of{" "}
        <strong className="text-ink">{profile.average?.toFixed(2)}</strong>. Each needs at least {MIN_DRINKS} rated drinks.
      </p>
      {profile.bases.length > 0 && (
        <section aria-labelledby="bases" className="flex flex-col gap-3">
          <SectionHeading id="bases">Base spirits</SectionHeading>
          <PreferenceList items={profile.bases} show={6} lo={lo} />
        </section>
      )}
      {profile.styles.length > 0 && (
        <section aria-labelledby="styles" className="flex flex-col gap-3">
          <SectionHeading id="styles">Styles</SectionHeading>
          <PreferenceList items={profile.styles} show={6} lo={lo} />
        </section>
      )}
      {profile.ingredients.length > 0 && (
        <section aria-labelledby="ingredients" className="flex flex-col gap-3">
          <SectionHeading id="ingredients">Favorite ingredients</SectionHeading>
          <PreferenceList items={profile.ingredients} show={8} lo={lo} />
          {ingredientsLow.length > 0 && (
            <div className="flex flex-col gap-2 rounded-2xl bg-card p-4 shadow-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-coral-deep">Least favorite</h3>
              <ul className="flex flex-col gap-3">
                {ingredientsLow.map((p) => (
                  <PreferenceRow key={p.id} p={p} lo={lo} />
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </>
  );
}

export default async function TasterPage({ params, searchParams }: PageProps<"/tasters/[initials]">) {
  const user = await getSignedInUser();
  const { initials } = await params;
  if (!user) redirect(`/login?next=${encodeURIComponent(`/tasters/${initials}`)}`);
  if (!user.taster) redirect("/");
  const person = await findTaster(initials);
  if (!person) notFound();
  // One canonical address per taster: /tasters/jb.
  if (initials !== person.initials.toLowerCase()) redirect(`/tasters/${person.initials.toLowerCase()}`);

  const sp = await searchParams;
  let profile: TasterProfile | null = null;
  let picks: TasterSuggestions = { favorites: [], newPicks: [] };
  let barKnown = false;
  let collection: ReturnType<typeof parseCollection> = null;
  try {
    const [records, { collections }, cabinet] = await Promise.all([
      fetchCocktailRecords(),
      fetchCollections().catch(() => ({ collections: [] })),
      // The viewer's bar (they're the one making it). Extra: without it the picks just skip availability.
      fetchCabinet().catch((err) => {
        console.error("taster: failed to load bar", err);
        return null;
      }),
    ]);
    // Same scope as the home page's average tile when it was opened from a collection.
    collection = parseCollection(sp.c, collections);
    const scoped = inCollection(records, collection);
    profile = computeTasterProfile(scoped, person.initials);
    const have = cabinet && cabinet.size > 0 ? await fetchOnHand() : null;
    barKnown = !!have;
    picks = suggestForTaster(
      scoped,
      profile,
      person.initials,
      have
        ? (r) => {
            const a = drinkAvailability(r, have);
            return a.unknown.length > 0 ? null : a.missing;
          }
        : null,
      { limit: 3 }
    );
  } catch (err) {
    console.error("taster: failed to load", err);
  }

  const name = person.displayName;
  const isMe = person.id === user.taster.id;
  const top = profile?.drinks[0];

  return (
    <PageShell
      eyebrow={isMe ? "Your ratings" : "Taster"}
      title={`${name}'s ratings`}
      icon="🥃"
      intro={
        collection ? (
          <>
            {collection.name} drinks only.{" "}
            <Link href={`/tasters/${person.initials.toLowerCase()}`} className="font-semibold underline underline-offset-2">
              See all drinks
            </Link>
          </>
        ) : undefined
      }
    >
      {!profile ? (
        <p role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          Couldn&apos;t load the ratings right now. Please try refreshing the page.
        </p>
      ) : profile.ratedCount === 0 ? (
        <p className="rounded-2xl bg-card p-4 text-sm text-ink-soft shadow-sm">
          {name} hasn&apos;t rated any drinks{collection ? ` in ${collection.name}` : ""} yet.
        </p>
      ) : (
        <>
          <section aria-label="Summary" className="grid grid-cols-2 gap-3">
            <Tile label="Average" value={profile.average!.toFixed(2)} />
            <Tile label="Rated" value={String(profile.ratedCount)} />
            {top && (
              <div className="col-span-2">
                <Tile label="Favorite" value={top.name}>
                  <p className="text-xs text-ink-soft">
                    Rated {top.rating}.{" "}
                    <Link href={`/cocktails/${top.slug}`} prefetch={false} className="font-semibold text-teal underline-offset-2 hover:underline">
                      See the recipe
                    </Link>
                  </p>
                </Tile>
              </div>
            )}
          </section>

          <MakeForThem picks={picks} name={name} isMe={isMe} barKnown={barKnown} />

          <Preferences profile={profile} name={name} />

          <section aria-labelledby="rated" className="flex flex-col gap-3">
            <SectionHeading id="rated">Every drink {isMe ? "you've" : `${name}'s`} rated</SectionHeading>
            <ol className="flex flex-col gap-2">
              {profile.drinks.map((d) => {
                const styles = d.styles.map((s) => getStyleTag(s)?.label).filter(Boolean) as string[];
                return (
                  <li key={d.slug}>
                    <Link
                      href={`/cocktails/${d.slug}`}
                      prefetch={false}
                      className="flex items-center gap-3 rounded-xl bg-card p-3 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-sm font-semibold text-ink">
                          {d.name}
                          {d.isOriginal && <span className="ml-1.5 text-xs font-semibold text-coral-deep">✦ Original</span>}
                        </span>
                        {styles.length > 0 && <span className="line-clamp-1 text-xs text-ink-faint">{styles.join(" · ")}</span>}
                      </span>
                      <span className="rounded-full bg-teal-deep px-2.5 py-1 text-xs font-bold text-white tabular-nums">
                        <span className="sr-only">{name}&apos;s rating </span>
                        {d.rating}
                      </span>
                      <span aria-hidden="true" className="text-lg leading-none text-ink-faint">
                        ›
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </section>
        </>
      )}

      {profile && profile.unrated.length > 0 && (
        <section aria-labelledby="unrated" className="flex flex-col gap-3">
          <SectionHeading id="unrated">Tried, not rated yet</SectionHeading>
          <ul className="flex flex-wrap gap-2">
            {profile.unrated.map((d) => (
              <li key={d.slug}>
                <Link
                  href={`/cocktails/${d.slug}`}
                  prefetch={false}
                  className="inline-block rounded-full border border-teal/30 bg-card px-3 py-1 text-sm font-semibold text-teal-deep hover:bg-sand-deep"
                >
                  {d.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PageShell>
  );
}
