"use client";

import { useState } from "react";
import { ozSizeMl, parseSize, type VolumeUnit } from "@/lib/inventory";
import { SizeOptions } from "./size-options";

const OTHER = "other";

/**
 * A bottle-size picker: the common sizes, plus "Other size…" to type any
 * size in ounces or ml (small bitters bottles, odd cans). Submits the size
 * in ml under `name`. Controlled when `onChange` is given.
 */
export function SizePicker({
  id,
  name,
  value,
  onChange,
  also = [],
  placeholder,
  required = false,
  invalid,
  describedBy,
  className,
}: {
  id: string;
  name: string;
  /** The size in ml: the current one when controlled, else the one to start with. */
  value: number | null;
  onChange?: (v: number | null) => void;
  /** Other sizes to offer, e.g. ones already in use for this bottle. */
  also?: (number | null)[];
  /** The empty choice, shown until a size is picked. */
  placeholder?: string;
  required?: boolean;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}) {
  const [own, setOwn] = useState(value);
  const [typing, setTyping] = useState(false);
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<VolumeUnit>("oz");
  const size = onChange ? value : own;
  const set = onChange ?? setOwn;
  const typed = (a: string, u: VolumeUnit) => (a.trim() === "" ? null : parseSize(u === "oz" ? ozSizeMl(Number(a)) : a));
  // A size filled in from elsewhere (a match, the AI helper) replaces one being typed.
  const other = typing && size === typed(amount, unit);
  const type = (a: string, u: VolumeUnit) => {
    setAmount(a);
    setUnit(u);
    set(typed(a, u));
  };
  return (
    <>
      <select
        id={id}
        name={other ? undefined : name}
        value={other ? OTHER : (size ?? "")}
        required={required}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? describedBy : undefined}
        onChange={(e) => {
          const isOther = e.target.value === OTHER;
          setTyping(isOther);
          if (isOther) type("", unit);
          else set(Number(e.target.value) || null);
        }}
        className={className}
      >
        {(placeholder || size === null) && <option value="">{placeholder ?? "Pick a size"}</option>}
        <SizeOptions also={[size, value, ...also]} />
        <option value={OTHER}>Other size…</option>
      </select>
      {other && (
        <span className="mt-1 flex items-center gap-2">
          <input type="hidden" name={name} value={size ?? ""} />
          <input
            type="number"
            inputMode="decimal"
            min={unit === "oz" ? 0.5 : 10}
            max={unit === "oz" ? 169 : 5000}
            step="any"
            required={required}
            aria-label="Other size: amount"
            value={amount}
            onChange={(e) => type(e.target.value, unit)}
            className="w-20 rounded-xl border border-teal bg-card px-2 py-1.5 text-base text-ink"
          />
          <select
            aria-label="Other size: unit"
            value={unit}
            onChange={(e) => type(amount, e.target.value === "ml" ? "ml" : "oz")}
            className="rounded-xl border border-teal bg-card px-2 py-1.5 text-base text-ink"
          >
            <option value="oz">oz</option>
            <option value="ml">ml</option>
          </select>
        </span>
      )}
    </>
  );
}
