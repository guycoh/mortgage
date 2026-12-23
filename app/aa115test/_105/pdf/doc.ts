// What the mix PDF says — one mix, as figures ready to print.
//
// Every number comes from the functions the board itself quotes: the first
// payment is the grid's (monthOnePay), the life-long figures are the comparison
// card's (mixFigures), priced on the forecast while the board's forecast switch
// is on. Nothing is computed here that the board does not already show.
//
// The printed figures add up: totals are sums of the rounded rows, and the total
// cost is the debt and the price of the money, both as printed.

import { FAMILY, PATH_LABEL, TRACK_HEX, isSurety, perShekel, type DebtGroup, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { mixFigures } from "@/app/aa115test/_102/lib/compare-metrics";
import { monthOnePay } from "@/app/aa115test/_102/lib/timeline";
import { isGrant, type Assume } from "@/app/aa115test/_102/lib/price";
import { lenderOf } from "@/app/aa115test/_102/lib/lenders";
import { schedules } from "@/app/data/amortization_schedules";

export type MixDocRow = {
  family: DebtGroup;
  track: string;
  color: string;
  lender: string;
  schedule: string;
  amount: number;
  months: number;
  grace: string;
  rate: number;
  first: number;
  perShekel: number;
  /** מענק מותנה: no payment, forgiven at its end date. */
  grant: boolean;
};

export type MixDoc = {
  rows: MixDocRow[];
  amount: number;
  /** The debt the payments repay: the amount without a מענק מותנה. */
  principal: number;
  grant: number;
  months: number;
  first: number;
  perShekel: number;
  cost: number;
  totalPaid: number;
  /** Share of the amount per track, largest first. */
  tracks: { label: string; color: string; pct: number }[];
  /** Debts with no term cannot be priced: out of the rows and the sums, and the document says so. */
  unpriced: number;
  unpricedAmount: number;
};

const num = (v: unknown) => Number(v) || 0;

/** The grace the engine actually runs — the same clamp as lib/price. */
function graceOf(l: ImportedLoan): string {
  if (num(l.amortization_schedule_id) > 2) return "";
  const months = Math.max(0, Math.floor(num(l.months)));
  const room = months > 1 ? months - 1 : 0;
  const type = l.grace_type_id ?? 1;
  const legacy = Math.max(0, Math.floor(num(l.grace_months)));
  const partial = Math.min(Math.max(0, Math.floor(num(l.grace_partial_months ?? (type === 2 ? legacy : 0)))), room);
  const full = Math.min(Math.max(0, Math.floor(num(l.grace_full_months ?? (type === 3 ? legacy : 0)))), room - partial);
  return [full ? `מלא ${full} ח׳` : "", partial ? `חלקי ${partial} ח׳` : ""].filter(Boolean).join(", ");
}

export function buildMixDoc(loans: ImportedLoan[], assume: Assume, opts: { lenders?: boolean } = {}): MixDoc | null {
  // Somebody else's debt is in no total on the board, and in no document either.
  const owed = loans.filter((l) => !isSurety(l) && num(l.amount) > 0);
  const live = owed.filter((l) => num(l.months) > 0);
  const f = mixFigures(live, assume, 4.5);
  if (!f) return null;

  const rows: MixDocRow[] = live.map((l) => {
    const id = num(l.path_id) || 1;
    const grant = isGrant(l);
    return {
      family: l.group === "loan" ? "loan" : "mortgage",
      track: grant ? "מענק מותנה" : PATH_LABEL[id] ?? "",
      color: grant ? "#7c8089" : TRACK_HEX[id] ?? FAMILY.mortgage.color,
      lender: opts.lenders && l.source_bank ? lenderOf(l.source_bank).name : "",
      // a debt its document pays yearly or quarterly is quoted per month here, as on the board
      schedule: grant
        ? ""
        : [schedules.find((s) => s.id === (num(l.amortization_schedule_id) || 1))?.schedule_name ?? "", l.source_frequency ? `תשלום ${l.source_frequency}` : ""].filter(Boolean).join(", "),
      amount: Math.round(num(l.amount)),
      months: Math.round(num(l.months)),
      grace: grant ? "" : graceOf(l),
      rate: num(l.rate),
      first: grant ? 0 : monthOnePay(l, assume),
      perShekel: grant ? 0 : perShekel([l], assume).value,
      grant,
    };
  });
  // Mortgages first, then loans; inside a family the board's own order.
  rows.sort((a, b) => Number(a.family === "loan") - Number(b.family === "loan"));

  const sum = (pick: (r: MixDocRow) => number) => rows.reduce((s, r) => s + pick(r), 0);
  const amount = sum((r) => r.amount);
  const grant = sum((r) => (r.grant ? r.amount : 0));
  const principal = amount - grant;
  // fractions of a shekel in the amounts never show as interest
  const cost = Math.max(0, Math.round(f.cost));

  const per: Record<string, { label: string; color: string; sum: number }> = {};
  for (const r of rows) {
    if (!per[r.track]) per[r.track] = { label: r.track, color: r.color, sum: 0 };
    per[r.track].sum += r.amount;
  }

  return {
    rows,
    amount,
    principal,
    grant,
    months: f.months,
    first: sum((r) => r.first),
    perShekel: f.perShekel,
    cost,
    totalPaid: principal + cost,
    tracks: Object.keys(per)
      .map((k) => ({ label: per[k].label, color: per[k].color, pct: (per[k].sum / amount) * 100 }))
      .sort((a, b) => b.pct - a.pct),
    unpriced: owed.length - live.length,
    unpricedAmount: owed.reduce((s, l) => s + (num(l.months) > 0 ? 0 : Math.round(num(l.amount))), 0),
  };
}

/** The whole-number shares of a legend, summing to 100. */
export function wholeShares(pcts: number[]): number[] {
  const floor = pcts.map((p) => Math.floor(p));
  let left = 100 - floor.reduce((s, v) => s + v, 0);
  const order = pcts.map((p, i) => ({ i, rest: p - Math.floor(p) })).sort((a, b) => b.rest - a.rest);
  for (const o of order) {
    if (left <= 0) break;
    floor[o.i] += 1;
    left -= 1;
  }
  return floor;
}

/**
 * Do the document on the board and the lead share a name? Told apart by words:
 * the report writes "כהן ישראל", the office "ישראל ורותי כהן". Silent (true)
 * when either name is missing, because there is nothing to compare.
 */
export function namesMeet(a: string, b: string): boolean {
  const words = (s: string) =>
    s
      .replace(/[^\p{L}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length > 1);
  const x = words(a);
  const y = words(b);
  if (!x.length || !y.length) return true;
  // "ויעל" beside a first name is "יעל" with an and
  const forms = (w: string) => (w.length > 2 && w[0] === "ו" ? [w, w.slice(1)] : [w]);
  return x.some((p) => y.some((q) => forms(p).some((m) => forms(q).indexOf(m) >= 0)));
}

/** A file name Windows, Drive and WhatsApp all take. */
export function mixPdfName(client: string, title: string, date: Date): string {
  const d = `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}.${date.getFullYear()}`;
  const clean = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f\u200e\u200f\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  return `${[clean(title) || "תמהיל משכנתא", clean(client), d].filter(Boolean).join(" - ").slice(0, 150)}.pdf`;
}
