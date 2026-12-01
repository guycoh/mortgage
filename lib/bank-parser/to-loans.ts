// A bank statement, as rows in the mix.
//
// The statement is richer than the credit report on the one mortgage it covers:
// it names each tranche's linkage and rate basis outright instead of leaving
// them to be inferred from a track label. So the mapping onto the simulator's
// five tracks is a lookup here rather than the pattern-matching the credit
// report needs.
//
// Everything the mix cannot model — break fees, reset dates, the index a tranche
// was struck at — is carried through on the row rather than dropped, because it
// is the reason an advisor opened the statement in the first place.

import { PATH_IDS, type ImportedLoan, type ImportSummary } from "@/app/aa100test/lib/credit";
import type { Loan } from "@/app/private/crm/leads/simulators/components/LoanTable";
import { freqLabel } from "@/lib/rate-frequency";
import { scheduleFromText } from "@/lib/payment-shape";
import { paymentsLeft, toDate } from "./text";
import type { BankStatement, BankTranche, FxCurrency } from "./types";
import { PURPOSE_LABEL } from "./purpose";
import { purposeFrom, type PurposeId } from "@/app/aa102test/lib/purposes";
import { monthlyBasis } from "@/app/aa102test/lib/credit";
import { GRANT_TYPE } from "@/app/aa102test/lib/price";

/**
 * Which canonical track this tranche is.
 *
 * CURRENCY FIRST. A מט"ח tranche is a track of its own, whatever its rate does:
 * it is not priced off the prime or off a shekel bond anchor, its balance moves
 * with an exchange rate rather than with the index, and the trade names it by
 * the currency. Filing the Mizrahi dollar part below as מל"צ — which is what
 * happened before paths 6 and 7 existed — put a dollar debt on the board under
 * a shekel track with a shekel forecast.
 *
 * An UNNAMED foreign currency ("other": "נקובה במטבע חוץ" and nothing more)
 * falls through to the shekel tracks rather than claiming the dollar. The two
 * מט"ח tracks are the dollar and the euro; a tranche that cannot say which it is
 * has no business on either, and lib/bank-parser/checks.ts flags it so the gap
 * is visible instead of silent.
 *
 * Prime is tested next: a prime tranche is variable and unlinked, so testing
 * linkage first would file it as מל"צ and lose the fact that it moves with the
 * Bank of Israel rate.
 */
function pathIdOf(t: BankTranche): number {
  if (t.linkage === "fx") {
    if (t.fxCurrency === "USD") return PATH_IDS.fxUsd;
    if (t.fxCurrency === "EUR") return PATH_IDS.fxEur;
  }
  if (t.rateKind === "prime") return PATH_IDS.prime;
  const linked = t.linkage === "linked";
  if (t.rateKind === "variable") return linked ? PATH_IDS.varLinked : PATH_IDS.varUnlinked;
  // Anything not explicitly variable amortises at a fixed rate, which is what
  // the forms mean by קבועה and by an unpriced tranche.
  return linked ? PATH_IDS.fixedLinked : PATH_IDS.fixedUnlinked;
}

/** שפיצר unless the statement says otherwise — see lib/payment-shape. */
const amortizationId = scheduleFromText;

/** dd/mm/yyyy → yyyy-mm-dd, the shape the picker and the API both expect. */
function iso(dmy: string): string | null {
  const m = dmy.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/**
 * Months left to run.
 *
 * Only the Discount template prints this. Everywhere else it is the distance
 * from the statement date to the tranche's end date — measured from the
 * statement rather than from today, so a statement pulled three months ago
 * still describes the mortgage it described when it was printed.
 */
function termOf(t: BankTranche, statementDate: string): number {
  if (t.months && t.months > 0) return t.months;
  const from = toDate(statementDate) ?? new Date();
  const to = toDate(t.endDate);
  return to ? paymentsLeft(from, to) : 0;
}

/**
 * The anchor's own rate.
 *
 * Only Discount prints it. Everywhere else it is the rate the borrower pays less
 * the margin over the anchor — both printed, on the same row, by every template
 * that quotes a margin at all.
 *
 * This is arithmetic on printed figures, not a guess, and Discount proves it:
 * that template prints anchor, margin AND rate, and anchor + margin reproduces
 * the rate to the agora on all seven of its priced tranches. Run backwards on the
 * others it lands on the numbers it should — a Leumi prime tranche at 5.80% with
 * a margin of −0.20% gives 6.00%, which is the prime rate those statements were
 * printed under.
 *
 * Null when there is no margin: a fixed-rate tranche is not anchored to anything,
 * and subtracting nothing from its rate would dress the rate up as an anchor.
 */
function anchorRateOf(t: BankTranche): number | null {
  // A fixed rate is not anchored to anything — it was set once and does not
  // track. Discount still fills its base-rate column on those loans, with the
  // loan's own rate and no margin beside it, which put "עוגן 2.80%" on a קל"צ
  // and made it look like it repriced. Half a sum is worse than no sum.
  if (t.rateKind === "fixed") return null;
  if (t.anchorRate !== null && t.anchorRate !== undefined) return t.anchorRate;
  if (t.margin === null || t.rate === null) return null;
  return Math.round((t.rate - t.margin) * 100) / 100;
}

/**
 * The anchor, as words — kept for provenance, not for the grid.
 *
 * Every lender writes it differently, and two of them write it into the same cell
 * as the margin — Leumi "עוגן+0.95%", Hapoalim "P + 0.15%". The margin is already
 * its own number on the tranche, so it comes out here rather than being shown
 * twice, and what is left is the lender's own name for the anchor.
 */
function anchorNameOf(t: BankTranche): string {
  // Prime is prime at all four banks, however they abbreviate it — "P", "פריי",
  // "ר.פריים". Naming it once beats carrying four spellings onto the board.
  if (t.rateKind === "prime") return "ריבית פריים";
  // Nothing to name on a fixed tranche — see anchorRateOf.
  if (t.rateKind === "fixed") return "";

  const s = t.anchor
    .replace(/[+\-−]\s*\d+(?:\.\d+)?\s*%?/g, " ") // the margin sharing the cell
    .replace(/[|*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^ר\.?\s*(?=עוגן)/, ""); // Discount abbreviates "ריבית עוגן" to "ר.עוגן"

  if (!s || /^[-–—.]+$/.test(s)) return "";
  // Hapoalim names its bond anchor with a single letter. Left bare it is a
  // riddle; saying it IS the anchor keeps the lender's own code and the meaning.
  if (/^[A-Za-z]{1,2}$/.test(s)) return `עוגן ${s.toUpperCase()}`;
  // Discount spells the central bank out in full, which does not fit the column
  // beside a margin field. ב"י is what the trade writes and says (ריבית ב"י);
  // the lender's untouched wording is still on the row in source_track.
  return s.replace(/בנק\s+ישראל/g, 'ב"י');
}

/**
 * The date the rate CHANGES, ISO. Leumi, Hapoalim and Discount print exactly
 * that ("מועד שינוי הריבית הקרוב"). Mizrahi prints the first PAYMENT at the new
 * rate ("מועד החיוב הראשון בריבית המעודכנת") and says in its notes that the
 * change takes effect a month earlier — so its date is stepped back one month.
 * SmartNPV books the same letter's 01/03/2031 as a 01/02/2031 change.
 */
function resetDateOf(t: BankTranche, st: BankStatement): string | null {
  const raw = t.nextReset ? iso(t.nextReset) : null;
  if (!raw || st.bank !== "mizrahi") return raw;
  const [y, m, d] = raw.split("-").map(Number);
  const back = new Date(y, m - 2, d);
  return `${back.getFullYear()}-${String(back.getMonth() + 1).padStart(2, "0")}-${String(back.getDate()).padStart(2, "0")}`;
}

/**
 * The tranche's monthly charge as the letter prints it, or undefined.
 *
 * Exported for readers of the letter itself (it is what was last charged), NOT
 * as the board's החזר חודשי. From 2026-10-17 to 2026-11-23 the board showed it
 * on the belief that SmartNPV does; measured on 45 letters (scripts/snpv-
 * parity.mts) SmartNPV's החזר ראשון is the ENGINE's month one at the typed
 * rate in today's money — ours to the shekel on 41 of 45 — while the printed
 * charge (the last one collected, before this month's CPI and any rate step)
 * matched on 22, up to ₪70 a month off (Leumi, Jerusalem, Hapoalim).
 *
 * Hapoalim prints the monthly per LOAN, and the per-tranche figure it leaves us
 * is our own balance-weighted share of it (see balanceApportioned). That is a
 * split we made, not a charge the bank stated, so those rows keep the engine.
 */
export function printedMonthlyOf(t: BankTranche): number | undefined {
  if (t.balanceApportioned) return undefined;
  return t.monthly !== null && t.monthly > 0 ? t.monthly : undefined;
}

function toRow(t: BankTranche, mixId: string, st: BankStatement): ImportedLoan {
  const end = iso(t.endDate);
  const amount = Math.round(t.balance ?? 0);
  const rate = t.rate ?? 0;
  const months = termOf(t, st.statementDate);
  const scheduleId = amortizationId(t.amortization);
  return {
    id: crypto.randomUUID(),
    mix_id: mixId,
    path_id: pathIdOf(t),
    amount,
    // The balance, taken apart the way the letter prints it. `amount` above is
    // principal + indexation and stays the figure everything computes on;
    // these two let the master show יתרת קרן and הצמדת קרן as separate cells,
    // and carry the עמלת פרעון מוקדם that a שכפול עם עמלות folds into the copy.
    // Null where the template does not print the line — a missing figure is
    // not a zero.
    indexation: t.indexation === null || t.indexation === undefined ? null : Math.round(t.indexation),
    // הפרשי היוון, as the column says and as SmartNPV reads the same letter —
    // the total fee only where a lender does not itemise it.
    prepayment_fee: feeOfTranche(t),
    rate,
    months,
    loan_end_date: end,
    end_date: end,
    amortization_schedule_id: scheduleId,
    grace_type_id: 1,
    grace_months: 0,
    // Numeric: the anchor's own rate, printed where a lender prints it and
    // derived from rate − margin where one does not. Its name is words and lives
    // in source_anchor, off the grid.
    anchor: anchorRateOf(t),
    anchor_margin: t.margin ?? null,
    anchor_interval: t.resetMonths ?? null,
    // The bank's own projection of the tranche (הריבית הכוללת החזויה). It is
    // computed on the margin the bank really charges, which on some letters is
    // not the one printed beside the anchor — lib/builtin settles the gap.
    source_forecast_rate: t.forecastRate ?? undefined,
    // Derived from the interval, never stated independently. The board edits the
    // number; this text column exists for other pages, and two fields describing
    // one fact must not be able to contradict each other.
    change_frequency: freqLabel(t.resetMonths),
    source_anchor: anchorNameOf(t),
    group: "mortgage",
    is_guarantor: false,
    source_bank: st.bankLabel,
    // A מענק מותנה says so here, where it is saved: the board prices it at
    // nothing and the optimizer keeps it (isGrant in app/aa102test/lib/price).
    source_type: t.grant ? GRANT_TYPE : "משכנתה",
    source_track: t.rawTrack || trackLabelOf(t),
    // The lender's own wording, not the normalised label: on the board an
    // advisor is reading against the letter in front of them, and "רכישת דירה
    // יד שניה" is a fact the letter states that "רכישת דירה" rounds off.
    // The tranche's own identity, for the merge — see loanKey in lib/credit.
    source_start_date: t.startDate,
    // When the rate first moves — the forecast engine resets the anchor there.
    next_reset: resetDateOf(t, st),
    source_orig_amount: t.originalAmount ?? undefined,
    // The letter's own charge is NOT carried onto the row: boardMonthly would
    // show it in place of the engine's month one, which is the figure SmartNPV
    // quotes (see printedMonthlyOf). The credit report still fills this pair
    // from 201-046 — SmartNPV reads no credit reports, and there the bureau's
    // figure is the only charge on record.
    source_monthly: undefined,
    source_monthly_basis: undefined,
    source_purpose: t.purpose || PURPOSE_LABEL[t.purposeKind],
    // The board's own eleven-word list, from the kind and the raw wording —
    // the raw wording first, because it alone can say גישור or קבוצת רכישה.
    purpose: purposeFrom(t.purposeKind, t.purpose, "mortgage"),
    source_eligibility: t.funding === "eligibility",
  } as ImportedLoan & {
    anchor_margin: number | null;
    anchor_interval: number | null;
    indexation: number | null;
    prepayment_fee: number | null;
    purpose: PurposeId;
    source_start_date: string;
    source_orig_amount: number | undefined;
    source_monthly: number | undefined;
    source_monthly_basis: string | undefined;
  };
}

/** The הפרשי היוון column: the itemised component, else the printed total. */
function feeOfTranche(t: BankTranche): number | null {
  if (t.capitalizationFee === null || t.capitalizationFee === undefined) {
    // No היוון line of its own. The צו (§4.2 of every letter's own appendix)
    // charges no היוון on a rate that may change yearly or more often — prime,
    // a 1–12-month variable — so whatever total such a part prints is the
    // notice / operational fee, not הפרשי היוון. Poalim prints only a total
    // (0.1% of every prime part), Jerusalem itemises but has no היוון line on
    // its 12-month tracks; both used to land in this column. SmartNPV: 0.
    const yearlyOrFaster = t.rateKind === "prime" || (t.rateKind === "variable" && (t.resetMonths ?? 0) > 0 && (t.resetMonths ?? 0) <= 12);
    if (yearlyOrFaster && t.breakFee !== null && t.breakFee !== undefined) return 0;
  }
  const v = t.capitalizationFee ?? t.breakFee;
  return v === null || v === undefined ? null : Math.round(v);
}

/** A readable track name when the lender's own wording is missing. */
function trackLabelOf(t: BankTranche): string {
  if (t.rateKind === "prime") return "פריים";
  // On a foreign-currency tranche the currency IS the track's name — "משתנה
  // מט"ח דולר" reads as a variable track that happens to be in dollars, which
  // is the wrong way round. The rate behaviour is on the row beside it.
  if (t.linkage === "fx") return FX_LABEL[t.fxCurrency ?? "other"];
  const kind = t.rateKind === "variable" ? "משתנה" : "קבועה";
  const link = t.linkage === "linked" ? "צמודה" : "לא צמודה";
  return `${kind} ${link}`;
}

/** The three ways a letter can leave an fx tranche's currency. */
const FX_LABEL: Record<FxCurrency, string> = {
  USD: 'מט"ח דולר',
  EUR: 'מט"ח יורו',
  other: 'צמודה למט"ח',
};

/**
 * Build the board from a statement.
 *
 * Shaped exactly like the credit-report importer's result so the page does not
 * care which document it was handed — the two are alternatives, never both.
 */
export function bankStatementToLoans(
  st: BankStatement,
  mixId: string,
  fileName = ""
): ImportSummary {
  const live = st.tranches.filter((t) => (t.balance ?? 0) > 0);
  // In the letter's own order (file by file, part by part), not biggest-first:
  // the advisor reads the board beside the letter (owner, 2026-11-28).
  const loans = live.map((t) => toRow(t, mixId, st));

  const totalMonthly = live.reduce((s, t) => s + (t.monthly ?? 0), 0);

  return {
    loans,
    mortgages: loans,
    others: [],
    clientName: st.client.name,
    clientId: st.client.idNumber,
    reportDate: st.statementDate,
    fileName,
    bank: st,
    kind: "bank",
    // A mortgage statement covers one mortgage. Cards, overdrafts and consumer
    // loans are simply not in it, which is not the same as the client not
    // having any — said plainly rather than implied by an empty list.
    skipped: [],
    guaranteed: 0,
    totalBalance: loans.reduce((s, l) => s + (Number(l.amount) || 0), 0),
    totalMonthly,
  };
}

export type { Loan };
