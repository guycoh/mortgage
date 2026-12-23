// גבולות תמהיל — the advisor's hard boundaries on a mix (AutoMixInput.bounds).
//
// "At least 20% prime, at least 30% מ"צ": a share of each track the optimizer
// must hold, from below, from above, or both, while it still looks for the best
// mix of every goal inside them. Owner, 2026-12-12: build the תמהיל with hard
// boundaries and compare it with the optimizer's own answer.
//
// WHAT A SHARE IS OF. The mortgage after the move: every row the property
// secures once the mix is made (the kept mortgage rows, a past-term row, and all
// the new money), the same base as the engine's whole-mix track ceiling (rules.ts
// TRACK_SHARE_MAX) and as 329's share of fixed rate on all the credit there.
// Consumer loans the mix leaves as they are are not part of the mortgage and
// count in no share. On a full refinance it is exactly the new money.
//
// THE RULES THEY MEET. Law never yields: 329 §7 (at least a third at a rate fixed
// for the whole term) stands, and a bound that cannot be met with it is refused
// before anything is solved (boundsConflict). The engine's own practice does
// yield where the advisor asks for more: a track's ⅔ ceiling rises to its minimum,
// and the ⅓ ceiling on CPI-linked money to the linked minimums together; a
// proposal built past either says so.

import { owedOnly, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { AUTOMIX_SOURCE } from "@/app/aa115test/_102/lib/provenance";
import { TRACKS, TRACK_SHORT, type TrackKey } from "@/app/aa107test/lib/market";
import { FIXED_MIN } from "./rules";

/** One track's boundary, as shares (0.2 = 20%). Absent or null: no limit on that side. */
export type TrackBound = { min?: number | null; max?: number | null };
export type MixBounds = Partial<Record<TrackKey, TrackBound>>;

const TRACK_OF: Record<number, TrackKey> = { 1: "prime", 2: "klz", 3: "kz", 4: "mlz", 5: "mz" };
const FIXED: Record<TrackKey, boolean> = { prime: false, klz: true, kz: true, mlz: false, mz: false };
const LINKED: Record<TrackKey, boolean> = { prime: false, klz: false, kz: true, mlz: false, mz: true };
/** Shares are typed in whole percents: a bound is kept to the hundredth of a point, no finer. */
const snap = (x: number) => Math.round(x * 10_000) / 10_000;

/**
 * The bounds as the engine holds them: shares in [0, 1], a side that binds
 * nothing dropped (a minimum of 0, a maximum of 100%), and null when nothing is
 * left. Every reader goes through this, so `{}` and `null` are one thing.
 */
export function normalBounds(b: MixBounds | null | undefined): MixBounds | null {
  if (!b) return null;
  const out: MixBounds = {};
  for (const t of TRACKS) {
    const x = b[t];
    if (!x) continue;
    const min = x.min != null && Number.isFinite(x.min) && x.min > 0 ? snap(Math.min(1, x.min)) : null;
    const max = x.max != null && Number.isFinite(x.max) && x.max < 1 ? snap(Math.max(0, x.max)) : null;
    if (min === null && max === null) continue;
    out[t] = { ...(min !== null ? { min } : {}), ...(max !== null ? { max } : {}) };
  }
  return Object.keys(out).length ? out : null;
}

export const boundMin = (b: MixBounds | null | undefined, t: TrackKey) => b?.[t]?.min ?? 0;
export const boundMax = (b: MixBounds | null | undefined, t: TrackKey) => b?.[t]?.max ?? 1;
/** The CPI-linked share the bounds themselves ask for (ק"צ and מ"צ minimums together). */
export const linkedMin = (b: MixBounds | null | undefined) => boundMin(b, "kz") + boundMin(b, "mz");
/**
 * The engine's ceiling on CPI-linked money (rules.ts LINKED_MAX: max(⅓, today))
 * under the bounds. A minimum on a linked track hands CPI exposure to the advisor:
 * the ceiling is lifted (their maximums on ק"צ and מ"צ still bind). Lifting it only
 * to the minimums was not enough: money that cannot move counts too (r04: state
 * eligibility ק"צ loans are 39% of the mortgage, so 40% מ"צ means 79% linked against
 * today's 71%, and every cost goal read infeasible).
 */
export const linkedCap = (b: MixBounds | null | undefined, today: number, practice: number) => (linkedMin(b) > 0 ? 1 : Math.max(practice, today));
/** The tracks a bound is set on, in the board's track order. */
export const boundTracks = (b: MixBounds | null | undefined): TrackKey[] => TRACKS.filter((t) => !!b?.[t]);

const pctOf = (x: number) => `${Math.round(x * 1000) / 10}%`;

/** "פריים לפחות 20%", "מ"צ 20% עד 40%", "ק"צ עד 10%". */
export function boundWords(t: TrackKey, x: TrackBound): string {
  const lo = x.min ?? 0;
  const hi = x.max ?? 1;
  if (lo > 0 && hi < 1) return lo === hi ? `${TRACK_SHORT[t]} ${pctOf(lo)} בדיוק` : `${TRACK_SHORT[t]} ${pctOf(lo)} עד ${pctOf(hi)}`;
  return lo > 0 ? `${TRACK_SHORT[t]} לפחות ${pctOf(lo)}` : `${TRACK_SHORT[t]} עד ${pctOf(hi)}`;
}

/**
 * Bounds no mix can meet, said before anything is solved: the arithmetic (the
 * minimums past 100%, a minimum over its own maximum, maximums that leave part
 * of the mortgage nowhere to go) and the law (329 §7: at least a third fixed for
 * the whole term, so the variable tracks' minimums together at most two thirds,
 * and the fixed tracks' maximums together at least a third). Null when they can be met.
 */
export function boundsConflict(bIn: MixBounds | null | undefined): string | null {
  const b = normalBounds(bIn);
  if (!b) return null;
  for (const t of TRACKS) if (boundMin(b, t) > boundMax(b, t) + 1e-9) return `ב${TRACK_SHORT[t]} המינימום (${pctOf(boundMin(b, t))}) גבוה מהמקסימום (${pctOf(boundMax(b, t))}).`;
  const mins = TRACKS.reduce((s, t) => s + boundMin(b, t), 0);
  if (mins > 1 + 1e-9) return `המינימום בכל המסלולים יחד הוא ${pctOf(mins)}, יותר מכל המשכנתא.`;
  const maxs = TRACKS.reduce((s, t) => s + boundMax(b, t), 0);
  if (maxs < 1 - 1e-9) return `המקסימום בכל המסלולים יחד הוא ${pctOf(maxs)}, ואין לאן להכניס את שאר המשכנתא.`;
  const variable = TRACKS.filter((t) => !FIXED[t]).reduce((s, t) => s + boundMin(b, t), 0);
  if (variable > 1 - FIXED_MIN + 1e-9)
    return `המינימום במסלולים המשתנים (פריים, מל"צ, מ"צ) הוא ${pctOf(variable)}. הוראה 329 סעיף 7 מחייבת לפחות שליש בריבית קבועה לכל התקופה, ולכן יחד הם עד 66.7%.`;
  const fixedRoom = TRACKS.filter((t) => FIXED[t]).reduce((s, t) => s + boundMax(b, t), 0);
  if (fixedRoom < FIXED_MIN - 1e-9)
    return `המקסימום במסלולים הקבועים (קל"צ, ק"צ) הוא ${pctOf(fixedRoom)}. הוראה 329 סעיף 7 מחייבת לפחות שליש בריבית קבועה לכל התקופה.`;
  return null;
}

/**
 * The mortgage after the move, by track: the owed rows the property secures
 * (every row but a consumer loan the mix keeps; new money of either segment is
 * on the property), ₪ per track and their total. Guarantees count nowhere.
 */
export function propertyShares(rows: ImportedLoan[]): { total: number; on: Record<TrackKey, number> } {
  const on: Record<TrackKey, number> = { prime: 0, klz: 0, kz: 0, mlz: 0, mz: 0 };
  let total = 0;
  for (const r of owedOnly(rows)) {
    if (r.group === "loan" && r.source_type !== AUTOMIX_SOURCE) continue;
    const a = Number(r.amount) || 0;
    if (a <= 0) continue;
    total += a;
    const t = TRACK_OF[Number(r.path_id)];
    if (t) on[t] += a;
  }
  return { total, on };
}

/**
 * The bounds a finished mix breaks, beyond `tol` (a share: the ₪1,000 rounding of
 * the tranches moves a share by a few hundredths of a point). Empty = it holds
 * every one of them.
 */
/** How far a share may miss its bound on the finished rows, as a share (₪1,000 tranches): 0.25 percentage points. */
export const BOUND_TOL = 0.0025;

export function boundsBroken(rows: ImportedLoan[], bIn: MixBounds | null | undefined, tol = BOUND_TOL): { track: TrackKey; side: "min" | "max"; bound: number; share: number }[] {
  const b = normalBounds(bIn);
  if (!b) return [];
  const { total, on } = propertyShares(rows);
  const out: { track: TrackKey; side: "min" | "max"; bound: number; share: number }[] = [];
  for (const t of boundTracks(b)) {
    const share = total > 0 ? on[t] / total : 0;
    if (share < boundMin(b, t) - tol) out.push({ track: t, side: "min", bound: boundMin(b, t), share });
    if (share > boundMax(b, t) + tol) out.push({ track: t, side: "max", bound: boundMax(b, t), share });
  }
  return out;
}

export { FIXED as BOUND_FIXED, LINKED as BOUND_LINKED };
