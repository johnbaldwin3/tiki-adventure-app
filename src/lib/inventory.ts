import { formatFraction, ML_PER_FL_OZ, mlPerUnit, parseAmount } from "./amounts";
import { getIngredient, isMixer, resolveLine } from "./ingredients";

/**
 * Pure logic for the living bar inventory: what a drink pours, bottle
 * levels, and when something is running low.
 */

/** Common bottle sizes (ml). */
export const SIZE_CHOICES = [50, 100, 200, 375, 500, 700, 750, 1000, 1750] as const;
export const DEFAULT_SIZE = 750;
const isBitters = (id: string) => getIngredient(id)?.family === "Bitters";
/** The size to start with for something whose size we don't know: bitters come in little 4 oz bottles. */
export const defaultSizeFor = (id: string): number => (isBitters(id) ? ozSizeMl(4) : DEFAULT_SIZE);

/**
 * Common sizes sold in fluid ounces: bitters, juice cans and cartons, mixers, cream
 * of coconut. Every size is kept in ml, so a size is "in ounces" when it's
 * one of these. (Ones that match a metric size, like 25.4 oz, are left out.)
 */
export const OZ_CHOICES = [4, 5, 6, 7.5, 8, 8.4, 10, 12, 13.5, 15, 16, 20, 24, 32, 46, 48, 52, 64, 96, 128] as const;
/** What the label says in ml: a US fluid ounce is 29.57 ml (recipes pour the bar's rounded 30 ml). */
export const ozSizeMl = (oz: number): number => Math.round(oz * 29.5735);
/** The size in fluid ounces, if it's one of the ounce sizes (within a ml or two of it) or exactly a whole number of ounces; else null. */
export function sizeOz(ml: number | null): number | null {
  if (ml === null) return null;
  const listed = OZ_CHOICES.find((oz) => Math.abs(ozSizeMl(oz) - ml) <= 2);
  const whole = Math.round(ml / 29.5735);
  return listed ?? (whole > 0 && ozSizeMl(whole) === ml ? whole : null);
}

/** Quick "how much is left" choices, as a fraction of the bottle. */
export const LEVEL_CHOICES = [
  { value: 1, label: "Full" },
  { value: 0.75, label: "¾" },
  { value: 0.5, label: "½" },
  { value: 0.25, label: "¼" },
  { value: 0.1, label: "Nearly empty" },
  { value: 0, label: "Empty" },
] as const;

export interface BottleLevel {
  sizeMl: number | null;
  /** null = not tracked. */
  remainingMl: number | null;
  /** Sealed bottles of the same thing waiting behind the open one (0 when left out). */
  spares?: number;
  /** Each spare's size, next to open first (missing or null: same as the open bottle; see spareSizesOf). */
  spareSizes?: (number | null)[];
  /**
   * A mixer (see isMixer): remainingMl is everything we have, in however
   * many containers, sizeMl is the size we last bought, and there are no
   * spares.
   */
  byVolume?: boolean;
  /** Bitters: used by the dash, so a half-full little bottle isn't low yet. */
  byDash?: boolean;
}

/** A level with its stock filled in. */
type Stock = BottleLevel & Required<Pick<BottleLevel, "spares" | "spareSizes">>;

/** "750 ml" / "1 L" / "46 oz". */
export function sizeLabel(ml: number): string {
  const oz = sizeOz(ml);
  if (oz !== null) return `${oz} oz`;
  return ml >= 1000 ? `${ml / 1000} L` : `${ml} ml`;
}

/** A bottle's saved row -> its level (numeric columns can arrive as strings). */
export function levelFromRow(row: { size_ml?: unknown; remaining_ml?: unknown; spares?: unknown; spare_sizes?: unknown }): BottleLevel {
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  return {
    sizeMl: num(row.size_ml),
    remainingMl: num(row.remaining_ml),
    spares: num(row.spares) ?? 0,
    spareSizes: Array.isArray(row.spare_sizes) ? row.spare_sizes.map(num) : [],
  };
}

/** Most of one mixer we keep count of, in ml (matches the database check). */
export const MAX_VOLUME_ML = 99_999;
const roundMl = (ml: number) => Math.round(ml * 10) / 10;

/** A bottle and its spares as one running total: how a mixer is counted. */
export function asVolume(level: BottleLevel): Stock {
  const sealed = spareSizesOf(level).reduce<number>((sum, s) => sum + (s ?? 0), 0);
  const total = level.remainingMl === null ? sealed || null : level.remainingMl + sealed;
  return {
    sizeMl: level.sizeMl,
    remainingMl: total === null ? null : Math.min(MAX_VOLUME_ML, roundMl(total)),
    spares: 0,
    spareSizes: [],
    byVolume: true,
  };
}

/** One style's saved row -> its level: a running total for mixers (whose container size is in pack_ml), else the open bottle and its spares. */
export function levelFor(id: string, row: Parameters<typeof levelFromRow>[0] & { pack_ml?: unknown }): BottleLevel {
  if (!isMixer(id)) return isBitters(id) ? { ...levelFromRow(row), byDash: true } : levelFromRow(row);
  return asVolume(levelFromRow({ ...row, size_ml: row.pack_ml ?? row.size_ml }));
}

/** A level -> the columns to save. A mixer has no size_ml, because that's the most an open bottle can hold. */
export function stockFields(level: BottleLevel) {
  return {
    size_ml: level.byVolume ? null : level.sizeMl,
    pack_ml: level.byVolume ? level.sizeMl : null,
    remaining_ml: level.remainingMl === null ? null : roundMl(level.remainingMl),
    spares: sparesOf(level),
    spare_sizes: spareSizesOf(level),
  };
}

/** Most spare bottles of one thing we keep count of (matches the database check). */
export const MAX_SPARES = 99;

export interface PourLine {
  ingredientId: string;
  ml: number;
}

/** A recorded pour line: what the recipe poured, and what came out of a tracked bottle. */
export interface RecordedPourLine extends PourLine {
  takenMl: number;
}

/**
 * What making `servings` of a drink pours, per ingredient style, in ml.
 * Counts only lines we can measure (liquid volume units) that map to a
 * catalog style and aren't marked optional or staples (fresh citrus etc.
 * aren't tracked). Ranges count their midpoint.
 */
export function pourLines(
  lines: { amount: string; unit: string; ingredient: string; catalogId?: string | null }[],
  servings: number
): PourLine[] {
  const byId = new Map<string, number>();
  for (const l of lines) {
    const r = resolveLine(l.ingredient, l.catalogId);
    if (!r || r.optional || r.ingredient.staple) continue;
    const perUnit = mlPerUnit(l.unit);
    if (perUnit === null) continue;
    const p = parseAmount(l.amount);
    const n = p.kind === "number" ? p.value : p.kind === "range" ? (p.low + p.high) / 2 : null;
    if (n === null || n <= 0) continue;
    byId.set(r.ingredient.id, (byId.get(r.ingredient.id) ?? 0) + n * perUnit * servings);
  }
  // 0.1 ml: the precision the database keeps (so a pour and its undo match).
  return [...byId.entries()].map(([ingredientId, ml]) => ({ ingredientId, ml: Math.round(ml * 10) / 10 }));
}

/** Below this much a tracked bottle counts as running low: a fifth of the bottle, but at least about two pours (60 ml) for normal bottles. */
export function lowThresholdMl(sizeMl: number | null): number {
  if (!sizeMl) return 60;
  return Math.max(sizeMl * 0.2, Math.min(60, sizeMl * 0.5));
}

/** A mixer runs low at 8 oz (about three drinks' worth), or half a container for small cans. */
export function lowVolumeMl(sizeMl: number | null): number {
  return Math.min(240, (sizeMl ?? 240) / 2);
}

export function isLow(level: BottleLevel): boolean {
  if (level.remainingMl === null) return false;
  if (level.byDash && level.sizeMl) return level.remainingMl <= level.sizeMl * 0.2;
  return level.remainingMl <= (level.byVolume ? lowVolumeMl(level.sizeMl) : lowThresholdMl(level.sizeMl));
}

/** Sealed spares behind the open bottle (0 when unknown). */
export function sparesOf(level: BottleLevel | undefined): number {
  const n = level?.spares ?? 0;
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** The size of each spare, next to open first: always as many as there are spares. */
export function spareSizesOf(level: BottleLevel | undefined): (number | null)[] {
  return Array.from({ length: sparesOf(level) }, (_, i) => level?.spareSizes?.[i] ?? level?.sizeMl ?? null);
}

/**
 * The spares' sizes after an edit set the open bottle's size and the spares
 * count: spares of the open bottle's old size follow the correction, others
 * keep theirs; added ones are the new size and dropped ones come off the end.
 */
export function editSpareSizes(before: BottleLevel | null, sizeMl: number, spares: number): (number | null)[] {
  const kept = before ? spareSizesOf(before).map((s) => (s === null || s === before.sizeMl ? sizeMl : s)) : [];
  return Array.from({ length: spares }, (_, i) => kept[i] ?? sizeMl);
}

/** Running low with no spare to open next: time to buy another (shopping list, home page). */
export function needsRestock(level: BottleLevel): boolean {
  return isLow(level) && sparesOf(level) === 0;
}

/** Running low (or empty) but a spare is waiting: the cue to open it when this one's done. */
export function spareReady(level: BottleLevel): boolean {
  return isLow(level) && sparesOf(level) > 0;
}

/** "1 spare" / "3 spares". */
export function sparesLabel(n: number): string {
  return `${n} ${n === 1 ? "spare" : "spares"}`;
}

/** sparesLabel, plus the sizes when any differs from the open bottle (or each other): "3 spares (2 × 750 ml, 1 × 1 L)". */
export function describeSpares(level: BottleLevel | undefined): string {
  const sizes = spareSizesOf(level);
  const label = sparesLabel(sizes.length);
  const usual = level?.sizeMl ?? sizes[0];
  if (sizes.every((s) => s === null || s === usual)) return label;
  if (sizes.length === 1) return `${label} (${sizeLabel(sizes[0]!)})`;
  const counts = new Map<number | null, number>();
  for (const s of sizes) counts.set(s, (counts.get(s) ?? 0) + 1);
  return `${label} (${[...counts].map(([s, n]) => `${n} × ${s === null ? "size not set" : sizeLabel(s)}`).join(", ")})`;
}

/** Validates a submitted spares count: a whole number 0-99 ("" counts as 0); null when it isn't. */
export function parseSpares(raw: unknown): number | null {
  if (raw === null || raw === undefined) return 0;
  const s = String(raw).trim();
  if (s === "") return 0;
  if (!/^\d{1,2}$/.test(s)) return null;
  const n = Number(s);
  return n <= MAX_SPARES ? n : null;
}

/**
 * Opening the next bottle: one spare comes off the count and becomes the
 * open bottle, full, at its own size. Untracked bottles stay untracked.
 * Null when there's no spare to open.
 */
export function openNextBottle(level: BottleLevel): Stock | null {
  if (sparesOf(level) === 0) return null;
  const [sizeMl, ...spareSizes] = spareSizesOf(level);
  return { sizeMl, remainingMl: level.remainingMl === null ? null : sizeMl, spares: spareSizes.length, spareSizes };
}

/** Most bottles "Bought it" adds in one go (a case). */
export const MAX_BOUGHT = 12;

/** Most cans, cartons or bottles of a mixer added in one go (two 24-packs). */
export const MAX_MIXER_BOUGHT = 48;

/** Validates how many were bought (1-12, or up to `max`; left out counts as 1); null when it isn't. */
export function parseBought(raw: unknown, max = MAX_BOUGHT): number | null {
  if (raw === null || raw === undefined || raw === "") return 1;
  const s = String(raw).trim();
  if (!/^\d{1,2}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= max ? n : null;
}

/** The open bottle is finished and nothing is waiting behind it: the next one bought becomes the open bottle. */
export function opensWhenBought(level: BottleLevel): boolean {
  return !level.byVolume && level.sizeMl !== null && level.remainingMl !== null && level.remainingMl <= 0 && sparesOf(level) === 0;
}

/**
 * Buying `count` more of something on the shelf, each `sizeMl` (null: same
 * as the open bottle): they wait as sealed spares, except that the first replaces a finished bottle with no spare
 * behind it (full). A mixer's volume just goes up. Null when that's more
 * than we keep count of (or a mixer whose size we don't know).
 */
export function buyMore(level: BottleLevel, count: number, sizeMl: number | null = null): Stock | null {
  const size = sizeMl ?? level.sizeMl;
  if (level.byVolume) {
    if (size === null) return null;
    const total = roundMl((level.remainingMl ?? 0) + count * size);
    return total > MAX_VOLUME_ML ? null : { sizeMl: size, remainingMl: total, spares: 0, spareSizes: [], byVolume: true };
  }
  const opens = opensWhenBought(level);
  const spareSizes = [...spareSizesOf(level), ...Array<number | null>(count - (opens ? 1 : 0)).fill(size)];
  if (spareSizes.length > MAX_SPARES) return null;
  return {
    sizeMl: opens ? size : level.sizeMl,
    remainingMl: opens ? size : level.remainingMl,
    spares: spareSizes.length,
    spareSizes,
  };
}

/**
 * Taking one spare of a given size off (added by mistake, given away): the
 * last one of that size, so the next to open stays put. Null when there's none.
 */
export function removeOneSpare(level: BottleLevel, sizeMl: number | null): { spares: number; spareSizes: (number | null)[] } | null {
  const sizes = spareSizesOf(level);
  const i = sizes.lastIndexOf(sizeMl);
  if (i === -1) return null;
  const spareSizes = sizes.filter((_, n) => n !== i);
  return { spares: spareSizes.length, spareSizes };
}

/** Fraction of the bottle left (0-1), or null if we don't know the size or aren't tracking (or it's a mixer's total, which has no "full"). */
export function fractionLeft(level: BottleLevel): number | null {
  if (level.byVolume || level.remainingMl === null || !level.sizeMl) return null;
  return Math.max(0, Math.min(1, level.remainingMl / level.sizeMl));
}

/** "about 210 ml (7 fl oz) left" / "empty"; ounces first for a bottle sized in ounces. */
export function describeLeft(level: BottleLevel): string | null {
  if (level.remainingMl === null) return null;
  if (level.remainingMl <= 0) return "empty";
  if (level.remainingMl < 5) return "a few drops left";
  const ml = Math.round(level.remainingMl / 5) * 5;
  const sizeInOz = sizeOz(level.sizeMl);
  if (sizeInOz !== null) {
    // By the label's ounces, so a full 32 oz carton reads 32.
    const exact = (level.remainingMl / level.sizeMl!) * sizeInOz;
    // A mixer's big total is in whole ounces.
    const left = level.byVolume && exact >= 20 ? Math.round(exact) : Math.round(exact * 4) / 4;
    return left > 0 ? `about ${formatFraction(left)} fl oz (${ml} ml) left` : `about ${ml} ml left`;
  }
  const oz = Math.round((level.remainingMl / ML_PER_FL_OZ) * 4) / 4;
  return oz > 0 ? `about ${ml} ml (${formatFraction(oz)} fl oz) left` : `about ${ml} ml left`;
}

/** Validates a submitted bottle size (one of the choices, or a sane number); a near-miss of an ounce size (45.9 oz) becomes that size. */
export function parseSize(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 10 || n > 5000) return null;
  const oz = sizeOz(n);
  return oz !== null ? ozSizeMl(oz) : Math.round(n);
}

/** Validates a submitted level fraction (0-1). */
export function parseLevel(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
}

/** A tracked bottle's level as a whole percent (for the edit form), or "" when not tracked. */
export function percentLeft(level: BottleLevel): string {
  const f = fractionLeft(level);
  return f === null ? "" : String(Math.round(f * 100));
}

/**
 * Validates a typed "how much is left" percent (0-100, "%" allowed).
 * Returns the fraction (0-1), "untracked" for a blank field, or null when
 * it isn't a sane number.
 */
export function parsePercentLeft(raw: unknown): number | "untracked" | null {
  if (raw === null || raw === undefined) return "untracked";
  const s = String(raw).trim().replace(/\s*%$/, "");
  if (s === "") return "untracked";
  if (!/^\d{1,3}(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n >= 0 && n <= 100 ? n / 100 : null;
}

/** ml in one ounce as this container's label counts it (so 24 cans of 8 oz are 192 oz, not 192.3). */
function mlPerLabelOz(sizeMl: number | null): number {
  const oz = sizeOz(sizeMl);
  return oz === null ? 29.5735 : sizeMl! / oz;
}

export type VolumeUnit = "oz" | "ml";

/** A mixer's total for its form field: in ounces when that's how it's sold, else ml. */
export function volumeField(level: BottleLevel): { amount: string; unit: VolumeUnit } {
  const unit: VolumeUnit = level.sizeMl !== null && sizeOz(level.sizeMl) === null ? "ml" : "oz";
  if (level.remainingMl === null) return { amount: "", unit };
  const n = unit === "oz" ? level.remainingMl / mlPerLabelOz(level.sizeMl) : level.remainingMl;
  return { amount: String(Math.round(n * 100) / 100), unit };
}

/**
 * Validates a typed total (ounces are converted to ml). Returns ml,
 * "untracked" for a blank field, or null when it isn't a sane amount.
 */
export function parseVolume(amount: unknown, unit: unknown, sizeMl: number | null): number | "untracked" | null {
  const s = String(amount ?? "").trim();
  if (s === "") return "untracked";
  if (!/^\d{1,6}(\.\d+)?$|^\.\d+$/.test(s) || (unit !== "oz" && unit !== "ml")) return null;
  const ml = roundMl(unit === "oz" ? Number(s) * mlPerLabelOz(sizeMl) : Number(s));
  return ml <= MAX_VOLUME_ML ? ml : null;
}

/** "192 fl oz (5688 ml)": what a purchase adds up to. */
export function describeVolume(count: number, sizeMl: number): string {
  const oz = Math.round(((count * sizeMl) / mlPerLabelOz(sizeMl)) * 10) / 10;
  const ml = Math.round(count * sizeMl);
  return sizeOz(sizeMl) === null ? `${ml} ml (${oz} fl oz)` : `${oz} fl oz (${ml} ml)`;
}
