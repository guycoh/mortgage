// THE CREDIT CARDS A REPORT LISTS, AND WHICH OF THEM ARE REALLY LOANS.
//
// A דוח ריכוז נתונים files every card under one transaction type — מסגרת אשראי
// מתחדשת — whether it is the ordinary monthly bill or ₪50,000 of instalment
// credit the card company spread over four years. The import used to drop the
// whole type, so the second kind vanished from the board: a real household's
// Max card held ₪52,732 at 11–13.5% paying ₪1,394 a month, and none of it was
// in the mix or in the board's monthly total.
//
// The card list under the charts shows every card-related debt and lets the
// advisor decide; this file is the default it starts from.

import { extractLoans, type ExtractedLoan } from "@/lib/credit-parser/loan-mapping";
import type { CreditReport } from "./reader/types";
import { lenderOf } from "./lenders";

/**
 * Is this card facility an instalment loan rather than a monthly bill?
 *
 * The report has no field that says so. What it does say is how big the
 * monthly charge is against the balance: a bill asks for most of the balance
 * every month (₪10,761 against ₪11,873), credit spread into instalments asks
 * for a small slice of it (₪1,394 against ₪52,732) — and it carries interest,
 * where a bill's drawn money sits on the 0% track. Both have to hold.
 *
 * `reason` is the advisor's answer to "why is this ticked / not ticked" in the
 * list's own words, so it is written for the screen.
 */
export function loanLikeCard(l: ExtractedLoan): { ok: boolean; reason: string } {
  return instalmentCredit({
    category: l.category,
    role: l.role,
    balance: l.balance,
    overdue: l.overdue,
    payment: l.knownPayment,
    rate: Number(l.interest) || 0,
    months: Number(l.months) || 0,
  });
}

/**
 * The rule itself, on plain figures — so the board's import (ExtractedLoan) and
 * the client summary (analysis DebtLine) cannot disagree about which card is a
 * loan. `payment` is the PRINTED 201-046 only; a computed figure is not evidence.
 */
export function instalmentCredit(x: {
  category: string;
  role: "debtor" | "guarantor";
  balance: number;
  overdue: number;
  payment: number;
  rate: number;
  months: number;
}): { ok: boolean; reason: string } {
  if (x.category !== "card") return { ok: false, reason: "" };
  if (x.role === "guarantor") return { ok: false, reason: "הלקוח ערב לחוב" };
  if (x.balance <= 0) return { ok: false, reason: "אין יתרה" };
  if (x.overdue > 0) return { ok: false, reason: "בפיגור — אין לוח תשלומים מדווח" };
  if (!(x.payment > 0)) return { ok: false, reason: "לא דווח חיוב חודשי" };
  if (x.payment >= x.balance * 0.5 || x.months <= 2)
    return { ok: false, reason: "רוב היתרה נפרעת בחודש הקרוב — חיוב שוטף" };
  if (x.rate <= 0) return { ok: false, reason: "היתרה בריבית אפס" };
  return { ok: true, reason: `תשלומים בריבית — כ־${x.months} חודשים לסיום` };
}

export interface CardItem {
  /** `docKey#uid` — matches `source_refs` on the rows it became. */
  ref: string;
  /** The same, for every report that lists it: a joint debt stands in both spouses' reports. */
  refs: string[];
  /** Whose report listed it. */
  clientName: string;
  loan: ExtractedLoan;
  /** A card facility, or a loan the card company gave. */
  kind: "facility" | "loan";
  /** What the import does with it by default — the auto-selection. */
  suggested: boolean;
  reason: string;
}

export interface CardDoc {
  report: CreditReport;
  clientName: string;
  /** docKey of the report, as credit.ts builds it. */
  key: string;
}

/** One debt, however many of the loaded reports print it. */
export interface Listed {
  ref: string;
  refs: string[];
  clientName: string;
  loan: ExtractedLoan;
}

/** What does not drift between two reports of the same debt: its lender, its dates and the sum it was given for. */
function printedKey(l: ExtractedLoan): string | null {
  if (l.category !== "mortgage" && l.category !== "loan") return [lenderOf(l.source).full, l.type, l.limit, l.startDate].join("|");
  const stated = [l.startDate, l.endDate, l.origAmount > 0 ? String(Math.round(l.origAmount)) : ""];
  return stated.filter(Boolean).length < 2 ? null : [lenderOf(l.source).name, ...stated].join("|");
}

/**
 * The debts of the loaded reports, each once.
 *
 * Matched across documents only and one to one, so two look-alike accounts inside one report stay two. `rows` are the references each row
 * of the master holds: two listings the board has already folded into one row are one debt here as well. A debt that one spouse owes and
 * the other guarantees is owed, whichever report came first (the rule of mergeReportLoans).
 */
export function listedOnce(docs: CardDoc[], keep: (l: ExtractedLoan) => boolean, rows: string[][] = []): Listed[] {
  const out: (Listed & { key: string | null; from: Set<string> })[] = [];
  for (const d of docs) {
    for (const loan of extractLoans(d.report)) {
      if (!keep(loan)) continue;
      const ref = `${d.key}#${loan.uid}`;
      const key = printedKey(loan);
      const met = out.find((o) => !o.from.has(d.key) && ((key !== null && o.key === key) || rows.some((r) => r.includes(ref) && o.refs.some((x) => r.includes(x)))));
      if (!met) {
        out.push({ ref, refs: [ref], clientName: d.clientName, loan, key, from: new Set([d.key]) });
        continue;
      }
      met.from.add(d.key);
      met.refs.push(ref);
      if (d.clientName && !met.clientName.split(", ").includes(d.clientName)) met.clientName = [met.clientName, d.clientName].filter(Boolean).join(", ");
      if (met.loan.role === "guarantor" && loan.role !== "guarantor") Object.assign(met, { loan, ref });
    }
  }
  return out.map(({ ref, refs, clientName, loan }) => ({ ref, refs, clientName, loan }));
}

/**
 * Every card-related debt across the loaded reports: the card facilities
 * themselves, and the loans a card company gave (Max, Cal, Isracard), which
 * come in as ordinary loans and are listed here so the whole card picture is
 * in one place.
 */
export function cardItems(docs: CardDoc[], rows: string[][] = []): CardItem[] {
  const items: CardItem[] = [];
  const ofCards = (l: ExtractedLoan) => l.category === "card" || (l.category === "loan" && lenderOf(l.source).kind === "card");
  for (const x of listedOnce(docs, ofCards, rows)) {
    const facility = x.loan.category === "card";
    const verdict = facility ? loanLikeCard(x.loan) : { ok: true, reason: "הלוואה מחברת כרטיסי אשראי" };
    items.push({ ...x, kind: facility ? "facility" : "loan", suggested: verdict.ok, reason: verdict.reason });
  }
  // Loans first (they are already rows), then facilities biggest-first.
  items.sort(
    (a, b) =>
      Number(a.kind === "facility") - Number(b.kind === "facility") || b.loan.balance - a.loan.balance
  );
  return items;
}
