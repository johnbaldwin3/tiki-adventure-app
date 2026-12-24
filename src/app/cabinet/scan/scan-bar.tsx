"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { suggestBottles, type KnownBottle } from "@/lib/barcode";
import { guessStyle } from "@/lib/bottle-guess";
import { resizePhoto } from "@/lib/client/resize-photo";
import { isMixer } from "@/lib/ingredients";
import { MAX_MIXER_BOUGHT, sizeLabel } from "@/lib/inventory";
import type { BottleDraft, ReceiptDraft } from "@/lib/scan";
import {
  autofillBottle,
  findBarcode,
  saveReceipt,
  saveScannedBottle,
  scanPhoto,
  type BarcodeResult,
  type SaveScanState,
  type ScanKind,
  type ScanState,
} from "./actions";
import { BarcodeCamera } from "./barcode-camera";
import { BarcodeField } from "@/components/barcode-field";
import { AlsoStyles } from "@/components/also-styles";
import { NewStyleFields } from "@/components/new-style-fields";
import { SizePicker } from "@/components/size-picker";

export interface CatalogGroup {
  family: string;
  items: { id: string; name: string; brands: string[] }[];
}

/** What's in our bar now, per style: so a bottle of something we have can go in as a spare (or replace it). */
export type CurrentBar = Record<string, { bottle: string | null; left: string | null; spares: number; also: string[] }>;

const describeNow = (now: CurrentBar[string]) =>
  `${now.bottle ? `: ${now.bottle}` : ""}${now.left ? ` (${now.left})` : ""}${now.spares > 0 ? `, plus ${now.spares} ${now.spares === 1 ? "spare" : "spares"}` : ""}`;

type SaveMode = "spare" | "replace";

/** We already have this style: add the bottle as a sealed spare, or make it the open bottle? */
function AlreadyHave({
  current,
  id,
  name,
  mode,
  onChange,
}: {
  current: CurrentBar;
  id: string;
  /** The radio group's form field name. */
  name: string;
  mode?: SaveMode;
  onChange?: (m: SaveMode) => void;
}) {
  const now = id ? current[id] : undefined;
  if (!now) return null;
  const choices: { value: SaveMode; label: string }[] = isMixer(id) ? [
    { value: "spare", label: "Add to what we have" },
    { value: "replace", label: "Start over (this is all we have)" },
  ] : [
    { value: "spare", label: "Add as a spare (sealed, for when ours runs out)" },
    { value: "replace", label: "Replace the one we have (this becomes the open bottle)" },
  ];
  return (
    <fieldset className="mt-2 rounded-xl border border-teal/30 p-2">
      <legend className="px-1 text-xs font-semibold text-ink">We already have this{describeNow(now)}.</legend>
      {choices.map((c) => (
        <label key={c.value} className="flex items-start gap-2 py-1 text-sm text-ink">
          <input
            type="radio"
            name={name}
            value={c.value}
            {...(onChange ? { checked: mode === c.value, onChange: () => onChange(c.value) } : { defaultChecked: c.value === "spare" })}
            className="mt-0.5 h-4 w-4 accent-teal-deep"
          />
          {c.label}
        </label>
      ))}
    </fieldset>
  );
}

const field = "mt-1 w-full rounded-xl border border-teal bg-card px-3 py-2 text-base text-ink";

/** Submit by hand so React doesn't reset the form (edits stay if saving fails). */
function submitWith(action: (data: FormData) => void) {
  return (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const data = new FormData(ev.currentTarget);
    startTransition(() => action(data));
  };
}

function StyleSelect({
  id,
  name,
  value,
  catalog,
  invalid,
  describedBy,
  onChange,
}: {
  id: string;
  name: string;
  value: string;
  catalog: CatalogGroup[];
  invalid?: boolean;
  describedBy?: string;
  onChange?: (v: string) => void;
}) {
  return (
    <select
      id={id}
      name={name}
      // Controlled when the parent tracks the choice (so it can fill in a guess).
      value={onChange ? value : undefined}
      defaultValue={onChange ? undefined : value}
      onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid || onChange ? describedBy : undefined}
      className={field}
    >
      <option value="">Choose…</option>
      {catalog.map((g) => (
        <optgroup key={g.family} label={g.family}>
          {g.items.map((it) => (
            <option key={it.id} value={it.id}>
              {it.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function SizeSelect({
  id,
  name,
  value,
  invalid,
  describedBy,
  onChange,
}: {
  id: string;
  name: string;
  value: number | null;
  invalid?: boolean;
  describedBy?: string;
  /** Controlled when given (so a pick or the AI helper can fill it in). */
  onChange?: (v: number | null) => void;
}) {
  return (
    <SizePicker
      id={id}
      name={name}
      value={value}
      onChange={onChange}
      placeholder="Choose…"
      invalid={invalid}
      describedBy={describedBy}
      className={field}
    />
  );
}

function Warnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="rounded-2xl border border-coral/30 bg-card p-3 text-sm shadow-sm">
      <p className="font-semibold text-coral-deep">Check these:</p>
      <ul className="mt-1 list-disc pl-5 text-ink-soft">
        {warnings.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

function SaveMessage({ state }: { state: SaveScanState }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.submission > 0) ref.current?.focus();
  }, [state.submission]);
  if (!state.message) return null;
  return (
    <p ref={ref} tabIndex={-1} role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
      {state.message}
    </p>
  );
}

/** A blank bottle to type in by hand: a full bottle, nothing guessed yet. */
const TYPED_DRAFT: BottleDraft = { product: "", catalogId: "", sizeMl: null, fillPercent: 100, warnings: [] };

/** Where the filled-in details came from (shown under the style). */
type FilledBy = "guess" | "known" | "ai" | null;

const FILLED_NOTE: Record<Exclude<FilledBy, null>, string> = {
  guess: "Guessed from the name. Change it if it's wrong.",
  known: "Filled in from a bottle we know. Change it if it's wrong.",
  ai: "Filled in by the AI helper. Check it before saving.",
};

function BottleReview({
  draft,
  catalog,
  current,
  typed = false,
  known = [],
  barcode,
  filledBy: initialFilledBy = null,
}: {
  draft: BottleDraft;
  catalog: CatalogGroup[];
  current: CurrentBar;
  /** Typed in by hand (no photo): the style is guessed from the name as it's typed. */
  typed?: boolean;
  /** Bottles to suggest while typing the name (typed mode). */
  known?: KnownBottle[];
  /** The scanned barcode, remembered with this bottle when it's saved. */
  barcode?: string;
  filledBy?: FilledBy;
}) {
  const [state, action, pending] = useActionState<SaveScanState, FormData>(saveScannedBottle, { submission: 0, message: null, problems: [] });
  const [pct, setPct] = useState(draft.fillPercent);
  const [mode, setMode] = useState<SaveMode>("spare");
  const [product, setProduct] = useState(draft.product);
  const [style, setStyle] = useState(draft.catalogId);
  const [size, setSize] = useState<number | null>(draft.sizeMl);
  const [warnings, setWarnings] = useState(draft.warnings);
  // Once the taster picks a style themselves (or one is filled in), typing no longer changes it.
  const [styleChosen, setStyleChosen] = useState(!typed || !!draft.catalogId);
  // Nothing in the list fits: they're naming a new style instead (it replaces the list's pick).
  const [makingStyle, setMakingStyle] = useState(false);
  // Other styles it counts as (null until they touch it: a bottle we're replacing starts with what ours had).
  const [also, setAlso] = useState<string[] | null>(null);
  const [filledBy, setFilledBy] = useState<FilledBy>(initialFilledBy);
  // Suggestions show while typing, and hide once one is picked.
  const [suggesting, setSuggesting] = useState(false);
  const [ai, setAi] = useState<{ pending: boolean; message: string | null; triedFor: string | null }>({ pending: false, message: null, triedFor: null });
  const productRef = useRef<HTMLInputElement>(null);
  const styles = catalog.flatMap((g) => g.items);
  const suggestions = typed && suggesting ? suggestBottles(product, known) : [];

  const onProductChange = (name: string) => {
    setProduct(name);
    setSuggesting(true);
    if (styleChosen) return;
    const guess = guessStyle(name, styles);
    setStyle(guess);
    setFilledBy(guess !== "" ? "guess" : null);
  };
  const pick = (b: KnownBottle) => {
    setProduct(b.product);
    setStyle(b.catalogId);
    if (b.sizeMl) setSize(b.sizeMl);
    setStyleChosen(true);
    setFilledBy("known");
    setSuggesting(false);
    productRef.current?.focus();
  };
  const askAi = async () => {
    const name = product.trim();
    setAi({ pending: true, message: null, triedFor: name });
    const res = await autofillBottle(name).catch(() => ({ bottle: null, message: "Something went wrong. Please try again." }));
    if (res.bottle) {
      const b = res.bottle;
      if (b.product) setProduct(b.product);
      if (b.catalogId) {
        setStyle(b.catalogId);
        setStyleChosen(true);
      }
      if (b.sizeMl) setSize(b.sizeMl);
      setWarnings(b.warnings);
      setFilledBy("ai");
      setSuggesting(false);
      setAi({ pending: false, message: null, triedFor: b.product || name });
    } else {
      setAi({ pending: false, message: res.message, triedFor: name });
    }
  };
  // A bottle of something we already have, going in as a sealed spare.
  const asSpare = !makingStyle && !!style && !!current[style] && mode === "spare";
  const mixer = !makingStyle && isMixer(style);
  const canAskAi = typed && product.trim().length >= 3 && ai.triedFor !== product.trim() && (!style || !size);

  return (
    <form onSubmit={submitWith(action)} className="flex flex-col gap-4">
      {barcode && <input type="hidden" name="barcode" value={barcode} />}
      <SaveMessage state={state} />
      <Warnings warnings={warnings} />
      <div>
        <label htmlFor="product" className="text-sm font-semibold text-ink">
          Bottle
        </label>
        <input
          id="product"
          ref={productRef}
          name="product"
          value={product}
          maxLength={120}
          autoComplete="off"
          autoFocus={typed && !draft.product}
          placeholder={typed ? "e.g. Smith & Cross" : undefined}
          aria-describedby={suggestions.length > 0 ? "bottle-suggestions-hint" : undefined}
          onChange={(e) => (typed ? onProductChange(e.target.value) : setProduct(e.target.value))}
          className={field}
        />
        {suggestions.length > 0 && (
          <div className="mt-2">
            <p id="bottle-suggestions-hint" className="text-xs text-ink-faint">
              Tap a match to fill it in:
            </p>
            <ul aria-label="Matching bottles" className="mt-1 flex flex-col divide-y divide-teal/10 rounded-xl border border-teal/30 bg-card">
              {suggestions.map((b) => {
                const styleName = styles.find((st) => st.id === b.catalogId)?.name;
                return (
                  <li key={`${b.from}:${b.product}`}>
                    <button type="button" onClick={() => pick(b)} className="flex w-full flex-col items-start px-3 py-2 text-left">
                      <span className="text-sm font-semibold text-ink">{b.product}</span>
                      <span className="text-xs text-ink-soft">
                        {[styleName, b.sizeMl ? sizeLabel(b.sizeMl) : null, b.from === "scanned" ? "scanned before" : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {canAskAi && (
          <button
            type="button"
            onClick={askAi}
            disabled={ai.pending}
            className="mt-2 rounded-full border border-teal/40 px-3 py-1.5 text-sm font-semibold text-teal-deep disabled:opacity-70"
          >
            {ai.pending ? "Asking the AI helper…" : <><span aria-hidden="true">✨ </span>Fill in the rest with AI</>}
          </button>
        )}
        <p aria-live="polite" className="text-sm text-coral-deep">
          {ai.message}
        </p>
      </div>
      <div>
        {makingStyle ? (
          <p className="text-sm font-semibold text-ink">New style</p>
        ) : (
          <label htmlFor="catalogId" className="text-sm font-semibold text-ink">
            Style in our catalog
          </label>
        )}
        {makingStyle ? (
          <div className="mt-1 rounded-xl border border-teal/20 p-3">
            <NewStyleFields idPrefix="new-style" autoFocus />
            <button
              type="button"
              onClick={() => setMakingStyle(false)}
              className="mt-2 text-sm font-semibold text-teal underline underline-offset-2"
            >
              Pick from the list instead
            </button>
          </div>
        ) : (
          <>
            <StyleSelect
              id="catalogId"
              name="catalogId"
              value={style}
              catalog={catalog}
              describedBy={filledBy ? "style-filled" : undefined}
              onChange={(v) => {
                setStyle(v);
                setStyleChosen(true);
                setFilledBy(null);
              }}
            />
            <button
              type="button"
              onClick={() => setMakingStyle(true)}
              className="mt-1 text-sm font-semibold text-teal underline underline-offset-2"
            >
              Not in the list? Make a new style
            </button>
          </>
        )}
        {!makingStyle && filledBy && style && (
          <p id="style-filled" className="text-xs text-ink-faint">
            {FILLED_NOTE[filledBy]}
          </p>
        )}
        {!makingStyle && typed && !style && (
          <p className="text-xs text-ink-faint">Pick its style, or make a new one if nothing fits. The bottle name is saved as you typed it.</p>
        )}
        {!makingStyle && <AlreadyHave current={current} id={style} name="mode" mode={mode} onChange={setMode} />}
      </div>
      {/* A spare is the same thing as our open bottle, so it counts as whatever that does. */}
      {!asSpare && (
        <AlsoStyles
          groups={catalog}
          mainId={makingStyle ? "" : style}
          value={also ?? (makingStyle ? [] : (current[style]?.also ?? []))}
          onChange={setAlso}
        />
      )}
      <div>
        <label htmlFor="sizeMl" className="text-sm font-semibold text-ink">
          Bottle size
        </label>
        <SizeSelect id="sizeMl" name="sizeMl" value={size} onChange={setSize} />
      </div>
      {mixer && (
        <div>
          <label htmlFor="count" className="text-sm font-semibold text-ink">
            How many <span className="font-normal">(24 for a 24-pack)</span>
          </label>
          <input id="count" name="count" type="number" inputMode="numeric" min={1} max={MAX_MIXER_BOUGHT} required defaultValue={1} className={field} />
        </div>
      )}
      {barcode ? (
        <p className="text-xs text-ink-faint">
          Barcode {barcode} is saved with this bottle, so the next scan fills it in at once.
        </p>
      ) : (
        <BarcodeField />
      )}
      {asSpare ? (
        <>
          <input type="hidden" name="fillPercent" value={100} />
          <p className="text-xs text-ink-faint">{mixer ? "Counted as full, and added to the volume we have." : "A spare is sealed and full. Our open bottle keeps its level and name."}</p>
        </>
      ) : (
        <div>
          <div className="flex items-baseline justify-between">
            <label htmlFor="fillPercent" className="text-sm font-semibold text-ink">
              How full
            </label>
            <output htmlFor="fillPercent" aria-hidden="true" className="text-sm font-semibold text-teal-deep">
              {pct}%
            </output>
          </div>
          <input
            id="fillPercent"
            name="fillPercent"
            type="range"
            min={0}
            max={100}
            step={5}
            value={pct}
            onChange={(e) => setPct(Number(e.target.value))}
            aria-valuetext={`${pct}% full`}
            aria-describedby="fill-hint"
            className="mt-2 w-full accent-teal-deep"
          />
          <p id="fill-hint" className="text-xs text-ink-faint">
            {typed ? "A new bottle is full. Slide it down if it's been opened." : "Estimated from the photo — adjust if it looks off."}
          </p>
        </div>
      )}
      <button type="submit" disabled={pending} className="rounded-full bg-teal-deep px-4 py-3 text-base font-bold text-white shadow-sm disabled:opacity-70">
        {pending ? "Saving…" : asSpare ? (mixer ? "Add to our bar" : "Add the spare to our bar") : "Save to our bar"}
      </button>
    </form>
  );
}

function ReceiptReview({ draft, catalog, current }: { draft: ReceiptDraft; catalog: CatalogGroup[]; current: CurrentBar }) {
  const [state, action, pending] = useActionState<SaveScanState, FormData>(saveReceipt, { submission: 0, message: null, problems: [] });
  return (
    <form onSubmit={submitWith(action)} className="flex flex-col gap-4">
      <input type="hidden" name="rows" value={draft.items.length} />
      <SaveMessage state={state} />
      <Warnings warnings={draft.warnings} />
      {draft.store && <p className="text-sm text-ink-soft">From {draft.store}.</p>}
      <p className="text-xs text-ink-faint">
        Tick what goes in our bar. Each is added as a full bottle. For something we already have, pick whether it&apos;s a spare or replaces ours. Juices and mixers just add up.
      </p>
      <ol className="flex flex-col gap-3">
        {draft.items.map((item, i) => {
          const problem = state.problems.find((p) => p.row === i);
          const errorId = `row-${i}-error`;
          return (
            <li key={i} className="rounded-2xl bg-card p-3 shadow-sm">
              <fieldset>
                <legend className="text-xs text-ink-faint">
                  Receipt line: <span className="font-mono">{item.line || item.product}</span>
                  {item.quantity > 1 && ` (×${item.quantity})`}
                </legend>
                <label className="mt-1 flex items-center gap-2 text-sm font-semibold text-ink">
                  <input type="checkbox" name={`row-${i}-add`} defaultChecked={!!item.catalogId} className="h-5 w-5 accent-teal-deep" />
                  Add to our bar<span className="sr-only">: {item.product || item.line}</span>
                </label>
                <label htmlFor={`row-${i}-product`} className="mt-2 block text-xs text-ink-soft">
                  Bottle
                </label>
                <input id={`row-${i}-product`} name={`row-${i}-product`} defaultValue={item.product} maxLength={120} className={field} />
                <div className="mt-2 grid grid-cols-[1fr_7rem] gap-2">
                  <div>
                    <label htmlFor={`row-${i}-catalogId`} className="text-xs text-ink-soft">
                      Style
                    </label>
                    <StyleSelect
                      id={`row-${i}-catalogId`}
                      name={`row-${i}-catalogId`}
                      value={item.catalogId}
                      catalog={catalog}
                      invalid={problem?.style || problem?.duplicate}
                      describedBy={errorId}
                    />
                  </div>
                  <div>
                    <label htmlFor={`row-${i}-sizeMl`} className="text-xs text-ink-soft">
                      Size
                    </label>
                    <SizeSelect
                      id={`row-${i}-sizeMl`}
                      name={`row-${i}-sizeMl`}
                      value={item.sizeMl}
                      invalid={problem?.size}
                      describedBy={errorId}
                    />
                  </div>
                </div>
                <input type="hidden" name={`row-${i}-count`} value={item.quantity} />
                {item.quantity > 1 && (
                  <p className="mt-1 text-xs text-ink-soft">
                    Bought {item.quantity}: all of them are counted{isMixer(item.catalogId) ? "" : ", the extras as spares"}.
                  </p>
                )}
                <AlreadyHave current={current} id={item.catalogId} name={`row-${i}-mode`} />
                {problem && (
                  <p id={errorId} className="mt-1 text-sm font-semibold text-coral-deep">
                    {problem.duplicate
                      ? "Another ticked item has this style — untick one (we track one bottle per style)."
                      : `Pick ${problem.style && problem.size ? "a style and size" : problem.style ? "a style" : "a size"}, or untick it.`}
                  </p>
                )}
              </fieldset>
            </li>
          );
        })}
      </ol>
      <button type="submit" disabled={pending} className="rounded-full bg-teal-deep px-4 py-3 text-base font-bold text-white shadow-sm disabled:opacity-70">
        {pending ? "Saving…" : "Add ticked items to our bar"}
      </button>
    </form>
  );
}

const KINDS: { value: ScanKind; label: string; hint: string }[] = [
  { value: "bottle", label: "A bottle", hint: "Snap the label (and the liquid line) of one bottle." },
  { value: "receipt", label: "A receipt", hint: "From the grocery store, WineXpress or a liquor store." },
];

export type ScanMode = "photo" | "typed" | "barcode";

/**
 * The bar scanner: a photo of a bottle (what it is, size, how full) or a
 * receipt (the bottles bought), a bottle's barcode, or a bottle typed in by
 * name with suggestions. Every way fills a form to check; nothing is saved
 * until "Save".
 */
export function ScanBar({
  catalog,
  current,
  known,
  startMode = "photo",
}: {
  catalog: CatalogGroup[];
  current: CurrentBar;
  known: KnownBottle[];
  startMode?: ScanMode;
}) {
  // Starting over remounts the chosen way in.
  const [round, setRound] = useState(0);
  const [mode, setMode] = useState<ScanMode>(startMode);
  const restart = (next: ScanMode) => {
    setMode(next);
    setRound((r) => r + 1);
  };
  if (mode === "typed") return <TypeBottle key={round} catalog={catalog} current={current} known={known} onRestart={restart} />;
  if (mode === "barcode") return <BarcodeScan key={round} catalog={catalog} current={current} known={known} onRestart={restart} />;
  return <Scanner key={round} catalog={catalog} current={current} onRestart={restart} />;
}

function OtherWays({ mode, onRestart, again }: { mode: ScanMode; onRestart: (m: ScanMode) => void; again?: string }) {
  const link = "px-1 text-sm font-semibold text-teal underline underline-offset-2";
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {again && (
        <button type="button" onClick={() => onRestart(mode)} className={link}>
          {again}
        </button>
      )}
      {mode !== "barcode" && (
        <button type="button" onClick={() => onRestart("barcode")} className={link}>
          Scan a barcode
        </button>
      )}
      {mode !== "typed" && (
        <button type="button" onClick={() => onRestart("typed")} className={link}>
          Type it in
        </button>
      )}
      {mode !== "photo" && (
        <button type="button" onClick={() => onRestart("photo")} className={link}>
          Use a photo
        </button>
      )}
      <Link href="/cabinet" className={link}>
        Cancel
      </Link>
    </div>
  );
}

/** No photo to hand: type the bottle in (with suggestions and an AI fill-in), pick its style, size and level. */
function TypeBottle({
  catalog,
  current,
  known,
  onRestart,
}: {
  catalog: CatalogGroup[];
  current: CurrentBar;
  known: KnownBottle[];
  onRestart: (m: ScanMode) => void;
}) {
  return (
    <section aria-labelledby="type-heading" className="flex flex-col gap-3">
      <h2 id="type-heading" className="text-lg font-bold text-teal-deep">
        Type in a bottle
      </h2>
      <BottleReview draft={TYPED_DRAFT} catalog={catalog} current={current} typed known={known} />
      <OtherWays mode="typed" onRestart={onRestart} />
    </section>
  );
}

const SOURCE_NOTE: Record<string, string> = {
  ours: "Found it: someone in Equal Parts has scanned this bottle before.",
  openfoodfacts: "Found it on Open Food Facts. Check the style and size.",
  upcitemdb: "Found it in a product database (UPCitemdb). Check the style and size.",
};

/** Scan a bottle's barcode (or type its number): a bottle we know fills in at once. */
function BarcodeScan({
  catalog,
  current,
  known,
  onRestart,
}: {
  catalog: CatalogGroup[];
  current: CurrentBar;
  known: KnownBottle[];
  onRestart: (m: ScanMode) => void;
}) {
  const [camera, setCamera] = useState(true);
  const [cameraNote, setCameraNote] = useState<string | null>(null);
  const [typedCode, setTypedCode] = useState("");
  const [looking, setLooking] = useState<string | null>(null);
  const [result, setResult] = useState<BarcodeResult | null>(null);
  // A barcode nobody knows: snap the bottle (the AI helper reads it), or type its name.
  const [unknownWay, setUnknownWay] = useState<"photo" | "typed">("photo");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  const look = async (code: string) => {
    setLooking(code);
    setCamera(false);
    const res = await findBarcode(code).catch(
      (): BarcodeResult => ({ status: "error", barcode: "", source: null, bottle: null, message: "Couldn't look that up. Type the bottle's name instead." })
    );
    setLooking(null);
    setResult(res);
  };
  useEffect(() => {
    if (result?.status === "found" || result?.status === "unknown") headingRef.current?.focus();
    else if (result) errorRef.current?.focus();
  }, [result]);

  if (result?.status === "unknown") {
    return (
      <section aria-labelledby="barcode-heading" className="flex flex-col gap-3">
        <h2 id="barcode-heading" ref={headingRef} tabIndex={-1} className="text-lg font-bold text-teal-deep">
          {unknownWay === "typed" ? "New barcode: type the bottle's name" : "New barcode: snap the bottle"}
        </h2>
        <p className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm">
          {unknownWay === "typed"
            ? "Type its name below. We'll save this barcode with the bottle, so the next scan fills in at once."
            : "Nobody here has scanned this one yet and the free databases don't know it. Snap the label and the AI helper will work out what it is. We'll save this barcode with the bottle, so the next scan fills in at once."}{" "}
          <span className="text-xs text-ink-faint">Barcode {result.barcode}</span>
        </p>
        {unknownWay === "typed" ? (
          <BottleReview draft={TYPED_DRAFT} catalog={catalog} current={current} typed known={known} barcode={result.barcode} />
        ) : (
          <Scanner catalog={catalog} current={current} onRestart={onRestart} barcode={result.barcode} />
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <button
            type="button"
            onClick={() => setUnknownWay(unknownWay === "typed" ? "photo" : "typed")}
            className="px-1 text-sm font-semibold text-teal underline underline-offset-2"
          >
            {unknownWay === "typed" ? "Snap a photo instead" : "Type its name instead"}
          </button>
          <button type="button" onClick={() => onRestart("barcode")} className="px-1 text-sm font-semibold text-teal underline underline-offset-2">
            Scan another barcode
          </button>
          <Link href="/cabinet" className="px-1 text-sm font-semibold text-teal underline underline-offset-2">
            Cancel
          </Link>
        </div>
      </section>
    );
  }

  if (result?.status === "found" && result.bottle) {
    return (
      <section aria-labelledby="barcode-heading" className="flex flex-col gap-3">
        <h2 id="barcode-heading" ref={headingRef} tabIndex={-1} className="text-lg font-bold text-teal-deep">
          Check the bottle, then save
        </h2>
        <p className="rounded-2xl border border-teal/30 bg-card p-3 text-sm text-teal-deep shadow-sm">
          {SOURCE_NOTE[result.source ?? ""]} <span className="text-xs text-ink-faint">Barcode {result.barcode}</span>
        </p>
        <BottleReview
          draft={result.bottle}
          catalog={catalog}
          current={current}
          typed
          known={known}
          barcode={result.barcode}
          filledBy={result.bottle.catalogId ? (result.source === "ours" ? "known" : "guess") : null}
        />
        <OtherWays mode="barcode" onRestart={onRestart} again="Scan another barcode" />
      </section>
    );
  }

  return (
    <section aria-labelledby="barcode-heading" className="flex flex-col gap-4">
      <h2 id="barcode-heading" className="text-lg font-bold text-teal-deep">
        Scan a barcode
      </h2>
      {looking ? (
        <p role="status" className="rounded-2xl bg-card p-4 text-sm text-ink shadow-sm">
          Looking up {looking}…
        </p>
      ) : camera ? (
        <BarcodeCamera
          onCode={look}
          onUnavailable={(why) => {
            setCamera(false);
            setCameraNote(why);
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setCameraNote(null);
            setResult(null);
            setCamera(true);
          }}
          className="w-fit rounded-full bg-teal-deep px-4 py-2.5 text-sm font-bold text-white shadow-sm"
        >
          <span aria-hidden="true">📷 </span>Start the camera
        </button>
      )}
      {cameraNote && <p className="text-sm text-ink-soft">{cameraNote}</p>}
      {result?.message && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          {result.message}
        </p>
      )}
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          if (typedCode.trim() && !looking) look(typedCode);
        }}
        className="flex flex-col gap-2 rounded-2xl bg-card p-4 shadow-sm"
      >
        <label htmlFor="barcode-number" className="text-sm font-semibold text-ink">
          Or type the number under the bars
        </label>
        <div className="flex gap-2">
          <input
            id="barcode-number"
            inputMode="numeric"
            autoComplete="off"
            value={typedCode}
            onChange={(e) => setTypedCode(e.target.value)}
            maxLength={20}
            placeholder="e.g. 0 80432 40043 2"
            className={`${field} mt-0`}
          />
          <button
            type="submit"
            disabled={!typedCode.trim() || !!looking}
            className="shrink-0 rounded-full bg-teal-deep px-4 py-2 text-sm font-bold text-white shadow-sm disabled:opacity-70"
          >
            Look up
          </button>
        </div>
      </form>
      <OtherWays mode="barcode" onRestart={onRestart} />
      <p className="text-xs text-ink-faint">
        Bottles someone here has saved come up instantly. Others are looked up in Open Food Facts and UPCitemdb (free product
        databases, which know few spirits). If nobody knows it, snap the label and we&apos;ll remember the barcode for next time.
      </p>
    </section>
  );
}

function Scanner({
  catalog,
  current,
  onRestart,
  barcode,
}: {
  catalog: CatalogGroup[];
  current: CurrentBar;
  onRestart: (m: ScanMode) => void;
  /** A scanned barcode nobody knew: the bottle in the photo is saved with it (bottles only, no receipts). */
  barcode?: string;
}) {
  const [state, action, pending] = useActionState<ScanState, FormData>(scanPhoto, {
    submission: 0,
    kind: "bottle",
    status: "idle",
    message: null,
    bottle: null,
    receipt: null,
  });
  const [kind, setKind] = useState<ScanKind>("bottle");
  const [file, setFile] = useState<File | null>(null);
  const [photo, setPhoto] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [answeredFor, setAnsweredFor] = useState<string | null>(null);
  const token = useRef(0);
  // Resize when the photo or the kind changes (receipts keep more detail).
  useEffect(() => {
    if (!file) return;
    const mine = ++token.current;
    resizePhoto(file, kind === "receipt" ? 3000 : 1600)
      .then((resized) => {
        if (mine === token.current) setPhoto(resized);
      })
      .catch(() => {
        if (mine === token.current) setPhotoError("Couldn't read that photo. Try a JPEG or PNG (or a screenshot of it).");
      });
  }, [file, kind]);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.submission === 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- marks which answer the message belongs to
    setAnsweredFor(String(state.submission));
    if (state.status === "bottle" || state.status === "receipt") headingRef.current?.focus();
  }, [state.submission, state.status]);
  useEffect(() => {
    if (answeredFor) messageRef.current?.focus();
  }, [answeredFor]);

  if (state.status === "bottle" && state.bottle) {
    return (
      <section aria-labelledby="review-heading" className="flex flex-col gap-3">
        <h2 id="review-heading" ref={headingRef} tabIndex={-1} className="text-lg font-bold text-teal-deep">
          Check the bottle, then save
        </h2>
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element -- a local data: URL preview
          <img src={photo} alt="The photo being read" className="max-h-64 w-auto rounded-xl border border-teal/20" />
        )}
        <BottleReview key={state.submission} draft={state.bottle} catalog={catalog} current={current} barcode={barcode} />
        {/* From a new barcode, its own links sit below. */}
        {!barcode && (
          <div className="flex flex-wrap gap-4">
            <button
              type="button"
              onClick={() => onRestart("photo")}
              className="px-1 text-sm font-semibold text-teal underline underline-offset-2"
            >
              Scan another photo
            </button>
            <Link href="/cabinet" className="px-1 text-sm font-semibold text-teal underline underline-offset-2">
              Cancel
            </Link>
          </div>
        )}
      </section>
    );
  }
  if (state.status === "receipt" && state.receipt) {
    return (
      <section aria-labelledby="review-heading" className="flex flex-col gap-3">
        <h2 id="review-heading" ref={headingRef} tabIndex={-1} className="text-lg font-bold text-teal-deep">
          Check the receipt, then add
        </h2>
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element -- a local data: URL preview
          <img src={photo} alt="The photo being read" className="max-h-64 w-auto rounded-xl border border-teal/20" />
        )}
        <ReceiptReview key={state.submission} draft={state.receipt} catalog={catalog} current={current} />
        <div className="flex flex-wrap gap-4">
          <button type="button" onClick={() => onRestart("photo")} className="px-1 text-sm font-semibold text-teal underline underline-offset-2">
            Scan another photo
          </button>
          <Link href="/cabinet" className="px-1 text-sm font-semibold text-teal underline underline-offset-2">
            Cancel
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={submitWith(action)} className="flex flex-col gap-4 rounded-2xl bg-card p-4 shadow-sm">
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="image" value={photo} />
        {!barcode && (
          <fieldset>
            <legend className="text-sm font-semibold text-ink">Photo of</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {KINDS.map((k) => (
                <label
                  key={k.value}
                  className="flex cursor-pointer items-center justify-center rounded-full border border-teal/30 px-3 py-2 text-sm font-semibold text-teal-deep has-checked:bg-teal-deep has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-teal"
                >
                  <input
                    type="radio"
                    name="kind-choice"
                    value={k.value}
                    checked={kind === k.value}
                    onChange={() => setKind(k.value)}
                    className="sr-only"
                  />
                  {k.label}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-faint">{KINDS.find((k) => k.value === kind)!.hint}</p>
          </fieldset>
        )}
        <div>
          <label htmlFor="scan-photo" className="text-sm font-semibold text-ink">
            {barcode ? "Photo of the bottle's label" : "Photo"}
          </label>
          <input
            id="scan-photo"
            type="file"
            accept="image/*"
            aria-describedby={photoError ? "scan-photo-error" : undefined}
            onChange={(ev) => {
              token.current++;
              setPhoto("");
              setPhotoError("");
              setAnsweredFor(null); // a new photo clears the last answer's message
              setFile(ev.target.files?.[0] ?? null);
            }}
            className="mt-1 block w-full text-sm text-ink file:mr-3 file:rounded-full file:border-0 file:bg-teal-deep file:px-4 file:py-2 file:font-semibold file:text-white"
          />
          {photoError && (
            <p id="scan-photo-error" className="mt-1 text-sm font-semibold text-coral-deep">
              {photoError}
            </p>
          )}
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element -- a local data: URL preview
            <img src={photo} alt="The photo you chose" className="mt-2 max-h-48 w-auto rounded-xl border border-teal/20" />
          )}
        </div>
        <button
          type="submit"
          disabled={pending || !photo}
          aria-describedby={!photo ? "scan-photo-needed" : undefined}
          className="rounded-full bg-teal-deep px-4 py-3 text-base font-bold text-white shadow-sm disabled:opacity-70"
        >
          {pending ? "Reading the photo…" : "Read the photo"}
        </button>
        {!photo && (
          <p id="scan-photo-needed" className="-mt-2 text-xs text-ink-faint">
            Choose a photo first.
          </p>
        )}
        <p aria-live="polite" className="sr-only">
          {pending ? "Reading the photo. This can take up to a minute." : ""}
        </p>
      </form>
      {!pending && answeredFor === String(state.submission) && (state.status === "error" || state.status === "none") && (
        <p ref={messageRef} tabIndex={-1} role="alert" className="rounded-2xl border border-coral/30 bg-card p-3 text-sm text-coral-deep shadow-sm">
          {state.message}
        </p>
      )}
      {!barcode && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => onRestart("barcode")}
            className="w-fit px-1 text-sm font-semibold text-teal underline underline-offset-2"
          >
            <span aria-hidden="true">⚡ </span>Quicker: scan the bottle&apos;s barcode
          </button>
          <button
            type="button"
            onClick={() => onRestart("typed")}
            className="w-fit px-1 text-sm font-semibold text-teal underline underline-offset-2"
          >
            <span aria-hidden="true">✍️ </span>No photo? Type the bottle in instead
          </button>
        </div>
      )}
      <p className="text-xs text-ink-faint">
        The photo is read by an AI model (via OpenRouter). Nothing is saved until you check it.
      </p>
    </div>
  );
}
