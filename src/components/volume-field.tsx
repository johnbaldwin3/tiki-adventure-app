import { volumeField, type BottleLevel } from "@/lib/inventory";

const input = "rounded-xl border border-teal bg-card px-3 py-2 text-base text-ink";

/** How much of a mixer we have in all, typed in ounces or ml (blank: not tracked). */
export function VolumeField({ id, level, label }: { id: string; level: BottleLevel; label: string }) {
  const { amount, unit } = volumeField(level);
  return (
    <div>
      <label htmlFor={id} className="text-xs font-semibold text-ink-soft">
        {label} <span className="font-normal">(blank = not tracked)</span>
      </label>
      <div className="mt-1 flex items-center gap-2">
        <input id={id} name="amount" type="number" inputMode="decimal" min={0} step="any" defaultValue={amount} className={`${input} w-28`} />
        <select name="unit" aria-label={`${label}: unit`} defaultValue={unit} className={input}>
          <option value="oz">oz</option>
          <option value="ml">ml</option>
        </select>
      </div>
    </div>
  );
}
