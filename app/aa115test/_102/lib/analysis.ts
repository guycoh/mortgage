// Reading a חיווי אשראי the way an underwriter reads it.
//
// The simulator only needs four numbers per debt (balance, rate, term, payment)
// — everything else the דוח ריכוז נתונים carries is thrown away on import. But
// that discarded material is most of what decides whether a file is bankable:
// arrears history, enforced-collection remarks, insolvency proceedings, how
// much of a revolving limit is drawn, how many lenders were approached last
// quarter, whether a mortgage is 80% variable.
//
// So this module re-reads the parsed report and produces one Analysis object:
// an inventory of every liability, per-family totals, mortgage track exposure,
// payment behaviour, credit-seeking activity, legal proceedings — and a ranked
// list of flags, each carrying the concrete number that triggered it.
//
// Everything here is pure and derived. It never mutates the report, and it is
// never persisted: the analysis is recomputed from the PDF on every import.

import type {
  AdminAction,
  Collateral,
  CreditReport,
  InterestTrack,
  MonthlyGrid,
  NewCreditInquiry,
  Transaction,
} from "./reader/types";
import {
  extractLoans,
  liabilityCategory,
  parseNum,
  trackLabel,
  type ExtractedLoan,
  type LiabilityCategory,
} from "@/lib/credit-parser/loan-mapping";
import { instalmentCredit } from "./cards";
import { fxCurrencyOf } from "@/lib/fx";
import { wordShape } from "@/lib/payment-shape";
import {
  APPLICATIONS_IN_WINDOW_TRIGGER,
  INQUIRY_WINDOW_MONTHS,
  ARREARS_BUCKET_HIGH,
  CONSUMER_MONTHLY_SHARE_TRIGGER,
  DEAR_RATE_CONSUMER,
  DEAR_RATE_CONSUMER_HIGH,
  DISHONOURED_COUNT_HIGH,
  LINKED_SHARE_TRIGGER,
  LTV_HIGH,
  LTV_TRIGGER,
  UTILISATION_PEAK_EXCESS,
  UTILISATION_PEAK_RATIO,
  isDearRate,
  linkedIsHigh,
  mergeWorries,
  orderWorries,
  show,
  silent,
  utilisationHeat,
  variableSeverity,
  worryGroup,
  worryOf,
  type ClientDisposition,
  type ClientWorry,
} from "@/lib/verdicts";
import { lenderLabel } from "./lenders";

/* --------------------------------------------------------------- vocabulary */

export type Severity = "critical" | "high" | "medium" | "info";

/** Ranked worst-first, which is also the order they are shown in. */
export const SEVERITY_ORDER: Severity[] = ["critical", "high", "medium", "info"];

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "קריטי",
  high: "מהותי",
  medium: "לתשומת לב",
  info: "הערה",
};

export const CATEGORY_LABEL: Record<LiabilityCategory, string> = {
  mortgage: "משכנתאות",
  loan: "הלוואות",
  card: "מסגרות וכרטיסי אשראי",
  overdraft: 'חשבונות עו"ש',
  other: "התחייבויות אחרות",
};

/** Display order of the families — mortgages first, catch-all last. */
export const CATEGORY_ORDER: LiabilityCategory[] = [
  "mortgage",
  "loan",
  "card",
  "overdraft",
  "other",
];

export interface Flag {
  id: string;
  severity: Severity;
  /** Short enough to scan in a list. */
  title: string;
  /** One sentence saying what it means for the file. */
  detail: string;
  /**
   * Whether the client hears this, and in what words. NOT optional.
   *
   * The client page used to keep its own hand-written list of worries, and five of
   * the nine critical/high findings had quietly never made it in. Requiring a
   * disposition here means a new finding cannot be added without deciding, in the
   * same diff, whether the client is told — and writing down why when they are not.
   */
  client: ClientDisposition;
  /** Which debts triggered it, for the analyst to go look. */
  where?: string[];
  amount?: number;
  /**
   * Where the evidence for this finding actually is.
   *
   * A finding that states a number without showing you the rows behind it asks
   * to be taken on trust. `section` is where to go; `uids` are the exact debts
   * that produced it, so the claim can be pointed at rather than described.
   */
  target?: { section: string; uids?: string[] };
}

/** One liability, with everything the report says about it. */
export interface DebtLine {
  uid: string;
  bank: string;
  type: string;
  category: LiabilityCategory;
  role: "debtor" | "guarantor";
  section: "current" | "active" | "inactive";
  balance: number;
  original: number;
  limit: number;
  /** Annual nominal %, utilization-weighted across tracks. null when unpriced. */
  rate: number | null;
  monthly: number;
  /** 201-048 — what actually left the account. Below `monthly` on a card means
   *  the charge is being rolled rather than cleared. */
  paidActually: number;
  months: number | null;
  startDate: string;
  endDate: string;
  status: string;
  purpose: string;
  frequency: string;
  paymentType: string;
  /** Principal falls due in one lump — a payment shock the mix maths hides. */
  balloon: boolean;
  /** The instalment is the month's interest; the balance does not move. */
  interestOnly: boolean;
  overdue: number;
  arrearsRange: string;
  firstMiss: string;
  lastPaid: string;
  track: string;
  tracks: InterestTrack[];
  collateral: Collateral[];
  remarks: string[];
  grids: MonthlyGrid[];
  /** Drawn ÷ limit as a PERCENTAGE (0-100), for facilities that state a limit. */
  utilization: number | null;
  /** What the drawn balance costs — utilisation-weighted over the tracks the
   *  report marks as used. null when the report does not say where the money is. */
  rateOnDrawn: number | null;
  /** The dearest rate quoted on the facility, drawn or not. */
  rateMaxQuoted: number | null;
  /** The drawn money sits entirely on a ללא ריבית track. */
  interestFree: boolean;
  /** Which money fields the document actually printed — see toLine. */
  reported: { limit: boolean; monthly: boolean; paid: boolean; peak: boolean };
  /**
   * Where `monthly` came from, because the page has to say so.
   *
   * "reported" — 201-046 as printed (a printed 0 included). "computed" — the report
   * printed no payment (or 0 on a debt that is not repaid monthly) and the figure is
   * an amortised monthly equivalent worked out here. "none" — neither: no charge on
   * record. Summing all three under one "יוצא מהחשבון כל חודש" mixed a stated charge,
   * an average and a silence into one number that claimed to be cash.
   */
  monthlySource: "reported" | "computed" | "none";
  /**
   * True when `monthly` is a contractual charge rather than money leaving the
   * account: the debt is in default and nothing is actually being paid against it.
   *
   * 201-046 is what the borrower is SUPPOSED to pay. On a loan in 180-day arrears
   * whose planned end date passed in 2018, that figure is a claim the lender is
   * still making, not a cash outflow — and summing it into "יוצא מהחשבון כל חודש"
   * overstated a household's real monthly burden by a third.
   */
  chargeNotPaid: boolean;
  /** Highest the facility was drawn during the reporting month (201-072).
   *  A limit that looks calm on the statement date can still be run to the
   *  ceiling mid-month, which is the number a lender actually reacts to. */
  peak: number;
  /**
   * A card facility that is really instalment credit (lib/cards#instalmentCredit):
   * its charge is a repayment, not a card bill. The board imports these as loans,
   * and the summary counts them with the loans for the same reason.
   */
  instalment: boolean;
  /** The same debt appeared in more than one report (a joint household debt). */
  shared: boolean;
  /** Which report(s) it came from, by client name. */
  reportedBy: string[];
}

export interface CategoryTotals {
  category: LiabilityCategory;
  count: number;
  balance: number;
  monthly: number;
  limit: number;
  overdue: number;
  /** Balance-weighted nominal rate, null when nothing in the family is priced. */
  rate: number | null;
}

export interface TrackSlice {
  label: string;
  amount: number;
  share: number;
  rate: number | null;
  variable: boolean;
  linked: boolean;
}

export interface ClientCard {
  name: string;
  idNumber: string;
  clientType: string;
  systemStatus: string;
  collectionStart: string;
  reportDate: string;
  reportType: string;
  fileName: string;
}

/**
 * How the accounts have actually been run.
 *
 * Every figure here counts ONE population: transactions the client is the debtor
 * on, that are not closed. It used to count every transaction in the file, so a
 * report where the only cheque grid belonged to an account the client merely
 * guarantees read "4 שיקים חזרו מתוך 67" — someone else's payment history, stated
 * as the client's. Guaranteed accounts are still counted, separately, because they
 * are real information about an exposure; they are simply not the client's conduct.
 */
export interface Behaviour {
  checksPresented: number;
  checksReturned: number;
  debitsPresented: number;
  debitsDishonored: number;
  /**
   * The months ("mm/yyyy", oldest first) in which those failures happened.
   * A count alone cannot tell ten bounced debits in one frozen-account month
   * from ten spread across three years, and the two are different stories.
   */
  checksReturnedWhen: string[];
  debitsDishonoredWhen: string[];
  /** Months in arrears, worst bucket per month, newest year first. */
  arrears: { year: string; months: (number | null)[] }[];
  arrearsMonths: number;
  worstBucket: number;
  /** The same counts over accounts the client guarantees rather than owes. */
  guaranteed: {
    checksPresented: number;
    checksReturned: number;
    debitsPresented: number;
    debitsDishonored: number;
  };
}

export interface Inquiries {
  /**
   * Lender applications in the window — credit-seeking.
   *
   * NOT every row of the pull log. The log also records the client asking for
   * their own report, which is not credit-seeking at all; counting both said
   * "10 פניות" on a report showing 3 applications, and that number drove the
   * shopping-around flag.
   */
  last3: number;
  last12: number;
  /** The client's own requests for their report, counted separately. */
  selfPulls: number;
  total: number;
  /** Every new-credit request the report lists — the advisor's table. */
  pending: NewCreditInquiry[];
  /**
   * The client's own requests with no matching debt on the report. The report
   * never says whether a request was approved; these are the ones nothing on
   * the report shows having become credit.
   */
  pendingOpen: NewCreditInquiry[];
  /** Own requests that match a debt the report already lists (same lender and
   *  kind, opened within 90 days after the request). Already in the totals. */
  pendingMatched: NewCreditInquiry[];
  /** Requests where the client is the GUARANTOR, not the borrower. */
  pendingGuarantor: NewCreditInquiry[];
  byPurpose: { purpose: string; count: number }[];
}

export interface Legal {
  execution: Record<string, string>[];
  insolvency: Record<string, string>[];
  /** `pulledOn`: the date of the report that prints it. In a couple the two can be months apart. */
  nonPayment: (CreditReport["nonPaymentIndicators"][number] & { pulledOn?: string })[];
  /** On the register of debtors of limited means (חייב מוגבל באמצעים), as of these dates. */
  limitedMeans?: { on: string }[];
  /** Open files only — a closed case with a nil balance is history, not debt. */
  executionOpen: Record<string, string>[];
  executionDebt: number;
  adminActions: AdminAction[];
}

/** One line of the report's own תמצית — the lender's stated position. */
export interface SourceTotal {
  role: "debtor" | "guarantor";
  transactionType: string;
  category: LiabilityCategory;
  source: string;
  count: string;
  /**
   * גובה מסגרת — a credit ceiling. Zero on loan blocks, whose third column is
   * something else entirely; see `originalAmount`.
   */
  limit: number;
  /**
   * סכום הלוואות מקורי — the original advance.
   *
   * The תמצית reuses one column position for two different quantities, headed
   * differently per block. Adding them together produced a ₪631,117 "the summary
   * disagrees with the detail" alarm out of thin air, and printed a ₪581,117
   * "מסגרת" against a mortgage that has no credit line at all.
   */
  originalAmount: number;
  /** The heading the document actually printed over that column. */
  col3Label: string;
  balance: number;
  overdue: number;
}

/**
 * The תמצית against the transaction pages.
 *
 * These are two statements of the same thing, and they do not always agree —
 * the summary counts facilities the detail pages sometimes omit. When the
 * summary is larger, the summary is right and the analysis is reading short,
 * which the advisor needs told rather than hidden.
 */
export interface Reconciliation {
  summaryBalance: number;
  summaryLimit: number;
  summaryOriginal: number;
  extractedBalance: number;
  extractedLimit: number;
  extractedOriginal: number;
  balanceGap: number;
  limitGap: number;
  originalGap: number;
  /**
   * Whether each gap is worth reporting. The tolerance lives here rather than at
   * five comparison sites, so a table and a flag cannot apply different ones.
   */
  balanceDisagrees: boolean;
  limitDisagrees: boolean;
  originalDisagrees: boolean;
  missingCounts: string[];
}

export interface Analysis {
  clients: ClientCard[];
  lines: DebtLine[];
  /** The client's own closed accounts that were paid late, with the months (closedLateOf). */
  closedLate?: { category: LiabilityCategory; bank: string; reportedBy: string; grids: MonthlyGrid[]; /** And closed with something left unpaid: writtenOff says it too. */ lost?: true }[];
  /** The client's own accounts that hold nothing today, on which payments came back, with the months (closedReturnsOf). */
  closedReturns?: { bank: string; reportedBy: string; grids: MonthlyGrid[] }[];
  /** The client's own accounts that were closed with something left unpaid: what the lender gave up on, and when (writtenOffOf). */
  writtenOff?: { category: LiabilityCategory; bank: string; reportedBy: string; amount: number; on: string }[];
  byCategory: CategoryTotals[];
  totals: {
    balance: number;
    /** What actually leaves the account each month. */
    monthly: number;
    /** Every 201-046 added up, including charges nobody is servicing. */
    monthlyContractual: number;
    /**
     * `monthly`, split in two. A card bill is not a loan repayment: on a real
     * report ₪52,043 of a ₪60,882 "monthly" was one credit card's statement, and
     * headlining the sum told the client their debts cost seven times what they do.
     */
    monthlyRepayment: number;
    monthlyCardBills: number;
    overdue: number;
    limit: number;
    rate: number | null;
    /**
     * Guaranteed rather than owed — real exposure, not their repayment.
     *
     * Guarantees the household ITSELF owes are excluded: they are already inside
     * `balance` and `monthly`, and restating them as extra would be the same
     * money twice. Those are counted by `guaranteedInternalCount` instead.
     */
    guaranteedBalance: number;
    guaranteedCount: number;
    /** Guarantees on a debt someone else in this household is the debtor on. */
    guaranteedInternalCount: number;
  };
  mortgage: {
    balance: number;
    monthly: number;
    rate: number | null;
    tracks: TrackSlice[];
    variableShare: number;
    linkedShare: number;
    collateralValue: number;
    /** Balance ÷ collateral value, when the report prices the collateral. */
    ltv: number | null;
    longestMonths: number | null;
  };
  consumer: {
    balance: number;
    monthly: number;
    rate: number | null;
    count: number;
    worstRate: number | null;
    /** Consumer repayment as a share of all monthly repayment. */
    shareOfMonthly: number;
  };
  revolving: {
    /** Sum of the ceilings that were actually printed. */
    limit: number;
    /** Balance drawn against those ceilings — the utilisation numerator. */
    used: number;
    /** used ÷ limit, as a percentage. Never above 100 by construction. */
    utilization: number | null;
    /** Balance on facilities with no approved limit on record. Debt, not draw-down. */
    unlimitedBalance: number;
    /** Peak draw during the month, over the facilities that state a limit. */
    peak: number;
    /** The same, for facilities with no limit on record — never a ratio. */
    unlimitedPeak: number;
    /** Every open revolving balance, whether or not a limit was printed. */
    totalBalance: number;
  };
  /**
   * What the cards and the current account actually take out of the household
   * every month.
   *
   * This is the number an advisor is asked for first and the report states
   * plainly — yet it never reaches the mix, because a revolving facility has no
   * term to amortise and is dropped on import. Left out, the monthly outgoings
   * look smaller than they are.
   */
  cards: {
    /** 201-046 across cards and current accounts — the charge. */
    monthlyCharge: number;
    /** 201-048 — what was actually paid against it. */
    paidActually: number;
    /** Charge minus payment: what rolled into next month. */
    rolled: number;
    count: number;
  };
  behaviour: Behaviour;
  inquiries: Inquiries;
  legal: Legal;
  /** The report's own summary table, per lender. */
  sources: SourceTotal[];
  reconcile: Reconciliation;
  flags: Flag[];
  /** Exactly what the client page renders — see buildClientView. */
  clientView: ClientView;
  warnings: string[];
}

/* ------------------------------------------------------- what a client sees */

/** One line on the client page. A lender's whole holding, or one facility. */
export interface ClientRow {
  /** Every uid folded into this row, so a worry can be tied to what is on screen. */
  uids: string[];
  bank: string;
  family: "mortgage" | "loan" | "card";
  /** 201-002 as printed — only meaningful on the card family. */
  type: string;
  parts: number;
  balance: number;
  /**
   * What actually leaves the account each month for this row — the same
   * measure the footer uses (`totals.monthly`), so the section subtotals add up
   * to it by construction. A charge the report shows nobody is servicing (see
   * DebtLine.chargeNotPaid) is NOT in here; it is in `monthlyNotPaid`, and the
   * page says so on the row instead of printing a payment that is not made.
   */
  monthly: number;
  /** Contractual charges on this row that are not being paid. */
  monthlyNotPaid: number;
  /** The part of `monthly` that is a computed equivalent, not a printed charge. */
  monthlyComputed: number;
  /** Debts folded here with a balance and no charge on record at all. */
  monthlyUnreported: number;
  months: number | null;
  late: boolean;
  overdue: number;
  arrearsRange: string;
  /** What the drawn money costs, where the report says. */
  rate: number | null;
  /** The dearest rate quoted, drawn or not. */
  rateMaxQuoted: number | null;
  interestFree: boolean;
  minRate: number | null;
  maxRate: number | null;
  limit: number;
  /** Percentage, 0-100. */
  utilization: number | null;
  peak: number;
  /** Charged but not paid — only when the report printed both figures. */
  rolled: number;
  reported: { limit: boolean; monthly: boolean; paid: boolean; peak: boolean };
  remarks: string[];
  /** A card facility that is instalment credit — its charge is a repayment. */
  instalment: boolean;
}

export interface ClientSection {
  key: "mortgage" | "loan" | "card";
  title: string;
  accent: string;
  rows: ClientRow[];
  /**
   * Cards and overdrafts the client holds but is not using — no balance, no
   * charge, nothing late. They are still facts (a lender counts open limits),
   * but a row of zeros per card tells the client nothing; the page states them
   * once, as a count and the ceiling they add up to.
   */
  unused?: { count: number; limit: number };
}

/**
 * The client page, decided in the engine rather than in the component.
 *
 * The component used to select its own rows and recompute its own worries with its
 * own thresholds. That is how it came to announce ₪372,873 of arrears above rows
 * accounting for ₪33,825, and to print a ₪799,555 footer over ₪451,962 of visible
 * balances — two populations, no arithmetic tying them together.
 *
 * Here there is one population. `shownBalance` is summed over the same `sections`
 * array the component maps, so the two cannot drift; `unshownBalance` is the proof
 * and must be zero.
 */
export interface ClientView {
  sections: ClientSection[];
  /** Grouped (act → check → info), overlapping findings folded — see buildClientView. */
  worries: ClientWorry[];
  /**
   * `monthly` is what the debts cost: mortgages, loans and instalment credit on
   * cards. `cards` is the ordinary card and current-account bill, stated beside
   * it and never added in — see Analysis.totals.monthlyRepayment.
   */
  footer: { balance: number; monthly: number; cards: number };
  /**
   * What `footer.monthly` is made of — never a different total, only its parts
   * named. `computed` is inside it; `notPaid` and the unreported debts are not;
   * `paid` is 201-048, over the debts that printed it.
   */
  monthlyParts: {
    computed: number;
    computedCount: number;
    paid: number;
    paidCount: number;
    notPaid: number;
    unreportedCount: number;
  };
  /** The same, for `footer.cards`. */
  cardParts: { count: number; unreportedCount: number };
  /**
   * Guaranteed, not owed.
   *
   * Kept out of `footer.balance` — it is not the client's repayment — but stated,
   * because the ledger DOES import these rows (marked ערב) and its total is
   * therefore larger. Two documents about one report that differ by an unexplained
   * amount is the thing this whole view exists to prevent.
   */
  guaranteedBalance: number;
  shownBalance: number;
  /** footer.balance − shownBalance. Zero, or the page says so out loud. */
  unshownBalance: number;
  /** (footer.monthly + footer.cards) − Σ rows.monthly. Zero, for the same reason. */
  unshownMonthly: number;
}

/* ------------------------------------------------------------------ helpers */

const num = (v?: string) => parseNum(v);

/** dd/mm/yyyy → Date. The report never uses any other form. */
function dmy(v?: string): Date | null {
  const m = (v ?? "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return Number.isNaN(d.getTime()) ? null : d;
}

const monthsAgo = (d: Date | null, now: Date): number =>
  d ? (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth()) : Infinity;

/** Balance-weighted mean rate. Unpriced debts are excluded, not counted as 0. */
function weightedRate(rows: { balance: number; rate: number | null }[]): number | null {
  let w = 0;
  let sum = 0;
  for (const r of rows) {
    if (r.rate === null || !Number.isFinite(r.rate) || r.balance <= 0) continue;
    w += r.balance;
    sum += r.balance * r.rate;
  }
  return w > 0 ? Math.round((sum / w) * 100) / 100 : null;
}

const VARIABLE_RE = /משתנה|פריים/;

/**
 * The instalment is the month's interest and the balance does not move — as
 * the importer read it (lib/payment-shape), so the flag and the row agree. Not
 * a balloon: a balloon states when the principal falls due.
 */
function isInterestOnly(l: DebtLine): boolean {
  return l.interestOnly;
}

/**
 * CPI-linked.
 *
 * A מט"ח track is linked to a CURRENCY, and "צמוד דולר" contains צמוד — so it
 * used to count into the index exposure, which is the one exposure it does not
 * carry. It is excluded here and named by its own slice below instead.
 */
function isLinked(tr: InterestTrack): boolean {
  if (fxCurrencyOf(tr.linkage, tr.type)) return false;
  return !/לא\s*צמוד/.test(tr.linkage) && tr.linkage.includes("צמוד");
}

function isVariable(tr: InterestTrack): boolean {
  return VARIABLE_RE.test(tr.type) || tr.anchor.includes("פריים");
}

/** "פריים" / "קבועה צמודה" / … — the same wording the ledger uses. */
function trackSliceLabel(tr: InterestTrack): string {
  // The currency names the track — see trackName in lib/credit-parser/loan-mapping.
  const fx = fxCurrencyOf(tr.linkage, tr.type);
  if (fx) return fx === "USD" ? 'מט"ח דולר' : fx === "EUR" ? 'מט"ח יורו' : 'צמודה למט"ח';
  if (tr.anchor.includes("פריים")) return "פריים";
  if (tr.type.includes("ללא") || tr.type.includes("אפס")) return "ללא ריבית";
  const kind = tr.type.includes("משתנה") ? "משתנה" : tr.type.includes("קבועה") ? "קבועה" : tr.type.trim();
  const link = /לא\s*צמוד/.test(tr.linkage) ? "לא צמודה" : tr.linkage.includes("צמוד") ? "צמודה" : "";
  return [kind, link].filter(Boolean).join(" ") || "לא מסווג";
}

/**
 * Identity of a debt across two household reports.
 *
 * A jointly-held mortgage prints in full on both spouses' reports, so counting
 * both doubles the two numbers that matter. Same shape as the ledger's loanKey
 * — lender, size, price, term — with the balance bucketed to ₪50 because the
 * two reports are rarely pulled the same morning.
 */
/**
 * What makes a debt the same debt in the other spouse's report.
 *
 * The same rule the ledger keys on — see loanKey in lib/credit. It used to
 * include the balance (bucketed to ₪50), the rate and the remaining term, all
 * three of which are read AS OF each report's own date: two reports pulled a
 * month apart described the household's joint mortgage differently, nothing
 * matched, and this engine counted it twice while claiming it had folded
 * "joint debts" together. What identifies a debt is when it was taken, when it
 * ends and how much was borrowed; none of those move.
 *
 * The role stays in the key here on purpose. This engine reports what each
 * document SAID — a debt one spouse guarantees is a guarantee on their report —
 * and it states the two separately. (The ledger resolves them to one owed row,
 * because a board is one household's position, not one document's claim.)
 */
/**
 * The debt itself, with no claim about who is on the hook for it.
 *
 * lineKey adds the role; this is what is left when you take it away, and it is
 * how a guarantee is recognised as the very loan somebody else here owes.
 */
function debtIdentity(l: DebtLine): string {
  const stated = [l.startDate, l.endDate, l.original > 0 ? String(l.original) : ""].filter(Boolean);
  const identified = stated.length >= 2;
  return [
    l.category,
    l.type,
    l.bank.replace(/\s+/g, ""),
    l.startDate,
    l.endDate,
    l.original > 0 ? Math.round(l.original) : "",
    // Only where the document printed too little to identify the debt does its
    // shape have to stand in — and then the old brittleness is the safer error,
    // because a false merge hides a real debt.
    identified ? "" : Math.round(l.balance / 50),
    identified ? "" : l.rate === null ? "-" : l.rate.toFixed(2),
    identified ? "" : (l.months ?? "-"),
  ].join("|");
}

function lineKey(l: DebtLine): string {
  return `${l.role}|${debtIdentity(l)}`;
}

/* -------------------------------------------------------------- debt lines */

/**
 * A facility's price, read straight off its interest tracks.
 *
 * Two numbers, because one cannot honestly answer the question. The report quotes
 * up to five rates per revolving facility and marks which of them the drawn money
 * actually sits on (201-038). `onDrawn` is what the balance costs; `maxQuoted` is
 * what the rest of the limit would cost if it were used. Collapsing them loses the
 * distinction in both directions:
 *
 *   - כאל's ₪3,192 card quotes 17.00% and 17.90% with neither marked drawn.
 *     Reporting 17.90% as the price of the balance is a guess presented as a fact.
 *   - Discount's ₪1,029 facility sits on an interest-free track while quoting
 *     17.23% on the rest. Reporting 0% tells a client their card is free.
 *
 * Computed here rather than taken from extractLoans, which drops any transaction
 * with no balance — that is why a ₪15,000 מזרחי limit quoting five rates used to
 * arrive with no rate at all.
 */
function trackPricing(tracks: InterestTrack[]): {
  onDrawn: number | null;
  maxQuoted: number | null;
  interestFree: boolean;
} {
  const nominal = (tr: InterestTrack) => {
    const n = parseFloat(tr.nominal);
    return Number.isFinite(n) ? n : null;
  };
  const free = (tr: InterestTrack) => tr.type.includes("ללא") || tr.type.includes("אפס");

  let w = 0;
  let wsum = 0;
  for (const tr of tracks) {
    const used = num(tr.utilization);
    if (used <= 0) continue;
    const n = free(tr) ? 0 : nominal(tr);
    if (n === null) continue;
    wsum += used * n;
    w += used;
  }

  const quoted = tracks.filter((tr) => !free(tr)).map(nominal).filter((n): n is number => n !== null && n > 0);
  const drawnFree = tracks.some((tr) => free(tr) && num(tr.utilization) > 0);

  return {
    onDrawn: w > 0 ? Math.round((wsum / w) * 100) / 100 : null,
    maxQuoted: quoted.length ? Math.max(...quoted) : null,
    interestFree: drawnFree && w > 0 && wsum === 0,
  };
}

function toLine(
  t: Transaction,
  loan: ExtractedLoan | undefined,
  reporter: string
): DebtLine {
  const f = t.fields;
  const balance = loan?.balance ?? num(f["201-049"]);
  const limit = num(f["201-020"]);
  const rateStr = loan?.interest ?? "";
  const rate = rateStr === "" ? null : Number(rateStr);
  const paymentType = f["201-047"] ?? "";
  const frequency = f["201-044"] ?? "";
  const pricing = trackPricing(t.interestTracks);

  return {
    uid: t.uid,
    bank: t.source || "—",
    type: f["201-002"] ?? "",
    category: liabilityCategory(t),
    role: t.role,
    section: t.section,
    balance,
    original: num(f["201-045"]),
    limit,
    rate: rate !== null && Number.isFinite(rate) ? rate : null,
    monthly: loan?.displayMonthly ?? num(f["201-046"]),
    paidActually: num(f["201-048"]),
    months: loan?.months ? Number(loan.months) : null,
    startDate: f["201-016"] ?? "",
    endDate: f["201-018"] ?? "",
    status: f["201-022"] ?? "",
    purpose: f["201-017"] ?? "",
    frequency,
    paymentType,
    // The importer's reading when there is a row; the words alone otherwise.
    balloon: (loan ? loan.balloon : wordShape(paymentType, frequency) === "balloon") || !!f["201-054"],
    interestOnly: loan ? loan.interestOnly : wordShape(paymentType, frequency) === "interestOnly",
    overdue: num(f["201-051"]),
    arrearsRange: f["201-050"] ?? "",
    firstMiss: f["201-052"] ?? "",
    lastPaid: f["201-053"] ?? "",
    track: trackLabel(t.interestTracks, f["201-021"] ?? ""),
    tracks: t.interestTracks,
    collateral: t.collateral,
    remarks: t.remarks,
    grids: t.grids,
    utilization: limit > 0 ? Math.round((balance / limit) * 1000) / 10 : null,
    peak: num(f["201-072"]),
    rateOnDrawn: pricing.onDrawn,
    rateMaxQuoted: pricing.maxQuoted,
    interestFree: pricing.interestFree,
    // A printed "0" is a claim; an absent field is a gap. num() collapses both to
    // zero, so which one it was is recorded before that happens — it is the
    // difference between "approved limit ₪0" and "no limit on record", and the
    // second must never enter a utilisation denominator.
    reported: {
      limit: f["201-020"] !== undefined,
      monthly: f["201-046"] !== undefined,
      paid: f["201-048"] !== undefined,
      peak: f["201-072"] !== undefined,
    },
    // extractLoans displays the printed payment when there is one and its own
    // amortised figure otherwise; only the knownPayment tells the two apart.
    monthlySource: loan
      ? loan.knownPayment > 0
        ? "reported"
        : loan.displayMonthly > 0
          ? "computed"
          : f["201-046"] !== undefined
            ? "reported"
            : "none"
      : f["201-046"] !== undefined
        ? "reported"
        : "none",
    // Two independent signs that the charge is notional: the arrears cover the
    // whole balance, or the term is over and the report shows nothing paid.
    chargeNotPaid: (() => {
      const owed = num(f["201-049"]);
      const unpaid = num(f["201-051"]);
      if (owed > 0 && unpaid >= owed * 0.995) return true;
      const end = dmy(f["201-018"]);
      const paid = num(f["201-048"]);
      return !!end && end.getTime() < Date.now() && paid <= 0 && num(f["201-046"]) > 0;
    })(),
    instalment: false,
    shared: false,
    reportedBy: [reporter],
  };
}

// (A current account that was closed is printed among the open ones, with nothing owed: buildLines leaves it out, and its
// months went with it.)
type Printed = CreditReport["transactions"][number];
const holdsNothing = (t: Printed) => t.section === "inactive" || (num(t.fields["201-049"]) <= 0 && num(t.fields["201-020"]) <= 0);
/** Closed with a debt the lender did not get back: written off (201-056), or closed "and not paid in full". */
const closedUnpaid = (t: Printed) => num(t.fields["201-056"]) > 0 || (t.fields["201-022"] ?? "").includes("אך לא שולמה");
/** And those on which payments came back. */
function closedReturnsOf(reports: CreditReport[]): NonNullable<Analysis["closedReturns"]> {
  const back = (g: MonthlyGrid) => (g.label.includes("שיקים שחזרו") || g.label.includes("הוראות לחיוב חשבון שלא")) && g.rows.some((r) => r.months.some((m) => num(m ?? "") > 0));
  return reports.flatMap((r) =>
    r.transactions
      .filter((t) => holdsNothing(t) && t.role !== "guarantor" && t.grids.some(back))
      .map((t) => ({ bank: toLine(t, undefined, "").bank, reportedBy: r.client?.name || "דוח", grids: t.grids.filter(back) }))
  );
}
/**
 * The client's own accounts that are closed and were paid late: what they were, and the months. In no list and no total
 * (a settled loan is history, not exposure), but the lateness is the client's, and a mortgage that was months late and has
 * just been refinanced is read by every underwriter.
 */
function closedLateOf(reports: CreditReport[]): NonNullable<Analysis["closedLate"]> {
  const late = (g: MonthlyGrid) => g.label.includes("היסטוריית פיגורים") && g.rows.some((r) => r.months.some((m) => num(m ?? "") > 0));
  return reports.flatMap((r) =>
    r.transactions
      .filter((t) => holdsNothing(t) && t.role !== "guarantor" && t.grids.some(late))
      .map((t) => ({ category: liabilityCategory(t), bank: toLine(t, undefined, "").bank, reportedBy: r.client?.name || "דוח", grids: t.grids.filter(late), ...(closedUnpaid(t) ? { lost: true as const } : {}) }))
  );
}

/**
 * The client's own accounts closed with a debt the lender did not get back: written off (201-056), or closed "and not paid in
 * full". A joint account that two people's reports both print is one.
 */
function writtenOffOf(reports: CreditReport[]): NonNullable<Analysis["writtenOff"]> {
  const out = new Map<string, NonNullable<Analysis["writtenOff"]>[number]>();
  for (const r of reports)
    for (const t of r.transactions) {
      const amount = num(t.fields["201-056"]);
      if (t.role === "guarantor" || !closedUnpaid(t)) continue;
      const bank = toLine(t, undefined, "").bank;
      out.set(`${bank}|${t.fields["201-029"] ?? ""}|${t.fields["201-016"] ?? ""}|${amount}`, { category: liabilityCategory(t), bank, reportedBy: r.client?.name || "דוח", amount, on: t.fields["201-023"] ?? t.fields["201-006"] ?? "" });
    }
  return Array.from(out.values());
}

/**
 * Every liability across every loaded report, joint debts folded together.
 *
 * Closed transactions are dropped — a settled loan is history, not exposure —
 * but everything still open is kept, including the revolving facilities and
 * overdrafts the simulator itself cannot model.
 */
function buildLines(reports: CreditReport[]): DebtLine[] {
  const out: DebtLine[] = [];
  /**
   * Candidates per key, and which of them are still unclaimed.
   *
   * MATCHING IS ONE-TO-ONE, the same rule the ledger's mergeReportLoans follows.
   * A single index per key looked sufficient — until a report held two debts the
   * key cannot tell apart. This household's mortgage has two ₪18,500 tranches
   * opened the same day and maturing the same day, differing only in track; the
   * second was never registered, so when the spouse's report arrived only the
   * first could match. The other folded onto nothing and was pushed as new: 15
   * mortgages instead of 14, ₪1,370,874 instead of ₪1,352,841, and a "13
   * התחייבויות משותפות" that was one short of the truth.
   */
  const byKey = new Map<string, number[]>();
  const free = new Set<number>();

  for (let ri = 0; ri < reports.length; ri += 1) {
    const report = reports[ri];
    const reporter = report.client?.name || "דוח";
    // extractLoans has already back-solved rate and term; join on uid rather
    // than repeat that arithmetic here.
    const priced = new Map(extractLoans(report).map((l) => [l.uid, l]));

    // Everything gathered so far is a candidate for THIS report, and each may
    // absorb one of its lines. Reset per report rather than once: a third
    // document has to be able to match a debt the second already matched, while
    // lines this report adds must not be matched by this same report.
    free.clear();
    for (let i = 0; i < out.length; i += 1) free.add(i);

    for (const t of report.transactions) {
      if (t.section === "inactive") continue;
      const line = toLine(t, priced.get(t.uid), reporter);
      if (line.balance <= 0 && line.limit <= 0) continue;
      // A uid is `${section}-${n}`, numbered within its own report — so two
      // documents both name their first עו"ש "current-1". Across a merge those
      // are two different accounts at two different banks, and sharing an id
      // made them one row's worth of React key and one target for "הצג במסמך".
      // Namespaced here rather than in the parser, where the raw uid is what
      // `priced` is keyed by.
      line.uid = `r${ri}:${line.uid}`;

      const k = lineKey(line);
      // Merge only ACROSS reports, and only onto a line nobody has claimed yet.
      // Two facilities at one bank can legitimately look identical — same type,
      // both drawn to zero — and folding those together inside a single report
      // both loses a debt and claims a joint holding that does not exist.
      const hit = (byKey.get(k) ?? []).find((i) => free.has(i));
      if (hit !== undefined) {
        free.delete(hit);
        out[hit].shared = true;
        if (!out[hit].reportedBy.includes(reporter)) out[hit].reportedBy.push(reporter);
        continue;
      }
      // A new line, and a candidate for whatever report comes next.
      const i = out.length;
      out.push(line);
      const list = byKey.get(k);
      if (list) list.push(i);
      else byKey.set(k, [i]);
    }
  }

  return out.sort(
    (a, b) =>
      CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
      Number(a.role === "guarantor") - Number(b.role === "guarantor") ||
      b.balance - a.balance
  );
}

/* ----------------------------------------------------------------- rollups */

function categoryTotals(lines: DebtLine[]): CategoryTotals[] {
  return CATEGORY_ORDER.map((category) => {
    const rows = lines.filter((l) => l.category === category && l.role === "debtor");
    return {
      category,
      count: rows.length,
      balance: rows.reduce((s, l) => s + l.balance, 0),
      monthly: rows.reduce((s, l) => s + l.monthly, 0),
      limit: rows.reduce((s, l) => s + l.limit, 0),
      overdue: rows.reduce((s, l) => s + l.overdue, 0),
      rate: weightedRate(rows),
    };
  }).filter((c) => c.count > 0);
}

/**
 * Where the mortgage money actually sits, by track.
 *
 * A track's own utilization figure is used when the report gives one; when it
 * does not, the loan's balance is split evenly across its tracks. That is a
 * stated approximation rather than a silent one — without it a multi-track
 * mortgage would vanish from the mix entirely.
 */
function mortgageTracks(lines: DebtLine[]): TrackSlice[] {
  const bucket = new Map<string, { amount: number; rate: number; w: number; variable: boolean; linked: boolean }>();

  for (const l of lines) {
    if (l.category !== "mortgage" || l.role !== "debtor") continue;
    const tracks = l.tracks.length ? l.tracks : [];
    if (!tracks.length) {
      const cur = bucket.get("לא מסווג") ?? { amount: 0, rate: 0, w: 0, variable: false, linked: false };
      cur.amount += l.balance;
      bucket.set("לא מסווג", cur);
      continue;
    }
    // On a mortgage tranche the track's printed "utilization" is the principal
    // BEFORE CPI indexation, so summing it dropped ₪75,546 of a real ₪815,552
    // mortgage and understated the linked share (69% for 71.5%). It is used for
    // the split between tracks only; the money is the tranche's balance.
    const stated = tracks.reduce((s, tr) => s + num(tr.utilization), 0);
    for (const tr of tracks) {
      const amount = stated > 0 ? (l.balance * num(tr.utilization)) / stated : l.balance / tracks.length;
      if (amount <= 0) continue;
      const label = trackSliceLabel(tr);
      const nominal = Number(tr.nominal);
      const cur =
        bucket.get(label) ?? { amount: 0, rate: 0, w: 0, variable: isVariable(tr), linked: isLinked(tr) };
      cur.amount += amount;
      if (Number.isFinite(nominal) && nominal > 0) {
        cur.rate += nominal * amount;
        cur.w += amount;
      }
      bucket.set(label, cur);
    }
  }

  const total = Array.from(bucket.values()).reduce((s, v) => s + v.amount, 0);
  return Array.from(bucket.entries())
    .map(([label, v]) => ({
      label,
      amount: Math.round(v.amount),
      share: total > 0 ? v.amount / total : 0,
      rate: v.w > 0 ? Math.round((v.rate / v.w) * 100) / 100 : null,
      variable: v.variable,
      linked: v.linked,
    }))
    .sort((a, b) => b.amount - a.amount);
}

/**
 * Payment behaviour: bounced cheques, dishonoured direct debits, and the
 * per-transaction arrears history grid (buckets 1=30-59 days … 6=180+).
 */
function behaviour(reports: CreditReport[], lines: DebtLine[]): Behaviour {
  const own = { checksPresented: 0, checksReturned: 0, debitsPresented: 0, debitsDishonored: 0 };
  const guaranteed = { checksPresented: 0, checksReturned: 0, debitsPresented: 0, debitsDishonored: 0 };

  const sumGrid = (g: MonthlyGrid) =>
    g.rows.reduce((s, r) => s + r.months.reduce((a, m) => a + (m ? num(m) : 0), 0), 0);
  // The grid's twelve cells are January..December of the row's year.
  const whenOf = (g: MonthlyGrid) =>
    g.rows.flatMap((r) =>
      r.months.flatMap((m, i) => (m && num(m) > 0 ? [`${String(i + 1).padStart(2, "0")}/${r.year}`] : []))
    );
  const returnedWhen = new Set<string>();
  const dishonoredWhen = new Set<string>();

  // One population per figure, and it is stated: the client's own open accounts.
  // A closed account's instrument history is not current conduct, and a guaranteed
  // account's is not the client's conduct at all.
  for (const report of reports) {
    for (const t of report.transactions) {
      if (t.section === "inactive") continue;
      const into = t.role === "guarantor" ? guaranteed : own;
      for (const g of t.grids) {
        if (g.label.includes("שיקים שהוצגו")) into.checksPresented += sumGrid(g);
        else if (g.label.includes("שיקים שחזרו")) {
          into.checksReturned += sumGrid(g);
          if (into === own) whenOf(g).forEach((w) => returnedWhen.add(w));
        } else if (g.label.includes("הוראות לחיוב חשבון שלא")) {
          into.debitsDishonored += sumGrid(g);
          if (into === own) whenOf(g).forEach((w) => dishonoredWhen.add(w));
        }
        else if (g.label.includes("הוראות לחיוב חשבון")) into.debitsPresented += sumGrid(g);
      }
    }
  }

  // Worst arrears bucket per calendar month, over the same population.
  const byYear = new Map<string, (number | null)[]>();
  for (const l of lines.filter((x) => x.role === "debtor")) {
    for (const g of l.grids) {
      if (!g.label.includes("היסטוריית פיגורים")) continue;
      for (const row of g.rows) {
        const cur = byYear.get(row.year) ?? Array(12).fill(null);
        row.months.forEach((m, i) => {
          const v = m ? num(m) : 0;
          if (v > 0) cur[i] = Math.max(cur[i] ?? 0, v);
        });
        byYear.set(row.year, cur);
      }
    }
  }

  const arrears = Array.from(byYear.entries())
    .map(([year, months]) => ({ year, months }))
    .sort((a, b) => Number(b.year) - Number(a.year));

  let arrearsMonths = 0;
  let worstBucket = 0;
  for (const y of arrears) {
    for (const m of y.months) {
      if (m && m > 0) {
        arrearsMonths += 1;
        worstBucket = Math.max(worstBucket, m);
      }
    }
  }

  const chrono = (set: Set<string>) =>
    Array.from(set).sort((x, y) => {
      const [xm, xy] = x.split("/").map(Number);
      const [ym, yy] = y.split("/").map(Number);
      return xy - yy || xm - ym;
    });
  return {
    ...own,
    checksReturnedWhen: chrono(returnedWhen),
    debitsDishonoredWhen: chrono(dishonoredWhen),
    arrears,
    arrearsMonths,
    worstBucket,
    guaranteed,
  };
}

/** Map a תמצית block heading onto the same families the detail pages use. */
function categoryOfType(type: string): LiabilityCategory {
  if (/משכנת|לדיור/.test(type)) return "mortgage";
  if (/הלוואה/.test(type)) return "loan";
  if (/עובר ושב|עו["״]?ש/.test(type)) return "overdraft";
  if (/מסגרת|כרטיס/.test(type)) return "card";
  return "other";
}

/** Per-lender rows of the report's own summary, totals excluded. */
function sourceTotals(reports: CreditReport[]): SourceTotal[] {
  const out: SourceTotal[] = [];
  for (const r of reports) {
    for (const g of r.summary ?? []) {
      for (const b of g.blocks) {
        for (const row of b.rows) {
          if (row.isTotal) continue;
          // Which quantity the third column holds is decided by its own heading,
          // never assumed.
          // "גובה מסגרת" and "גובה מסגרות" — the plural does not contain the singular,
          // so the stem is what has to be matched.
          const isCeiling = /מסגר/.test(b.col3Label ?? "");
          const third = num(row.limit);
          out.push({
            role: g.role,
            transactionType: b.transactionType,
            category: categoryOfType(b.transactionType),
            source: row.source,
            count: row.idOrCount,
            limit: isCeiling ? third : 0,
            originalAmount: isCeiling ? 0 : third,
            col3Label: b.col3Label ?? "",
            balance: num(row.debtBalance),
            overdue: num(row.overdue),
          });
        }
      }
    }
  }
  return out;
}

/**
 * Does the detail agree with the summary?
 *
 * The transaction pages are parsed geometrically and can come up short when a
 * facility's block is laid out unusually; the summary is a plain table and
 * rarely does. Where they differ, the difference is stated rather than
 * quietly averaged away.
 */
function reconcile(reports: CreditReport[]): Reconciliation {
  const rows = sourceTotals(reports).filter((s) => s.role === "debtor");
  const summaryBalance = rows.reduce((s, r) => s + r.balance, 0);
  const summaryLimit = rows.reduce((s, r) => s + r.limit, 0);
  const summaryOriginal = rows.reduce((s, r) => s + r.originalAmount, 0);

  // BOTH SIDES COUNT EVERY DOCUMENT, duplicates and all.
  //
  // This asks one question — did the geometric parse of the transaction pages
  // come up short of the plain summary table? — and it is a question about a
  // document, not about a household. Measuring the summaries of two reports
  // against a DEDUPED detail made a couple's shared mortgage look like a
  // reading failure: ₪1,334,808 "missing", and an advisor told the analysis
  // "עלול לחסר" when it was complete. So the detail is re-counted here per
  // report, on the same terms as the summary, instead of reusing the merged
  // lines.
  let extractedBalance = 0;
  let extractedLimit = 0;
  let extractedOriginal = 0;
  for (const report of reports) {
    for (const t of report.transactions) {
      if (t.section === "inactive" || t.role !== "debtor") continue;
      const balance = num(t.fields["201-049"]);
      const limit = num(t.fields["201-020"]);
      if (balance <= 0 && limit <= 0) continue;
      extractedBalance += balance;
      extractedLimit += limit;
      extractedOriginal += num(t.fields["201-045"]);
    }
  }
  // Under ₪500 is rounding and column-order noise, not a disagreement.
  const TOL = 500;

  const balanceGap = Math.round(summaryBalance - extractedBalance);
  const limitGap = Math.round(summaryLimit - extractedLimit);
  const originalGap = Math.round(summaryOriginal - extractedOriginal);

  return {
    summaryBalance,
    summaryLimit,
    summaryOriginal,
    extractedBalance,
    extractedLimit,
    extractedOriginal,
    balanceGap,
    limitGap,
    originalGap,
    balanceDisagrees: balanceGap > TOL,
    limitDisagrees: limitGap > TOL,
    originalDisagrees: originalGap > TOL,
    // The parser says so itself when a block's stated count exceeds what it
    // could pull out of the detail pages.
    missingCounts: Array.from(
      new Set(reports.flatMap((r) => (r.warnings ?? []).filter((w) => w.includes("אימות ספירה"))))
    ),
  };
}

function inquiries(reports: CreditReport[], now: Date, lines: DebtLine[]): Inquiries {
  const all = reports.flatMap((r) => r.inquiriesByDate ?? []);
  const pending = reports.flatMap((r) => r.newCreditInquiries ?? []);

  // "בקשות שטרם אושרו" was a claim the report does not make — it lists requests,
  // not outcomes. On a real report Max's ₪4,940 loan request of 02/03 was the
  // ₪5,101 Max loan opened on 14/03, already in the table and the totals; and two
  // ₪350k+ current-account requests were ones the client GUARANTEES, presented as
  // borrowing of their own.
  const guarantor = (q: NewCreditInquiry) => /ערב/.test(q.relation ?? "");
  const kindOf = (t: string) =>
    /משכנת|לדיור/.test(t) ? "mortgage" : /הלוואה/.test(t) ? "loan" : /עו"?ש|עובר/.test(t) ? "overdraft" : /מסגרת|כרטיס/.test(t) ? "card" : "other";
  const used = new Set<string>();
  const matches = (q: NewCreditInquiry) => {
    const at = dmy(q.date);
    if (!at) return false;
    const who = lenderLabel(q.user) || q.user;
    const hit = lines.find((l) => {
      if (used.has(l.uid) || l.role !== "debtor") return false;
      if ((lenderLabel(l.bank) || l.bank) !== who) return false;
      if (kindOf(l.type) !== kindOf(q.transactionType ?? "")) return false;
      const opened = dmy(l.startDate);
      if (!opened) return false;
      const days = (opened.getTime() - at.getTime()) / 864e5;
      return days >= -7 && days <= 90;
    });
    if (hit) used.add(hit.uid);
    return !!hit;
  };
  const own = pending.filter((q) => !guarantor(q));
  const pendingMatched = own.filter(matches);
  const pendingOpen = own.filter((q) => !pendingMatched.includes(q));
  const pendingGuarantor = pending.filter(guarantor);

  const purposes = new Map<string, number>();
  for (const q of all) {
    const p = q.purpose?.trim() || "לא צוין";
    purposes.set(p, (purposes.get(p) ?? 0) + 1);
  }

  // Two things had to be separated here.
  //
  // First, a request for one's own report is the opposite of credit-seeking, and
  // the log mixes the two — "בקשה לדוח ריכוז נתונים" carries no requester at all.
  //
  // Second, one approach to one lender writes TWO rows: "בקשת אשראי חדשה" and the
  // "בקשה לחיווי אשראי" it triggers, sometimes days apart. Counting rows turned
  // three approaches into six. Rows from the same lender inside a month are one
  // event, which is also how an underwriter reads the page.
  const isSelf = (q: { purpose?: string; requester?: string }) =>
    /דוח ריכוז|בקשת לקוח/.test(q.purpose ?? "") || !(q.requester ?? "").trim();

  const lenderRows = all
    .filter((q) => !isSelf(q))
    .map((q) => ({ at: dmy(q.date), who: (q.requester ?? "").replace(/\s+/g, "") }))
    .filter((q): q is { at: Date; who: string } => q.at !== null)
    .sort((x, y) => y.at.getTime() - x.at.getTime());

  const DEDUPE_DAYS = 31;
  const applications: { at: Date; who: string }[] = [];
  for (const row of lenderRows) {
    const twin = applications.find(
      (k) =>
        k.who === row.who &&
        Math.abs(k.at.getTime() - row.at.getTime()) <= DEDUPE_DAYS * 864e5
    );
    if (!twin) applications.push(row);
  }

  return {
    total: all.length,
    selfPulls: all.filter(isSelf).length,
    last3: applications.filter((q) => monthsAgo(q.at, now) <= INQUIRY_WINDOW_MONTHS).length,
    last12: applications.filter((q) => monthsAgo(q.at, now) <= 12).length,
    pending,
    pendingOpen,
    pendingMatched,
    pendingGuarantor,
    byPurpose: Array.from(purposes.entries())
      .map(([purpose, count]) => ({ purpose, count }))
      .sort((a, b) => b.count - a.count),
  };
}

/* ------------------------------------------------------------------- flags */

/**
 * The ranked list of things an advisor must not miss.
 *
 * Each flag names its own evidence — the bank, the amount, the count — because
 * "high utilization" without the number is not a finding, it is a mood.
 */
/** A card or current account whose charge is a bill, not a loan repayment. */
const isCardBill = (l: DebtLine) => (l.category === "card" || l.category === "overdraft") && !l.instalment;

/** Which section a given debt is rendered in, so a finding can point at it. */
function sectionOf(l?: DebtLine): string {
  if (!l) return "picture";
  if (l.role === "guarantor") return "guarantees";
  if (l.category === "mortgage") return "mortgage";
  if (l.category === "loan") return "consumer";
  if (l.category === "card" || l.category === "overdraft") return "revolving";
  return "other";
}

/* ------------------------------------------------- the client page, decided here */

const EMPTY_ROW = (bank: string, family: ClientRow["family"], type: string): ClientRow => ({
  uids: [],
  bank,
  family,
  type,
  parts: 0,
  balance: 0,
  monthly: 0,
  monthlyNotPaid: 0,
  monthlyComputed: 0,
  monthlyUnreported: 0,
  months: null,
  late: false,
  overdue: 0,
  arrearsRange: "",
  rate: null,
  rateMaxQuoted: null,
  interestFree: false,
  minRate: null,
  maxRate: null,
  limit: 0,
  utilization: null,
  peak: 0,
  rolled: 0,
  reported: { limit: false, monthly: false, paid: false, peak: false },
  remarks: [],
  instalment: false,
});

/** Fold one liability into a row. */
function absorb(row: ClientRow, l: DebtLine): ClientRow {
  row.uids.push(l.uid);
  row.parts += 1;
  row.balance += l.balance;
  // Cash and notional charges kept apart — see ClientRow.monthly.
  if (l.chargeNotPaid) row.monthlyNotPaid += l.monthly;
  else {
    row.monthly += l.monthly;
    if (l.monthlySource === "computed") row.monthlyComputed += l.monthly;
    if (l.monthlySource === "none" && l.balance > 0) row.monthlyUnreported += 1;
  }
  row.limit += l.limit;
  row.peak += l.peak;
  row.overdue += l.overdue;
  if (l.months && (row.months === null || l.months > row.months)) row.months = l.months;
  if (l.overdue > 0 || l.arrearsRange) row.late = true;
  if (l.arrearsRange && l.arrearsRange > row.arrearsRange) row.arrearsRange = l.arrearsRange;
  if (l.rateOnDrawn !== null) row.rate = Math.max(row.rate ?? -Infinity, l.rateOnDrawn);
  if (l.rateMaxQuoted !== null) row.rateMaxQuoted = Math.max(row.rateMaxQuoted ?? -Infinity, l.rateMaxQuoted);
  if (l.interestFree) row.interestFree = true;
  if (l.rate !== null) {
    row.minRate = row.minRate === null ? l.rate : Math.min(row.minRate, l.rate);
    row.maxRate = row.maxRate === null ? l.rate : Math.max(row.maxRate, l.rate);
  }
  // Only a printed 201-048 can evidence a rolled charge; an absent one is silence,
  // not non-payment.
  if (l.reported.paid && l.paidActually > 0 && l.monthly - l.paidActually > 1)
    row.rolled += l.monthly - l.paidActually;
  for (const k of ["limit", "monthly", "paid", "peak"] as const)
    if (l.reported[k]) row.reported[k] = true;
  for (const r of l.remarks) if (!row.remarks.includes(r)) row.remarks.push(r);
  if (l.instalment) row.instalment = true;
  return row;
}

/**
 * Build the client page from the analysis.
 *
 * Mortgages and consumer loans fold to one row per lender — a מסלול is an artefact
 * of how the bank booked the loan, and a household with a fourteen-tranche mortgage
 * has three mortgages at three banks. Revolving facilities do NOT fold: מזרחי holds
 * two separate ₪15,000 lines and a client needs to see both, and the point of the
 * section is what each card costs.
 */
function buildClientView(a: Omit<Analysis, "flags" | "clientView">, flags: Flag[]): ClientView {
  const own = a.lines.filter((l) => l.role === "debtor");

  const byLender = (lines: DebtLine[], family: "mortgage" | "loan"): ClientRow[] => {
    const by = new Map<string, ClientRow>();
    for (const l of lines) {
      const k = l.bank.replace(/\s+/g, "");
      by.set(k, absorb(by.get(k) ?? EMPTY_ROW(l.bank, family, l.type), l));
    }
    return Array.from(by.values()).sort((x, y) => y.balance - x.balance || y.monthly - x.monthly);
  };

  // One row per facility. No monthly gate: a card that has stopped being serviced
  // is the most important row on the page, and gating on monthly > 0 hid every
  // revolving facility on a real report — ₪347,593 of it.
  const allCardRows = own
    .filter((l) => l.category === "card" || l.category === "overdraft")
    .map((l) => {
      const row = absorb(EMPTY_ROW(l.bank, "card", l.type), l);
      row.utilization = l.utilization;
      return row;
    })
    .sort((x, y) => y.monthly - x.monthly || y.balance - x.balance);
  // An open facility with nothing on it is a fact, not a row. See ClientSection.unused.
  const isUnused = (r: ClientRow) =>
    r.balance === 0 && r.monthly === 0 && r.monthlyNotPaid === 0 && !r.late && r.overdue === 0 &&
    !r.remarks.some((x) => /הוצאה לפועל|לא התקבל כל תשלום/.test(x));
  const cardRows = allCardRows.filter((r) => !isUnused(r));
  const unusedCards = allCardRows.filter(isUnused);

  const sections: ClientSection[] = [
    { key: "mortgage" as const, title: "משכנתאות", accent: "#4a4691", rows: byLender(own.filter((l) => l.category === "mortgage"), "mortgage") },
    { key: "loan" as const, title: "הלוואות", accent: "#c77e4a", rows: byLender(own.filter((l) => l.category === "loan"), "loan") },
    {
      key: "card" as const,
      title: "כרטיסי אשראי ומסגרות",
      accent: "#0d8b9b",
      rows: cardRows,
      unused: unusedCards.length
        ? { count: unusedCards.length, limit: unusedCards.reduce((s, r) => s + r.limit, 0) }
        : undefined,
    },
  ].filter((s) => s.rows.length > 0 || s.unused);

  // Anything the categoriser did not place. Without this a new transaction type
  // would silently vanish from the page while still counting in the footer.
  const placed = new Set([...sections.flatMap((s) => s.rows.flatMap((r) => r.uids)), ...unusedCards.flatMap((r) => r.uids)]);
  const orphans = own.filter((l) => !placed.has(l.uid));
  if (orphans.length) {
    sections.push({
      key: "loan",
      title: "התחייבויות נוספות",
      accent: "#a1a1a6",
      rows: byLender(orphans, "loan"),
    });
  }

  const shownBalance = sections.reduce((s, sec) => s + sec.rows.reduce((t, r) => t + r.balance, 0), 0);
  const isBillRow = (sec: ClientSection, r: ClientRow) => sec.key === "card" && !r.instalment;
  const shownRepayment = sections.reduce(
    (s, sec) => s + sec.rows.reduce((t, r) => t + (isBillRow(sec, r) ? 0 : r.monthly), 0),
    0
  );
  const shownCards = sections.reduce(
    (s, sec) => s + sec.rows.reduce((t, r) => t + (isBillRow(sec, r) ? r.monthly : 0), 0),
    0
  );

  // Grouped, then by severity; each sentence's rows are on the page by construction.
  const worries = clientWorries(a, flags);

  // The footer's figures, taken apart — the same populations as the totals
  // (own debts, charges being serviced), so the parts cannot describe a
  // different number than the one printed above them.
  const repaying = own.filter((l) => !isCardBill(l));
  const billing = own.filter(isCardBill);
  const serviced = repaying.filter((l) => !l.chargeNotPaid);
  const computed = serviced.filter((l) => l.monthlySource === "computed" && l.monthly > 0);
  const paidRows = repaying.filter((l) => l.reported.paid);
  const monthlyParts = {
    computed: computed.reduce((s, l) => s + l.monthly, 0),
    computedCount: computed.length,
    paid: paidRows.reduce((s, l) => s + l.paidActually, 0),
    paidCount: paidRows.length,
    notPaid: repaying.filter((l) => l.chargeNotPaid).reduce((s, l) => s + l.monthly, 0),
    unreportedCount: serviced.filter((l) => l.monthlySource === "none" && l.balance > 0).length,
  };
  const cardParts = {
    count: billing.filter((l) => !l.chargeNotPaid && l.monthly > 0).length,
    unreportedCount: billing.filter((l) => !l.chargeNotPaid && l.monthlySource === "none" && l.balance > 0).length,
  };

  return {
    sections,
    worries,
    footer: { balance: a.totals.balance, monthly: a.totals.monthlyRepayment, cards: a.totals.monthlyCardBills },
    monthlyParts,
    cardParts,
    guaranteedBalance: a.totals.guaranteedBalance,
    shownBalance,
    unshownBalance: Math.round(a.totals.balance - shownBalance),
    unshownMonthly: Math.round(a.totals.monthly - shownRepayment - shownCards),
  };
}

/** Three findings that describe one debt from different sides. */
const DISTRESS = ["arrears-now", "remark-enforced", "remark-nopay"];

/**
 * The client page's findings: one line each, grouped, with overlaps folded.
 *
 * Arrears, an enforcement remark and "no payment received" were three separate
 * lines that could all be about the same card — "יש פיגור בתשלומים", "חלק
 * מההתחייבויות מטופלות בהוצאה לפועל", "יש התחייבויות שלא שולם בהן דבר" — none
 * naming the lender or the amount. They are rebuilt here per lender, from the
 * debts themselves, so each line says whose debt, how much and since when.
 */
function clientWorries(a: Omit<Analysis, "flags" | "clientView">, flags: Flag[]): ClientWorry[] {
  const money = (n: number) => Math.round(n).toLocaleString("en-US");
  const items = flags.map(worryOf).filter((w): w is ClientWorry => w !== null);
  const distress = items.filter((w) => DISTRESS.includes(w.id));
  const rest = items.filter((w) => !DISTRESS.includes(w.id));

  const perLender: ClientWorry[] = [];
  if (distress.length) {
    const uids = new Set(distress.flatMap((w) => w.uids ?? []));
    const by = new Map<string, DebtLine[]>();
    for (const l of a.lines) {
      if (!uids.has(l.uid)) continue;
      const k = lenderLabel(l.bank) || l.bank;
      by.set(k, [...(by.get(k) ?? []), l]);
    }
    for (const [lender, ls] of Array.from(by.entries())) {
      const late = ls.filter((l) => l.overdue > 0 || l.arrearsRange);
      const enforced = ls.filter((l) => l.remarks.some((r) => r.includes("הוצאה לפועל")));
      const nopay = ls.filter((l) => l.remarks.some((r) => r.includes("לא התקבל כל תשלום")));
      const overdue = late.reduce((s, l) => s + l.overdue, 0);
      const range = late.map((l) => l.arrearsRange).filter(Boolean).sort().reverse()[0] ?? "";
      const facts: string[] = [];
      if (late.length)
        facts.push(
          `${overdue > 0 ? `בדוח מופיע סכום של ${money(overdue)} ₪ בפיגור` : "בדוח מופיע פיגור"}${
            range ? ` של ${range}` : ""
          }${late.length > 1 ? `, ב-${late.length} התחייבויות` : ""}.`
        );
      if (enforced.length)
        facts.push(
          enforced.length === 1
            ? "התחייבות אחת מסומנת כמטופלת בהוצאה לפועל."
            : `${enforced.length} התחייבויות מסומנות כמטופלות בהוצאה לפועל.`
        );
      if (nopay.length)
        facts.push(
          nopay.length === 1
            ? "בהתחייבות אחת מצוין שלא התקבל כל תשלום."
            : `ב-${nopay.length} התחייבויות מצוין שלא התקבל כל תשלום.`
        );
      const mine = new Set(ls.map((l) => l.uid));
      const severity =
        distress
          .filter((w) => (w.uids ?? []).some((u) => mine.has(u)))
          .map((w) => w.severity)
          .sort((x, y) => SEVERITY_ORDER.indexOf(x) - SEVERITY_ORDER.indexOf(y))[0] ?? "high";
      perLender.push({
        id: `distress:${lender}`,
        title: `${late.length ? "פיגור בתשלומים" : enforced.length ? "הוצאה לפועל" : "לא התקבל תשלום"} — ${lender}`,
        say: facts.join(" "),
        next: late.length
          ? "יש לברר אם הפיגור הוסדר מאז תאריך הדוח."
          : enforced.length
            ? "יש לברר את מצב הטיפול ואת יתרת החוב."
            : "יש לברר את מצב החוב מול המלווה.",
        severity,
        group: worryGroup("arrears-now", severity),
        uids: ls.map((l) => l.uid),
      });
    }
  }

  // The per-lender lines take the place of the first distress finding.
  const at = items.findIndex((w) => DISTRESS.includes(w.id));
  const merged = rest.slice();
  if (perLender.length) merged.splice(Math.max(0, items.slice(0, at).filter((w) => !DISTRESS.includes(w.id)).length), 0, ...perLender);

  return orderWorries(
    mergeWorries(merged, [
      { ids: ["revolving", "revolving-peak"], title: "ניצול מסגרות" },
      { ids: ["card-charge", "card-rolled"], title: "חיוב שוטף בכרטיסים" },
    ])
  );
}

function buildFlags(a: Omit<Analysis, "flags" | "clientView">): Flag[] {
  const flags: Flag[] = [];
  const own = a.lines.filter((l) => l.role === "debtor");
  const push = (f: Flag) => flags.push(f);
  const money = (n: number) => Math.round(n).toLocaleString("en-US");
  /** "התחייבות אחת" / "3 התחייבויות" — Hebrew does not say "1 התחייבויות". */
  const debts = (n: number) => (n === 1 ? "התחייבות אחת" : `${n} התחייבויות`);
  /** When a run of failures happened: "ב-02/2026", or "בין 08/2022 ל-04/2024". */
  const when = (months: string[]) =>
    !months.length ? "" : months.length === 1 ? ` ב-${months[0]}` : ` בין ${months[0]} ל-${months[months.length - 1]}`;
  /** 201-050's buckets, 1=30-59 … 6=180+, as the floor of the range. */
  const bucketDays = (b: number) => [0, 30, 60, 90, 120, 150, 180][Math.min(6, Math.max(0, b))];

  /* ---- legal proceedings: the file-stoppers */
  if (a.legal.insolvency.length) {
    push({
      id: "insolvency",
      target: { section: "legal" },
      severity: "critical",
      title: "הליך חדלות פירעון",
      detail: `נמצאו ${a.legal.insolvency.length} הליכי חדלות פירעון או שיקום כלכלי. יש לברר סטטוס והכרעות לפני כל המשך טיפול.`,
      client: (() => {
        const sum = a.legal.insolvency.reduce((s, c) => s + num(c["151-009"] || c["151-007"]), 0);
        return show(
          `${a.legal.insolvency.length === 1 ? "בדוח מופיע הליך" : `בדוח מופיעים ${a.legal.insolvency.length} הליכי`} חדלות פירעון או שיקום כלכלי${
            sum > 0 ? `, בסכום מדווח של ${money(sum)} ₪` : ""
          }.`,
          undefined,
          { title: "הליך חדלות פירעון", next: "יש לברר את מצב ההליך ואת ההחלטות שניתנו בו." }
        );
      })(),
      amount: a.legal.insolvency.reduce((s, c) => s + num(c["151-009"] || c["151-007"]), 0),
    });
  }
  if (a.legal.executionOpen.length) {
    push({
      id: "execution",
      target: { section: "legal" },
      severity: "critical",
      title: "תיקים פתוחים בהוצאה לפועל",
      detail: `${a.legal.executionOpen.length === 1 ? "תיק פתוח אחד" : `${a.legal.executionOpen.length} תיקים פתוחים`}. יש לברר את מצב התיקים ואת יתרת החוב העדכנית לפני המשך הטיפול.`,
      client: show(
        `${a.legal.executionOpen.length === 1 ? "בדוח מופיע תיק פתוח" : `בדוח מופיעים ${a.legal.executionOpen.length} תיקים פתוחים`} בהוצאה לפועל${
          a.legal.executionDebt > 0 ? `, עם יתרת חוב מדווחת של ${money(a.legal.executionDebt)} ₪` : ""
        }.`,
        undefined,
        {
          title: a.legal.executionOpen.length === 1 ? "תיק פתוח בהוצאה לפועל" : "תיקים פתוחים בהוצאה לפועל",
          next: a.legal.executionOpen.length === 1 ? "יש לברר את מצבו ואת יתרת החוב." : "יש לברר את מצבם ואת יתרת החוב.",
        }
      ),
      amount: a.legal.executionDebt,
    });
  }
  const closedExec = a.legal.execution.length - a.legal.executionOpen.length;
  if (closedExec > 0) {
    push({
      id: "execution-closed",
      target: { section: "legal" },
      severity: "medium",
      title: "תיקי הוצאה לפועל שנסגרו",
      detail: `${closedExec} תיקים נסגרו ואינם חוב פתוח, אך נותרים בדוח ונקראים כהיסטוריה על ידי החתם.`,
      // Closed and paid. Telling a client about a file they already settled invites
      // alarm about something they cannot act on; the advisor still needs to see it
      // because an underwriter will read the history.
      client: silent("תיק שנסגר ואינו חוב פתוח — רלוונטי לחתם, לא ללקוח"),
    });
  }
  if (a.legal.nonPayment.length) {
    // The column that decides how much this hurts is "מאפשר העברת מידע ללשכה
    // בחיווי אשראי": it says the event may be passed to the bureau and shown in
    // the credit rating a lender actually pulls. An item that stays inside the
    // report is a conversation; one that reaches the bureau is priced.
    const toBureau = a.legal.nonPayment.filter((n) => n.allowsBureauTransfer).length;
    push({
      id: "nonpayment",
      target: { section: "legal" },
      severity: toBureau ? "critical" : "high",
      title: "נתונים המעידים על אי עמידה בפירעון",
      detail: toBureau
        ? `${a.legal.nonPayment.length} רשומות, מתוכן ${toBureau} ניתנות להעברה ללשכה ומופיעות בחיווי האשראי. יש לברר את מקור כל רשומה ואם הוסדרה.`
        : `${a.legal.nonPayment.length} רשומות שאינן מועברות ללשכה, אך מופיעות בדוח ויידרש עליהן הסבר.`,
      client: show(
        toBureau
          ? `בדוח מופיעות ${a.legal.nonPayment.length} רשומות על אי עמידה בתשלומים, ${toBureau === a.legal.nonPayment.length ? "וכולן ניתנות" : `${toBureau} מהן ניתנות`} להעברה ללשכת נתוני אשראי.`
          : `בדוח מופיעות ${a.legal.nonPayment.length} רשומות על אי עמידה בתשלומים, שאינן מועברות ללשכת נתוני אשראי.`,
        undefined,
        { title: "רישום על אי עמידה בתשלומים", next: "יש לברר את מקור הרשומות ואם הוסדרו." }
      ),
      where: a.legal.nonPayment.map((n) => n.source).filter(Boolean),
    });
  }
  const openRequests = a.legal.adminActions.filter((x) => !/הסתיים|טופל/.test(x.status || ""));
  if (openRequests.length) {
    push({
      id: "admin",
      target: { section: "meta" },
      severity: "info",
      title: "פניות פתוחות מול מערכת נתוני אשראי",
      detail: `${openRequests.length} פניות שטרם הסתיימו (${openRequests
        .map((x) => x.type)
        .join(", ")}). אם מדובר בתיקון מידע, ייתכן שהתמונה תשתנה.`,
      client: silent("פנייה מנהלית מול מערכת נתוני אשראי — לא מצב פיננסי של הלקוח"),
    });
  }

  /* ---- arrears, now and historic */
  const inArrears = own.filter((l) => l.overdue > 0 || l.arrearsRange);
  if (inArrears.length) {
    push({
      id: "arrears-now",
      target: { section: sectionOf(inArrears[0]), uids: inArrears.map((l) => l.uid) },
      severity: "high",
      title: "פיגורים פעילים",
      detail: `${inArrears.length} התחייבויות בפיגור${
        inArrears.some((l) => l.arrearsRange) ? ` (הטווח החמור: ${inArrears.map((l) => l.arrearsRange).filter(Boolean).sort().reverse()[0]})` : ""
      }.`,
      // Rebuilt per lender on the client page — see clientWorries.
      client: show("יש פיגור בתשלומים", inArrears.map((l) => l.uid)),
      amount: inArrears.reduce((s, l) => s + l.overdue, 0),
      where: Array.from(new Set(inArrears.map((l) => l.bank))),
    });
  }
  if (a.behaviour.arrearsMonths > 0) {
    push({
      id: "arrears-history",
      target: { section: "behaviour" },
      severity: a.behaviour.worstBucket >= 4 ? "high" : "medium",
      title: "היסטוריית פיגורים",
      detail: `${a.behaviour.arrearsMonths} חודשים עם פיגור בהיסטוריה${
        a.behaviour.worstBucket >= 4 ? `, כולל פיגור של ${bucketDays(a.behaviour.worstBucket)} יום ומעלה` : ""
      }. יש לברר מתי היו הפיגורים ואם הוסדרו.`,
      client: show(
        `${a.behaviour.arrearsMonths === 1 ? "בדוח מופיע חודש אחד" : `בדוח מופיעים ${a.behaviour.arrearsMonths} חודשים`} עם פיגור בתשלומים בעבר${
          a.behaviour.worstBucket >= 4 ? `, כולל פיגור של ${bucketDays(a.behaviour.worstBucket)} יום ומעלה` : ""
        }.`,
        undefined,
        { title: "היסטוריית פיגורים", next: "כדאי לברר מתי היו הפיגורים ואם הוסדרו." }
      ),
    });
  }

  /* ---- remarks the report codes explicitly */
  const remarked = (needle: string) => own.filter((l) => l.remarks.some((r) => r.includes(needle)));
  const enforced = remarked("הוצאה לפועל");
  if (enforced.length) {
    push({
      id: "remark-enforced",
      target: { section: sectionOf(enforced[0]), uids: enforced.map((l) => l.uid) },
      severity: "high",
      title: "עסקאות בטיפול ההוצאה לפועל",
      detail: `${enforced.length} עסקאות מסומנות כמטופלות בהוצאה לפועל.`,
      client: show("חלק מההתחייבויות מטופלות בהוצאה לפועל", enforced.map((l) => l.uid)), // per lender — see clientWorries
      where: Array.from(new Set(enforced.map((l) => l.bank))),
    });
  }
  const noPayment = remarked("לא התקבל כל תשלום");
  if (noPayment.length) {
    push({
      id: "remark-nopay",
      target: { section: sectionOf(noPayment[0]), uids: noPayment.map((l) => l.uid) },
      severity: "high",
      title: "עסקאות בפיגור ללא תשלום כלל",
      detail: `${noPayment.length} עסקאות שלא התקבל בהן תשלום.`,
      client: show("יש התחייבויות שלא שולם בהן דבר", noPayment.map((l) => l.uid)), // per lender — see clientWorries
      where: Array.from(new Set(noPayment.map((l) => l.bank))),
    });
  }

  /* ---- payment instruments */
  if (a.behaviour.checksReturned > 0) {
    push({
      id: "checks",
      target: { section: "behaviour" },
      severity: a.behaviour.checksReturned >= 3 ? "high" : "medium",
      title: 'שיקים שחזרו (אכ"מ)',
      detail: `${a.behaviour.checksReturned} שיקים חזרו מתוך ${a.behaviour.checksPresented || "—"} שהוצגו${when(a.behaviour.checksReturnedWhen)}.`,
      client: show(
        `${a.behaviour.checksReturned === 1 ? "שיק אחד חזר" : `${a.behaviour.checksReturned} שיקים חזרו`}${
          a.behaviour.checksPresented ? ` מתוך ${a.behaviour.checksPresented} שהוצגו` : ""
        }${when(a.behaviour.checksReturnedWhen)}, לפי הדוח.`,
        undefined,
        { title: "שיקים שחזרו", next: "כדאי לברר את הסיבה ואם החוב הוסדר." }
      ),
    });
  }
  if (a.behaviour.debitsDishonored > 0) {
    push({
      id: "debits",
      target: { section: "behaviour" },
      severity: a.behaviour.debitsDishonored >= 3 ? "high" : "medium",
      title: "הוראות קבע שלא כובדו",
      detail: `${a.behaviour.debitsDishonored} הוראות לחיוב חשבון לא כובדו מתוך ${a.behaviour.debitsPresented || "—"}${when(a.behaviour.debitsDishonoredWhen)}.`,
      client: show(
        `${a.behaviour.debitsDishonored === 1 ? "הוראת קבע אחת לא כובדה" : `${a.behaviour.debitsDishonored} הוראות קבע לא כובדו`}${
          a.behaviour.debitsPresented ? ` מתוך ${a.behaviour.debitsPresented}` : ""
        }${
          a.behaviour.debitsDishonoredWhen.length === 1 && a.behaviour.debitsDishonored > 1
            ? `, כולן ב-${a.behaviour.debitsDishonoredWhen[0]}`
            : when(a.behaviour.debitsDishonoredWhen)
        }, לפי הדוח.`,
        undefined,
        { title: "הוראות קבע שלא כובדו", next: "כדאי לברר לאילו חיובים הן שייכות ואם הוסדרו." }
      ),
    });
  }

  const gb = a.behaviour.guaranteed;
  if (gb.checksReturned > 0 || gb.debitsDishonored > 0) {
    push({
      id: "guaranteed-behaviour",
      target: { section: "behaviour" },
      severity: "medium",
      title: "כשלי תשלום בחשבונות שהלקוח ערב להם",
      detail: `${[
        gb.checksReturned > 0 ? `${gb.checksReturned} שיקים שחזרו` : "",
        gb.debitsDishonored > 0 ? `${gb.debitsDishonored} הוראות קבע שלא כובדו` : "",
      ]
        .filter(Boolean)
        .join(" ו")} בחשבונות שהלקוח ערב להם ואינו הבעלים. אינם התנהלותו, אך הם מצב החוב שהוא ערב לו.`,
      client: show(
        `${[
          gb.checksReturned > 0 ? (gb.checksReturned === 1 ? "שיק אחד חזר" : `${gb.checksReturned} שיקים חזרו`) : "",
          gb.debitsDishonored > 0
            ? gb.debitsDishonored === 1
              ? "הוראת קבע אחת לא כובדה"
              : `${gb.debitsDishonored} הוראות קבע לא כובדו`
            : "",
        ]
          .filter(Boolean)
          .join(" ו")} בחשבונות שאתם ערבים להם ואינם שלכם.`,
        undefined,
        { title: "כשלי תשלום בחשבונות בערבותכם", next: "כדאי לברר את מצב החוב שאתם ערבים לו." }
      ),
    });
  }

  /* ---- status of the client record itself */
  const blocked = a.clients.filter((c) => c.systemStatus && !/רגיל|תקין/.test(c.systemStatus));
  if (blocked.length) {
    push({
      id: "client-status",
      target: { section: "meta" },
      severity: "high",
      title: `סטטוס לקוח: ${blocked[0].systemStatus}`,
      detail: "סטטוס שאינו רגיל במערכת נתוני האשראי — יש לברר את משמעותו מול הלקוח.",
      // Deliberately not shown: the status is about the client's record inside the
      // credit-data system, and its meaning has to be established with them before
      // it can be stated to them.
      client: silent("סטטוס הרשומה במערכת נתוני אשראי — לברור מול הלקוח לפני שנאמר לו"),
      where: blocked.map((c) => c.name),
    });
  }

  /* ---- revolving credit */
  const utilFraction = a.revolving.utilization === null ? null : a.revolving.utilization / 100;
  const utilHeat = utilisationHeat(utilFraction);
  if (utilHeat) {
    const stretched = a.lines.filter(
      (l) => utilisationHeat(l.utilization === null ? null : l.utilization / 100) !== null
    );
    // A balance above its own ceiling is a different fact from a high ratio, and
    // is said separately, in shekels — the aggregate ratio can hide it.
    const over = own.filter(
      (l) => (l.category === "card" || l.category === "overdraft") && l.reported.limit && l.limit > 0 && l.balance > l.limit
    );
    const excess = over.reduce((s, l) => s + (l.balance - l.limit), 0);
    const excessText =
      excess > 0
        ? ` ${over.length === 1 ? "במסגרת אחת" : `ב-${over.length} מסגרות`} היתרה גבוהה מהמסגרת המאושרת, ב-${money(excess)} ₪.`
        : "";
    push({
      id: "revolving",
      target: { section: "revolving", uids: stretched.map((l) => l.uid) },
      severity: utilHeat === "hot" ? "high" : "medium",
      title: "ניצול מסגרות גבוה",
      detail: `${a.revolving.utilization}% מהמסגרות המאושרות מנוצלות (${money(a.revolving.used)} ₪ מתוך ${money(a.revolving.limit)} ₪).${excessText}`,
      amount: a.revolving.used,
      client: show(
        `נוצלו ${Math.round(a.revolving.utilization ?? 0)}% מהמסגרות המאושרות (${money(a.revolving.used)} ₪ מתוך ${money(a.revolving.limit)} ₪).${excessText}`,
        stretched.map((l) => l.uid),
        { title: "ניצול מסגרות", next: "כדאי לבדוק את הריבית על היתרה המנוצלת." }
      ),
    });
  }

  // Balance with no approved ceiling behind it. Not a utilisation problem — there
  // is nothing to divide by — but the largest single debt on a real report was
  // exactly this, and dividing by the other facilities' limits is what produced
  // "ניצול 10,889.5%".
  if (a.revolving.unlimitedBalance > 0) {
    const noCeiling = a.lines.filter(
      (l) =>
        (l.category === "card" || l.category === "overdraft") &&
        l.role === "debtor" &&
        l.balance > 0 &&
        !(l.reported.limit && l.limit > 0)
    );
    push({
      id: "revolving-unlimited",
      target: { section: "revolving", uids: noCeiling.map((l) => l.uid) },
      severity: "high",
      title: "יתרה ללא מסגרת מאושרת בדוח",
      detail: `${Math.round(a.revolving.unlimitedBalance).toLocaleString("en-US")} ₪ נמצאים בחשבונות שהדוח אינו מציין להם מסגרת מאושרת. אין מול מה למדוד את הניצול; היתרה נספרת בסך ההתחייבויות.`,
      amount: a.revolving.unlimitedBalance,
      client: show(
        `${money(a.revolving.unlimitedBalance)} ₪ ביתרת חובה ${noCeiling.length === 1 ? "בחשבון שאין לו" : "בחשבונות שאין להם"} מסגרת מאושרת בדוח.`,
        noCeiling.map((l) => l.uid),
        { title: "יתרה ללא מסגרת מאושרת", next: "יש לברר אם קיימת מסגרת ומה הריבית על היתרה." }
      ),
    });
  }

  // A facility can look calm on the statement date and still have been run to
  // the ceiling mid-month. The peak is the number a lender reacts to.
  if (
    a.revolving.limit > 0 &&
    a.revolving.peak > a.revolving.used * UTILISATION_PEAK_EXCESS &&
    a.revolving.peak / a.revolving.limit >= UTILISATION_PEAK_RATIO
  ) {
    push({
      id: "revolving-peak",
      target: { section: "revolving" },
      severity: "medium",
      title: "שיא ניצול גבוה מהיתרה המוצגת",
      detail: `שיא הניצול במסגרות המאושרות היה ${Math.round(a.revolving.peak).toLocaleString("en-US")} ₪ מול יתרה מוצגת של ${Math.round(a.revolving.used).toLocaleString("en-US")} ₪ — המסגרת נוצלה כמעט במלואה במהלך החודש.`,
      client: show(
        `במהלך החודש נוצלו המסגרות עד ${money(a.revolving.peak)} ₪, לעומת יתרה של ${money(a.revolving.used)} ₪ ביום הדוח.`,
        undefined,
        { title: "שיא ניצול במהלך החודש", next: "כדאי לבדוק את התנועות בחשבון באותו חודש." }
      ),
      amount: a.revolving.peak,
    });
  }

  /* ---- what the plastic costs every month */
  if (a.cards.monthlyCharge > 0) {
    const share = a.totals.monthly > 0 ? a.cards.monthlyCharge / a.totals.monthly : 0;
    const billUids = a.lines.filter((l) => l.role === "debtor" && isCardBill(l)).map((l) => l.uid);
    push({
      id: "card-charge",
      target: {
        section: "revolving",
        uids: billUids,
      },
      severity: share >= 0.3 ? "medium" : "info",
      title: "חיוב שוטף בכרטיסי אשראי ומסגרות",
      detail: `${Math.round(a.cards.monthlyCharge).toLocaleString("en-US")} ₪ בחודש על פני ${a.cards.count} מסגרות${
        share > 0 ? ` — ${Math.round(share * 100)}% מסך ההחזר החודשי` : ""
      }. חיוב שאינו מופיע בתמהיל.`,
      // A CHARGE, as the report prints it (201-046) — not "יוצאים": what was paid
      // is 201-048, and the rolled part is its own line.
      client: show(
        `לפי הדוח, החיוב השוטף בכרטיסי אשראי ובמסגרות הוא ${money(a.cards.monthlyCharge)} ₪ בחודש. הוא מוצג בנפרד מהחזרי ההלוואות והמשכנתא.`,
        billUids,
        { title: "חיוב שוטף בכרטיסים", next: "כדאי לבדוק אילו חיובים כלולים בו." }
      ),
      amount: a.cards.monthlyCharge,
    });
  }
  if (a.cards.rolled > 0) {
    push({
      id: "card-rolled",
      target: {
        section: "revolving",
        uids: a.lines.filter((l) => l.monthly - l.paidActually > 1 && l.paidActually > 0).map((l) => l.uid),
      },
      severity: "high",
      title: "חיוב שלא נפרע במלואו",
      detail: `${Math.round(a.cards.rolled).toLocaleString("en-US")} ₪ מהחיוב החודשי לא שולמו בפועל וגולגלו קדימה. יש לבדוק את הריבית החלה על הסכום שנותר.`,
      client: show(
        `${money(a.cards.rolled)} ₪ מהחיוב בכרטיס לא נפרעו.`,
        a.lines.filter((l) => l.monthly - l.paidActually > 1 && l.paidActually > 0).map((l) => l.uid),
        { title: "חיוב שלא נפרע במלואו", next: "יש לבדוק את הריבית החלה על הסכום שנותר." }
      ),
      amount: a.cards.rolled,
    });
  }

  /* ---- price of the consumer debt */
  // A loan in arrears is not one to "improve the terms" of — it is in the
  // arrears line already, and a ₪32,274 debt 180+ days late does not reprice.
  const expensive = own.filter(
    (l) =>
      l.category === "loan" &&
      (l.rate ?? 0) >= DEAR_RATE_CONSUMER &&
      !(l.overdue > 0 || l.arrearsRange || l.chargeNotPaid)
  );
  if (expensive.length) {
    const worst = Math.max(...expensive.map((l) => l.rate ?? 0));
    const cheapest = Math.min(...expensive.map((l) => l.rate ?? 0));
    push({
      id: "expensive",
      target: { section: "consumer", uids: expensive.map((l) => l.uid) },
      severity: worst >= DEAR_RATE_CONSUMER_HIGH ? "high" : "medium",
      title: "הלוואות בריבית גבוהה",
      // The range of the set actually counted. "N loans at X% and above" where X
      // was the MAXIMUM of the set said the opposite of what it meant.
      detail: `${expensive.length} הלוואות בריבית ${
        cheapest === worst ? `${worst.toFixed(2)}%` : `${cheapest.toFixed(2)}%–${worst.toFixed(2)}%`
      }. כדאי לבדוק אם ניתן לשפר את התנאים, כולל מיחזור לתוך המשכנתא.`,
      client: show(
        `${expensive.length === 1 ? "הלוואה אחת" : `${expensive.length} הלוואות`}, ביתרה של ${money(
          expensive.reduce((s, l) => s + l.balance, 0)
        )} ₪, בריבית של ${cheapest === worst ? `${worst.toFixed(1)}%` : `${cheapest.toFixed(1)}%–${worst.toFixed(1)}%`}.`,
        expensive.map((l) => l.uid),
        { title: "ריבית ההלוואות", next: "כדאי לבדוק אם ניתן לשפר את התנאים." }
      ),
      amount: expensive.reduce((s, l) => s + l.balance, 0),
      where: Array.from(new Set(expensive.map((l) => l.bank))),
    });
  }

  /* ---- balloon exposure */
  const balloons = own.filter((l) => l.balloon);
  if (balloons.length) {
    push({
      id: "balloon",
      target: { section: sectionOf(balloons[0]), uids: balloons.map((l) => l.uid) },
      severity: "medium",
      title: "הלוואות בלון",
      detail: `${balloons.length} התחייבויות שהקרן בהן נפרעת בסוף התקופה. ההחזר החודשי הנוכחי אינו משקף את החבות.`,
      client: show(
        `${debts(balloons.length)} מסוג בלון, ביתרה של ${money(balloons.reduce((s, l) => s + l.balance, 0))} ₪: הקרן נפרעת בסוף התקופה, וההחזר החודשי אינו כולל אותה.`,
        balloons.map((l) => l.uid),
        { title: "הלוואות בלון", next: "כדאי לבדוק את מועד הפירעון ואת הסכום שיידרש בו." }
      ),
      amount: balloons.reduce((s, l) => s + l.balance, 0),
      where: Array.from(new Set(balloons.map((l) => l.bank))),
    });
  }

  /* ---- debts that are not repaid monthly */
  const offCadence = own.filter(
    (l) => l.frequency.trim() !== "" && !/חודשי/.test(l.frequency)
  );
  if (offCadence.length) {
    push({
      id: "non-monthly",
      target: { section: sectionOf(offCadence[0]), uids: offCadence.map((l) => l.uid) },
      severity: "medium",
      title: "התחייבות שאינה נפרעת חודשית",
      detail: `${offCadence.length === 1 ? "התחייבות אחת נפרעת" : `${offCadence.length} התחייבויות נפרעות`} בתדירות ${Array.from(new Set(offCadence.map((l) => l.frequency.trim()))).join(", ")}. שדה 201-046 מציג 0 משום שאין תשלום חודשי — לא משום שהנתון חסר. ההחזר החודשי המוצג עבורן הוא שקילות חודשית שחושבה כאן.`,
      // The cadence the report printed — it used to say "פעם בשנה" for every
      // non-monthly debt, quarterly ones included.
      client: show(
        `${offCadence.length === 1 ? "התחייבות אחת נפרעת" : `${offCadence.length} התחייבויות נפרעות`} שלא כל חודש (תדירות לפי הדוח: ${Array.from(
          new Set(offCadence.map((l) => l.frequency.trim()))
        ).join(", ")}). הסכום החודשי המוצג עבורן הוא ממוצע חודשי מחושב.`,
        offCadence.map((l) => l.uid),
        { title: "תשלום שאינו חודשי", next: "כדאי לוודא את מועד התשלום הבא ואת גובהו." }
      ),
      amount: offCadence.reduce((s, l) => s + l.balance, 0),
      where: Array.from(new Set(offCadence.map((l) => l.bank))),
    });
  }

  /* ---- instalments that buy no equity */
  const interestOnly = own.filter((l) => !l.balloon && isInterestOnly(l));
  if (interestOnly.length) {
    push({
      id: "interest-only",
      target: { section: sectionOf(interestOnly[0]), uids: interestOnly.map((l) => l.uid) },
      severity: "medium",
      title: "מסלולים בריבית בלבד",
      detail: `${interestOnly.length} התחייבויות משלמות ריבית ללא קרן — היתרה אינה קטנה מדי חודש. הדוח אינו מציין עד מתי (201-055 ריק), ולכן מועד המעבר להחזר מלא וגובהו אינם ידועים מהמסמך.`,
      client: show(
        `${interestOnly.length === 1 ? "התחייבות אחת משלמת" : `${interestOnly.length} התחייבויות משלמות`} ריבית בלבד, ביתרה של ${money(
          interestOnly.reduce((s, l) => s + l.balance, 0)
        )} ₪, והקרן אינה יורדת. הדוח אינו מציין מתי תתחיל פריעת הקרן.`,
        interestOnly.map((l) => l.uid),
        { title: "ריבית בלבד", next: "כדאי לברר זאת מול המלווה, ואת גובה ההחזר שיחול אז." }
      ),
      amount: interestOnly.reduce((s, l) => s + l.balance, 0),
      where: Array.from(new Set(interestOnly.map((l) => l.bank))),
    });
  }

  /* ---- mortgage risk composition */
  if (a.mortgage.balance > 0) {
    const varSeverity = variableSeverity(a.mortgage.variableShare);
    if (varSeverity) {
      push({
        id: "variable",
        target: { section: "mortgage" },
        severity: varSeverity,
        title: "חשיפה גבוהה לריבית משתנה",
        detail: `${Math.round(a.mortgage.variableShare * 100)}% מהמשכנתא במסלולים משתנים. ההחזר עשוי להשתנות במועדי עדכון הריבית.`,
        client: show(`${Math.round(a.mortgage.variableShare * 100)}% מיתרת המשכנתא במסלולים בריבית משתנה.`, undefined, {
          title: "ריבית משתנה",
          next: "ההחזר עשוי להשתנות במועדי עדכון הריבית.",
        }),
        amount: Math.round(a.mortgage.balance * a.mortgage.variableShare),
      });
    }
    if (linkedIsHigh(a.mortgage.linkedShare)) {
      push({
        id: "linked",
        target: { section: "mortgage" },
        severity: "medium",
        title: "חשיפה גבוהה למדד",
        detail: `${Math.round(a.mortgage.linkedShare * 100)}% מהמשכנתא צמודים למדד. עליית המדד מגדילה את הסכום הצמוד, לצד הפחתת החוב בתשלומים.`,
        client: show(`${Math.round(a.mortgage.linkedShare * 100)}% מיתרת המשכנתא צמודים למדד.`, undefined, {
          title: "הצמדה למדד",
          next: "עליית המדד מגדילה את הסכום הצמוד, לצד הפחתת החוב בתשלומים.",
        }),
        amount: Math.round(a.mortgage.balance * a.mortgage.linkedShare),
      });
    }
    if (a.mortgage.ltv !== null && a.mortgage.ltv >= LTV_TRIGGER) {
      push({
        id: "ltv",
        target: { section: "mortgage" },
        severity: a.mortgage.ltv >= LTV_HIGH ? "high" : "medium",
        title: `יחס מימון ${Math.round(a.mortgage.ltv * 100)}%`,
        detail: `יתרת המשכנתא ${money(a.mortgage.balance)} ₪ מול שווי בטוחות של ${money(a.mortgage.collateralValue)} ₪ בדוח. יש לבדוק את השווי העדכני ואת יחס המימון המותר במיחזור.`,
        client: show(
          `יתרת המשכנתא היא ${Math.round((a.mortgage.ltv ?? 0) * 100)}% משווי הנכס הרשום בדוח.`,
          undefined,
          { title: "יחס מימון", next: "כדאי לוודא שהשווי בדוח עדכני." }
        ),
      });
    }
  }

  /* ---- how the monthly burden is split */
  if (a.consumer.shareOfMonthly >= CONSUMER_MONTHLY_SHARE_TRIGGER && a.consumer.monthly > 0) {
    push({
      id: "consumer-weight",
      target: { section: "consumer" },
      severity: "medium",
      title: "משקל גבוה להלוואות צרכניות",
      detail: `${Math.round(a.consumer.shareOfMonthly * 100)}% מההחזר החודשי הולך להלוואות צרכניות ולא למשכנתא. כדאי לבדוק את תנאי ההלוואות האלה.`,
      client: show(
        `${Math.round(a.consumer.shareOfMonthly * 100)}% מההחזר החודשי (${money(a.consumer.monthly)} ₪) מיועדים להלוואות שאינן משכנתא.`,
        undefined,
        { title: "החזר על הלוואות", next: "כדאי לבדוק את תנאי ההלוואות האלה." }
      ),
      amount: a.consumer.monthly,
    });
  }

  /* ---- credit-seeking behaviour */
  if (a.inquiries.pending.length) {
    // Two mortgage applications are one purchase shopped at two banks, not
    // ₪4m of intended borrowing — so the largest per type is the honest
    // headline and summing everything is not.
    const summarise = (qs: NewCreditInquiry[]) => {
      const byType = new Map<string, { n: number; max: number }>();
      for (const q of qs) {
        const t = q.transactionType?.trim() || "אשראי";
        const cur = byType.get(t) ?? { n: 0, max: 0 };
        byType.set(t, { n: cur.n + 1, max: Math.max(cur.max, num(q.amount)) });
      }
      return {
        byType,
        text: Array.from(byType.entries())
          .map(([t, v]) => `${v.n} ${t}${v.max > 0 ? ` עד ₪${Math.round(v.max).toLocaleString("en-US")}` : ""}`)
          .join(" · "),
      };
    };
    const { pendingOpen: open, pendingMatched: matched, pendingGuarantor: guar } = a.inquiries;
    const mine = summarise(open);
    const theirs = summarise(guar);
    const mortgageAsk = mine.byType.get("משכנתה")?.max ?? 0;

    // The report lists requests, not outcomes — it never says one is pending.
    const sentences: string[] = [];
    if (open.length)
      sentences.push(
        mortgageAsk > 0
          ? `בדוח מופיעה בקשת משכנתה אצל מלווה אחר, עד ${money(mortgageAsk)} ₪. הדוח אינו מציין אם אושרה.`
          : `${open.length === 1 ? "בדוח מופיעה בקשה אחת" : `בדוח מופיעות ${open.length} בקשות`} לאשראי חדש: ${mine.text}. הדוח אינו מציין אם ${open.length === 1 ? "אושרה" : "אושרו"}.`
      );
    if (matched.length)
      sentences.push(
        matched.length === 1
          ? "בקשה נוספת כבר מופיעה בדוח כהתחייבות פעילה, ונכללת בסכומים שלמעלה."
          : `${matched.length} בקשות נוספות כבר מופיעות בדוח כהתחייבויות פעילות, ונכללות בסכומים שלמעלה.`
      );
    if (guar.length)
      sentences.push(`${guar.length === 1 ? "בקשה אחת שבה אתם ערבים" : `${guar.length} בקשות שבהן אתם ערבים`} ולא הלווים: ${theirs.text}.`);

    push({
      id: "pending",
      target: { section: "inquiries" },
      severity: mortgageAsk > 0 ? "high" : open.length ? "medium" : "info",
      title: mortgageAsk > 0 ? "בקשות משכנתה אצל מלווים אחרים" : "בקשות לאשראי חדש",
      detail: `${[
        open.length ? `פתוחות: ${mine.text}` : "",
        matched.length ? `${matched.length} כבר הפכו לעסקה בדוח` : "",
        guar.length ? `כערב: ${theirs.text}` : "",
      ]
        .filter(Boolean)
        .join(" · ")}. ${
        mortgageAsk > 0
          ? "הלקוח כבר נבדק במקום אחר — כדאי לברר מה הוצע לו לפני שמציעים."
          : "הדוח אינו מציין אם הבקשות אושרו."
      }`,
      client:
        open.length || guar.length
          ? show(
              sentences.join(" "),
              undefined,
              mortgageAsk > 0
                ? { title: "בקשת משכנתה", next: "כדאי לברר מה הוצע שם." }
                : { title: "בקשות לאשראי חדש", next: "כדאי לברר אם אושרו ובאיזה סכום." }
            )
          : silent("every request already shows on the report as a debt"),
      amount: mortgageAsk || undefined,
      where: Array.from(new Set(a.inquiries.pending.map((q) => q.user).filter(Boolean))),
    });
  }

  /* ---- the report disagreeing with itself */
  if (a.reconcile.balanceDisagrees || a.reconcile.limitDisagrees || a.reconcile.originalDisagrees) {
    push({
      id: "reconcile",
      target: { section: "sources" },
      severity: "medium",
      title: "פער בין התמצית לפירוט",
      detail: `תמצית הדוח מציגה ${[
        a.reconcile.balanceDisagrees ? `יתרות גבוהות ב-₪${a.reconcile.balanceGap.toLocaleString("en-US")}` : "",
        a.reconcile.limitDisagrees ? `מסגרות גבוהות ב-₪${a.reconcile.limitGap.toLocaleString("en-US")}` : "",
        a.reconcile.originalDisagrees
          ? `סכומי הלוואה מקוריים גבוהים ב-₪${a.reconcile.originalGap.toLocaleString("en-US")}`
          : "",
      ]
        .filter(Boolean)
        .join(", ")} מהמופיע בעמודי הפירוט. יש לקרוא את התמצית במסמך המקורי — הניתוח כאן עלול לחסר.`,
      // About how well the document was READ, not about the client's finances.
      client: silent("מדבר על איכות קריאת המסמך, לא על מצבו של הלקוח"),
    });
  }
  if (a.inquiries.last3 >= APPLICATIONS_IN_WINDOW_TRIGGER) {
    push({
      id: "shopping",
      target: { section: "inquiries" },
      severity: "medium",
      title: "ריבוי פניות בזמן קצר",
      detail: `${a.inquiries.last3} בקשות אשראי מטעם מלווים ב-${INQUIRY_WINDOW_MONTHS} החודשים האחרונים (${a.inquiries.last12} בשנה)${
        a.inquiries.selfPulls > 0 ? `, לא כולל ${a.inquiries.selfPulls} בקשות שהלקוח עצמו יזם` : ""
      }.`,
      // Requests, not lenders: one lender can ask twice, and the count says so.
      client: show(
        `${a.inquiries.last3} בקשות לעיון בדוח ב-${INQUIRY_WINDOW_MONTHS} החודשים שלפני תאריך הדוח (${a.inquiries.last12} ב-12 החודשים).`,
        undefined,
        { title: "בקשות לעיון בדוח", next: "כדאי לברר אילו מהבקשות הבשילו לאשראי." }
      ),
    });
  }

  /* ---- guarantees */
  if (a.totals.guaranteedCount > 0) {
    push({
      id: "guarantor",
      target: {
        section: "guarantees",
        uids: a.lines.filter((l) => l.role === "guarantor").map((l) => l.uid),
      },
      severity: "info",
      title: "ערבויות",
      detail: `הלקוח ערב ל-${a.totals.guaranteedCount} התחייבויות. אינן החזר שלו, אך נחשבות חשיפה בבדיקת בנק.`,
      client: show(
        `אתם ערבים ל${a.totals.guaranteedCount === 1 ? "התחייבות אחת" : `-${a.totals.guaranteedCount} התחייבויות`} בסך ${money(a.totals.guaranteedBalance)} ₪, שאינן נכללות בסך ההתחייבויות.`,
        undefined,
        { title: "ערבויות", next: "כדאי לבדוק את מצב ההחזר שלהן." }
      ),
      amount: a.totals.guaranteedBalance,
    });
  }

  /* ---- guarantees INSIDE the household: stated, but never counted twice */
  if (a.totals.guaranteedInternalCount > 0) {
    push({
      id: "guarantor-internal",
      target: {
        section: "guarantees",
        uids: a.lines.filter((l) => l.role === "guarantor").map((l) => l.uid),
      },
      severity: "info",
      title: "ערבות הדדית בתוך המשק",
      detail: `${a.totals.guaranteedInternalCount} התחייבויות שהלקוח ערב להן נלקחו על ידי אדם אחר בדוחות שנטענו. הן כבר נספרות כחוב של המשק, ולא נוספו שוב כחשיפה.`,
      client: show(
        `${a.totals.guaranteedInternalCount === 1 ? "התחייבות אחת שאתם ערבים לה נלקחה" : `${a.totals.guaranteedInternalCount} התחייבויות שאתם ערבים להן נלקחו`} על ידי בן/בת הזוג. הן כבר נכללות בסכומים שלמעלה ולא נספרו פעמיים.`,
        undefined,
        { title: "ערבות בתוך המשפחה" }
      ),
    });
  }

  /* ---- joint debts, so the doubling question is answered before it is asked */
  const shared = a.lines.filter((l) => l.shared);
  if (shared.length) {
    push({
      id: "shared",
      target: { section: "picture", uids: shared.map((l) => l.uid) },
      severity: "info",
      title: "התחייבויות משותפות",
      detail: `${shared.length} התחייבויות הופיעו ביותר מדוח אחד ונספרו פעם אחת בלבד.`,
      // How two reports were merged, not a fact about the household's finances.
      // The client sees each debt once, which is the correct outcome either way.
      client: silent("פרט על אופן איחוד שני הדוחות, לא על מצב הלקוח"),
      amount: shared.reduce((s, l) => s + l.balance, 0),
    });
  }

  return flags.sort(
    (x, y) => SEVERITY_ORDER.indexOf(x.severity) - SEVERITY_ORDER.indexOf(y.severity)
  );
}

/* -------------------------------------------------------------------- main */

/**
 * Build the whole analysis from one or more reports of the same household.
 */
export function analyseReports(rawReports: CreditReport[], rawNames: string[] = []): Analysis {
  // The same PDF dropped twice.
  //
  // Line-level merging deliberately refuses to fold two rows from one report
  // together — two facilities at one bank can genuinely look identical — so a
  // duplicate report would otherwise double every figure on this screen
  // silently. A report is identified by whose it is and when it was pulled;
  // the same person pulled on two different dates is two real snapshots, and
  // the later one is kept.
  const seenReport = new Map<string, number>();
  const kept: { r: CreditReport; name: string }[] = [];
  rawReports.forEach((r, i) => {
    const key = `${r.client?.idNumber ?? ""}|${r.meta?.reportDate ?? ""}|${r.transactions.length}`;
    const at = seenReport.get(key);
    if (at !== undefined) {
      kept[at] = { r, name: rawNames[i] ?? kept[at].name };
      return;
    }
    seenReport.set(key, kept.length);
    kept.push({ r, name: rawNames[i] ?? "" });
  });
  // The later one is kept (with both, one account's arrears are counted twice). Two reports of one person and one day are two parts of one picture, and both stay. The newest first: a debt
  // two reports print stands as the newer one has it, whichever file was dropped first.
  const pulled = (r: CreditReport) => dmy(r.meta?.reportDate)?.getTime() ?? 0;
  const latest = new Map<string, number>();
  for (const { r } of kept) if (r.client?.idNumber) latest.set(r.client.idNumber, Math.max(latest.get(r.client.idNumber) ?? 0, pulled(r)));
  const current = kept.filter(({ r }) => !r.client?.idNumber || pulled(r) === latest.get(r.client.idNumber)).sort((a, b) => pulled(b.r) - pulled(a.r));
  const reports = current.map((x) => x.r);
  const fileNames = current.map((x) => x.name);

  // Recency is measured from the report, not from today. A דוח ריכוז נתונים is
  // a snapshot: read a year later, "פניות ב-3 החודשים האחרונים" counted against
  // the wall clock is always zero, which reads as "no credit-seeking" when what
  // it means is "we are looking at an old report".
  const asOf =
    reports
      .map((r) => dmy(r.meta?.reportDate))
      .filter((d): d is Date => d !== null)
      .sort((a, b) => b.getTime() - a.getTime())[0] ?? new Date();
  const lines = buildLines(reports);
  for (const l of lines)
    l.instalment = instalmentCredit({
      category: l.category,
      role: l.role,
      balance: l.balance,
      overdue: l.overdue,
      payment: l.monthlySource === "reported" ? l.monthly : 0,
      rate: l.rate ?? 0,
      months: l.months ?? 0,
    }).ok;
  const own = lines.filter((l) => l.role === "debtor");
  /**
   * Guarantees, minus the ones the household already owes.
   *
   * lineKey keeps `role` on purpose, so one spouse guaranteeing the very loan the
   * other owes stays two lines — this engine reports what each document said. The
   * TOTALS must not follow it there. Both of this couple's guarantees are
   * מרדכי's own loans, already inside סה״כ הלוואות, and adding "ובנוסף ₪400,975
   * בערבות — לא ההחזר שלכם" counted the same money twice and called it someone
   * else's. A guarantee is extra exposure only when nobody here is the debtor.
   */
  const owedKeys = new Set(own.map(debtIdentity));
  const guaranteed = lines.filter(
    (l) => l.role === "guarantor" && !owedKeys.has(debtIdentity(l))
  );
  /** Every guarantee the documents stated, including the internal ones. */
  const guaranteedAll = lines.filter((l) => l.role === "guarantor");

  const byCategory = categoryTotals(lines);
  const mortgages = own.filter((l) => l.category === "mortgage");
  const consumer = own.filter((l) => l.category === "loan");
  const revolvingRows = own.filter((l) => l.category === "card" || l.category === "overdraft");

  // "What leaves the account" must only count charges that are actually being
  // serviced. The notional ones are kept, and reported, as a separate figure.
  const cash = (l: DebtLine) => (l.chargeNotPaid ? 0 : l.monthly);
  const monthlyAll = own.reduce((s, l) => s + cash(l), 0);
  const monthlyContractual = own.reduce((s, l) => s + l.monthly, 0);
  const consumerMonthly = consumer.reduce((s, l) => s + cash(l), 0);
  const cardBills = own.filter(isCardBill);
  const monthlyCardBills = cardBills.reduce((s, l) => s + cash(l), 0);
  const monthlyRepayment = monthlyAll - monthlyCardBills;

  // One property, several mortgages on it. Each deal restates the same
  // collateral, so summing across deals inflates the security and understates
  // LTV — the one direction an LTV must never be wrong in. The report gives
  // each charge a file id (201-076) precisely so it can be recognised twice.
  const collateralSeen = new Map<string, number>();
  for (const l of mortgages) {
    for (const c of l.collateral) {
      const key = c.fileId || `${c.type}|${c.value}`;
      collateralSeen.set(key, Math.max(collateralSeen.get(key) ?? 0, num(c.value)));
    }
  }
  const collateralValue = Array.from(collateralSeen.values()).reduce((s, v) => s + v, 0);
  const mortgageBalance = mortgages.reduce((s, l) => s + l.balance, 0);
  const tracks = mortgageTracks(lines);
  const trackTotal = tracks.reduce((s, t) => s + t.amount, 0);

  // A utilisation ratio is only meaningful over facilities that state a ceiling.
  // Summing every balance over only the limits that happen to be printed made a
  // real report read "ניצול מסגרות 10,889.5%": a ₪336,296 overdraft with no limit
  // on record landed in the numerator against a ₪3,192 card limit. Balance with
  // no approved limit behind it is still debt — it is reported as its own figure
  // rather than divided by somebody else's ceiling.
  const priced = revolvingRows.filter((l) => l.reported.limit && l.limit > 0);
  const revolvingLimit = priced.reduce((s, l) => s + l.limit, 0);
  const revolvingUsed = priced.reduce((s, l) => s + l.balance, 0);
  const revolvingUnlimited = revolvingRows
    .filter((l) => !(l.reported.limit && l.limit > 0))
    .reduce((s, l) => s + l.balance, 0);

  const base: Omit<Analysis, "flags" | "clientView"> = {
    clients: reports.map((r, i) => ({
      name: r.client?.name ?? "",
      idNumber: r.client?.idNumber ?? "",
      clientType: r.client?.clientType ?? "",
      systemStatus: r.client?.systemStatus ?? "",
      collectionStart: r.client?.dataCollectionStart ?? "",
      reportDate: r.meta?.reportDate ?? "",
      reportType: r.meta?.reportType ?? "",
      fileName: fileNames[i] ?? "",
    })),
    lines,
    closedLate: closedLateOf(reports),
    closedReturns: closedReturnsOf(reports),
    writtenOff: writtenOffOf(reports),
    byCategory,
    totals: {
      balance: own.reduce((s, l) => s + l.balance, 0),
      monthly: monthlyAll,
      monthlyContractual,
      monthlyRepayment,
      monthlyCardBills,
      overdue: own.reduce((s, l) => s + l.overdue, 0),
      limit: own.reduce((s, l) => s + l.limit, 0),
      rate: weightedRate(own),
      guaranteedBalance: guaranteed.reduce((s, l) => s + l.balance, 0),
      guaranteedCount: guaranteed.length,
      guaranteedInternalCount: guaranteedAll.length - guaranteed.length,
    },
    mortgage: {
      balance: mortgageBalance,
      monthly: mortgages.reduce((s, l) => s + l.monthly, 0),
      rate: weightedRate(mortgages),
      tracks,
      variableShare: trackTotal > 0 ? tracks.filter((t) => t.variable).reduce((s, t) => s + t.amount, 0) / trackTotal : 0,
      linkedShare: trackTotal > 0 ? tracks.filter((t) => t.linked).reduce((s, t) => s + t.amount, 0) / trackTotal : 0,
      collateralValue,
      ltv: collateralValue > 0 ? Math.round((mortgageBalance / collateralValue) * 1000) / 1000 : null,
      longestMonths: mortgages.reduce<number | null>(
        (m, l) => (l.months && (m === null || l.months > m) ? l.months : m),
        null
      ),
    },
    consumer: {
      balance: consumer.reduce((s, l) => s + l.balance, 0),
      monthly: consumerMonthly,
      rate: weightedRate(consumer),
      count: consumer.length,
      worstRate: consumer.reduce<number | null>(
        (m, l) => (l.rate !== null && (m === null || l.rate > m) ? l.rate : m),
        null
      ),
      // Of what the debts cost — a card bill in the denominator made a household
      // whose loans are most of its repayment look like they were a sliver of it.
      shareOfMonthly: monthlyRepayment > 0 ? consumerMonthly / monthlyRepayment : 0,
    },
    revolving: {
      limit: revolvingLimit,
      used: revolvingUsed,
      utilization: revolvingLimit > 0 ? Math.round((revolvingUsed / revolvingLimit) * 1000) / 10 : null,
      unlimitedBalance: revolvingUnlimited,
      // Over the SAME facilities as `limit` and `used`. Summed across all of them
      // it took a ₪327,751 peak from an overdraft with no ceiling and divided it
      // by a ₪3,192 card limit — the identical population error that produced a
      // 10,889% utilisation, one field along.
      peak: priced.reduce((s, l) => s + l.peak, 0),
      unlimitedPeak: revolvingRows
        .filter((l) => !(l.reported.limit && l.limit > 0))
        .reduce((s, l) => s + l.peak, 0),
      /** Every open card and overdraft, priced ceiling or not — what the client owes. */
      totalBalance: revolvingRows.reduce((s, l) => s + l.balance, 0),
    },
    cards: {
      // The bills only: an instalment card's charge is a repayment (see DebtLine.instalment).
      monthlyCharge: cardBills.reduce((s, l) => s + l.monthly, 0),
      paidActually: revolvingRows.reduce((s, l) => s + l.paidActually, 0),
      rolled: Math.max(
        0,
        revolvingRows.reduce((s, l) => s + Math.max(0, l.monthly - l.paidActually), 0)
      ),
      count: cardBills.filter((l) => l.monthly > 0).length,
    },
    behaviour: behaviour(reports, lines),
    inquiries: inquiries(reports, asOf, lines),
    legal: (() => {
      const execution = reports.flatMap((r) => (r.execution ?? []).map((c) => c.fields));
      // A file with a closing date and nothing left owing is history. Calling
      // it an open debt is the kind of false alarm that kills a good file.
      const executionOpen = execution.filter(
        (c) => !c["197-013"] || num(c["197-009"]) > 0
      );
      return {
        execution,
        executionOpen,
        insolvency: reports.flatMap((r) => (r.insolvency ?? []).map((c) => c.fields)),
        nonPayment: reports.flatMap((r) => (r.nonPaymentIndicators ?? []).map((n) => ({ ...n, ...(r.meta?.reportDate ? { pulledOn: r.meta.reportDate } : {}) }))),
        executionDebt: executionOpen.reduce(
          (s, c) => s + num(c["197-009"] || c["197-007"]),
          0
        ),
        adminActions: reports.flatMap((r) => r.adminActions ?? []),
        limitedMeans: reports.flatMap((r) => (r.limitedMeans ? [r.limitedMeans] : [])),
      };
    })(),
    sources: sourceTotals(reports),
    reconcile: reconcile(reports),
    warnings: Array.from(new Set(reports.flatMap((r) => r.warnings ?? []))),
  };

  const flags = buildFlags(base);
  const clientView = buildClientView(base, flags);

  // The invariant, said out loud rather than trusted. If a debt counts toward the
  // footer but has no row, the page must not quietly show a smaller sum than it
  // announces — so the gap becomes a warning the advisor sees.
  const warnings =
    clientView.unshownBalance === 0
      ? base.warnings
      : [
          ...base.warnings,
          `סיכום ללקוח: ${Math.abs(clientView.unshownBalance).toLocaleString("en-US")} ₪ מהיתרה אינם מופיעים באף שורה בעמוד.`,
        ];

  return { ...base, warnings, flags, clientView };
}
