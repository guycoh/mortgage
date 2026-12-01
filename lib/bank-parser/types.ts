// Mortgage statements, as the four lenders actually print them.
//
// A דוח ריכוז נתונים tells you a mortgage exists and roughly what it costs. The
// bank's own payoff statement tells you what it IS: every tranche, its rate, its
// linkage, its anchor and margin, when the rate next resets, the index it was
// struck at, and what breaking it early would cost. None of that is in the
// credit report, and all of it decides whether a recycle is worth doing.
//
// One model for all four banks. Where a lender does not print a field it stays
// null rather than being guessed at, because a mortgage decision made on an
// invented number is worse than one made on an acknowledged gap.

import type { FundingKind, PurposeKind } from "./purpose";
import type { FxCurrency } from "@/lib/fx";

/** Which lender's template produced this. */
export type BankId = "leumi" | "poalim" | "discount" | "mercantile" | "mizrahi" | "jerusalem" | "fibi";

export const BANK_LABEL: Record<BankId, string> = {
  leumi: "בנק לאומי",
  poalim: "בנק הפועלים",
  discount: "בנק דיסקונט",
  mercantile: "מרכנתיל דיסקונט",
  mizrahi: "בנק מזרחי טפחות",
  jerusalem: "בנק ירושלים",
  fibi: "הבנק הבינלאומי",
};

/**
 * How the rate behaves. Deliberately the same five buckets the simulator's
 * tracks use, so a statement can feed the mix without a second translation.
 */
export type RateKind = "fixed" | "variable" | "prime" | "unknown";
export type Linkage = "linked" | "unlinked" | "fx" | "unknown";
export type { FxCurrency };

/**
 * One tranche of one mortgage — a משנה at Leumi, a מרכיב at Hapoalim, a חלק at
 * Jerusalem, and at Discount a whole loan number (it does not subdivide).
 */
export interface BankTranche {
  /** Stable within the document: loan number + tranche number. */
  uid: string;
  loanNumber: string;
  /** משנה / מרכיב / חלק number as printed, when there is one. */
  trancheNumber: string;

  /* ---- what it is */
  /** The lender's own words, kept verbatim for display and for audit. */
  rawTrack: string;
  rateKind: RateKind;
  linkage: Linkage;
  /**
   * WHICH currency, on an `fx` tranche — the board has a track per currency
   * (מט"ח דולר / מט"ח יורו, paths 6 and 7), so "foreign" on its own is not
   * enough to file one. null on a shekel tranche, and "other" where the letter
   * says only "נקובה במטבע חוץ" without naming it; an unnamed currency is not
   * guessed at the dollar (see pathIdOf in ./to-loans).
   */
  fxCurrency: FxCurrency | null;
  /** שפיצר / קרן שווה / בולט, as printed. */
  amortization: string;
  /** מטרת ההלוואה in the lender's own words, verbatim. */
  purpose: string;
  /** That wording placed in one vocabulary — see ../bank-parser/purpose.ts. */
  purposeKind: PurposeKind;
  /**
   * סוג ההלוואה — חופשית מכספי בנק vs. זכאות מכספי המדינה. Only Mizrahi prints
   * it per tranche; the others leave it empty. It is the one place a bank
   * letter says outright that a tranche is a זכאות, which no purpose string does.
   */
  fundingSource: string;
  funding: FundingKind;
  /**
   * True when the letter says the tranche is a מענק מותנה: state money with no
   * monthly payment, forgiven at its end date while its conditions hold (Poalim
   * prints it as סוג הלוואה, beside "בנק"). Not a debt the client repays, so the
   * board prices it at nothing and the optimizer never moves it.
   */
  grant?: boolean;

  /* ---- money */
  /** יתרת קרן — principal outstanding, before linkage. */
  principal: number | null;
  /** שיערוך קרן / הצמדת קרן — the index uplift sitting on the principal. */
  indexation: number | null;
  /** Accrued interest to the payoff date. */
  accruedInterest: number | null;
  /**
   * צבירת ריבית נדחית (+ its indexation) — interest a grace period deferred
   * rather than collected. It is owed and capitalises into the loan, so it is
   * ALREADY folded into `principal` / `indexation` / `balance`; this field only
   * says how much of them it is. SmartNPV imports the same letter the same way.
   */
  deferredInterest?: number | null;
  /** Arrears, where the lender prints them. */
  arrears: number | null;
  /**
   * The number that matters for a mix: principal + indexation. This is the
   * balance a refinance would have to cover, excluding break fees.
   */
  balance: number | null;
  /** יתרה לסילוק — balance plus fees, what it costs to close today. */
  payoff: number | null;
  /** Original advance. */
  originalAmount: number | null;
  /** Monthly repayment for this tranche. */
  monthly: number | null;
  /**
   * True when the balance was not printed per tranche and had to be split out
   * of a loan-level figure.
   *
   * Hapoalim states balances per loan and terms per מרכיב, and never the two
   * together. The split is done by amortising each tranche from its own
   * original amount, rate and term and then scaling the result so the parts add
   * back to the lender's printed loan balance — arithmetic anchored to a printed
   * total, not a guess. It is still marked, because an advisor quoting a single
   * tranche should know the number was derived.
   */
  balanceApportioned?: boolean;

  /* ---- price */
  /** Nominal annual %, e.g. 5.9. */
  rate: number | null;
  /** ריבית מתואמת — effective/APR %. */
  effectiveRate: number | null;
  /** שיעור ריבית כוללת חזויה — the lender's forecast all-in cost. */
  forecastRate: number | null;
  /** שיעור ריבית לצורכי השוואה — the regulated comparison figure. */
  comparisonRate: number | null;
  /** Anchor description, e.g. "עוגן בנק ישראל", "פריים". */
  anchor: string;
  /**
   * The anchor's own current rate, where the lender prints it.
   *
   * Only the Discount/Mercantile template does — "ריבית בסיס)עוגן(עדכנית". The
   * others give the anchor a name and a margin and leave its level to the market,
   * so this is optional rather than a field three parsers would have to fake.
   */
  anchorRate?: number | null;
  /** Margin over the anchor, in points, e.g. 3.25. */
  margin: number | null;
  /** Months between rate resets. */
  resetMonths: number | null;
  /** Next reset date, dd/mm/yyyy. */
  nextReset: string;

  /* ---- dates and term */
  startDate: string;
  firstPaymentDate: string;
  endDate: string;
  /**
   * Months left to run. Printed outright by Discount; derived from the end date
   * against the statement date everywhere else, and marked as such.
   */
  months: number | null;
  monthsDerived: boolean;

  /* ---- linkage arithmetic */
  baseIndex: number | null;
  currentIndex: number | null;

  /* ---- cost of breaking it */
  /** סה"כ עמלת פרעון מוקדם for this tranche. */
  breakFee: number | null;
  /**
   * הפרשי היוון alone — the part of the fee that prices the rate gap, and the
   * figure SmartNPV and the board's הפרשי היוון column mean. The rest of the
   * fee (אי הודעה, פיצוי מדד, תפעולית) is procedural: notice waives one, and a
   * refinancing lender waives אי הודעה by law. Null where the lender prints only
   * the total; the board then falls back to `breakFee`.
   */
  capitalizationFee?: number | null;
  /** Its parts, where itemised: היוון / אי הודעה / מדד ממוצע / תפעולית. */
  breakFeeParts: { label: string; amount: number }[];
}

/** A mortgage: one loan number, one or more tranches. */
export interface BankLoan {
  loanNumber: string;
  purpose: string;
  purposeKind: PurposeKind;
  /** A loan is a זכאות when any of its tranches is drawn on state money. */
  funding: FundingKind;
  tranches: BankTranche[];
  /** Loan-level totals as the lender printed them, for reconciliation. */
  printed: {
    balance: number | null;
    payoff: number | null;
    monthly: number | null;
    breakFee: number | null;
    forecastRate: number | null;
    /**
     * עמלה תפעולית — a flat charge for performing the early repayment, levied
     * once on the loan and never attributed to a tranche.
     *
     * Worth its own field because it is the entire reason a tranche-by-tranche
     * sum falls short of the lender's printed payoff. Left uncaptured it looks
     * like a parsing error; captured, the arithmetic closes.
     */
    operationalFee: number | null;
    /**
     * פיגורים printed for the loan as a whole rather than per tranche (Mizrahi's
     * summary page). Part of the payoff, part of no tranche's balance.
     */
    arrears?: number | null;
    /**
     * Other loan-level charges inside the printed payoff — נלוים, חיובים
     * עתידיים, less a credit balance (עודף). Same standing as `operationalFee`.
     */
    otherCharges?: number | null;
  };
}

export interface BankStatement {
  bank: BankId;
  bankLabel: string;
  /** Which template variant matched, for diagnostics. */
  template: string;
  /** ליום / תאריך הפקה — the date every balance is stated as of. */
  statementDate: string;
  client: { name: string; idNumber: string; address: string };
  accountNumber: string;
  loans: BankLoan[];
  /**
   * Every tranche, flattened — what the simulator consumes.
   */
  tranches: BankTranche[];
  totals: {
    balance: number;
    payoff: number;
    monthly: number;
    breakFee: number;
  };
  /**
   * The file's grand total to close, as the lender printed it — the figure
   * every part, fee and file-level charge must add up to. Null where the
   * template prints none. Kept so the import can be checked against the
   * letter itself rather than against an earlier run of the reader.
   */
  printedPayoff?: number | null;
  /**
   * Where the parse and the lender's own totals disagree, or a field the
   * template does not carry. Surfaced, never swallowed.
   */
  warnings: string[];
}
