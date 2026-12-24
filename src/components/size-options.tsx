import { OZ_CHOICES, ozSizeMl, SIZE_CHOICES, sizeLabel, sizeOz } from "@/lib/inventory";

/** The <option>s of a bottle-size picker: metric and fluid-ounce sizes, plus any others in use (`also`). */
export function SizeOptions({ also = [] }: { also?: (number | null)[] }) {
  const extra = also.filter((s) => s !== null);
  const metric = [...new Set<number>([...SIZE_CHOICES, ...extra.filter((s) => sizeOz(s) === null)])];
  const ounces = [...new Set<number>([...OZ_CHOICES.map(ozSizeMl), ...extra.filter((s) => sizeOz(s) !== null)])];
  const options = (sizes: number[]) =>
    sizes
      .sort((a, b) => a - b)
      .map((s) => (
        <option key={s} value={s}>
          {sizeLabel(s)}
        </option>
      ));
  return (
    <>
      <optgroup label="Millilitres and litres">{options(metric)}</optgroup>
      <optgroup label="Ounces (bitters, cans, cartons, mixers)">{options(ounces)}</optgroup>
    </>
  );
}
