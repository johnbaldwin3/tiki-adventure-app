"use client";

import { useId, useState } from "react";
import { BarcodeCamera } from "@/app/cabinet/scan/barcode-camera";
import { normalizeBarcode } from "@/lib/barcode";

/**
 * An optional barcode for a bottle: type the number under the bars, or
 * tap "Scan" to read it with the phone's camera. Saved with the bottle so
 * the next scan of it (by anyone in Equal Parts) fills in at once, without
 * the AI helper. Submitted as a plain form field; the server re-checks it.
 */
export function BarcodeField({
  name = "barcode",
  defaultValue = "",
  label = "Barcode",
  hint = "Optional. Saves this bottle for next time: scanning it fills everything in at once.",
}: {
  name?: string;
  defaultValue?: string;
  label?: string;
  hint?: string;
}) {
  const id = useId();
  const [value, setValue] = useState(defaultValue);
  const [camera, setCamera] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const invalid = checked && value.trim() !== "" && !normalizeBarcode(value);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id={id}
          name={name}
          inputMode="numeric"
          autoComplete="off"
          maxLength={20}
          value={value}
          placeholder="Number under the bars"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${errorId} ${hintId}` : hintId}
          onChange={(e) => {
            setValue(e.target.value);
            setChecked(false);
          }}
          onBlur={() => setChecked(true)}
          className="w-full rounded-xl border border-teal bg-card px-3 py-2 text-base text-ink"
        />
        <button
          type="button"
          aria-expanded={camera}
          onClick={() => {
            setNote(null);
            setCamera((c) => !c);
          }}
          className="shrink-0 rounded-full border border-teal/40 px-3 py-2 text-sm font-semibold text-teal-deep"
        >
          {camera ? "Stop" : <><span aria-hidden="true">📷 </span>Scan</>}
        </button>
      </div>
      {camera && (
        <div className="mt-2">
          <BarcodeCamera
            onCode={(code) => {
              setValue(normalizeBarcode(code) ?? code);
              setChecked(true);
              setCamera(false);
            }}
            onUnavailable={(why) => {
              setCamera(false);
              setNote(why);
            }}
          />
        </div>
      )}
      {invalid && (
        <p id={errorId} className="mt-1 text-sm font-semibold text-coral-deep">
          That isn&apos;t a valid barcode. Check the numbers under the bars (12 or 13 digits).
        </p>
      )}
      {note && <p className="mt-1 text-sm text-ink-soft">{note}</p>}
      <p id={hintId} className="mt-1 text-xs text-ink-faint">
        {hint}
      </p>
    </div>
  );
}
