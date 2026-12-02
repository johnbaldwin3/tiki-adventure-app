import Form from "next/form";
import Link from "next/link";
import { FilterFocus } from "./filter-focus";
import { getIngredient, ingredientsByFamily } from "@/lib/ingredients";
import { listHref, type IngredientMatch, type ListFilter, type ListSort } from "@/lib/list";
import { getSpiritGroup, SPIRIT_GROUPS } from "@/lib/spirit-groups";

interface Props {
  /** Current search (?q=), kept across ingredient changes. */
  q?: string;
  /** Current collection slug (?c=), kept across ingredient changes. */
  c?: string | null;
  /** Current style tags (?style=), kept across ingredient changes. */
  style?: string[];
  /** Show the results count here (off when the page shows one combined count). */
  showCount?: boolean;
  show: ListFilter;
  /** List order (?sort=), kept across ingredient changes. */
  sort?: ListSort;
  selected: string[];
  match: IngredientMatch;
  /** Ingredients drinks must not use (?not=), e.g. "we're out of lime". */
  without: string[];
  /** Drinks (of the whole list) using each ingredient id, shown in the picker. */
  usageCounts: Record<string, number>;
  resultCount: number;
}

/**
 * "Filter by ingredient" for the home list. Server-rendered: a Next <Form>
 * (a GET form that navigates client-side without jumping to the top, and
 * still works without JavaScript) with a native <select> grouped by family
 * (great on phones) and an Add button, plus link chips to remove each
 * choice. A second picker leaves drinks out ("we're out of lime"), shown
 * as "No …" chips. Every state is a shareable URL.
 */
export function IngredientFilter({
  q = "",
  c = null,
  style = [],
  showCount = true,
  show,
  sort = "ranked",
  selected,
  match,
  without,
  usageCounts,
  resultCount,
}: Props) {
  const named = (ids: string[]) =>
    ids
      .map((id) => getIngredient(id) ?? (getSpiritGroup(id) ? { id, name: getSpiritGroup(id)!.label } : undefined))
      .filter((i) => !!i);
  const chosen = named(selected);
  const leftOut = named(without);
  // An ingredient is either wanted or left out, never both.
  const taken = new Set([...selected, ...without]);
  const broad = SPIRIT_GROUPS.filter((g) => !taken.has(g.id) && (usageCounts[g.id] ?? 0) > 0);
  const groups = ingredientsByFamily()
    .map((g) => ({ ...g, items: g.items.filter((i) => !taken.has(i.id) && (usageCounts[i.id] ?? 0) > 0) }))
    .filter((g) => g.items.length > 0);
  const active = selected.length + without.length;
  const options = (
    <>
      {broad.length > 0 && (
        <optgroup label="Any of a kind">
          {broad.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label} — in {usageCounts[g.id]}
            </option>
          ))}
        </optgroup>
      )}
      {groups.map((g) => (
        <optgroup key={g.family} label={g.family}>
          {g.items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} — in {usageCounts[i.id]}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
  const keep = { c, style, show, q, sort };

  return (
    <details
      id="ingredient-filter"
      open={active > 0}
      className="rounded-2xl border border-teal/15 bg-card p-3 shadow-sm"
    >
      <FilterFocus stateKey={`${selected.join(",")}|${match}|${without.join(",")}`} />
      <summary id="ingredient-filter-summary" className="cursor-pointer text-sm font-semibold text-teal-deep">
        Filter by ingredient
        {selected.length > 0 && <span className="font-normal text-ink-soft"> · {selected.length} chosen</span>}
        {without.length > 0 && <span className="font-normal text-ink-soft"> · {without.length} left out</span>}
      </summary>

      <div className="mt-3 flex flex-col gap-3">
        {chosen.length > 0 && (
          <ul aria-label="Chosen ingredients" className="flex flex-wrap gap-2">
            {chosen.map((i) => (
              <li key={i.id}>
                <Link
                  href={listHref({ ...keep, ing: selected.filter((id) => id !== i.id), match, not: without })}
                  scroll={false}
                  aria-label={`Remove ${i.name}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-teal-deep px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {i.name}
                  <span aria-hidden="true">✕</span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {selected.length > 1 && (
          <nav aria-label="Ingredient match" className="flex items-center gap-2 text-xs">
            <span className="text-ink-soft">Show drinks with</span>
            {(["all", "any"] as const).map((m) => (
              <Link
                key={m}
                href={listHref({ ...keep, ing: selected, match: m, not: without })}
                scroll={false}
                aria-current={match === m ? "true" : undefined}
                className={`rounded-full px-2.5 py-1.5 font-semibold ${
                  match === m ? "bg-teal-deep text-white" : "border border-teal/30 text-teal-deep hover:bg-sand-deep"
                }`}
              >
                {m === "all" ? "All of these" : "Any of these"}
              </Link>
            ))}
          </nav>
        )}

        <Form action="/" scroll={false} data-filter-part="add" className="flex items-end gap-2">
          {c && <input type="hidden" name="c" value={c} />}
          {q !== "" && <input type="hidden" name="q" value={q} />}
          {show !== "all" && <input type="hidden" name="show" value={show} />}
          {selected.length > 0 && <input type="hidden" name="ing" value={selected.join(",")} />}
          {match === "any" && <input type="hidden" name="match" value="any" />}
          {without.length > 0 && <input type="hidden" name="not" value={without.join(",")} />}
          {style.length > 0 && <input type="hidden" name="style" value={style.join(",")} />}
          {sort === "az" && <input type="hidden" name="sort" value="az" />}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <label htmlFor="add-ingredient" className="text-xs font-semibold text-ink-soft">
              {selected.length > 0 ? "Add another ingredient" : "Pick an ingredient"}
            </label>
            <select
              id="add-ingredient"
              name="add"
              defaultValue=""
              required
              className="w-full rounded-xl border border-teal bg-card px-3 py-2.5 text-base text-ink"
            >
              <option value="" disabled>
                Choose…
              </option>
              {options}
            </select>
          </div>
          <button
            type="submit"
            className="shrink-0 rounded-full bg-teal-deep px-4 py-2.5 text-sm font-bold text-white shadow-sm"
          >
            Add
          </button>
        </Form>

        <div className="flex flex-col gap-2 border-t border-teal/10 pt-3">
          {leftOut.length > 0 && (
            <ul aria-label="Left out ingredients" className="flex flex-wrap gap-2">
              {leftOut.map((i) => (
                <li key={i.id}>
                  <Link
                    href={listHref({ ...keep, ing: selected, match, not: without.filter((id) => id !== i.id) })}
                    scroll={false}
                    aria-label={`Stop leaving out ${i.name}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-coral/40 bg-coral/10 px-3 py-1.5 text-xs font-semibold text-coral-deep"
                  >
                    No {i.name}
                    <span aria-hidden="true">✕</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Form action="/" scroll={false} data-filter-part="drop" className="flex items-end gap-2">
            {c && <input type="hidden" name="c" value={c} />}
            {q !== "" && <input type="hidden" name="q" value={q} />}
            {show !== "all" && <input type="hidden" name="show" value={show} />}
            {selected.length > 0 && <input type="hidden" name="ing" value={selected.join(",")} />}
            {match === "any" && <input type="hidden" name="match" value="any" />}
            {without.length > 0 && <input type="hidden" name="not" value={without.join(",")} />}
            {style.length > 0 && <input type="hidden" name="style" value={style.join(",")} />}
          {sort === "az" && <input type="hidden" name="sort" value="az" />}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <label htmlFor="drop-ingredient" className="text-xs font-semibold text-ink-soft">
                {without.length > 0 ? "Leave out another" : "Leave out drinks with… (out of something?)"}
              </label>
              <select
                id="drop-ingredient"
                name="drop"
                defaultValue=""
                required
                className="w-full rounded-xl border border-teal bg-card px-3 py-2.5 text-base text-ink"
              >
                <option value="" disabled>
                  Choose…
                </option>
                {options}
              </select>
            </div>
            <button
              type="submit"
              className="shrink-0 rounded-full border border-teal-deep px-4 py-2.5 text-sm font-bold text-teal-deep shadow-sm"
            >
              Leave out
            </button>
          </Form>
        </div>

        <div className="flex min-h-5 items-center justify-between text-xs">
          {/* Always rendered so screen readers announce changes, incl. the first Add. */}
          {showCount ? (
            <p role="status" className="text-ink-soft">
              {active > 0 ? `${resultCount} ${resultCount === 1 ? "drink matches" : "drinks match"}` : ""}
            </p>
          ) : (
            <span />
          )}
          {active > 0 && (
            <Link href={listHref(keep)} scroll={false} className="font-semibold text-teal underline-offset-2 hover:underline">
              Clear ingredients
            </Link>
          )}
        </div>
        <p className="text-[11px] text-ink-faint">
          Numbers show how many drinks on the list use each ingredient. Leaving one out still shows drinks where it&apos;s optional.
        </p>
      </div>
    </details>
  );
}
