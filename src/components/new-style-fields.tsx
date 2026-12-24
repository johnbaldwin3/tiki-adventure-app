import { FAMILIES } from "@/data/families";
import { NEW_STYLE_NAME_MAX } from "@/lib/custom-styles";

const field = "mt-1 w-full rounded-xl border border-teal bg-card px-3 py-2 text-base text-ink";

/**
 * Name and group for a new bottle style, for when nothing in the list
 * fits (e.g. "Ginger liqueur"). Plain form fields (newStyleName,
 * newStyleFamily): a filled-in name wins over the style picked in the
 * list, and the server reuses a style that already has that name. No
 * hooks, so it works in server pages and client forms alike.
 */
export function NewStyleFields({ idPrefix, autoFocus }: { idPrefix: string; autoFocus?: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <label htmlFor={`${idPrefix}-name`} className="text-xs font-semibold text-ink-soft">
          New style name
        </label>
        <input
          id={`${idPrefix}-name`}
          name="newStyleName"
          type="text"
          maxLength={NEW_STYLE_NAME_MAX}
          autoComplete="off"
          autoFocus={autoFocus}
          placeholder="e.g. Ginger liqueur"
          aria-describedby={`${idPrefix}-hint`}
          className={field}
        />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-family`} className="text-xs font-semibold text-ink-soft">
          Group it under
        </label>
        <select id={`${idPrefix}-family`} name="newStyleFamily" defaultValue="" className={field}>
          <option value="">Choose…</option>
          {FAMILIES.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
      </div>
      <p id={`${idPrefix}-hint`} className="text-xs text-ink-faint">
        Everyone in Equal Parts can pick it for their bottles too. Recipes don&apos;t ask for it by name: to use it in drinks, pick what it can stand in for under “Also counts as”.
      </p>
    </div>
  );
}
