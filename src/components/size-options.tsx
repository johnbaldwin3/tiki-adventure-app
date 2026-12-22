import { OZ_CHOICES, ozSizeMl, SIZE_CHOICES, sizeLabel, sizeOz } from "@/lib/inventory";

/** The <option>s of a bottle-size picker: metric and fluid-ounce sizes, plus any others in use (`also`). */
export function SizeOptions({ also = [] }: { also?: (number | null)[] }) {
  const metric = [...new Set([...SIZE_CHOICES, ...also.filter((s) => s !== null && sizeOz(s) === null)])] as number[];
  return (
    <>
      <optgroup label="Millilitres and litres">
        {metric
          .sort((a, b) => a - b)
          .map((s) => (
            <option key={s} value={s}>
              {sizeLabel(s)}
            </option>
          ))}
      </optgroup>
      <optgroup label="Ounces (cans, cartons, mixers)">
        {OZ_CHOICES.map((oz) => (
          <option key={oz} value={ozSizeMl(oz)}>
            {oz} oz
          </option>
        ))}
      </optgroup>
    </>
  );
}
