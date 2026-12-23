/**
 * THE EQUAL-PAYMENT RACE. Two mixes cannot be compared by what each pays in total when one pays more a month: the
 * higher payment ends sooner and pays less even at dearer money. So every mix is paid the same sum each month, and
 * whatever is left after its own instalments prepays its dearest loan, until it is free. What it has paid by then is
 * its cost at an equal payment. Prepayment fees on that extra money are left out, for every mix alike.
 */
import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { owedOnly } from "@/app/aa115test/_102/lib/credit";
import { ECONOMIES, scheduleIn } from "./econ";

type Forecast = Parameters<typeof scheduleIn>[1];
type Economy = (typeof ECONOMIES)[number];
export type Leg = { pay: number[]; bal: number[]; lump: number };

/** The mix's own loans in one economy; `lump` = the month a balloon falls due (0 = none), which is no regular payment. */
export function legsOf(rows: ImportedLoan[], f: Forecast, e: Economy, lumpMonth: (l: ImportedLoan) => number | null): Leg[] {
  return owedOnly(rows)
    .filter((l) => Number(l.amount) > 0 && Number(l.months) > 0)
    .map((l) => {
      const s = scheduleIn(l, f, e);
      return { pay: s.pay, bal: s.bal, lump: lumpMonth(l) ?? 0 };
    });
}

export const lengthOf = (legs: Leg[]) => Math.max(0, ...legs.map((x) => x.pay.length));

/** The mix's regular payment, month by month, balloons left out. */
export function regularOf(legs: Leg[], H: number): number[] {
  return Array.from({ length: H }, (_, m) => legs.reduce((t, x) => t + (m + 1 === x.lump ? 0 : x.pay[m] ?? 0), 0));
}

/** The payment every mix makes: at least `floor`, and never under any mix's own regular payment that month. */
export function streamOf(floor: number, regulars: number[][]): number[] {
  const H = Math.max(0, ...regulars.map((x) => x.length));
  return Array.from({ length: H }, (_, m) => Math.max(floor, ...regulars.map((x) => x[m] ?? 0)));
}

export function raceOf(xs: Leg[], stream: number[]): { total: number; months: number } {
  const left = xs.map(() => 1);
  let total = 0;
  let m = 0;
  for (; m < stream.length; m++) {
    const open = xs.map((_, i) => i).filter((i) => left[i] > 1e-9 && m < xs[i].pay.length);
    if (!open.length) break;
    let paid = open.reduce((t, i) => t + left[i] * xs[i].pay[m], 0);
    let spare = stream[m] - paid;
    // The dearest first: what a shekel of it costs over the next month, indexation included.
    const dear = open
      .filter((i) => m + 1 < xs[i].pay.length && left[i] * xs[i].bal[m] > 0.5)
      .map((i) => ({ i, cost: (xs[i].bal[m + 1] + xs[i].pay[m + 1]) / xs[i].bal[m] }))
      .sort((x, y) => y.cost - x.cost);
    for (const { i } of dear) {
      if (spare <= 0) break;
      const owed = left[i] * xs[i].bal[m];
      const put = Math.min(spare, owed);
      left[i] *= 1 - put / owed;
      paid += put;
      spare -= put;
    }
    total += paid;
  }
  return { total, months: m };
}
