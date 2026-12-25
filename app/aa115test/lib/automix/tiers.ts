// מי ילווה ללקוח הזה, ובאיזה מחיר — the pricing tier.
//
// The BoI averages describe what a bank charges its typical borrower. Most of
// the files this board sees are not that borrower (prime + 2.25 mortgage
// tranches, all-purpose mortgages, consumer debt at 10–15%, arrears), so the
// engine first decides WHO would lend, and prices every new shekel there:
//
//   bank         market terms — the BoI system average (or the chosen bank).
//   bankPremium  a bank, at the premium THIS client was actually charged on a
//                loan of the new money's size: the amount-weighted distance of
//                their own mortgage loans of at least a third of that size from
//                what the market lent in the month each was taken, for the same
//                term on fixed tracks (BoI average-rate tables; TamInt010 /
//                Power BI per-track system rates; BIR_MRTG_99 before 2016),
//                clamped to [0.5, 2.5] pp. Evidence from the document, not a
//                rate card. Smaller loans priced high are a warning only
//                (EVENT_SHARE says why).
//   nonbank      a non-bank property-backed lender (see NONBANK).
//
// The evidence and the resolved tier are stated (pricing.tierWhy) and repeated
// on every proposal as a caveat — the advisor confirms it with a lender.

import { acceptOf, explainsGrade, type Accept, type Sign, type Year } from "./acceptance";
import { homeLateHeavy, levelOf, reasonOf, weightOf } from "./health";
import { ARREARS_BUCKET, recordOf, type Depth } from "./record";
import type { TrackKey } from "@/app/aa107test/lib/market";
import type { Analysis } from "@/app/aa115test/_102/lib/analysis";
import { lenderOf } from "@/app/aa115test/_102/lib/lenders";
import { isNonbankLender } from "../nonbank";
import { parseDate } from "@/app/aa115test/_102/lib/dates";
import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import type { ClientProfile, PricingTier } from "./types";
import history from "./history.json";
import { SOURCES, typicalOf, typicalHigh, ltvAtAge, isSenior, type Product } from "./lender-book";
import { LENDERS } from "./said";
import { averageRateIn } from "./fees";
import { APPROVALS, approvedPrice } from "./approvals";
import { asStated } from "./policies";

/** BoI effective ("adjusted") annual → nominal annual, monthly payments. */
const nominalOf = (eff: number) => (Math.pow(1 + eff / 100, 1 / 12) - 1) * 1200;

/**
 * Non-bank property-backed lending — ESTIMATES from the lenders' own published
 * pools (research-tiers notes):
 *   · Mimun Yashir Mortgages, the largest (Midroog Series 5 pool report,
 *     10/11/2026): 81.7% fixed CPI-linked, 18.3% variable on the BoI rate;
 *     weighted rate 7.4% (real on the linked part); LTV ≤ 80%, average 64%;
 *     terms to 30 years. Nominal average 8.5–9% (State Comptroller, Q2 2025),
 *     9.2% (Bizportal, 03/2026).
 *   · Opening fees 0.5–1% (Comptroller, with Capital Market Authority data;
 *     banks are capped at ₪360). Legal ceiling BoI + 15pp.
 * So: ק"צ at 7.40%, variable at prime + 4.00 (= 8.75% today, the middle of the
 * 8.5–9% nominal range), 30 years, 1% opening fee.
 *
 * Directive 329 does not bind non-banks: circular ח-06-2852 (30/06/2026) is
 * addressed to banking corporations and stablecoin payment licensees only
 * (https://boi.org.il/media/hjrlkrse/h2852.pdf). A non-bank mix is held to the
 * law that does bind its lender (חוק אשראי הוגן, index.ts FAIR_CREDIT) and to
 * the lender's own policy (NONBANK_LTV); the engine's practice guardrails
 * (linked share, tranche count) still apply.
 */
export const NONBANK = {
  primeMargin: 4,
  kzRate: 7.4,
  maxYears: 30,
  openingFee: 0.01,
  tracks: ["prime", "kz"] as TrackKey[],
  source: "Midroog, Mimun Yashir Mortgages Series 5 pool report 10/11/2026; State Comptroller 2025; Bizportal 03/2026",
};

/**
 * The non-bank price ladder by the client's grade (research-nonbank-distress §1).
 * No lender, rating agency or regulator publishes prices by borrower grade (the
 * Capital Market Authority declined to publish non-bank rates because the
 * borrowers are often "לווים שסורבו במערכת הבנקאית": State Comptroller, June
 * 2026, non-bank chapter,
 * https://library.mevaker.gov.il/sites/DigitalLibrary/Documents/2026/Economic-Report/2026-Economic-Report-201.pdf),
 * so the ladder is SPREADS OVER GRADE A, anchored on the few published prices:
 *
 *   A  +0.0  clean borrower choosing a non-bank: Mimun Yashir, "about 7.5%" vs
 *            banks' "about 5% linked" (CEO, Nadlan Center 23/06/2026,
 *            https://www.nadlancenter.co.il/article/14773); average lending rate
 *            8.5–9% (Comptroller); variable P+4.2 in 2024 (Bizportal 24/03/2025).
 *   B  +1.5  refused by a bank or debt past its term (a non-bank mortgage
 *            alone is no longer one: resolveTierCore, 2026-12-19): Meitav Mimun's published floor for borrowers who do not meet
 *            bank underwriting is prime + 5.5 (https://www.meitav.co.il/loans/),
 *            and the one printed ladder puts a "medium" borrower (past
 *            enforcement, liens) 1–2 points over a good one (Calcalist
 *            advertorial 03/08/2021, https://www.calcalist.co.il/article/h1fmsvljk;
 *            UNVERIFIED, used as a spread only). Its midpoint is Meitav's floor.
 *   C  +3.0  arrears now or an open enforcement file: the same advertorial's
 *            "bad" borrower (restricted account, enforcement, bankruptcy), 2–4
 *            points over a good one; inside Meitav's P+5.5 to P+10.5.
 *   D  +6.5  in insolvency or bankruptcy proceedings: no lender was found that
 *            offers this; priced at the TOP of the only published range for
 *            borrowers banks refuse (Meitav, prime + 10.5). The law's ceiling
 *            stops it (index.ts FAIR_CREDIT), and any credit needs the
 *            Official Receiver's approval (Insolvency Law §123).
 *
 * Second lien behind a bank mortgage: +1.5, an ESTIMATE. No lender publishes
 * the premium; Mimun Yashir's all-second-lien Series 4 pays its senior notes
 * 7.00% linked or BoI + 5.50 with positive excess spread (S&P Maalot final
 * rating 12/07/2026, https://www.maalot.co.il/Publications/5049/FRDir20260712085550.pdf),
 * which puts its loans above grade A's 7.40% / P+4.00; the research reads the
 * gap at 1.5–2.5 points and the low end is used. S&P assumes about 3.2 times
 * the default frequency of a first-lien pool, so the estimate is not generous.
 *
 * Opening fee 1% at every grade: the Comptroller found 1% at one lender and
 * 0.5% capped at ₪25,000 at another; the higher is used. It replaces the bank
 * file fee (the ₪360 cap binds non-banks only on sole-home purchase loans) and
 * counts inside the Fair Credit cost ceiling.
 */
export const LADDER_SPREAD: Record<Grade, number> = { A: 0, B: 1.5, C: 3, D: 6.5 };
export const SECOND_LIEN_SPREAD = 1.5;
/** What the price is asked for. (The client's own level and its reasons are health.ts; a grade is a price step and is not shown as one.) */
export const GRADE_LABEL: Record<Grade, string> = { A: "לקוח תקין", B: "לקוח עם הערות בדוח", C: "לקוח עם פיגור, תיק פתוח או הגבלה היום", D: "לקוח בהליך חדלות פירעון" };
export const LADDER: Record<Grade, { primeMargin: number; kzRate: number; secondLien: number; openingFee: number; label: string }> = Object.fromEntries(
  (["A", "B", "C", "D"] as Grade[]).map((g) => [
    g,
    { primeMargin: NONBANK.primeMargin + LADDER_SPREAD[g], kzRate: NONBANK.kzRate + LADDER_SPREAD[g], secondLien: SECOND_LIEN_SPREAD, openingFee: NONBANK.openingFee, label: GRADE_LABEL[g] },
  ])
) as never;

/** The grade's price in one sentence, for pricing.tierWhy. */
export function gradeWords(grade: Grade): string {
  const g = LADDER[grade];
  return `המחיר ל${g.label}: פריים ועוד ${g.primeMargin.toFixed(2)} וק"צ ${g.kzRate.toFixed(2)}% בשעבוד ראשון, ועוד ${g.secondLien.toFixed(2)} נק׳ בשעבוד שני (הערכה).`;
}

/**
 * A non-bank lender's own LTV policy — no law sets one (the CMA has no numeric
 * cap; circular 2020-10-4 forbids lending on collateral alone and requires
 * verified income). First lien: Mimun Yashir lends to 80% (CEO 06/2026; S&P
 * Maalot: original LTV up to 80% in its underwriting). First + second combined:
 * the all-second-lien Series 4 pool's underwriting cap is 80% including the
 * prior-ranking balance (S&P Maalot 12/07/2026; average 67%). Now-On's 85%
 * (secondary) and the Comptroller's "in practice up to about 90%" are higher;
 * the published underwriting cap is used.
 */
export const NONBANK_LTV = { first: 0.8, combined: 0.8 };

/**
 * THE OFFICE'S OWN LENDER TABLE (owner, 2026-12-02: "make use of this chart as well and the data"): the
 * גופי מימון table the sales desk and /funding_bodies read (Supabase hacamm_funding_tracks), snapshotted by
 * scripts/refresh-nonbank-lenders.mts (the live engine's snapshot; /aa111test reads lender-book.ts, below). Per lender and lien it states the lowest rate the lender quotes
 * (ריבית מינימום), its LTV, age, term and file-fee limits, and whether it takes complex clients. Where a
 * lender fits the client, it replaces the market estimate above, and the offer names it.
 *
 * A floor is the best client's price, not this client's. The step from floor to a typical price is read
 * where both are known: Mimun Yashir's floor here is 5.6% and its typical first-lien price is the 7.4% the
 * ladder was built on (Midroog pool report; the CEO's "about 7.5%"), so FLOOR_TO_TYPICAL = 1.8 points, and
 * the grade's spread (LADDER_SPREAD) is added on top of that, as on the ladder. The lien is in the floor
 * itself (each lender states its second-lien floor), so SECOND_LIEN_SPREAD is not added again.
 * Checked 2026-12-02 against Mimun Yashir's own reported averages (Globes, as cited by shakoof.org.il): fixed
 * CPI-linked 7.47% in Q1 2026 (8.29% in 2024), prime 9.6% (10.24%). 7.47 − 5.6 = 1.87 points, over a book of
 * first AND second liens and before the rate cuts that followed: 1.8 on the first-lien floor is at or slightly
 * above the market, and the second-lien floor + 1.8 (9.3%) above the book's average, so non-bank offers are
 * priced on the cautious side. Prime: 9.6% is about prime + 4 at Q1 2026 rates, NONBANK.primeMargin.
 * Credito's pool (S&P Maalot, 21/01/2026) is all fixed CPI-linked, 90.5% first lien, OLTV 50.65%; no average
 * rate is published there.
 *
 * Who takes whom: grade A any lender; grades B and C only a lender marked for complex clients
 * (לקוחות מורכבים); grade D none (credit in insolvency needs the trustee). No lender in the table is
 * marked for restricted clients (לקוחות מוגבלים).
 */
/**
 * /aa111test (owner, 2026-12-12): the office table above, merged with the two Excels the owner gave, is THE LENDER
 * BOOK (lender-book.ts): one product per lender, lien and use, every figure with its cell. A lender is a product of
 * the book; the solver builds on its long-term products (and, from the age a senior product starts, on that one),
 * never on a bridge.
 */
export type LenderTrack = Product;
/** A product of the book under what the office's approvals show of it (approvals.ts): the age at the end and the payment share, where two households or more went past the table's. */
const asApproved = (p: Product): Product => {
  const a = APPROVALS.lenders[p.key];
  if (!a) return p;
  return { ...p, ageEnd: a.ageEnd !== undefined ? Math.max(a.ageEnd, p.ageEnd ?? 0) : p.ageEnd, pti: a.pti !== undefined ? Math.max(a.pti, p.pti ?? 0) : p.pti };
};
export const NONBANK_LENDERS = {
  asOf: "2026-12-12",
  source: "ספר גופי המימון: טבלת המשרד (09–11/2026), השוואה בין גופים חוץ בנקאיים, משכנתא לגיל השלישי",
  /** What the optimizer may lend from: non-bank long-term products for money against an owned home, and senior products that amortize. */
  tracks: LENDERS.filter((p) => p.kind !== "bank" && p.purpose === "any" && (p.use === "long" || (isSenior(p) && p.amortizes))).map(asApproved),
  /** Every senior product, banks' included (the senior block of the result). */
  senior: LENDERS.filter(isSenior),
  bridges: LENDERS.filter((p) => p.use === "bridge"),
};
/** The age reverse mortgages start at in Israel where a lender states none (the market's common floor). */
export const REVERSE_MIN_AGE = 60;
/** The office table's step from floor to typical (lender-book.ts SOURCES.office). */
export const FLOOR_TO_TYPICAL = SOURCES.office.step.fixed;
/** The market practice for the borrower's age at a loan's end where a lender states none (index.ts AGE_AT_END). */
export const MARKET_AGE_END = 80;
/** Israel's VAT from 01/2025, on a fee quoted "plus VAT". */
export const VAT = 0.18;
export type QuoteTrack = "prime" | "kz" | "klz";
const firstOf = (t: Product): Product | undefined => LENDERS.find((p) => p.lender === t.lender && p.lien === "first" && p.use === t.use && p.purpose === t.purpose);
/** The add a second-lien product carries over its lender's first lien on a track it does not quote (Product.secondAdd). */
function secondGap(t: Product): number {
  if (t.secondAdd) return t.secondAdd.v;
  const f = firstOf(t);
  if (t.quote.kz && f?.quote.kz) return Math.max(0, typicalOf(t.quote.kz, "kz") - typicalOf(f.quote.kz, "kz"));
  return SECOND_LIEN_SPREAD;
}
/** A lender's typical price on a track for a good client (prime: the margin): its own quote, or a second lien's first-lien quote and gap. null = not quoted. */
export function quoteOf(t: Product, track: QuoteTrack): { typical: number; borrowed: boolean } | null {
  const own = t.quote[track];
  if (own) return { typical: typicalOf(own, track), borrowed: false };
  // Borrowed only where the data states the second lien as an add over the first (פמה, קרדיט 360): weCheck's
  // second lien is its own ק"צ product, and now on's second-lien prime is stated nowhere (Astra review 2, N04).
  if (t.lien === "second" && t.secondAdd) {
    const f = firstOf(t)?.quote[track];
    if (f) return { typical: typicalOf(f, track) + secondGap(t), borrowed: true };
  }
  return null;
}
/**
 * The tracks a lender writes in a mix. Exactly its stated ones (Tarya); else the tracks it quotes, when it quotes two
 * or more (freesbe: ק"צ and קל"צ, no prime: a mix there carries no prime the lender never priced); else its one quoted
 * track beside the non-bank menu's other (prime or ק"צ), priced on the ladder as before the book, since a mix needs two.
 */
export function lenderTracks(t: Product | null): TrackKey[] {
  if (!t) return NONBANK.tracks;
  if (t.onlyTracks?.length) return t.onlyTracks as TrackKey[];
  const quoted = (["prime", "kz", "klz"] as QuoteTrack[]).filter((k) => quoteOf(t, k) || approvedOf(t, k)?.from === "own");
  if (quoted.length >= 2) return quoted;
  return Array.from(new Set([...NONBANK.tracks, ...quoted]));
}
/** A lender's price for this client's grade on a track, %: its quote's typical price and the grade's spread. null = the lender quotes none (the ladder prices it). */
export function lenderTrackRate(t: Product, track: QuoteTrack, client: Grade, prime: number): number | null {
  const a = approvedOf(t, track);
  // (Past the lender's usual share of the income its price is another one, dearer, and was not said: the next grade's, policies.ts beyond.)
  const grade = t.dear ? NEXT_GRADE[client] : client;
  const base = track === "prime" ? prime : 0;
  // Grade A at the middle approval, B at the dear end of them, C and D the ladder's own steps above B.
  if (a) return base + (grade === "A" ? a.mid : a.high + (LADDER_SPREAD[grade] - LADDER_SPREAD.B));
  const qt = quoteOf(t, track);
  if (!qt) return null;
  // (What the lender itself says it asks of a client who is not clean, said.ts, where it says so.)
  const high = grade === "A" ? null : typicalHigh(t.quote[track], track);
  return base + (high === null ? qt.typical + LADDER_SPREAD[grade] : high + (LADDER_SPREAD[grade] - LADDER_SPREAD.B));
}
const NEXT_GRADE: Record<Grade, Grade> = { A: "B", B: "C", C: "C", D: "D" };
/** What the office's approvals say of this product on this track (approvals.ts). A senior product is priced by its own table. */
export function approvedOf(t: Product, track: QuoteTrack): ReturnType<typeof approvedPrice> {
  if (t.use !== "long" || t.purpose !== "any") return null;
  if (t.onlyTracks?.length && !(t.onlyTracks as string[]).includes(track)) return null;
  return approvedPrice(t.key, t.kind, t.lien, track, quoteOf(t, track)?.typical ?? null, (t as Product & { atLtv?: number | null }).atLtv ?? null, t.quote[track]?.from === "said" ? { v: t.quote[track]!.v, high: typicalHigh(t.quote[track], track) } : null);
}
/** A lender's price for this client's grade, on ק"צ (the ladder's where it quotes none). */
export function lenderRate(t: LenderTrack, grade: Grade): number {
  return lenderTrackRate(t, "kz", grade, 0) ?? NONBANK.kzRate + LADDER_SPREAD[grade] + (t.lien === "second" ? SECOND_LIEN_SPREAD : 0);
}
/** The share a lender charges to open the file, for an amount: percent, fixed, floor and cap, VAT where quoted "plus VAT"; unknown = the 1% estimate. */
export function lenderFee(t: LenderTrack | null, amount: number): number {
  if (!t || (t.fee.pct === null && t.fee.nis === null)) return NONBANK.openingFee;
  if (!(amount > 0)) return 0;
  let nis = ((t.fee.pct ?? 0) / 100) * amount + (t.fee.nis ?? 0);
  if (t.fee.minNis) nis = Math.max(nis, t.fee.minNis);
  if (t.fee.maxNis) nis = Math.min(nis, t.fee.maxNis);
  if (t.fee.vat) nis *= 1 + VAT;
  return nis / amount;
}
/** The percent part of a lender's file fee, as a share of the money that moves (a cap folded in at the asked amount), VAT where quoted "plus VAT". */
export function lenderPctFee(t: LenderTrack | null, amount: number): number {
  if (!t || (t.fee.pct === null && t.fee.nis === null)) return NONBANK.openingFee;
  let share = (t.fee.pct ?? 0) / 100;
  if (t.fee.maxNis && amount > 0) share = Math.min(share, t.fee.maxNis / amount);
  return share * (t.fee.vat ? 1 + VAT : 1);
}
/** The fixed part, ₪, charged once with the file: a stated fixed fee, and a minimum's top-up over the percent at the asked amount. */
export function lenderFixedFee(t: LenderTrack | null, amount: number): number {
  if (!t || (t.fee.pct === null && t.fee.nis === null)) return 0;
  let nis = t.fee.nis ?? 0;
  if (t.fee.minNis) nis += Math.max(0, t.fee.minNis - ((t.fee.pct ?? 0) / 100) * Math.max(0, amount));
  return Math.round(nis * (t.fee.vat ? 1 + VAT : 1));
}
/** The age a lender's loan ends by for this client: its own, a senior product's (lender-book.ts SENIOR_AGE_END), else the market's. */
export function lenderAgeEnd(t: Product | null): number {
  return t?.ageEnd ?? MARKET_AGE_END;
}
/** The longest term a lender gives this client: its own cap, the engine's 30-year menu, and the age at the loan's end. */
export function lenderYears(t: LenderTrack, age: number | null): number {
  return Math.min(t.years ?? 30, 30, age ? lenderAgeEnd(t) - age : 30);
}
/** The LTV a lender gives this client, as a share: a senior product's by age, else its own. null = not stated. */
export function lenderLtv(t: Product, age: number | null): number | null {
  if (isSenior(t)) {
    const x = age ? ltvAtAge(t, age) : null;
    return x === null ? null : x / 100;
  }
  return t.ltv === null ? null : t.ltv / 100;
}
/** Who a grade can borrow from: A anyone; B and C a lender that reviews red indicators or takes refused borrowers; D no one. */
export const acceptsGrade = (t: Product, grade: Grade) => grade === "A" || ((grade === "B" || grade === "C") && t.accepts !== "green");
/**
 * The same question asked of what lenders did (owner, 2026-12-22). The book marks a lender that reviews red indicators;
 * for the rest it says nothing, and "green" was the engine's own reading of that silence: it closed מימון ישיר to every
 * client with a mark, while the office's cases show it approving such clients again and again. So a lender the book is
 * silent on is open to a marked client when its own answers say it takes clients with these marks, and a lender the book
 * marks for red stays open unless its answers show it does not. A lender that STATES green only (stated: true) stays shut.
 */
export function takesClient(t: Product, grade: Grade, accept: Accept, heavyPast = false, like: Accept[] = []): boolean {
  // (Old marks shut nobody but a lender that states it takes a clean indicator alone: the indicator looks back further than a year.)
  if (grade === "A") return !(heavyPast && t.accepts === "green" && t.src?.accepts);
  if (grade === "D") return false;
  // (Nothing the evidence knows a mark for, as a loan past its term: by the heavier case it is a lighter one of.)
  if (!accept.signs.length) return acceptsGrade(t, grade) || (like.length > 0 && like.every((x) => takesClient(t, grade, x)));
  if (t.accepts !== "green") return !accept.refuses;
  if (t.src?.accepts) return false;
  return explainsGrade(accept.signs, grade) && accept.level !== "unlikely" && !accept.refuses && accept.enough;
}
/** This lender's answers to the heavier cases (record.ts ClientRecord.like). */
export const likeOf = (t: Product, like: Sign[] | undefined, lien: "first" | "second"): Accept[] => (like ?? []).map((k) => acceptOf(t, [k], { lien, arrears: ARREARS_BUCKET }));
/** Approvals with every one of the client's marks before a lender the book is silent on opens for them. */
export const EVIDENCE_MIN = 3;
/**
 * What a harder approval is worth in price, points of rate: a lender likely to refuse costs a round of appraisal, time and
 * another request on the report. It orders the lenders that are tried; the price the client sees is untouched.
 */
export const acceptPoints = (a: Accept) => (a.level === "likely" ? 0 : a.level === "case" ? 0.35 : 1);

export type LenderAsk = {
  grade: Grade;
  lien: "first" | "second";
  /** On the lien's own measure: a first lien everything moved to it, a second lien first and second together. */
  ltv: number | null;
  /** The money this lender would lend. */
  amount: number;
  age: number | null;
  fullYears: number;
  /** The least this structure can lend: a first lien repays the whole mortgage. Absent: any part of `amount`. */
  least?: number;
  /** The property's value (minimum-value rules). null = unknown. */
  value: number | null;
  /** The client's payment-to-income today (housing payments / income), when income is known: ranks lenders with a looser PTI cap first when it is high. */
  ptiToday?: number | null;
  /** The prime rate the prime quotes sit on (the ranking's blended price). */
  prime: number;
  /**
   * The share of the money its file fee may take before the one-off costs' gate (rules.ts REFI_COST_MAX) refuses
   * the answer: 5% less the structure's setup costs. null = no gate (the override). Not a refusal here: a refinance
   * that plainly pays for its costs passes the gate anyway (index.ts COST_EARNED).
   */
  costRoom?: number | null;
  /** The marks on the client's report (acceptance.ts signsOf). */
  signs?: Sign[];
  /** The report's last year (acceptance.ts yearOf). */
  year?: Year | null;
  /** How much of each mark, and how long ago (acceptance.ts sizeOfMarks): a lender's own limits are on these. */
  depth?: Depth;
  /**
   * For the גופי מימון lists that hold the loans: the mortgage on the home, before any of them. A lender whose share of the
   * home does not hold them all is then said to take part of them, where there is room for a loan of its size: that is what
   * the mixes do. Absent: all or nothing, as a solve asks.
   */
  ahead?: number;
  /** Old and heavy marks on a client who has none now (record.ts heavyPast). */
  heavyPast?: boolean;
  /** What counts against the client and is no mark (record.ts ClientRecord.like). */
  like?: Sign[];
  /** A second lien behind a mortgage that stays, or partly stays, at a non-bank lender (policies.ts). */
  behindNonbank?: boolean;
  /**
   * A loan on one track can stand here. A lender of prime alone (אמפא, BTB, Tarya, ווי צ'ק) cannot write a whole mortgage
   * under the two-thirds a track is held to (rules.ts TRACK_SHARE_MAX). Beside a mortgage that stays it can: the rule is
   * on all the property's credit, and the solve holds it there. So can the lowest payment at a non-bank lender, which is
   * not held to it (index.ts shareCap).
   */
  oneTrack?: boolean;
};
export type LenderFit = {
  product: Product;
  ok: boolean;
  /** The first rule that leaves it out (null when it fits). */
  why: string | null;
  /** Typical prices for this client, %. */
  rates: Partial<Record<QuoteTrack, number>>;
  /** A track it lends on and quotes no price for: the market's, which the ranking price below rests on too. For the pane. */
  guess: Partial<Record<QuoteTrack, number>>;
  /** The price the ranking reads: two thirds at its cheapest track and a third at the next (prime at today's prime), plus the file fee over FEE_YEARS. */
  allIn: number;
  years: number;
  ltvCap: number | null;
  fee: number;
  /** What the fit rests on that the advisor has not typed (value, age): the lender is counted, on that condition. */
  conditional: string[];
  /** How likely this lender is to take this client, by what it did with others like them (acceptance.ts). */
  accept: Accept;
  /** Left out for want of anything known of it with such a client, and over nothing else. */
  unsure?: true;
  /** Its share of the home does not hold all the loans: it takes part of them (LenderAsk.ahead). */
  part?: true;
};
/** Room for less than this is no loan worth opening a file for. */
const PART_LEAST = 50_000;
const nisK = (x: number) => `₪${Math.round(x).toLocaleString("en-US")}`;
const pctW = (x: number) => `${Math.round(x * 1000) / 10}%`;
/** A share just past its limit is never written as the limit itself. */
const pastW = (x: number, cap: number) => (pctW(x) === pctW(cap) ? `${Math.floor(cap * 1000 + 1.000001) / 10}%` : pctW(x));
/**
 * Every product of the lien that the optimizer could build on, each with the first rule of the book that leaves it
 * out for this client, in the book's own order of questions: who it lends to, what for, from what age, how much,
 * on what value, up to what share, for how long. The fitting ones are ranked by their blended all-in price.
 */
export function lenderFit(o: LenderAsk): LenderFit[] {
  const out: LenderFit[] = [];
  for (const product of NONBANK_LENDERS.tracks) {
    if (product.lien !== o.lien) continue;
    // (Where it takes part of the loans, it is asked and priced at the share it reaches: its own limit.)
    const book = lenderLtv(product, o.age);
    const q = o.ahead !== undefined && o.value && o.ltv !== null && book !== null && o.ltv > book ? { ...o, ltv: book } : o;
    // (A lender that prices loans above a share of the home apart is asked at this client's share: approvals.ts LTV_STEP.)
    const asked = q.ltv !== null && APPROVALS.lenders[product.key]?.kz?.over ? { ...product, atLtv: q.ltv } : product;
    // What the lender says today, where it differs from its table: its limits for this client, or a refusal (policies.ts).
    for (const { product: t, no } of asStated(asked, q)) {
      const years = lenderYears(t, o.age);
      const ltvCap = lenderLtv(t, o.age);
      const fee = lenderFee(t, o.amount);
      const rates: Partial<Record<QuoteTrack, number>> = {};
      for (const k of ["prime", "kz", "klz"] as QuoteTrack[]) {
        const r = lenderTrackRate(t, k, o.grade === "D" ? "C" : o.grade, o.prime);
        if (r !== null) rates[k] = Math.round(r * 100) / 100;
      }
      // The blend: its own tracks; an unquoted prime or ק"צ at the ladder (what the line will carry).
      const g = o.grade === "D" ? "C" : o.grade;
      const blend = lenderTracks(t)
        .filter((k) => k === "prime" || k === "kz" || k === "klz")
        .map((k) => rates[k as QuoteTrack] ?? (k === "prime" ? o.prime + NONBANK.primeMargin + LADDER_SPREAD[g] : NONBANK.kzRate + LADDER_SPREAD[g]) + (o.lien === "second" && rates[k as QuoteTrack] === undefined ? SECOND_LIEN_SPREAD : 0));
      // The cheapest mix a lender allows, as the engine builds it: at most two thirds on one track, so two thirds at its
      // cheapest track and a third at the next (a dear third track it quotes is never forced on the mix, and averaging
      // it in ranked קרדיט 360 below lenders it beats).
      // (CPI-linked ק"צ is held to a third of the property's credit, rules.ts LINKED_MAX: cheapest or not, it weighs a third.)
      const tracksHere = lenderTracks(t).filter((k) => k === "prime" || k === "kz" || k === "klz");
      const priced = tracksHere.map((k, i) => ({ k, r: blend[i] })).sort((a, b) => a.r - b.r);
      const mixRate = priced.length > 1 ? (priced[0].k === "kz" ? (1 / 3) * priced[0].r + (2 / 3) * priced[1].r : (2 / 3) * priced[0].r + (1 / 3) * priced[1].r) : priced[0]?.r ?? 0;
      const allIn = mixRate + (100 * fee) / FEE_YEARS;
      const guess: LenderFit["guess"] = {};
      tracksHere.forEach((k, i) => rates[k as QuoteTrack] === undefined && (guess[k as QuoteTrack] = Math.round(blend[i] * 100) / 100));
      const accept = acceptOf(t, o.signs ?? [], { lien: o.lien, arrears: o.year?.arrears, depth: o.depth });
      const room = o.ahead !== undefined && o.value && ltvCap !== null ? ltvCap * o.value - o.ahead : 0;
      const over = ltvCap !== null && o.ltv !== null && o.ltv > ltvCap + 1e-9;
      const partly = over && room >= Math.max(PART_LEAST, o.lien === "second" ? t.minAmount ?? 0 : 0) && (o.lien === "second" || ltvCap! * o.value! >= (t.minAmount ?? 0));
      let unsure = null as string | null;
      const why = ((): string | null => {
        if (o.grade === "D") return "הליך חדלות פירעון: אשראי חדש רק באישור הנאמן או בית המשפט";
        // (Said before the evidence: the lender's own rule is an answer, where the evidence may only be אולי.)
        if (no) return no;
        if (accept.rule) return /^רק /.test(accept.rule) ? `מקבל ${accept.rule}` : `לא מתאים: ${accept.rule}`;
        if (!takesClient(t, o.grade, accept, o.heavyPast, likeOf(t, o.like, o.lien))) {
          if (t.src?.accepts && t.accepts === "green") return "מלווה רק לקוחות עם חיווי תקין";
          if (!accept.why) return "מלווה רק לקוחות עם חיווי תקין";
          // (Past the lender's own limit, where nothing more is known: the limit says it.)
          if (accept.over) return accept.overWhy ?? `מקבל ${accept.over}`;
          if (accept.refuses || (accept.level === "unlikely" && !accept.marks[0].thin)) return accept.why;
          // (The grade comes from something the evidence does not cover: said as that, not by another mark's approvals.)
          // (Said last: where the home, the sum or the age stops it too, that is the answer.)
          unsure = !explainsGrade(accept.signs, o.grade) ? "אין לנו מספיק מידע על המלווה עם בעיה כזו בדוח" : `אין לנו מספיק מידע על המלווה במצב הזה: ${accept.fewWhy ?? accept.why}`;
        }
        if (isOneTrack(t) && !o.oneTrack) return "מסלול אחד בלבד (עוגן פריים), והתמהיל בנוי על שני מסלולים לפחות: עד שני שלישים במסלול אחד";
        if (isSenior(t)) {
          if (!o.age) return `משכנתא לגיל השלישי מגיל ${t.minAge}: גיל הלווה לא הוזן`;
          if (o.age < (t.minAge ?? 0)) return `משכנתא לגיל השלישי, מגיל ${t.minAge}`;
        }
        if (t.minAmount && o.amount < t.minAmount) return `הלוואה מינימלית ${nisK(t.minAmount)}`;
        // A second lien folds the loans worth folding, often fewer than all: its maximum is checked on the line (checksOf).
        if (t.maxAmount && o.amount > t.maxAmount && o.lien === "first") return `הלוואה מרבית ${nisK(t.maxAmount)}`;
        if (t.minValue && o.value !== null && o.value < t.minValue) return `שווי נכס מינימלי ${nisK(t.minValue)}`;
        // (A first lien's other loans may stay where they are: under its second limit the lender is asked for what must move.)
        const asks = t.also && !t.dear && o.lien === "first" && o.least && o.value ? Math.min(o.ltv ?? Infinity, (o.least / o.value) * 1.01) : o.ltv;
        if (!partly && ltvCap !== null && asks !== null && asks > ltvCap + 1e-9) return `שיעור מימון ${pastW(o.ltv ?? asks, ltvCap)}, מעל ${pctW(ltvCap)}${t.lien === "second" ? " (שני השעבודים יחד)" : ""}${isSenior(t) ? ` בגיל ${o.age}` : ""}`;
        // Prime and קל"צ open at 4 years, ק"צ at 5 (rules.ts MIN_YEARS): at 4 a prime-and-ק"צ lender has one track left.
        if (years < 4 || (years < 5 && !quoteOf(t, "klz"))) return o.age ? `גיל ${o.age}, והמלווה מלווה עד גיל ${lenderAgeEnd(t)} בסיום` : "תקופה קצרה מ-5 שנים";
        return unsure;
      })();
      const conditional = [
        o.value === null && (t.minValue || ltvCap !== null) ? "שווי הנכס לא הוזן" : null,
        // Every lender: one that states no age at the end is read at the market's 80 (Astra review 2, F12).
        o.age === null ? "גיל הלווה לא הוזן" : null,
        // A restricted account: few lenders are known to take one, and each decides by why and until when.
        o.signs?.includes("res") && !accept.marks.find((m) => m.sign === "res" && !m.thin && m.p >= 0.55) ? "חשבון מוגבל: לשאול את המלווה לפני שמגישים" : null,
        // A second lien lends the loans worth folding: above its maximum, part of them (Astra review 2, N08).
        partly || (o.lien === "second" && t.maxAmount && o.amount > t.maxAmount) ? `חלק מההלוואות בלבד, עד ${nisK(Math.min(partly ? room : Infinity, o.lien === "second" ? t.maxAmount ?? Infinity : Infinity))}` : null,
      ].filter((x): x is string => !!x);
      out.push({ product: t, ok: !why, why, rates, guess, allIn: Math.round(allIn * 100) / 100, years, ltvCap, fee, conditional, accept, ...(why && why === unsure ? { unsure: true as const } : {}), ...(partly && !why ? { part: true as const } : {}) });
    }
  }
  return out.sort((a, b) => Number(b.ok) - Number(a.ok) || a.allIn + acceptPoints(a.accept) - (b.allIn + acceptPoints(b.accept)) || b.years - a.years);
}
/**
 * The lenders of the book that would lend this client on this lien and that no other of them beats on every term
 * (dominates), each solved in full, in this order where more than MAX_PICKS are left: the cheapest
 * all in (its tracks' typical prices and the file fee spread over FEE_YEARS; a 3.5% fee and ₪3,000 on a ₪140k loan
 * outweigh half a point of rate, and failed r04's 5% setup gate), then, where the client's payment-to-income is
 * already above some fitting lender's own cap, the cheapest whose cap is looser (40% lenders cannot write what a 50%
 * one can), else the lowest ק"צ, and, when those cap the term below `fullYears`, the cheapest that lends the full
 * term. Empty: no lender in the book fits.
 */
export const FEE_YEARS = 5;
/**
 * Can lender `b` write every loan `a` can, for no more? Then `a` is never the answer, whatever the goal: any mix at `a`
 * is open at `b` with each rate and the fee no higher. Every term the solve reads is compared: each track `a` writes,
 * its term (a track's own age at the end too), the file fee at any part of the money, the loan's size, the share of
 * the home and of the income. Not a score: a lender is left out only when this holds on all of them.
 */
function dominates(b: LenderFit, a: LenderFit, o: LenderAsk): boolean {
  // (Nor by a lender less likely to take the client: a cheaper offer that is refused is no offer.)
  if (acceptPoints(b.accept) > acceptPoints(a.accept)) return false;
  const tracksB = new Set(lenderTracks(b.product));
  for (const k of lenderTracks(a.product)) {
    if (!tracksB.has(k)) return false;
    const [rb, ra] = [b.rates[k as QuoteTrack], a.rates[k as QuoteTrack]];
    // (A track a lender does not quote is priced on the ladder, the same at both: only a quote can be compared to it.)
    if (ra === undefined ? rb !== undefined : rb === undefined || rb > ra + 1e-9) return false;
    const end = (f: LenderFit) => (o.age ? f.product.trackAgeEnd?.[k as QuoteTrack] ?? Infinity : Infinity);
    if (end(b) < end(a)) return false;
  }
  // (A minimum under what the structure lends in any case binds no loan here.)
  const least = Math.min(o.least ?? 0, o.amount);
  const size = (f: LenderFit) => [(f.product.minAmount ?? 0) <= least ? 0 : f.product.minAmount!, f.product.maxAmount ?? Infinity];
  // (A maximum counts up to the money asked for: past it, neither is ever asked for more.)
  if (b.years < a.years || size(b)[0] > size(a)[0] || size(b)[1] < Math.min(size(a)[1], 1.05 * o.amount)) return false;
  if ((b.ltvCap ?? DEFAULT_LTV) < (a.ltvCap ?? DEFAULT_LTV) - 1e-9 || (b.product.pti ?? DEFAULT_PTI) < (a.product.pti ?? DEFAULT_PTI) - 1e-9) return false;
  // (At the sums `a` lends: from its minimum, or the smallest loan a mix is built on, to all of the money asked for.)
  const from = Math.min(Math.max(size(a)[0], least, SMALLEST_LOAN), o.amount);
  return [0, 0.1, 0.3, 1].every((s) => lenderFee(b.product, from + s * (o.amount - from)) <= lenderFee(a.product, from + s * (o.amount - from)) + 1e-9);
}
/** What the solve holds a lender to where its table states none (NONBANK_LTV, rules.ts PTI_MAX). */
const DEFAULT_LTV = 0.8;
const DEFAULT_PTI = 0.5;
/** The smallest loan a mix is built on (rules.ts MIN_TRANCHE). */
const SMALLEST_LOAN = 50_000;
/** The fitting lenders no other fitting lender dominates, in the ranking's order; of two alike, the first. */
export function undominated(fit: LenderFit[], o: LenderAsk): LenderFit[] {
  return fit.filter((a, i) => !fit.some((b, j) => j !== i && dominates(b, a, o) && (!dominates(a, b, o) || j < i)));
}
/** One row a product: under its first limits where they fit, else under the second (policies.ts `also`). */
export function oneEach(fit: LenderFit[]): LenderFit[] {
  return fit.filter((f) => !fit.some((g) => g !== f && g.product.key === f.product.key && (g.ok === f.ok ? !!f.product.also : g.ok)));
}
export function lenderChoices(o: LenderAsk): LenderTrack[] {
  // Those that hold all the loans, chosen among themselves; and after them a few that take part, in nobody's place (chosen in
  // one list, a lender that took a part pushed out the one that took them all, and the saving with it: 2026-12-24).
  const fit = lenderFit(o).filter((f) => f.ok);
  const whole = choose(o, fit.filter((f) => !f.part));
  const parts = choose(o, fit.filter((f) => f.part)).filter((t) => !whole.some((w) => w.key === t.key));
  return [...whole, ...parts.slice(0, Math.max(PART_PICKS, PART_ALONE - whole.length))];
}
/** Lenders of part of the loans solved beside those that hold them all, and where hardly any does. */
export const PART_PICKS = 2;
export const PART_ALONE = 5;
function choose(o: LenderAsk, all: LenderFit[]): LenderTrack[] {
  const best = undominated(oneEach(all), o);
  // A lender of one track is solved beside the others and takes no other's place: whether one track can hold the deal is
  // known only in the solve.
  const [fit, ones] = [best.filter((f) => !isOneTrack(f.product)), best.filter((f) => isOneTrack(f.product)).slice(0, ONE_TRACK_PICKS)];
  if (!fit.length) return ones.map((f) => f.product);
  const out: LenderTrack[] = [];
  // (For a client with marks the likeliest lender is one pick more, and takes no other's place.)
  const picks = MAX_PICKS + (o.signs?.length ? 1 : 0);
  const add = (f: LenderFit | undefined) => f && out.length < picks && !out.includes(f.product) && out.push(f.product);
  // A fee the cost gate leaves no room for (BTB's 5% on a ₪189k איחוד, r04): the cheapest whose fee fits is solved too.
  const roomy = (f: LenderFit) => o.costRoom === null || o.costRoom === undefined || f.fee <= o.costRoom + 1e-9;
  // A minimum loan the איחוד may not reach: the solver moves the loans worth moving, often a fraction of them, and a
  // line under its lender's minimum is refused (r02 at 68: פמה, from ₪200,000, the only pick; the line moved less).
  const small = (f: LenderFit) => (f.product.minAmount ?? 0) <= SMALL_SHARE * o.amount;
  const capOf = (f: LenderFit) => f.product.pti ?? 0.5;
  add(fit[0]);
  // One that takes clients like this one is always among those solved (acceptance.ts), whatever it charges.
  add(fit.find((f) => f.accept.level === "likely" && roomy(f)) ?? fit.find((f) => f.accept.level === "likely"));
  if (!roomy(fit[0])) add(fit.filter(roomy)[0]);
  // A payment-to-income above the first pick's cap: the loosest cap that fits (above 50% too: the solve may bring it down).
  if (o.ptiToday && o.ptiToday > capOf(fit[0])) add(fit.slice().sort((a, b) => capOf(b) - capOf(a) || a.allIn - b.allIn)[0]);
  if (out.every((t) => lenderYears(t, o.age) < o.fullYears)) add(fit.filter((f) => f.years >= o.fullYears)[0]);
  if (!out.some((t) => (t.minAmount ?? 0) <= SMALL_SHARE * o.amount)) add(fit.filter((f) => small(f) && roomy(f))[0]);
  // And the smallest minimum of all, when every pick has one: an איחוד that folds only its dearest loans can lend a
  // tenth of them (r02 at 68: ₪31k–97k of ₪502k, under every pick's minimum; freesbe states none).
  if (out.every((t) => (t.minAmount ?? 0) > 0)) add(fit.filter(roomy).sort((a, b) => (a.product.minAmount ?? 0) - (b.product.minAmount ?? 0) || a.allIn - b.allIn)[0]);
  add(fit.filter((f) => f.rates.kz !== undefined && roomy(f)).sort((a, b) => a.rates.kz! - b.rates.kz! || b.years - a.years)[0]);
  // The rest by price: every build solves MAX_PICKS lenders where that many fit (each is a full solve, and the
  // owner allows the time: feedback-optimizer-time-budget).
  for (const f of fit) if (roomy(f)) add(f);
  for (const f of fit) add(f);
  // (The second limits of a lender chosen are solved too, and take no other's place.)
  return [...out, ...ones.map((f) => f.product), ...all.filter((f) => f.product.also && !out.includes(f.product) && out.some((t) => t.key === f.product.key)).map((f) => f.product)];
}
/** Writes one track alone. */
export const isOneTrack = (t: Pick<Product, "onlyTracks">): boolean => t.onlyTracks?.length === 1;
/** Lenders of one track solved beside the others. */
export const ONE_TRACK_PICKS = 2;
/** Second limits solved beside a lender's first (policies.ts): of freesbe, now on and פמה at most. */
export const ALSO_PICKS = 3;
/** Lenders solved per structure; a minimum of at most this share of the money counts as small. */
export const MAX_PICKS = 6;
export const SMALL_SHARE = 0.25;

export const PREMIUM_CLAMP = [0.5, 2.5] as const;
/**
 * A client whose tranches sit this far above the market of their day was
 * priced as a risk. Banks barely risk-price ordinary housing loans by LTV/PTI
 * (BoI n13a/n13b, 10/2026: ±0.1–0.2pp between buckets; a 2019 BoI study found
 * +0.06pp for LTV > 60%), and no credit-score premium is published — so the
 * only evidence of what a bank charges THIS borrower is what banks charged
 * them: the median of their own record.
 */
export const PREMIUM_EVIDENCE = 0.75;

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const iso = (d: Date) => `${monthOf(d)}-${String(d.getDate()).padStart(2, "0")}`;
const H = history as unknown as {
  market: Record<string, Partial<Record<"prime" | "primeMargin" | "klz" | "kz" | "mlz" | "mz", number>>>;
  avgRates: Record<string, { klz?: number; kz?: number; apKlz?: number; apKz?: number; apVar?: number }>;
  boiSteps: [string, number][];
};

/** Prime (BoI + 1.5) on a day. */
export function primeOn(day: string): number | null {
  let v: number | null = null;
  for (const [t, x] of H.boiSteps) {
    if (t > day) break;
    v = x;
  }
  return v === null ? null : v + 1.5;
}

/** Purposes that make a home-secured loan all-purpose money (הוראה 329: הלוואה לכל מטרה). */
export const AP_PURPOSES = ["any", "refi_any", "business"];
/** …and every home loan a non-bank lender holds (owner, 2026-12-12: "חוץ בנקאי is כל מטרה not דיור"; ../nonbank.ts). */
export const isAllPurpose = (l: ImportedLoan) => AP_PURPOSES.includes(String(l.purpose ?? "")) || (l.group === "mortgage" && isNonbankLender(l.source_bank));

/**
 * What the market charged in this month, nominal %. Housing: the system rate
 * per track (TamInt010 / Power BI; BIR_MRTG_99 before 2016), prime as its
 * margin over prime. All-purpose (a home-secured loan for any purpose): the
 * BIR_MRTG_99 all-purpose series — fixed unlinked, fixed CPI-linked, and the
 * unlinked variable RATE (benchmark + margin).
 */
function marketThen(track: TrackKey, month: string, allPurpose: boolean): { rate?: number; primeMargin?: number } | null {
  if (allPurpose) {
    const a = H.avgRates[month];
    if (!a) return null;
    const v = track === "klz" ? a.apKlz : track === "kz" ? a.apKz : track === "prime" ? a.apVar : undefined;
    return v === undefined ? null : { rate: nominalOf(v) };
  }
  const m = H.market[month];
  if (track === "prime") return m?.primeMargin !== undefined ? { primeMargin: m.primeMargin } : null;
  const v = m?.[track];
  if (v !== undefined) return { rate: nominalOf(v) };
  if (track === "klz" || track === "kz") {
    const a = H.avgRates[month]?.[track];
    if (a !== undefined) return { rate: nominalOf(a) };
  }
  return null;
}

const TRACK_OF: Record<number, TrackKey> = { 1: "prime", 2: "klz", 3: "kz", 4: "mlz", 5: "mz" };

export type TierEvidence = {
  id: string;
  track: TrackKey;
  month: string;
  /** Points over what the market lent at that month (fixed housing tracks: for the same original term). */
  excess: number;
  allPurpose: boolean;
  /** The loan event the track belongs to (lender + opening within EVENT_DAYS), see loanEvents. */
  event: string;
  /** Original amount of the track, ₪ (the balance when the document prints none). */
  orig: number;
};

/**
 * One borrowing decision: the tracks a lender opened together. The record is
 * read per decision, not per track: three tracks of one loan are one price the
 * bank set, not three pieces of evidence.
 */
export type LoanEvent = { key: string; lender: string; month: string; orig: number; excess: number; ids: string[] };

export type TierInfo = {
  tier: PricingTier;
  why: string;
  /** One sentence (≤ 110 chars) for the sheet's findings line. */
  short: string;
  /** pp added to every bank-priced track (bankPremium). */
  premium: number;
  /** Tracks a new loan may use. */
  tracks: TrackKey[];
  maxYears: number;
  /** Opening fee as a share of the new money (non-bank). */
  openingFee: number;
  /** No lender will refinance this file now — why (null under the override). */
  blocked: string | null;
  evidence: TierEvidence[];
  /**
   * The client's own record in one figure, for a loan the size of the new money:
   * the amount-weighted excess of the loan events at least half that size
   * (`level`). `strong` when such an event exists. null when nothing of that
   * size could be compared.
   */
  record: { level: number; strong: boolean; size: number; events: LoanEvent[] } | null;
  /**
   * Smaller loans the client took above the market (amount-weighted excess ≥
   * PREMIUM_EVIDENCE) that the record above leaves out because they are under
   * half the new money. Not a price: a warning to ask the bank. null when none.
   */
  smaller: { level: number; largest: number; events: LoanEvent[] } | null;
  /** Every loan event read, newest first (the record and `smaller` are cut from it). */
  events: LoanEvent[];
  /**
   * The step of the non-bank price ladder the client is priced at (see LADDER), from the client's level (health.ts):
   * A in order · B a matter that is over, or a debt past its term · C something open today · D insolvency. Bank tiers
   * carry it too, for the override's caveat ("a bank would normally refuse").
   */
  grade: Grade;
  /**
   * /aa111test: what in the report a bank's underwriter will weigh against the file without it deciding the tier
   * (returned checks or debits, past arrears, many inquiries, at medium severity): named in the reason, and a
   * non-bank line is built beside the bank's (index.ts refiNonbankOf).
   */
  signals?: string[];
  /** A non-bank tier by judgment and not by a bar: a bank may still say yes, so the pane ranks them by their record and refuses none. */
  rarely?: true;
  /** Old and heavy marks, and none now (record.ts heavyPast). */
  heavyPast?: true;
  /** What counts against the client and is no mark, by the mark it is a lighter case of (record.ts ClientRecord.like). */
  like?: Sign[];
  /** With `rarely`: the premium a bank would price the client at (as TierInfo.premium on a bank tier). */
  ifBank?: number;
};

export type Grade = "A" | "B" | "C" | "D";

/**
 * The tier, and on a bank tier the report's softer signals said in its reason (TierInfo.signals): a bank lends, and
 * the advisor sees what it will ask about, with a non-bank line beside the bank's.
 */
export function resolveTier(rows: ImportedLoan[], analysis: Analysis | null | undefined, profile: ClientProfile, opts: TierOptions = {}): TierInfo {
  const t = resolveTierCore(rows, analysis, profile, opts);
  if (t.tier === "nonbank" || !t.signals?.length) return t;
  // (The full reason only: the short one is a card's one sentence.)
  const words = ` בדוח: ${t.signals.join(", ")}. ${t.grade === "A" ? "בנק עשוי לבקש הסבר" : "בנק עלול להקשיח או לסרב"}.`;
  return { ...t, why: `${t.why}${words}` };
}

/** What in the client's condition the tier reads beyond the analysis flags (from condition.ts). */
export type TierOptions = {
  override?: boolean;
  pastDue?: boolean;
  /**
   * The new money the record is read for, ₪: what the refinance would lend
   * (every debt the engine may move). Defaults to the owed balance of the board.
   */
  size?: number;
};

/** Tracks a lender opened this many days apart belong to one borrowing decision (staged disbursements). */
export const EVENT_DAYS = 45;
/**
 * A loan event speaks for the new money when it is at least this share of it.
 * Banks price small loans dearer: in the corpus (8 credit reports with their
 * closed loans, 46 bank letters; 78 loan events of 44 clients, eligibility
 * loans left out, 2026-11-22) loans under ₪50k sat 2.53 points over the market
 * of their month and term, loans of ₪300k and more 0.09 (4 of 39 at 0.75 or
 * more). Walk-forward, each loan event priced from the same client's earlier
 * ones as this tier would have priced it (34 cases), the premium added was off
 * from what the bank charged by 0.351 points on average with this record,
 * against 0.448 for the median of every track (the rule before 2026-11-22),
 * 0.406 with half instead of a third, and 0.819 with no record at all; on
 * loans of ₪250k and more, 0.117 against 0.176. Letting smaller loans fade in
 * (resolveTier) scores the same and removes the cliff at the line. A record of small loans alone
 * did worse when carried to a large one even after shrinking it by the size
 * effect (it priced the one client whose large refinance was at market at a
 * premium), so it is shown as a warning, not a price.
 */
export const EVENT_SHARE = 1 / 3;

const nis = (x: number) => `₪${Math.round(Math.abs(x)).toLocaleString("en-US")}`;
const monthsApart = (a: Date, b: Date) => (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) + (b.getDate() - a.getDate()) / 30;

/**
 * The client's own pricing record: for every mortgage-secured row whose
 * opening date, track and rate are known, how far its margin (prime) or its
 * rate (fixed) sat from what the market lent at that month. Fixed housing
 * tracks are read against the BoI average for loans of the SAME original term
 * that month (fees.ts averageRateIn); the all-term monthly average stands in
 * where those tables do not reach. Variable bond tracks are left out: their
 * printed margin is over each bank's own anchor definition, which the BoI
 * tables do not state.
 */
export function pricingRecord(rows: ImportedLoan[]): TierEvidence[] {
  const out: TierEvidence[] = [];
  const events = eventKeys(rows);
  for (const r of rows) {
    if (r.is_guarantor || r.group !== "mortgage" || r.source_eligibility) continue;
    // What a non-bank lender charged is not what a bank charges this client (review, 2026-12-19: a clean client's
    // loan at מימון ישיר read as a bank's 2.50-point risk premium).
    if (isNonbankLender(r.source_bank)) continue;
    const track = TRACK_OF[Number(r.path_id)];
    const start = r.source_start_date ? parseDate(r.source_start_date) : null;
    if (!track || !start || !(Number(r.rate) > 0) || (track !== "prime" && track !== "klz" && track !== "kz")) continue;
    const month = monthOf(start);
    const ap = isAllPurpose(r);
    const m = marketThen(track, month, ap);
    let excess: number | null = null;
    const margin = r.anchor_margin !== null && r.anchor_margin !== undefined ? Number(r.anchor_margin) : null;
    if (track === "prime") {
      if (!m) continue;
      if (ap) {
        // The rate the loan was given at: prime on that day plus its margin.
        const p = primeOn(iso(start));
        if (margin !== null && Number.isFinite(margin) && p !== null && m.rate !== undefined) excess = p + margin - m.rate;
      } else if (margin !== null && Number.isFinite(margin) && m.primeMargin !== undefined) excess = margin - m.primeMargin;
    } else {
      const term = termOf(r, start);
      const sameTerm = !ap && term !== null ? averageRateIn(track === "kz", term, month) : null;
      if (sameTerm !== null) excess = Number(r.rate) - nominalOf(sameTerm);
      else if (m?.rate !== undefined) excess = Number(r.rate) - m.rate;
    }
    if (excess !== null) out.push({ id: r.id, track, month, excess: Math.round(excess * 100) / 100, allPurpose: ap, event: events.get(r.id) ?? r.id, orig: origOf(r) });
  }
  return out;
}

/** Original term in months: the planned end less the opening date; else what is left plus what has run. */
function termOf(r: ImportedLoan, start: Date): number | null {
  const endRaw = r.loan_end_date ?? r.end_date;
  const end = endRaw ? parseDate(String(endRaw)) : null;
  if (end && end > start) return Math.round(monthsApart(start, end));
  const left = Number(r.months);
  return left > 0 ? Math.round(left + Math.max(0, monthsApart(start, new Date()))) : null;
}

const origOf = (r: ImportedLoan) => {
  const o = Number(r.source_orig_amount);
  return o > 0 ? o : Math.max(0, Number(r.amount) || 0);
};

/** Each mortgage row's loan event: same lender, opened within EVENT_DAYS of the event's previous track. */
function eventKeys(rows: ImportedLoan[]): Map<string, string> {
  const dated = rows
    .filter((r) => !r.is_guarantor && r.group === "mortgage" && !r.source_eligibility && r.source_start_date)
    .map((r) => ({ r, at: parseDate(r.source_start_date!) }))
    .filter((x): x is { r: ImportedLoan; at: Date } => !!x.at)
    .sort((a, b) => +a.at - +b.at || String(a.r.id).localeCompare(String(b.r.id)));
  const open: { key: string; lender: string; last: Date }[] = [];
  const out = new Map<string, string>();
  for (const { r, at } of dated) {
    const lender = String(r.source_bank ?? "").trim();
    const e = open.find((g) => g.lender === lender && +at - +g.last <= EVENT_DAYS * 864e5);
    if (e) {
      e.last = at;
      out.set(r.id, e.key);
    } else {
      const key = `${lender}|${iso(at)}`;
      open.push({ key, lender, last: at });
      out.set(r.id, key);
    }
  }
  return out;
}

/** The loan events, newest first: size from every track of the event, excess from its comparable tracks (by amount). */
export function loanEvents(rows: ImportedLoan[], evidence: TierEvidence[]): LoanEvent[] {
  const keys = eventKeys(rows);
  const by = new Map<string, LoanEvent & { w: number; x: number }>();
  for (const r of rows) {
    const key = keys.get(r.id);
    if (!key) continue;
    const e = by.get(key) ?? { key, lender: key.split("|")[0], month: key.split("|")[1].slice(0, 7), orig: 0, excess: NaN, ids: [], w: 0, x: 0 };
    e.orig += origOf(r);
    e.ids.push(r.id);
    by.set(key, e);
  }
  for (const ev of evidence) {
    const e = by.get(ev.event);
    if (!e) continue;
    const w = ev.orig > 0 ? ev.orig : 1;
    e.w += w;
    e.x += w * ev.excess;
  }
  return Array.from(by.values())
    .filter((e) => e.w > 0)
    .map(({ w, x, ...e }) => ({ ...e, excess: Math.round((x / w) * 100) / 100 }))
    .sort((a, b) => b.month.localeCompare(a.month) || b.orig - a.orig);
}

const wmean = (es: LoanEvent[]) => es.reduce((a, e) => a + e.excess * Math.max(1, e.orig), 0) / es.reduce((a, e) => a + Math.max(1, e.orig), 0);

function resolveTierCore(rows: ImportedLoan[], analysis: Analysis | null | undefined, profile: ClientProfile, opts: TierOptions = {}): TierInfo {
  const evidence = pricingRecord(rows);
  const events = loanEvents(rows, evidence);
  const owed = rows.filter((r) => !r.is_guarantor).reduce((a, r) => a + Math.max(0, Number(r.amount) || 0), 0);
  const size = opts.size && opts.size > 0 ? opts.size : owed;
  const cut = EVENT_SHARE * size;
  const band = events.filter((e) => e.orig >= cut);
  const below = events.filter((e) => e.orig < cut);
  // Once a loan of that size exists, smaller ones still count, fading with the
  // square of their share of the cut: no cliff at the line (a ₪403k loan next
  // to a ₪461k cut weighs three quarters of its amount, a ₪150k one a fifth).
  const fade = (e: LoanEvent) => Math.max(1, e.orig) * Math.min(1, (e.orig / cut) ** 2);
  const level = band.length ? Math.round((events.reduce((a, e) => a + e.excess * fade(e), 0) / events.reduce((a, e) => a + fade(e), 0)) * 100) / 100 : NaN;
  const record = band.length ? { level, strong: true, size, events: band } : null;
  // (strong: an event of a third of the new money or more is itself a borrowing decision of that size.)
  const belowLevel = below.length ? Math.round(wmean(below) * 100) / 100 : NaN;
  const smaller = below.length && belowLevel >= PREMIUM_EVIDENCE ? { level: belowLevel, largest: Math.max(...below.map((e) => e.orig)), events: below } : null;
  const premiumFromRecord = Number.isFinite(level) ? Math.min(PREMIUM_CLAMP[1], Math.max(PREMIUM_CLAMP[0], level)) : PREMIUM_CLAMP[0];
  const bankAll: TrackKey[] = ["prime", "klz", "kz", "mlz", "mz"];
  // Hard signals first: what no bank refinances.
  // The client's level, one reading of the report for the price, the lenders and what the page says (health.ts).
  const rec = recordOf(analysis);
  const health = levelOf(rec);
  const insolvency = health === "insolvency";
  // A non-bank lender holding the home's FIRST lien is a signal, not a refusal (owner, 2026-12-19: a client whose only
  // mark was a mortgage at מימון ישיר was never priced at a bank, while the office sent the file to two): why the bank
  // was not the lender then is not in the report (age, speed, a past the report no longer shows). The bank is tried,
  // the signal is said, and a non-bank line stands beside it. A report with real marks still goes non-bank below, on
  // those marks. Behind a bank's mortgage it is a second
  // lien, extra money a bank approved the client beside (דוד's file: מזרחי טפחות first, קרדיט 360 behind it): the bank
  // stays, and the second lien is named as a signal its underwriter will weigh.
  const owedHome = rows.filter((r) => r.group === "mortgage" && !r.is_guarantor && (Number(r.amount) || 0) > 0);
  const bankFirst = owedHome.some((r) => !isNonbankLender(r.source_bank) && lenderOf(r.source_bank).kind === "bank" && !!r.source_bank);
  const nonbankBehind = bankFirst ? owedHome.filter((r) => isNonbankLender(r.source_bank)) : [];
  const nonbankMortgage = !bankFirst && owedHome.some((r) => isNonbankLender(r.source_bank));
  // History a bank's underwriter reads (BDI keeps three years): non-payment
  // records the bureau reports, and enforcement files closed since. Neither is
  // a refusal on its own; both cost the client the clean grade.
  const nonpayBureau = (analysis?.flags ?? []).some((f) => f.id === "nonpayment" && (f as { severity?: string }).severity === "critical");
  // /aa111test (owner, 2026-12-12, from the "דרגה ראשונה/שניה ואיחוד הלוואות" session): the report's own signals a
  // bank reads. What is over keeps the bank, named as signals, with a non-bank line beside it (index.ts refiNonbankOf);
  // what is open today is a non-bank lender's file. Many inquiries are no conduct, and a bank asks about them.
  type Flag = { id: string; severity?: string; title?: string };
  const shopping = (analysis?.flags ?? []).find((f) => f.id === "shopping") as Flag | undefined;
  // A mortgage 90 days late or more in the last year and paid up since (2026-12-23). A JUDGMENT, not a finding: no
  // rule bars such a client from a bank, few banks are known to have taken one, and too few cases exist to say how rare it
  // is, where the lenders of the book take them as they take others. A mix at a bank's price is then no answer to count on;
  // the advisor who has a bank that agrees prices the file at a bank (מי מלווה). Shorter arrears, and arrears on any other
  // account since paid, keep the bank, and count against it in its match.
  const homeLate = homeLateHeavy(rec) ? rec.late.homeLast : null;
  const clears = rec.facts.find((f) => f.kind === "lateHome" && !f.note)?.clears;
  const said = rec.facts.map((f) => reasonOf(f, rec));
  const signals = [
    ...said.map((x) => x.title),
    ...(shopping ? [shopping.title ?? "ריבוי בקשות אשראי"] : []),
    ...(nonbankMortgage ? [`המשכנתא היום אצל ${Array.from(new Set(owedHome.filter((r) => isNonbankLender(r.source_bank)).map((r) => lenderOf(r.source_bank).name || "מלווה חוץ בנקאי"))).join(", ")}`] : []),
    ...(nonbankBehind.length ? [`שעבוד שני אצל ${Array.from(new Set(nonbankBehind.map((r) => lenderOf(r.source_bank).name || "מלווה חוץ בנקאי"))).join(", ")}`] : []),
  ];
  const grade: Grade = insolvency ? "D" : health === "problem" ? "C" : opts.pastDue || health === "explain" || health === "mixed" ? "B" : "A";
  const base = (tier: PricingTier, why: string, blocked: string | null = null, short = why): TierInfo => ({
    grade,
    tier,
    why: tier === "nonbank" ? `${why} ${gradeWords(grade)}` : why,
    short,
    premium: tier === "bankPremium" ? premiumFromRecord : 0,
    tracks: tier === "nonbank" ? NONBANK.tracks : bankAll,
    maxYears: tier === "nonbank" ? NONBANK.maxYears : 30,
    openingFee: tier === "nonbank" ? NONBANK.openingFee : 0,
    blocked,
    evidence,
    record,
    smaller,
    events,
    ...(signals.length ? { signals } : {}),
    ...(grade === "A" && rec.heavyPast ? { heavyPast: true as const } : {}),
    ...(rec.like.length ? { like: rec.like } : {}),
  });

  const blocked =
    insolvency && !opts.override ? "בדוח מופיע הליך חדלות פירעון, ואשראי חדש מותנה באישור הנאמן או בית המשפט. אין לבנות עליו תמהיל." : null;

  if (profile.tier !== "auto") {
    const t = base(profile.tier, "נקבע ידנית בפרופיל הלקוח.", blocked);
    return t;
  }
  if (insolvency || health === "problem") {
    // What a bank stops at, by name: open today, or a proceeding that was closed.
    const open = rec.facts.filter((f) => ["insolvency", "problem"].includes(weightOf(f))).map((f) => reasonOf(f, rec).title);
    return base(
      "nonbank",
      `בדוח: ${open.join(", ")}. בנק בדרך כלל לא ממחזר אשראי ללקוח כזה, ולכן התמחור הוא של גוף חוץ־בנקאי.`,
      blocked,
      `בנק בדרך כלל לא ממחזר אשראי ללקוח כזה: ${open.slice(0, 2).join(", ")}.`
    );
  }
  if (homeLate) {
    // The first month whose last twelve hold none of it.
    const clean = clears ? `${String(clears.month).padStart(2, "0")}/${clears.year}` : "";
    return {
      ...base(
        "nonbank",
        `המשכנתא הגיעה בשנה האחרונה לפיגור של ${rec.late.home >= 6 ? "180" : rec.late.home * 30} יום ומעלה, והחודש האחרון עם פיגור של 60 יום ומעלה היה ${String(homeLate.month).padStart(2, "0")}/${homeLate.year}. מוכרים לנו מעט אישורים של בנקים ללקוח כזה לפני שעברה שנה נקייה, ולכן התמחור הוא של גוף חוץ־בנקאי. שנה נקייה: מ-${clean}, אם לא יהיה פיגור נוסף.`,
        null,
        `המשכנתא פיגרה 90 יום ומעלה בשנה האחרונה, ומוכרים לנו מעט אישורים של בנקים לפני שנה נקייה (מ-${clean}).`
      ),
      rarely: true,
      // (What a bank that does say yes would add for this client's own record, for the banks as the pane lists them.)
      ifBank: nonpayBureau || (record && record.level >= PREMIUM_EVIDENCE) ? premiumFromRecord : 0,
    };
  }
  // Under the override, debts left unpaid past their due date put the file outside a bank's appetite.
  if (opts.override && opts.pastDue)
    return base(
      "nonbank",
      "בדוח יש חובות שמועד פירעונם חלף ולא נפרעו, ובנק לא ממחזר אשראי לפני שהם מוסדרים, ולכן התמחור הוא של גוף חוץ־בנקאי.",
      null,
      "בדוח חובות שמועד פירעונם חלף, ובנק לא ממחזר לפני שהם מוסדרים."
    );
  if (nonpayBureau && !(record && record.level >= PREMIUM_EVIDENCE)) {
    const t = base(
      "bankPremium",
      `בגלל הרישומים בדוח, בנק יתמחר את הלקוח בתוספת סיכון של ${premiumFromRecord.toFixed(2)} נק׳ (הערכה: אין תעריף מפורסם, והלוואות הלקוח עצמו לא מראות תוספת גדולה יותר). יש לברר אם הכול הוסדר.`,
      null,
      "בגלל הרישומים בדוח בנק יתמחר בתוספת סיכון (הערכה)."
    );
    return t;
  }
  const rel = (x: number) => (Math.abs(x) < 0.005 ? "בדיוק בממוצע הבנקים" : `${Math.abs(x).toFixed(2)} נק׳ ${x > 0 ? "מעל ממוצע הבנקים" : "מתחת לממוצע הבנקים"}`);
  const same = evidence.some((e) => e.allPurpose) ? "באותו חודש ובאותה מטרה, דיור או כל מטרה" : "באותו חודש ולאותה תקופה";
  const loans = (n: number) => (n === 1 ? "הלוואה אחת" : `${n} הלוואות`);
  const sizeWords = `בגודל דומה לכסף החדש (${nis(Math.round((EVENT_SHARE * size) / 1000) * 1000)} ומעלה)`;
  const smallWords = smaller
    ? ` הלוואות קטנות יותר, עד ${nis(smaller.largest)}, נלקחו ${rel(smaller.level)}, אבל בנק מתמחר הלוואה קטנה ביוקר לכל לווה, ולכן הן לא קובעות את מחיר המחזור. כדאי לשאול את הבנק.`
    : "";
  if (record && record.level >= PREMIUM_EVIDENCE)
    return base(
      "bankPremium",
      `הלוואות המשכנתא של הלקוח ${sizeWords} נלקחו ${rel(record.level)} ${same} (${loans(record.events.length)}), ולכן בנק יתמחר אותו בתוספת סיכון של ${premiumFromRecord.toFixed(2)} נק׳.`,
      null,
      `הלוואות בגודל הכסף החדש נלקחו ${rel(record.level)}.`
    );
  if (record)
    return base(
      "bank",
      `הלוואות המשכנתא של הלקוח ${sizeWords} תומחרו בתנאי השוק ${same} (${rel(record.level)}, ${loans(record.events.length)}).${smallWords}`,
      null,
      smaller ? `הלוואות קטנות נלקחו ${rel(smaller.level)}, הגדולות בתנאי השוק.` : undefined
    );
  if (smaller)
    return base(
      "bank",
      `אין ללקוח הלוואת משכנתא ${sizeWords} להשוואה, ולכן התמחור לפי ממוצע הבנקים.${smallWords}`,
      null,
      `הלוואות קטנות נלקחו ${rel(smaller.level)}, ואין הלוואה בגודל הכסף החדש להשוואה.`
    );
  if (events.length) return base("bank", `הלוואות המשכנתא של הלקוח תומחרו בתנאי השוק ${same} (${rel(wmean(events))}).`);
  return base("bank", "אין בדוח עדות לתמחור חריג, ולכן התמחור לפי ממוצע הבנקים.");
}
