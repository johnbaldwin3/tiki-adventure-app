"use client";

import { useState } from "react";
import { MAX_ALSO } from "@/lib/also-styles-limit";

export interface StyleGroup {
  family: string;
  items: { id: string; name: string }[];
}

/**
 * "Also counts as": other styles a bottle can stand in for in recipes. One
 * dropdown per style plus an empty one for the next, all named "also", so
 * the edit page can be saved without JavaScript too.
 */
export function AlsoStyles({
  groups,
  mainId,
  value,
  onChange,
}: {
  groups: StyleGroup[];
  /** The bottle's main style: not offered again. */
  mainId: string;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const rows = value.at(-1) === "" || value.length >= MAX_ALSO ? value : [...value, ""];
  return (
    <fieldset>
      <legend className="text-sm font-semibold text-ink">
        Also counts as <span className="font-normal text-ink-soft">(optional)</span>
      </legend>
      <p id="also-hint" className="text-xs text-ink-faint">
        Other styles this bottle can stand in for. An aged rum that&apos;s also fine as a light gold rum counts for recipes that ask for either.
      </p>
      {rows.map((picked, i) => (
        <select
          key={i}
          name="also"
          aria-label={`Also counts as, style ${i + 1}`}
          aria-describedby="also-hint"
          value={picked}
          onChange={(e) => onChange(rows.map((r, n) => (n === i ? e.target.value : r)))}
          className="mt-1 w-full rounded-xl border border-teal bg-card px-3 py-2 text-base text-ink"
        >
          <option value="">{picked ? "None (remove this one)" : i === 0 ? "Nothing else" : "Add another…"}</option>
          {groups.map((g) => (
            <optgroup key={g.family} label={g.family}>
              {g.items
                .filter((it) => it.id === picked || (it.id !== mainId && !rows.includes(it.id)))
                .map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      ))}
    </fieldset>
  );
}

/** The same, keeping its own picks (for the server-rendered edit page). */
export function AlsoStylesField({ groups, mainId, initial }: { groups: StyleGroup[]; mainId: string; initial: string[] }) {
  const [value, setValue] = useState(initial);
  return <AlsoStyles groups={groups} mainId={mainId} value={value} onChange={setValue} />;
}
