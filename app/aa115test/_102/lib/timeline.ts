// The mix's timeline — the one computation the four charts read.
//
// Pure, so it can be checked outside a browser: given the rows and the
// inflation assumption it returns, per month, the balance and the payment by
// track, the balance-weighted rate, and per year the payment split three ways.
// Every figure comes from calculateLoan's own schedule, so the charts and the
// grid can never disagree about the maths — except month 1's PAYMENT, which is
// the grid's own figure (see monthOnePay), so the chart's opening reading is
// the number the החזר חודשי column sums to.

import { boardMonthly, isIndexedPath, type ImportedLoan } from "./credit";
import { asEcon, isGrant, priceLoan, todayPayment, type Assume, type PricedLoan } from "./price";
import { inflationAt } from "./forecast";

/**
 * STACK ORDER. The track hues are the page's identity and are not up for
 * revision here — but which of them sit next to each other in a stack is. This
 * order keeps every adjacent pair apart for normal vision and clear of the
 * hard floor for the common colour deficiencies (validated with the dataviz
 * palette script; the 6–8 ΔE band is legal with the legend, the tooltip and
 * the surface gaps the chart draws between segments).
 *
 * The two מט"ח tracks were inserted into the widest gaps of the five-track
 * order, which is otherwise untouched: 6 (purple) opens the stack beside 3
 * (green) and 7 (olive) sits between 5 (magenta) and 2 (teal), so every new
 * adjacency is at least 105° of hue apart.
 *
 * A TRACK MISSING FROM THIS LIST IS MISSING FROM THE CHARTS — the loop below
 * walks STACK, not the rows — so a new path id has to be added here as well as
 * to app/data/paths.
 */
export const STACK: number[] = [6, 3, 1, 5, 7, 2, 4];

/**
 * Month 1's payment on one row, as the grid shows it: the document's printed
 * charge while the row is unedited (boardMonthly), else the engine's at the
 * TYPED rate in today's money (todayPayment), rounded per row the way the
 * ledger's סה״כ is — so a chart's opening reading, החזר ראשון and the grid are
 * one figure even on a prime row the forecast would start a little off the
 * typed rate. Month 2 on is the engine's — the forecast from next month. Only
 * the payment SERIES reads this; totals, costs and the yearly split stay on
 * the schedule, so nothing summed over the life moves by a shekel.
 */
export const monthOnePay = (l: ImportedLoan, assume: Assume) => {
  const res: PricedLoan = priceLoan(l, asEcon(assume).inflation);
  return res.schedule[0] ? Math.round(boardMonthly(l, todayPayment(res, res.schedule[0].payment))) : 0;
};

/** One month-based series per track: [month, value] pairs. */
export type TrackSeries = { id: number; points: [number, number][] };

export type Timeline = {
  maxMonth: number;
  balance: TrackSeries[];
  payment: TrackSeries[];
  /** [month, weighted %] */
  rate: [number, number][];
  /** per year (1-based): the three parts of that year's payments */
  years: { year: number; principal: number; indexation: number; interest: number }[];
  first: number;
  peak: number;
  rateNow: number;
  totalBalance: number;
};

export function buildTimeline(loans: ImportedLoan[], annualInflation: Assume): Timeline | null {
  const priced = loans.filter((l) => (Number(l.amount) || 0) > 0 && (Number(l.months) || 0) > 0);
  if (!priced.length) return null;
  const rows = priced.map((l) => ({
    loan: l,
    res: priceLoan(l, annualInflation),
    indexed: isIndexedPath(Number(l.path_id)),
    rate: Number(l.rate) || 0,
  }));
  const maxMonth = rows.reduce((m, r) => Math.max(m, r.res.schedule.length), 0);
  if (!maxMonth) return null;

  const byTrack = new Map<number, typeof rows>();
  for (const r of rows) {
    const id = Number(r.loan.path_id);
    if (!byTrack.has(id)) byTrack.set(id, []);
    byTrack.get(id)!.push(r);
  }

  const balance: TrackSeries[] = [];
  const payment: TrackSeries[] = [];
  for (const id of STACK) {
    const mine = byTrack.get(id);
    if (!mine?.length) continue;
    const b: [number, number][] = [];
    const p: [number, number][] = [];
    // Month 0 is the opening position: the balance as it stands, no payment yet.
    b.push([0, mine.reduce((s, r) => s + (r.res.schedule[0]?.openingBalance ?? 0), 0)]);
    for (let m = 1; m <= maxMonth; m++) {
      let bal = 0;
      let pay = 0;
      for (const r of mine) {
        const row = r.res.schedule[m - 1];
        if (!row) continue;
        bal += row.closingBalance;
        pay += m === 1 ? monthOnePay(r.loan, annualInflation) : row.payment;
      }
      b.push([m, Math.max(0, Math.round(bal))]);
      p.push([m, Math.max(0, Math.round(pay))]);
    }
    balance.push({ id, points: b });
    payment.push({ id, points: p });
  }

  // Balance-weighted rate: what a shekel of the outstanding mix costs, per
  // year, this month. Fixed rows keep their rate; the average moves because
  // the weights do — a mix that front-loads its cheap tranche gets dearer.
  const rate: [number, number][] = [];
  for (let m = 1; m <= maxMonth; m++) {
    let num = 0;
    let den = 0;
    for (const r of rows) {
      const row = r.res.schedule[m - 1];
      // A מענק מותנה is never repaid and costs nothing; at 0% it would read as
      // the cheapest shekel in the mix and pull the average down.
      if (!row || row.openingBalance <= 0 || isGrant(r.loan)) continue;
      // The rate the month was actually priced at — the forecast path when the
      // board runs on one, the typed rate otherwise.
      num += (r.res.rates[m - 1] ?? r.rate) * row.openingBalance;
      den += row.openingBalance;
    }
    if (den <= 0) break;
    rate.push([m, Math.round((num / den) * 100) / 100]);
  }

  // The payment, taken apart. Every nominal figure on an indexed row is its
  // real figure grown by the index to that month, so the linkage inside a
  // payment is exactly the part that grew: pay − pay/(1+i)^m. Principal and
  // interest are stated in real shekels so the three parts add back to the
  // payment — a reader summing the bar gets the number in the החזר panel.
  const yearCount = Math.ceil(maxMonth / 12);
  const years = Array.from({ length: yearCount }, (_, i) => ({
    year: i + 1,
    principal: 0,
    indexation: 0,
    interest: 0,
  }));
  for (const r of rows) {
    r.res.schedule.forEach((row, i) => {
      const y = years[Math.floor(i / 12)];
      if (!y) return;
      const factor = r.indexed ? r.res.index[i] ?? 1 : 1;
      const link = row.payment - row.payment / factor;
      y.indexation += link;
      y.principal += row.principal / factor;
      y.interest += row.interest / factor;
    });
  }
  for (const y of years) {
    y.principal = Math.round(y.principal);
    y.indexation = Math.round(y.indexation);
    y.interest = Math.round(y.interest);
  }

  const totalAt = (series: TrackSeries[], m: number) =>
    series.reduce((s, t) => s + (t.points.find((p) => p[0] === m)?.[1] ?? 0), 0);
  let peak = 0;
  for (let m = 1; m <= maxMonth; m++) peak = Math.max(peak, totalAt(payment, m));

  return {
    maxMonth,
    balance,
    payment,
    rate,
    years,
    first: totalAt(payment, 1),
    peak,
    rateNow: rate[0]?.[1] ?? 0,
    totalBalance: totalAt(balance, 0),
  };
}

/* ------------------------------------------------- one mix, as one line

   What a COMPARISON reads. The per-track stacks above answer "what is this mix
   made of"; two mixes side by side answer a different question — which one costs
   more, when — and that needs each mix as a single line on a shared axis
   (SmartNPV's מוצעת in blue against קיימת in red). */

export type MixLine = {
  maxMonth: number;
  /** [month, total payment] from month 1. */
  payment: [number, number][];
  /** [month, balance owed at month end], with month 0 = today's balance. */
  balance: [number, number][];
  /**
   * [month, %] — the mix's balance-weighted EFFECTIVE annual cost: a row's rate
   * compounded monthly, and on a linked row compounded again with the CPI
   * expected that month. That is SmartNPV's ריבית ממוצעת (within 0.01% on the
   * reference board), and it is the honest one to compare: a צמודה row at 2.4%
   * is not cheaper than a לא צמודה one at 4.4% when CPI runs at 2%.
   */
  rate: [number, number][];
  /** Per year: what the mix pays above principal — interest plus linkage. */
  yearCost: number[];
  /** The same added up to the end of each month (index 0 is month 1). */
  costTo: number[];
  totalPaid: number;
  principal: number;
};

export function buildMixLine(loans: ImportedLoan[], assume: Assume): MixLine | null {
  const priced = loans.filter((l) => (Number(l.amount) || 0) > 0 && (Number(l.months) || 0) > 0);
  if (!priced.length) return null;
  const econ = asEcon(assume);
  const rows = priced.map((l) => ({ l, res: priceLoan(l, econ), linked: isIndexedPath(Number(l.path_id)) }));
  const maxMonth = rows.reduce((m, r) => Math.max(m, r.res.schedule.length), 0);
  if (!maxMonth) return null;

  const payment: [number, number][] = [];
  const balance: [number, number][] = [[0, Math.round(rows.reduce((s, r) => s + (Number(r.l.amount) || 0), 0))]];
  const rate: [number, number][] = [];
  const yearCost = Array.from({ length: Math.ceil(maxMonth / 12) }, () => 0);
  const costTo: number[] = [];
  let totalPaid = 0;

  for (let m = 1; m <= maxMonth; m++) {
    let pay = 0;
    let bal = 0;
    let num = 0;
    let den = 0;
    const cpi = econ.forecast ? inflationAt(econ.forecast, m) : econ.inflation;
    for (const r of rows) {
      const row = r.res.schedule[m - 1];
      if (!row) continue;
      pay += row.payment;
      bal += row.closingBalance;
      // The month's cost on an ACCRUAL basis, as SmartNPV books it: the interest
      // plus the linkage the index added to the whole balance this month (not
      // just the linkage inside the payment). Summed over the life it is exactly
      // paid − principal; year by year it is what the year really cost.
      const grow = (r.res.index[m - 1] || 1) / (m > 1 ? r.res.index[m - 2] || 1 : 1) - 1;
      yearCost[Math.floor((m - 1) / 12)] += row.interest + row.openingBalance * grow;
      if (row.openingBalance > 0 && !isGrant(r.l)) {
        const eff = Math.pow(1 + (r.res.rates[m - 1] || 0) / 1200, 12) * (r.linked ? 1 + cpi / 100 : 1) - 1;
        num += eff * 100 * row.openingBalance;
        den += row.openingBalance;
      }
    }
    costTo.push(yearCost.reduce((s, v) => s + v, 0));
    totalPaid += pay;
    // Month 1 is the grid's figure; the life totals above stay on the schedule.
    payment.push([m, m === 1 ? rows.reduce((s, r) => s + monthOnePay(r.l, assume), 0) : Math.round(pay)]);
    balance.push([m, Math.max(0, Math.round(bal))]);
    if (den > 0) rate.push([m, Math.round((num / den) * 1000) / 1000]);
  }
  return {
    maxMonth,
    payment,
    balance,
    rate,
    yearCost: yearCost.map((v) => Math.round(v)),
    costTo,
    totalPaid,
    principal: rows.reduce((s, r) => s + (Number(r.l.amount) || 0), 0),
  };
}

