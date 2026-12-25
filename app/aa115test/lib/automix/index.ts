// תמהיל אוטומטי — buildAutoMix: the best mix THIS client can get, per goal.
//
// HOW IT DECIDES (the long version is in the module docs of solve.ts,
// econ.ts, fees.ts, tiers.ts, rules.ts):
//
//   1. Read the master: every owed debt, priced three ways — as the board's
//      read-out shows it (typed), under the BoI forecast (directive 451, which
//      re-anchors prime to today and resets bond tracks along the curve), and
//      under four stress economies sized by the BoI's own historical forecast
//      error. Prepayment fees by the fee order unless the document states one.
//   2. Decide who lends (tiers.ts) and price new money there: per track, per
//      whole-year term, housing or all-purpose (market.ts newRate + tier).
//   3. Per goal, solve the MILP in solve.ts — decisions are whole debts and at
//      most four housing tranches (+ two all-purpose), every law and guardrail
//      a constraint, the goal an objective or a cap.
//   4. Build the proposal rows exactly as the board will hold them, and price
//      THOSE rows again for every figure reported: typed metrics are what the
//      new tab's read-out shows; `outlook` is the forecast view.
//
// WHICH PRICING EACH GOAL OPTIMISES. Decisions and materiality use the
// forecast and the stress economies (they price today's prime at today's prime
// and the future at the market's own expectation); the budget, PTI and the
// reported headline figures use the typed pricing, so the sheet never promises
// a payment the board's read-out does not show. Where the two disagree by more
// than a little — a prime row printed at the report date's prime — the
// proposal says so with both numbers.

import { owedOnly, isIndexedPath, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
// The mark on every tranche this engine writes; the ledger reads it back (lib/provenance).
import { AUTOMIX_SOURCE } from "@/app/aa115test/_102/lib/provenance";
import { BALLOON_MONTHS, toneKey, type BalloonFacts, type BalloonTone } from "./balloon";
import { keptRow, MIX_ID } from "./kept";
import { BALLOON_TERMS } from "./balloon-book";
import { BALLOON as BALLOON_TAKES, type OpenSign } from "./tolerance";

/** A tranche this engine wrote for all-purpose money: its purpose says so (its סוג follows the debts it replaced). */
const isFreshAp = (r: ImportedLoan) => r.source_type === AUTOMIX_SOURCE && r.purpose === "refi_any";
import { priceLoan, isGrant, type Econ } from "@/app/aa115test/_102/lib/price";
import { addMonths, parseDate, startOfToday, toIso } from "@/app/aa115test/_102/lib/dates";
import { lenderOf } from "@/app/aa115test/_102/lib/lenders";
import { FREQ_FIXED, FREQ_PRIME, freqLabel } from "@/lib/rate-frequency";
import { BANKS, RESET_MONTHS, TRACK_PATH, TRACK_SHORT, TRACKS, newRate, round2, type BankId, type MarketSnapshot, type TrackKey } from "@/app/aa107test/lib/market";
import type { Forecast } from "@/app/aa115test/_102/lib/forecast";
import type { LenderLine, LenderRow, BankFit, MixTaker, SeniorBlock, SeniorRow } from "./types";
import { byMatch, MATCH_WEIGHT, matchOf, PRICE_SPAN, toneOf, toneOfAccept, weighedPrice, type MatchAsk } from "./match";
import type {
  Block,
  AutoMixInput,
  CoShare,
  AutoMixResult,
  Check,
  ClientProfile,
  DebtMove,
  Finding,
  GoalId,
  Headroom,
  LadderPoint,
  MixMetrics,
  MoveGroup,
  NewTranche,
  Proposal,
  StressRow,
  TrackShare,
} from "./types";
import { ECONOMIES, economiesOf, typedRow, pvOf, scheduleIn, type Economy } from "./econ";
import { legsOf, lengthOf, regularOf, streamOf, raceOf } from "./pace";
import { prepaymentFee, setCpiMonthly, mergeFeeRows, feeTableAsOf, newFixedRate, OPERATIONAL_FEE } from "./fees";
import { APPROVALS, allPurposeShift } from "./approvals";
import { tabOf } from "./tabs";
import { isNonbankLender } from "../nonbank";
import { acceptBank, acceptOf, ownBank, CHANCE, LIKELY_MIN, SIGN_WORDS, signsOf, sizeOfMarks, yearOf, type Accept } from "./acceptance";
import { resolveTier, NONBANK, NONBANK_LTV, NONBANK_LENDERS, REVERSE_MIN_AGE, LADDER, LADDER_SPREAD, lenderChoices, PART_ALONE, isOneTrack, ONE_TRACK_PICKS, ALSO_PICKS, lenderFit, oneEach, lenderRate, approvedOf, gradeWords, GRADE_LABEL, likeOf, lenderFee, lenderPctFee, lenderFixedFee, MAX_PICKS, lenderYears, lenderAgeEnd, lenderLtv, FEE_YEARS, lenderTracks, lenderTrackRate, quoteOf, isAllPurpose, EVENT_SHARE, PREMIUM_EVIDENCE, acceptsGrade, takesClient, type TierInfo, type LenderTrack, type LenderFit } from "./tiers";
import { SAID } from "./said";
import { SOURCES, ltvAtAge, isSenior, type SeniorProduct } from "./lender-book";
import { conditionOf, type Condition, type DueDebt } from "./condition";
import { healthOf, reasonOf, type Health } from "./health";
import { recordOf, type Depth, type Sign } from "./record";
import {
  AP_TERM_MAX_YEARS,
  AP_LTV,
  AP_LTV_RELIEF,
  AP_RELIEF_CAP,
  FIXED_MIN,
  LINKED_MAX,
  LTV_MAX,
  MATERIAL,
  MIN_TRANCHE,
  MIN_YEARS,
  PTI_MAX,
  PTI_RISK,
  RULE,
  TERM_MAX_YEARS,
  SHARE_TRACKS,
  RELIEF_PRICE_MAX,
  LOWEST_PRICE_MAX,
  BALLOON,
  TRACK_SHARE_SLACK,
  trackCap,
  BREAK_EVEN_MAX,
  COST_EARNED,
  YEARS_STRETCH,
  REFI_COST_MAX,
  SLIVER_SHARE,
  SLIVER_GIVE,
  CHEAP_KEEP,
  DISPLAY_GIVE,
  STABLE_BAND,
  STABLE_PRICE,
  SEASONING_MONTHS,
  SMALL_MOVE,
  TRACK_SHARE_EXEMPT,
  BANK_AP_MIN,
  AP_GREEN,
} from "./rules";
import { solveTerms as solveTermsRaw, solveOnce, termsOf, famOf, canonical, STATS, EARLY, AHEAD, U, SHARE_SLACK, ROUNDING, FIRST_CAP, type Seed, type Column, type Plan, type Segment, type SolverDebt, type Spec } from "./solve";
import history from "./history.json";
import { BOUND_TOL, boundMax, boundMin, boundsBroken, boundTracks, boundWords, linkedCap, linkedMin, normalBounds, propertyShares } from "./bounds";

import type { HelperPart } from "./types";
export * from "./types";
export { DEFAULT_PROFILE, HELPER_PARTS } from "./types";

/* ------------------------------------------------------------ constants */

/**
 * One-off costs of a new loan (research-refi-costs notes):
 *   file opening   capped by law at ₪360 since 08/2022 (חוק הבנקאות (שירות
 *                  ללקוח), amendment 34; Supervisor's letter 12/07/2022
 *                  https://boi.org.il/media/om3etzak/202229.pdf)
 *   appraisal      ₪1,500–3,000, paid to the appraiser (typical, not regulated) → ₪2,500
 *   registration   טאבו mortgage note ₪188 (2026 tariff); pledge register ₪225 / 5y
 *   operational    ₪60 once per prepayment (fee order §3(1))
 * An internal refinance at the same bank may waive the appraisal; the figure
 * is the conservative one and says it is typical.
 */
export const SETUP = { file: 360, appraisal: 2500, registration: 188, operational: OPERATIONAL_FEE };
const SETUP_HOUSING = SETUP.file + SETUP.appraisal + SETUP.registration + SETUP.operational;
/** An all-purpose loan alongside: its own file and lien, the appraisal shared. */
const SETUP_AP_ALONE = SETUP.file + SETUP.appraisal + SETUP.registration;

/**
 * Real-world conditions before a mix built past a block can be filed.
 * Sources (research-insolvency-enforcement.md, side-session notes):
 *   · Old bankruptcy ordinance (cases pending on 15/09/2019 stay under it,
 *     חוק חדלות פירעון §373(ב)): after a receiving order the Official Receiver
 *     holds the property (פקודת פשיטת הרגל §20); a composition (§33–35) needs a
 *     majority of creditors by number and ¾ by value, the court and the OR's
 *     report, and may be funded by a third party or loan money; the lien comes
 *     after approval. https://he.wikisource.org/wiki/פקודת_פשיטת_הרגל
 *   · 2018 law: no new credit after an opening order without the Commissioner's
 *     approval (§123), the home is an estate asset (§216(2), §131); a debt
 *     arrangement (§185, §319) needs the creditors' majorities and the court and
 *     cancels the opening order. The Commissioner's directive of 06/11/2025
 *     (¶22) opposes, as a rule, prepaying a rehabilitation plan with a loan.
 *     https://he.wikisource.org/wiki/חוק_חדלות_פירעון_ושיקום_כלכלי
 *   · Enforcement: the file is paid in full (principal, interest and linkage
 *     under חוק פסיקת ריבית והצמדה, execution fees from 1% and attorney fees of
 *     5%/4%/3% by bracket, again after the warning period, plus VAT), then the
 *     attachment is cancelled and deleted (חוק ההוצאה לפועל §34(ג), §42).
 *   · Second lien: by default it needs no consent (חוק המשכון §6(א)), but bank
 *     mortgage deeds require the bank's consent (Mizrahi-Tefahot form 2813);
 *     if the bank refuses, the route is refinancing the first mortgage.
 *   · Credit data: lenders see data from the last 3 years (חוק נתוני אשראי §47(א)).
 */
const INSOLVENCY_CONDITION: Record<"bankruptcy" | "insolvency", string> = {
  bankruptcy:
    "הצעת פשרה לפי פקודת פשיטת הרגל (סעיפים 33 עד 35) באישור רוב הנושים במספר ושלושה רבעים בערך, דוח הכונס הרשמי ובית המשפט, והשעבוד נרשם רק אחרי אישורה",
  insolvency:
    "הסדר חוב לפי חוק חדלות פירעון (סעיפים 185 ו-319) באישור רוב הנושים ובית המשפט, וכל אשראי לפני כן רק באישור הממונה (סעיף 123)",
};
const ENFORCEMENT_CONDITION = "פירעון התיק במלואו מכספי ההלוואה, כולל ריבית, הצמדה, אגרות ושכר טרחה, ומחיקת העיקול מהנכס לפני רישום השעבוד";
const ARREARS_CONDITION = "פירעון הפיגורים מכספי ההלוואה, ואישור המלווה לאשראי ללווה עם היסטוריית פיגורים";
const DUE_CONDITION = "פירעון מלא מכספי ההלוואה לפי מכתב יתרה מכל נושה";
/**
 * What a debt due now grows by before it is paid (research-nonbank-distress §5),
 * CALC on sourced parameters, not a published figure:
 *   · arrears interest at most the Fair Credit ceiling × 1.2 (21.90% today);
 *   · in enforcement, without a contract arrears rate: ריבית שקלית 5.36% +
 *     דמי פיגורים 4.68% (Q4 2026, Accountant General via Bizportal 20/11/2026,
 *     https://www.bizportal.co.il/calculators/news/article/20048056); with one,
 *     that rate instead (חוק פסיקת ריבית והצמדה §6);
 *   · execution fee 1% of the file (תקנות ההוצאה לפועל (אגרות, שכר והוצאות));
 *   · attorney 5% / 4% / 3% by bracket at filing and the same again after the
 *     warning period, plus VAT (Bar recommended tariff, פרט 9).
 * A ₪100,000 judgment: about +17% to +23% in the first year without a contract
 * rate, about +35% with one at the cap → the band +15% to +35% in year one.
 * The engine adds NONE of it to the stated balances; the caveat gives the band.
 */
const DUE_GROWTH = { low: 0.15, high: 0.35 };
/**
 * A home-secured loan far below what NON-BANK lenders write: Mimun Yashir's
 * all-second-lien Series 4 averages ₪408,723 (S&P Maalot 12/07/2026) and
 * Meitav lends from ₪500,000. Under ₪50,000 (the solver's own MIN_TRANCHE) a
 * non-bank loan, or one built past debt due now, carries a caveat saying so.
 * Banks do publish smaller ones (rules.ts BANK_AP_MIN, ₪40,000, a floor the
 * solve holds on the all-purpose money), so for a bank the one-off costs' share
 * of the loan is the test beyond it (rules.ts REFI_COST_MAX).
 */
const SMALL_LOAN = 50_000;
/**
 * The longest all-purpose loan בנק דיסקונט's own site speaks of. Held in the solve and in the list of who takes a mix (owner, 2026-12-25: a
 * mix has to be one that can be asked for as it is, with nothing left to check).
 */
const DISCOUNT_AP_YEARS = 20;
/**
 * FAIR_CREDIT — חוק אשראי הוגן (formerly חוק הסדרת הלוואות חוץ-בנקאיות,
 * התשנ"ג-1993), consolidated text https://he.wikisource.org/wiki/חוק_אשראי_הוגן
 * (research-nonbank-distress §4). It binds every lender to an individual,
 * secured loans included:
 *   · First Schedule (1): the actual cost of credit ("שיעור העלות הממשית של
 *     האשראי") may not exceed the BoI rate known at signing + 15 points a year.
 *     Cost = every "תוספת" over the amount actually received, linkage counted as
 *     interest ("ריבית או הפרשי הצמדה"), the lender's own fees included; the
 *     2019 exclusion regulations leave out only third-party costs (registry,
 *     appraisal, lawyer for a POA, insurance).
 *   · §15(ב)(1): the ceiling does not apply when the amount actually received
 *     exceeds ₪1,000,000 at the 2007 base, shown as ₪1,197,707.36 from 2014;
 *     later CPI updates are UNVERIFIED (a Tel Aviv court still used ₪1,197,707
 *     in case 848-06-23).
 *   · Second Schedule: arrears interest at most the ceiling × 1.2.
 * The engine measures each new non-bank tranche as an EFFECTIVE annual rate
 * (the stricter reading of "שנתי") with the lender's opening fee deducted from
 * the money received and the board's typed inflation as the linkage (how the
 * law treats unknown future CPI at signing is UNVERIFIED), and prices a grade
 * whose ladder rate would cross the ceiling AT the ceiling: a lender cannot
 * lawfully charge more.
 */
const FAIR_CREDIT_SPREAD = 15;
const FAIR_CREDIT_THRESHOLD = 1_197_707;
const FAIR_CREDIT_ARREARS = 1.2;
const FAIR_CREDIT_RULE = "חוק אשראי הוגן, התוספת הראשונה: העלות הממשית של האשראי, כולל עמלות המלווה והצמדה, עד ריבית בנק ישראל ועוד 15 נקודות האחוז בשנה";

/** The all-in cost of a level-payment loan as the law measures it: effective annual %, the fee off the money received, linkage as interest (the board's (1 + inflation/12)^month). */
export function allInCost(rate: number, months: number, fee: number, inflation: number): number {
  const r = rate / 1200;
  const n = Math.max(1, Math.round(months));
  const pmt = r === 0 ? 1 / n : r / (1 - Math.pow(1 + r, -n));
  const annuity = (j: number) => (Math.abs(j) < 1e-12 ? n : (1 - Math.pow(1 + j, -n)) / j);
  const target = (1 - fee) / pmt;
  let lo = -0.009;
  let hi = 0.2;
  for (let k = 0; k < 80; k++) {
    const mid = (lo + hi) / 2;
    if (annuity(mid) > target) lo = mid;
    else hi = mid;
  }
  const i = (1 + (lo + hi) / 2) * (1 + inflation / 1200) - 1;
  return (Math.pow(1 + i, 12) - 1) * 100;
}
/** The highest rate whose all-in cost stays within `ceiling`. */
function rateWithin(rate: number, months: number, fee: number, inflation: number, ceiling: number): number {
  if (allInCost(rate, months, fee, inflation) <= ceiling) return rate;
  let lo = 0;
  let hi = rate;
  for (let k = 0; k < 50; k++) {
    const mid = (lo + hi) / 2;
    if (allInCost(mid, months, fee, inflation) <= ceiling) lo = mid;
    else hi = mid;
  }
  return Math.floor(lo * 100) / 100;
}
/**
 * Second lien behind a bank mortgage. The first bank's consent: Directive 451
 * §19א — "תאגיד בנקאי לא יסרב סירוב בלתי סביר" to a second-rank pledge for
 * another lender, and answers within 7 days (https://boi.org.il/media/utld2tgp/451.pdf);
 * the fee is ₪150 at Mizrahi-Tefahot and at Discount, both marked supervised
 * (https://www.mizrahi-tefahot.co.il/mizmedia/mashkanta.pdf,
 * https://www.discountbank.co.il/media/0jmpy04u/small_part_3_31823.pdf);
 * other banks' figures are UNVERIFIED and taken as the same ₪150.
 */
const SECOND_LIEN_CONSENT = 150;
const SECOND_LIEN_CONDITION =
  "הסכמת הבנק למשכון מדרגה שנייה, שבנק אינו רשאי לסרב לה סירוב בלתי סביר ועליו להשיב תוך 7 ימים (הוראה 451 סעיף 19א), ואם הבנק מסרב הדרך היא מחזור המשכנתא כולה";
/**
 * PTI at a non-bank: no numeric rule binds it (CMA circular 2020-10-4 requires
 * underwriting on verified income net of registered debts, not on collateral);
 * Mimun Yashir underwrites above 45% (S&P Maalot), S&P scores DTI ≥ 45% at 1.8
 * times the default risk. The engine keeps the bank's 50% as its own guardrail.
 */
const NONBANK_PTI_RULE = "מדיניות התמהיל: כל ההחזרים יחד עד 50% (על מלווה חוץ־בנקאי אין תקרה בחוק, וחוזר רשות שוק ההון 2020-10-4 מחייב חיתום לפי הכנסה)";
const FIRST_LIEN_CONDITION = "פירעון המשכנתא הקיימת במלואה מכספי ההלוואה, ורישום שעבוד מדרגה ראשונה למלווה";

/** Bank age limit at the END of the loan — common practice is ~80; not a law. */
export const AGE_AT_END = APPROVALS.bankAgeEnd;

/**
 * How much of each goal's cost is the WORST economy (the rest is the forecast):
 *   payment 0 (it minimises the payment; cost only breaks ties) · savings 0.25
 *   (the expected bill, hedged a little) · consolidate 0.25 · years 0.35 ·
 *   balanced 0.5 · stable 0.95 — the worst case, with 5% on the forecast to
 *   choose among equally robust mixes (and to keep the LP non-degenerate: an
 *   objective of the worst case alone made yalps cycle).
 */
const LAMBDA: Record<GoalId, number> = { cashOut: 0, payment: 0, years: 0.35, savings: 0.25, balanced: 0.5, stable: 0.95, consolidate: 0.25, consolidatePayment: 0, consolidateSavings: 0.25, consolidateNonbank: 0.25, refiNonbank: 0.5, together: 0.5, togetherPayment: 0, togetherSavings: 0.25, steady: 0.25, togetherSteady: 0.25 };
/** A goal's λ: LAMBDA, unless a back-test's `tuning` sets it (types.ts Tuning). */
const lambdaOf = (ctx: Ctx, goal: GoalId) => ctx.input.tuning?.lambda?.[goal] ?? LAMBDA[goal];

/**
 * The economies every row is priced in: ECONOMIES, the same array, except
 * while buildAutoMix runs an input with `tuning` shocks or a base shift.
 */
let ECON: Economy[] = ECONOMIES;

const LABEL: Record<GoalId, string> = {
  cashOut: "גיוס הסכום",
  payment: "החזר חודשי נמוך",
  years: "קיצור שנים",
  savings: "חיסכון מקסימלי",
  balanced: "מאוזן",
  stable: "יציבות מרבית",
  consolidate: "איחוד מאוזן",
  consolidatePayment: "איחוד, החזר חודשי נמוך",
  consolidateSavings: "איחוד, חיסכון מקסימלי",
  consolidateNonbank: "איחוד הלוואות חוץ בנקאי",
  refiNonbank: "מחזור חוץ בנקאי",
  together: "מחזור ואיחוד מאוזן",
  togetherPayment: "מחזור ואיחוד, החזר חודשי נמוך",
  togetherSavings: "מחזור ואיחוד, חיסכון מקסימלי",
  steady: "חיסכון בהחזר יציב",
  togetherSteady: "מחזור ואיחוד, חיסכון בהחזר יציב",
};
const TAGLINE: Record<GoalId, string> = {
  cashOut: "המשכנתא נשארת כמות שהיא, והסכום נלקח בדרך הזולה ביותר שמלווה ייתן",
  payment: "ההחזר החודשי הנמוך ביותר שהכללים מאפשרים, גם אם משלמים יותר בסך הכול",
  years: "החוב כולו נגמר מוקדם ככל האפשר, בהחזר של היום או עד 10% יותר כשזה מקצר בשנה לפחות",
  savings: "אותו החזר חודשי לכל היותר, והכי פחות כסף משולם בסך הכול",
  balanced: "גם הקלה בהחזר וגם חיסכון בסך הכול, בסיכון מתון",
  stable: "הכי פחות חשיפה לפריים ולמדד במסגרת ההחזר",
  consolidate: "הכי הרבה הקלה בהחזר שלא עולה יותר בסך הכול",
  consolidatePayment: "ההחזר הנמוך ביותר שאיחוד ההלוואות מאפשר, גם אם משלמים יותר בסך הכול",
  consolidateSavings: "אותו החזר לכל היותר, וההלוואות היקרות מתחלפות בכסף זול כנגד הנכס",
  consolidateNonbank: "ההלוואות הצרכניות מאוחדות אצל מלווה חוץ בנקאי, כנגד נכס בבעלות הלקוח, והמשכנתא נשארת כמו שהיא",
  refiNonbank: "המחזור אצל מלווה חוץ בנקאי שמקבל את הלקוח, אם הבנק יסרב בגלל מה שבדוח",
  together: "המחזור המומלץ והאיחוד המשתלם ביותר, יחד",
  togetherPayment: "המשכנתא וההלוואות יחד, בהחזר החודשי הנמוך ביותר, גם אם משלמים יותר בסך הכול",
  togetherSavings: "המשכנתא וההלוואות יחד, באותו החזר לכל היותר: ההקלה מהאיחוד מקצרת את המשכנתא וחוסכת ריבית",
  steady: "ההחזר עולה פחות עם השנים, והתמהיל זול יותר כשמשלמים אותו סכום בכל חודש",
  togetherSteady: "המשכנתא וההלוואות יחד: ההחזר עולה פחות עם השנים, והתמהיל זול יותר כשמשלמים אותו סכום בכל חודש",
};
/** The product each goal is (Proposal.section). */
const SECTION: Record<GoalId, NonNullable<Proposal["section"]>> = {
  cashOut: "cash",
  payment: "refi",
  years: "refi",
  savings: "refi",
  balanced: "refi",
  stable: "refi",
  consolidate: "consolidate",
  consolidatePayment: "consolidate",
  consolidateSavings: "consolidate",
  consolidateNonbank: "consolidate",
  refiNonbank: "refi",
  together: "together",
  togetherPayment: "together",
  togetherSavings: "together",
  steady: "refi",
  togetherSteady: "together",
};
const ORDER: GoalId[] = ["balanced", "payment", "years", "savings", "stable", "consolidate"];


/* ------------------------------------------------------------ helpers */

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const nis = (x: number) => `₪${Math.round(Math.abs(x)).toLocaleString("en-US")}`;
const signed = (x: number) => `${x < 0 ? "−" : "+"}${nis(x)}`;
const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`;
const yrs = (months: number) => {
  const y = months / 12;
  return Number.isInteger(y) ? `${y} שנים` : `${y.toFixed(1)} שנים`;
};
const TRACK_OF: Record<number, TrackKey> = { 1: "prime", 2: "klz", 3: "kz", 4: "mlz", 5: "mz" };
const isFixedPath = (p: number) => p === 2 || p === 3;
const isLinkedPath = (p: number) => p === 3 || p === 5;
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function lenderKey(l: ImportedLoan) {
  const L = lenderOf(l.source_bank);
  return L.name || L.full || "?";
}
function debtLabel(l: ImportedLoan) {
  const t = TRACK_OF[Number(l.path_id)];
  const lender = lenderKey(l);
  return t ? `${lender}, ${TRACK_SHORT[t]}` : lender || "חוב";
}

/* ------------------------------------------------------------ pricing rows */

type Priced = {
  typedMonthly: number;
  typedInterest: number;
  typedPaid: number;
  typedPay: number[];
  /** Per economy (0 = forecast): payments and closing balances. */
  pay: number[][];
  bal: number[][];
  paid: number[];
  /** Present value of the forecast payments at the board's discount rate (0 without one). */
  pv: number;
  /** The present value of the typed read-out's payments (month one as quoted), ₪. */
  typedPv: number;
  /** Highest regular payment per economy — a balloon's final lump excluded (findings name it). */
  peak: number[];
  /** Payments at the guard's sample months, per economy (EARLY in solve.ts). */
  early: number[][];
  /** Forecast position at each AHEAD month (solve.ts): paid through it plus the balance left. */
  ahead: number[];
};

/** Paid through month M plus the balance left at M, for each AHEAD month — the break-even gate's position. */
function aheadOf(pay: number[], bal: number[]): number[] {
  const out: number[] = [];
  let cum = 0;
  let j = 0;
  for (let m = 1; j < AHEAD.length; m++) {
    if (m <= pay.length) cum += pay[m - 1];
    if (m === AHEAD[j]) {
      out.push(cum + (m <= bal.length ? bal[m - 1] : 0));
      j++;
    }
  }
  return out;
}

/** A balloon (schedule 3/4) repays its principal in one last payment: that month is not a "monthly payment". */
const lumpMonth = (l: ImportedLoan) => {
  const sch = Number(l.amortization_schedule_id) || 1;
  return sch === 3 || sch === 4 ? Math.round(Number(l.months) || 0) : 0;
};

/**
 * WHAT WAS PRICED BEFORE, REMEMBERED (speed pass, 2026-12-20). One household is built some twenty-five times over (each
 * lender kind, each structure, the loans alone, all together), and the same row under the same forecast was priced again
 * each time: 83,242 pricings of 2,758 different rows on the largest file, 3,273 books of 414 different mixes, a third of
 * the whole run. The key is everything a row states but its ids, so equal keys are equal rows; the forecast, the day
 * and the typed economics are the store's own. Nothing remembered is ever written to (AUTOMIX_FREEZE=1 freezes it, and
 * the checks run clean so), and AUTOMIX_NO_MEMO=1 remembers nothing (scripts/aa111-speed-proof.mts: the same answers).
 */
const envOn = (k: string) => typeof process !== "undefined" && process.env?.[k] === "1";
const NO_MEMO = envOn("AUTOMIX_NO_MEMO");
const FREEZE = envOn("AUTOMIX_FREEZE");
type Outlook = { series: number[]; pv: number; paid: number };
type Store = { f: Forecast; day: number; econ: Economy[]; rows: Map<string, Priced>; outlooks: Map<string, Outlook>; books: Map<string, Book>; cols: Map<string, Omit<Column, "key" | "track" | "segment">> };
let STORE: Store | null = null;
const STORE_MAX = { rows: 6_000, books: 2_000, cols: 6_000 };
function storeFor(f: Forecast): Store {
  const day = startOfToday().getTime();
  if (!STORE || STORE.f !== f || STORE.day !== day || STORE.econ !== ECON) STORE = { f, day, econ: ECON, rows: new Map(), outlooks: new Map(), books: new Map(), cols: new Map() };
  return STORE;
}
function frozen<T>(x: T): T {
  if (FREEZE && x && typeof x === "object" && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) frozen(v);
  }
  return x;
}
/** Kept in `m` under `key`, made once. The map is emptied when it outgrows `max`: what is asked again is made again. */
function remembered<T>(m: Map<string, T>, key: string, max: number, make: () => T): T {
  if (NO_MEMO) return make();
  const hit = m.get(key);
  if (hit !== undefined) return hit;
  const x = frozen(make());
  if (m.size >= max) m.clear();
  m.set(key, x);
  return x;
}
/** Everything a row states, its ids apart. */
function rowKey(l: ImportedLoan): string {
  const { id: _id, mix_id: _mix, ...rest } = l as ImportedLoan & Record<string, unknown>;
  void _id;
  void _mix;
  return JSON.stringify(rest);
}

function priceRow(l: ImportedLoan, inflation: number, f: Forecast, discountRate?: number, key = NO_MEMO ? "" : rowKey(l)): Priced {
  return remembered(storeFor(f).rows, `${inflation}|${discountRate ?? ""}|${key}`, STORE_MAX.rows, () => priceRowAfresh(l, inflation, f, discountRate));
}
function priceRowAfresh(l: ImportedLoan, inflation: number, f: Forecast, discountRate?: number): Priced {
  const t = typedRow(l, inflation);
  const pay: number[][] = [];
  const bal: number[][] = [];
  for (const e of ECON) {
    const s = scheduleIn(l, f, e);
    pay.push(s.pay);
    bal.push(s.bal);
  }
  const typedPay = t.pay.slice();
  // Month one as the board quotes it, except where month one IS the balloon's lump: a full balloon in its last
  // month quotes ₪0 a month, and overwriting the lump dropped its whole principal from every present value
  // (Astra review F18, 2026-12-12: ₪200,505 read as 0).
  const lumpFirst = lumpMonth(l) === 1;
  if (typedPay.length && !lumpFirst) typedPay[0] = t.monthly;
  return {
    typedMonthly: t.monthly,
    typedInterest: t.totalInterest,
    typedPaid: t.totalPaid,
    typedPay,
    pay,
    bal,
    paid: pay.map((p) => sum(p)),
    // As the board's outlook reads it: month one as quoted, the forecast after.
    pv: discountRate === undefined || !pay[0].length ? 0 : pvOf(pay[0].map((x, i) => (i === 0 && !lumpFirst ? t.monthly : x)), discountRate),
    // The same on the typed read-out (the gate's present value when the forecast is off).
    typedPv: discountRate === undefined || !typedPay.length ? 0 : pvOf(typedPay, discountRate),
    // Month one as the board quotes it, the engine after that; no balloon lump.
    peak: pay.map((p) => {
      const lump = lumpMonth(l);
      let mx = p.length ? t.monthly : 0;
      for (let i = 1; i < p.length; i++) if (i + 1 !== lump && p[i] > mx) mx = p[i];
      return mx;
    }),
    early: pay.map((p) => EARLY.map((m) => (m === 1 ? (p.length ? t.monthly : 0) : m === lumpMonth(l) ? 0 : p[m - 1] ?? 0))),
    ahead: aheadOf(pay[0], bal[0]),
  };
}

/** The board's read-out for a set of rows, plus the forecast and stress views. */
type Book = {
  metrics: MixMetrics;
  /** Forecast & stress: unified payments and balances per economy. */
  pay: number[][];
  bal: number[][];
  /** The same payments without balloon lumps — what "highest monthly payment" reads. */
  regular: number[][];
  paid: number[];
};

function addInto(acc: number[], xs: number[]) {
  for (let i = 0; i < xs.length; i++) acc[i] = (acc[i] ?? 0) + xs[i];
}

function bookOf(rows: ImportedLoan[], input: AutoMixInput, f: Forecast): Book {
  const owed = owedOnly(rows);
  const keys = NO_MEMO ? [] : owed.map(rowKey);
  return remembered(storeFor(f).books, `${input.inflation}|${input.discountRate}|${input.forecastOn ? 1 : 0}|${keys.join("\n")}`, STORE_MAX.books, () => bookAfresh(owed, keys, input, f));
}
function bookAfresh(owed: ImportedLoan[], keys: string[], input: AutoMixInput, f: Forecast): Book {
  let balance = 0;
  let monthly = 0;
  let totalInterest = 0;
  let totalPaid = 0;
  let pricedBalance = 0;
  // A מענק מותנה is in the balance and the track shares (it is on the letter and
  // the optimizer keeps it), but it is never repaid: it is no part of the
  // principal ריבית והצמדה is measured from, nor of the average rate.
  let grantBalance = 0;
  let rateW = 0;
  let months = 0;
  const typedPay: number[] = [];
  const typedRegular: number[] = [];
  const regular = ECON.map(() => [] as number[]);
  const pay = ECON.map(() => [] as number[]);
  const bal = ECON.map(() => [] as number[]);
  const byTrack = new Map<TrackKey, number>();
  const outlookPay: number[] = [];
  let outlookPaid = 0;
  let outlookPv = 0;
  const fEcon: Econ = { inflation: input.inflation, forecast: f };
  for (const [at, l] of owed.entries()) {
    const amount = Number(l.amount) || 0;
    // Exactly the `totals` memo in Simulator.tsx: every owed row, rounded per row.
    balance += Math.round(amount);
    const p = priceRow(l, input.inflation, f, undefined, keys[at]);
    monthly += p.typedMonthly;
    totalInterest += p.typedInterest;
    totalPaid += p.typedPaid;
    addInto(typedPay, p.typedPay);
    const lump = lumpMonth(l);
    addInto(typedRegular, lump ? p.typedPay.map((x, i) => (i + 1 === lump ? 0 : x)) : p.typedPay);
    p.pay.forEach((x, k) => addInto(pay[k], x));
    p.pay.forEach((x, k) => addInto(regular[k], lump ? x.map((y, i) => (i + 1 === lump ? 0 : y)) : x));
    p.bal.forEach((x, k) => addInto(bal[k], x));
    if (Number(l.months) > 0 && amount > 0) {
      pricedBalance += amount;
      if (isGrant(l)) grantBalance += amount;
      else rateW += amount * (Number(l.rate) || 0);
      months = Math.max(months, Math.round(Number(l.months)));
      const t = TRACK_OF[Number(l.path_id)];
      if (t) byTrack.set(t, (byTrack.get(t) ?? 0) + amount);
      if (input.forecastOn) {
        const o = remembered(storeFor(f).outlooks, `${input.inflation}|${input.discountRate}|${keys[at]}`, STORE_MAX.rows, () => {
          const fr = priceLoan(l, fEcon);
          const first = Math.round(p.typedMonthly);
          const lumpAt = lumpMonth(l);
          return {
            series: fr.schedule.map((x, i) => (i === 0 ? first : i + 1 === lumpAt ? 0 : x.payment)),
            pv: pvOf(fr.schedule.map((x, i) => (i === 0 && lumpAt !== 1 ? first : x.payment)), input.discountRate),
            paid: fr.totalPaid,
          };
        });
        addInto(outlookPay, o.series);
        outlookPv += o.pv;
        outlookPaid += o.paid;
      }
    }
  }
  const shares: TrackShare[] = Array.from(byTrack.entries())
    .map(([track, amount]) => ({ track, amount: Math.round(amount), share: pricedBalance ? amount / pricedBalance : 0 }))
    .sort((a, b) => b.amount - a.amount);
  const shareOf = (pred: (t: TrackKey) => boolean) => sum(shares.filter((s) => pred(s.track)).map((s) => s.amount)) / (pricedBalance || 1);
  const metrics: MixMetrics = {
    balance,
    monthly,
    // The highest REGULAR payment: a balloon's final lump is a repayment of
    // principal the findings name, not a monthly payment.
    peakMonthly: typedRegular.length ? Math.max(...typedRegular) : 0,
    months,
    totalPaid,
    totalCost: totalPaid - (pricedBalance - grantBalance),
    totalInterest,
    pv: pvOf(typedPay, input.discountRate),
    avgRate: pricedBalance - grantBalance ? rateW / (pricedBalance - grantBalance) : 0,
    shares,
    fixedShare: shareOf((t) => t === "klz" || t === "kz"),
    linkedShare: shareOf((t) => t === "kz" || t === "mz"),
    outlook: input.forecastOn
      ? {
          peakMonthly: outlookPay.length ? Math.max(...outlookPay) : 0,
          totalPaid: outlookPaid,
          totalCost: outlookPaid - (pricedBalance - grantBalance),
          pv: outlookPv,
        }
      : null,
  };
  return { metrics, pay, bal, regular, paid: pay.map((p) => sum(p)) };
}

/* ------------------------------------------------------------ new money */

type Pricing = {
  tier: TierInfo;
  /** Whose all-purpose approvals correct the bank's price (approvals.ts allPurposeShift). */
  shiftBank: BankId;
  rate: (track: TrackKey, years: number, segment: Segment) => { rate: number; anchor: number | null; margin: number | null };
  /** Non-bank only: some ladder price was cut to the Fair Credit ceiling. */
  capped?: boolean;
};

// Use the same prime for pricing, underwriting, and the advisor's explanation.
// The board may have a newer observation than the monthly market snapshot.
function primeOf(input: AutoMixInput) {
  const prime = input.anchorsToday?.prime;
  return typeof prime === "number" && Number.isFinite(prime) && prime > 0 ? prime : input.market.boi.prime;
}

function policyRate(input: AutoMixInput) {
  const prime = primeOf(input);
  return prime === input.market.boi.prime ? input.market.boi.rate : prime - 1.5;
}

function pricingFor(
  m: MarketSnapshot,
  f: Forecast,
  input: AutoMixInput,
  tier: TierInfo,
  lien: "first" | "second" = "first",
  bank: BankId = input.profile.bank,
  extra: Partial<Record<TrackKey, number>> = {},
  lender: LenderTrack | null = null,
  /** The bank whose all-purpose approvals correct the price: the bank that lends, also where its own difference arrives in `extra`. */
  shiftBank: BankId = bank
): Pricing {
  const opt = { bank, discount: input.profile.negotiated || 0 };
  // Fixed tracks at the BoI's own average for the term (fees.ts newFixedRate);
  // the bank's difference, the purpose premium and the negotiated discount stay
  // as newRate adds them. Variable tracks: anchor + margin, as before. `extra`
  // is a per-track shift (the client's own record at their bank, see prepare).
  // The fixed tracks' level: the Supervisor's housing average for the track
  // (TamInt010, the same source as every other track's level), at the month's
  // average term for ק"צ and the snapshot's reference term for קל"צ, whose
  // average term no BoI series states (fees.ts newFixedRate says why).
  const avg = m.housing?.avg;
  const levelOf = (track: "klz" | "kz") =>
    avg && Number.isFinite(avg[track]) ? { rate: avg[track], months: Math.round(12 * (track === "kz" ? avg.kzTermYears : avg.klzRefTermYears)) } : null;
  const quote = (track: TrackKey, years: number, segment: Segment) => {
    const p = newRate(m, f, track, years * 12, segment, opt);
    // All-purpose money at this bank as the office's approvals show it (approvals.ts); housing stays on the official averages.
    const shift = (extra[track] ?? 0) + (segment === "allPurpose" ? allPurposeShift(shiftBank, track) : 0);
    if (track !== "klz" && track !== "kz") return shift ? { ...p, rate: p.rate + shift, margin: p.margin === null ? null : p.margin + shift } : p;
    const base = newRate(m, f, track, years * 12, "housing", { bank: "system", discount: 0 }).rate;
    return { ...p, rate: newFixedRate(track === "kz", years * 12, levelOf(track)).rate + (p.rate - base) + shift };
  };
  const bankRate = (track: TrackKey, years: number, segment: Segment) => {
    const p = quote(track, years, segment);
    if (tier.tier !== "bankPremium") return p;
    // The borrower's premium applies to housing money. All-purpose money is
    // priced at the dearer of the product (market all-purpose) and the
    // borrower (housing + their premium) — a risk premium and a purpose premium
    // are two prices for the same risk, not a sum (r04's file: housing at P+2.25,
    // unsecured loans at P+1.75…P+3).
    const h = quote(track, years, "housing");
    const withPremium = h.rate + tier.premium;
    const rate = segment === "housing" ? withPremium : Math.max(p.rate, withPremium);
    const shift = rate - p.rate;
    return { rate, anchor: p.anchor, margin: p.margin === null ? null : p.margin + shift };
  };
  // TODAY'S ANCHORS (input.anchorsToday). A variable tranche keeps the spread
  // the engine priced over its own anchor and sits on today's instead: the rate
  // moves by exactly the gap. Prime also sets the Fair Credit ceiling (BoI rate
  // = prime − 1.5), which the non-bank ladder is capped at below.
  const today = input.anchorsToday ?? {};
  const todayOf = (track: TrackKey): number | null => {
    const a = track === "prime" ? primeOf(input) : track === "mlz" ? today.mlz : track === "mz" ? today.mz : undefined;
    return typeof a === "number" && Number.isFinite(a) ? a : null;
  };
  const onToday = (track: TrackKey, p: { rate: number; anchor: number | null; margin: number | null }) => {
    const a = todayOf(track);
    return a === null || p.anchor === null ? p : { rate: p.rate + (a - p.anchor), anchor: a, margin: p.margin };
  };
  const prime = primeOf(input);
  const ceiling = policyRate(input) + FAIR_CREDIT_SPREAD;
  const out: Pricing = {
    tier,
    shiftBank,
    rate(track, years, segment) {
      if (tier.tier === "nonbank") {
        // The non-bank ladder (tiers.ts LADDER): by the client's grade, dearer
        // behind a first lien, and never above the Fair Credit ceiling.
        const g = LADDER[tier.grade];
        const add = lien === "second" ? g.secondLien : 0;
        const within = (rate: number, linked: boolean) => {
          const r = rateWithin(rate, years * 12, tier.openingFee, linked ? input.inflation : 0, ceiling);
          if (r < rate) out.capped = true;
          return r;
        };
        if (track === "prime") {
          const own = lender ? lenderTrackRate(lender, "prime", tier.grade, prime) : null;
          const rate = within(own ?? prime + g.primeMargin + add, false);
          return { rate, anchor: prime, margin: rate - prime };
        }
        // A named lender of the book (lender-book.ts): its own price on each track it quotes, the grade's spread on
        // top; a track it does not quote is priced on the ladder (prime above, ק"צ below), as before the book.
        if (lender && (track === "kz" || track === "klz")) {
          const r = lenderTrackRate(lender, track, tier.grade, prime);
          if (r !== null) return { rate: within(r, track === "kz"), anchor: null, margin: null };
        }
        if (track === "kz") return { rate: within(g.kzRate + add, true), anchor: null, margin: null };
      }
      return onToday(track, bankRate(track, years, segment));
    },
  };
  return out;
}

/**
 * A new tranche as a board row.
 *
 * `group` is its סוג on the board, which follows the debts it replaces as the
 * client's documents list them (owner, 2026-11-28): all-purpose money that
 * refinances a משכנתא לכל מטרה is a משכנתא, as the master shows that debt.
 * It used to be הלוואה for every all-purpose tranche, which filed a home-secured
 * loan in the consumer-loans section. The segment is read off the purpose
 * (refi_any), never off the סוג — see isFreshAp.
 */
function trancheRow(track: TrackKey, years: number, segment: Segment, amount: number, price: { rate: number; anchor: number | null; margin: number | null }, id: string, group: "mortgage" | "loan" = segment === "allPurpose" ? "loan" : "mortgage", sched: 1 | 3 | 4 = 1): ImportedLoan {
  const bond = track === "mlz" || track === "mz";
  const end = toIso(addMonths(startOfToday(), years * 12));
  return {
    id,
    mix_id: MIX_ID,
    path_id: TRACK_PATH[track],
    amount,
    rate: round2(price.rate),
    months: years * 12,
    amortization_schedule_id: sched,
    grace_type_id: 1,
    grace_months: 0,
    group,
    purpose: segment === "allPurpose" ? "refi_any" : "refi_housing",
    anchor: bond || track === "prime" ? round2(price.anchor ?? 0) : null,
    anchor_margin: price.margin === null ? null : round2(price.margin),
    anchor_interval: bond ? RESET_MONTHS : null,
    change_frequency: bond ? freqLabel(RESET_MONTHS) : track === "prime" ? FREQ_PRIME : FREQ_FIXED,
    reset_fresh: true,
    loan_end_date: end,
    end_date: end,
    source_type: AUTOMIX_SOURCE,
  } as ImportedLoan;
}

/** Renovation money on the board: שיפוצים (הרחבה files there too), or a מחזור לשיפוץ already. */
const isRenovation = (l: ImportedLoan) => l.purpose === "renovation" || l.purpose === "refi_renovation";

/** The share of the refinanced money (balance + exit fee) that was renovation money. */
function renovationShare(replaced: { row: ImportedLoan; balance: number; fee: number }[]): number {
  const all = sum(replaced.map((d) => d.balance + d.fee));
  return all > 0 ? sum(replaced.filter((d) => isRenovation(d.row)).map((d) => d.balance + d.fee)) / all : 0;
}

/**
 * Each tranche's renovation part, by one share. Rounded down to ₪1,000 per
 * tranche, the rounding remainder placed on the largest tranches that have
 * room, so the parts add up to the share of the whole; then no part on either
 * side under ₪1,000 (a ₪300 row is noise): a crumb of renovation stays housing,
 * a crumb of housing goes to renovation. All of it when the share is all of it.
 */
export function splitByShare(amounts: number[], share: number, fixed?: boolean[], minFixed = 0): number[] {
  if (!(share > 0)) return amounts.map(() => 0);
  if (share >= 1 - 1e-9) return amounts.map((a) => Math.max(0, a));
  const out = amounts.map((a) => (a > 0 ? Math.min(a, Math.floor((a * share) / 1000) * 1000) : 0));
  let left = Math.round(sum(amounts.filter((a) => a > 0)) * share) - sum(out);
  for (const i of amounts.map((_, i) => i).sort((x, y) => amounts[y] - amounts[x])) {
    if (left <= 0) break;
    const add = Math.min(left, Math.max(0, amounts[i] - out[i]));
    out[i] += add;
    left -= add;
  }
  const res = out.map((r, i) => (r < 1000 ? 0 : amounts[i] - r < 1000 ? amounts[i] : r));
  // 329 §9 on EACH loan, where the mix holds it (Astra review F13, 2026-12-12: ₪200k fixed + ₪400k variable, a
  // ₪62k renovation share split ₪20k + ₪42k, 32.26% fixed). ₪1,000 at a time from a variable tranche's renovation
  // part to a fixed tranche's, while the housing loan left behind keeps the share too.
  if (!fixed || !(minFixed > 0)) return res;
  const fx = (xs: number[]) => sum(xs.filter((_, i) => fixed[i]));
  const total = sum(amounts.map((a) => Math.max(0, a)));
  if (total <= 0 || fx(amounts.map((a) => Math.max(0, a))) < minFixed * total - 1e-6) return res;
  const r = [...res];
  for (let k = 0; k < 200; k++) {
    const R = sum(r);
    if (R <= 0 || fx(r) >= minFixed * R - 1e-6) break;
    const from = r.map((_, i) => i).filter((i) => !fixed[i] && r[i] > 0).sort((x, y) => r[y] - r[x])[0];
    if (from === undefined) break;
    const move = r[from] < 2000 ? r[from] : 1000;
    const to = r
      .map((_, i) => i)
      .filter((i) => fixed[i] && amounts[i] - r[i] >= move && (amounts[i] - r[i] - move === 0 || amounts[i] - r[i] - move >= 1000))
      .sort((x, y) => amounts[y] - r[y] - (amounts[x] - r[x]))[0];
    if (to === undefined) break;
    r[from] -= move;
    r[to] += move;
    const H = amounts.map((a, i) => Math.max(0, a) - r[i]);
    if (fx(H) < minFixed * sum(H) - 1e-6) {
      r[from] += move;
      r[to] -= move;
      break;
    }
  }
  return r;
}

const PROBE = 1_000_000;

/**
 * What a balloon leaves at its end (rules.ts BALLOON), said on every proposal that lends one: the principal
 * does not come down, and one payment clears it at the end of the term. A bank asks for the source.
 */
function balloonCaveat(ctx: Ctx, rows: ImportedLoan[]): string | null {
  const b = rows.filter((r) => r.source_type === AUTOMIX_SOURCE && (Number(r.amortization_schedule_id) === 3 || Number(r.amortization_schedule_id) === 4));
  if (!b.length) return null;
  const last = (r: ImportedLoan) => {
    const pay = typedRow(r, ctx.input.inflation).pay;
    return pay[pay.length - 1] ?? 0;
  };
  const due = sum(b.map(last));
  const end = Math.max(...b.map((r) => Number(String(r.end_date ?? r.loan_end_date ?? "").slice(0, 4)) || 0));
  return `בבלון הקרן לא יורדת: בסוף התקופה${end ? `, בשנת ${end},` : ""} נפרע בתשלום אחד כ-${nis(due)}. הבנק מבקש לכך מקור ברור, מכירת הנכס, ירושה או מחזור נוסף, ויש לבדוק אותו עם הלקוח לפני ההגשה.`;
}

/** The one payment that clears a balloon tranche, by its row on the board. */
function balloonEndOf(p: Proposal, t: NewTranche, inflation: number): NewTranche["end"] {
  const row = p.rows.find((r) => r.source_type === AUTOMIX_SOURCE && Number(r.amortization_schedule_id) === t.schedule && Number(r.path_id) === TRACK_PATH[t.track] && Math.abs(Number(r.amount) - t.amount) < 1.5);
  const pay = row ? typedRow(row, inflation).pay : [];
  const year = Number(String(row?.end_date ?? row?.loan_end_date ?? "").slice(0, 4)) || 0;
  return pay.length && year ? { due: Math.round(pay[pay.length - 1]), year } : undefined;
}
/** Does a plan lend balloon money (rules.ts BALLOON)? Its columns' keys carry the schedule (famOf: "klz~3|…"). */
const hasBalloon = (p: Plan) => Object.keys(p.amounts).some((k) => k.includes("~"));
/** A balloon tranche's own words: what it pays monthly and when the principal falls due. */
const BALLOON_WORDS: Record<3 | 4, string> = { 3: "בבלון חלקי, ריבית בלבד והקרן בסוף התקופה", 4: "בבלון מלא, בלי תשלום חודשי והכול בסוף התקופה" };

function columnsFor(pr: Pricing, input: AutoMixInput, f: Forecast, maxYears: number, apYears: number, segments: Segment[], balloons: "none" | "partial" | "all" = "none", balloonFrom = 0, trackTop: Partial<Record<TrackKey, number>> = {}): (Column & { price: ReturnType<Pricing["rate"]> })[] {
  const out: (Column & { price: ReturnType<Pricing["rate"]> })[] = [];
  // Amortizing columns, then (rules.ts BALLOON) the balloons: partial on prime, קל"צ and ק"צ; full (60+) on
  // the fixed tracks only, since a variable rate compounding unseen to one payment is no product a bank sells.
  const scheds: (1 | 3 | 4)[] = balloons === "all" ? [1, 3, 4] : balloons === "partial" ? [1, 3] : [1];
  for (const sched of scheds)
  for (const segment of segments)
    for (const track of TRACKS) {
      if (sched !== 1 && track !== "prime" && track !== "klz" && track !== "kz") continue;
      if (sched === 4 && track === "prime") continue;
      if (!pr.tier.tracks.includes(track)) continue;
      // All-purpose money: prime and קל"צ — the menu the BoI's own all-purpose
      // data shows banks selling most (n12b: variable unlinked + fixed unlinked
      // are ~85% of 10/2026 volume); a CPI-linked consumer loan is not advised.
      if (segment === "allPurpose" && track !== "prime" && track !== "klz" && !(pr.tier.tier === "nonbank" && track === "kz")) continue;
      // A lender's own age at the end on one track (lender-book.ts trackAgeEnd: כלל's prime ends by 70).
      const top = Math.min(segment === "allPurpose" ? apYears : maxYears, trackTop[track] ?? Infinity);
      // A balloon's term reaches at least today's last payment (rules.ts BALLOON): it never brings the lump forward.
      for (let y = sched === 1 ? MIN_YEARS[track] : Math.max(MIN_YEARS[track], balloonFrom); y <= top; y++) {
        // A variable track resets every RESET_MONTHS, and its term is a whole
        // number of those periods: 59 of 66 variable parts in the 48 real
        // letters are exact multiples, the rest within a few payments of one
        // (owner, 2026-11-28: "252 has to divide in 60"). No lender writes a
        // 21-year loan on a 5-year reset, so the menu does not offer one.
        if ((track === "mz" || track === "mlz") && (y * 12) % RESET_MONTHS !== 0) continue;
        const price = pr.rate(track, y, segment);
        const row = trancheRow(track, y, segment, PROBE, price, `probe-${track}-${segment}-${y}-${sched}`, undefined, sched);
        const b = sched === 1 ? undefined : sched;
        const k = NO_MEMO ? "" : rowKey(row);
        const per = remembered(storeFor(f).cols, `${input.inflation}|${input.discountRate}|${sched}|${k}`, STORE_MAX.cols, () => {
        const p = priceRow(row, input.inflation, f, input.discountRate, k);
        return {
          ...(b ? { sched: b } : {}),
          ...(b ? { endPer: (p.pay[0][p.pay[0].length - 1] ?? 0) / PROBE } : {}),
          years: y,
          monthly: p.typedMonthly / PROBE,
          ...(sched === 4 ? { bankInterest: Number(row.rate) / 1200 } : {}),
          paid: p.paid.map((x) => x / PROBE),
          typedPaid: p.typedPaid / PROBE,
          pv: p.pv / PROBE,
          typedPv: p.typedPv / PROBE,
          typedInterest: p.typedInterest / PROBE,
          peak: p.peak.map((x) => x / PROBE),
          early: p.early.map((e) => e.map((x) => x / PROBE)),
          ahead: p.ahead.map((x) => x / PROBE),
          pay60: p.pay.map((e) => e.slice(0, 60).map((x) => x / PROBE)),
          payLife: p.pay.map((e) => e.map((x) => x / PROBE)),
          fRate: irrOf(p.pay[0], PROBE) ?? undefined,
        };
        });
        out.push({ key: `${famOf({ track, segment, sched: b })}|${y}`, track, segment, ...per, price });
      }
    }
  return out;
}

/* ------------------------------------------------------------ the debts */

type Debt = SolverDebt & {
  row: ImportedLoan;
  label: string;
  rate: number;
  path: number;
  zak: boolean;
  interestOnly: boolean;
  feeEstimated: boolean;
  feeBasis: string;
  cpiAveraging: number;
  /** An estimated fee's likely range, ₪ (fees.ts FEE_BAND): the break-even gate is tested at both ends. */
  feeBand?: { low: number; high: number };
  priced: Priced;
  /** A debt due now (override): what it is in the document. */
  due?: DueDebt;
  /** A row in the mix in serious arrears (90+ days or legal hands): its lender is calling it (override). */
  called?: boolean;
};

/** One way to raise סכום גיוס נוסף: a structure (and lender) of the book, its cheapest monthly way, or why it may not. */
type CashRoute = {
  v: Variant;
  /** Validated as an offer (proposalOf ok): the routes the line may name. */
  valid?: Proposal;
  /** The route's own solve and spec (its reference), reused for its line. */
  plan?: Plan;
  spec?: Spec;
  ctx: Ctx;
  ref: Ctx["ref"] | null;
  gap: string | null;
  refused?: string;
  /** Inside every rule of its lender, and refused by the sheet's own cost gate alone: a loan that can be had, and does not pay. */
  costly?: boolean;
  line?: Proposal;
  /** The bank up to its all-purpose cap and a non-bank lender behind it for the rest (composed by cashSplitOf). */
  split?: { bank: Proposal; nb: Proposal; bankRows: ImportedLoan[]; bankAmount: number };
};

/** Where a route lends, in words. */
function routeWhere(x: CashRoute): string {
  const name = x.ctx.lender?.lender;
  const mortgaged = x.ctx.debts.some((d) => d.group === "mortgage" && d.balance > 0);
  if (x.ctx.pricing.tier.tier !== "nonbank") return mortgaged ? "בבנק, כסף לכל מטרה בשעבוד ראשון לצד המשכנתא" : "בבנק, כסף לכל מטרה בשעבוד ראשון על הנכס";
  if (!name) return "אצל מלווה חוץ בנקאי";
  if (!mortgaged) return `אצל ${name} בשעבוד ראשון על הנכס`;
  return x.v === "secondLien" ? `אצל ${name} בשעבוד שני, מאחורי המשכנתא` : `אצל ${name} בשעבוד ראשון, והמשכנתא עוברת אליו`;
}

/** גיוס הסכום as a line: the cheapest route, the others beside it (their payment, or why the lender may not). */
function cashLineOf(best: CashRoute, routes: CashRoute[], p: Proposal): Proposal {
  const where = routeWhere(best);
  const others = routes.filter((x) => x !== best);
  const said = others
    .filter((x) => x.ref && x.valid)
    .sort((a, b) => a.ref!.monthly - b.ref!.monthly)
    .slice(0, 3)
    .map((x) => `${routeWhere(x)}: ${nis(x.ref!.monthly)} בחודש`);
  const bankNo = others.find((x) => x.ctx.pricing.tier.tier !== "nonbank" && x.gap);
  // (Another way can be a little cheaper at a lender less likely to take the client: then this one is the way to file, not the cheapest.)
  const cheaper = others.some((x) => x.ref && x.valid && x.ref.monthly < p.metrics.monthly - 0.5);
  const lead = `${cheaper ? "הדרך לגייס את הסכום אצל המלווה שסביר יותר שיאשר" : "הדרך הזולה ביותר לגייס את הסכום"}, ${where}, ${nis(p.metrics.monthly)} בחודש.${said.length ? ` ובדרכים האחרות: ${said.join("; ")}.` : ""}${bankNo ? ` בבנק לא ניתן: ${bankNo.gap!.replace(/^החוב שעומד לפירעון/, "הסכום הנוסף")}` : ""}`;
  const first = best.ctx.pricing.tier.tier === "nonbank" && best.v === "firstLien";
  return { ...p, goal: "cashOut", basis: "payment", label: LABEL.cashOut, tagline: first ? `${where}. הסכום והמשכנתא אצל מלווה אחד${cheaper ? "" : ", בדרך הזולה ביותר שמלווה ייתן"}` : `${where}. ${cheaper ? TAGLINE.cashOut.replace("בדרך הזולה ביותר שמלווה ייתן", "אצל המלווה שסביר יותר שיאשר") : TAGLINE.cashOut}`, section: "cash", sameAs: undefined, structure: best.ctx.pricing.tier.tier !== "nonbank" ? "bank" : best.v === "secondLien" ? "secondLien" : "firstLien", checks: p.checks.filter((c) => !c.label.startsWith("החזר חודשי במסגרת")), reasons: cashReasons(best.ctx, p, lead) };
}

/** גיוס הסכום split: the bank up to its all-purpose cap, the rest at a non-bank lender behind it, as one line. */
function cashSplitOf(ctx: Ctx, route: CashRoute, routes: CashRoute[]): Proposal {
  const sp = route.split!;
  const byGroup = new Map(sp.bankRows.map((r) => [`${r.path_id}|${r.months}|${Math.round(Number(r.amount))}`, r]));
  const rows = sp.nb.rows.map((r) => ((r as Marked)[PART] === "bank" ? unmark(r, { group: byGroup.get(`${r.path_id}|${r.months}|${Math.round(Number(r.amount))}`)?.group ?? "loan", source_type: AUTOMIX_SOURCE }) : r));
  const lender = sp.nb.lender?.name ?? "מלווה חוץ בנקאי";
  const composed = composeLine(ctx, rows, [sp.bank, sp.nb], { reasons: [] }, ["הבנק", lender]);
  // One request, one move: both parts lend part of it under the same id, and the composition keeps the first (Astra
  // review 4, P1): the move carries the whole request, so what the line lends = what it moves + its costs.
  const total = sum([sp.bank, sp.nb].flatMap((p) => p.moves.filter((m) => m.id === CASH_ID && m.action !== "keep").map((m) => m.balance)));
  const line = { ...composed, moves: composed.moves.map((m) => (m.id === CASH_ID ? { ...m, balance: total } : m)), moveGroups: undefined };
  const bankLent = sum(sp.bank.tranches.map((t) => t.amount));
  const nbLent = sum(sp.nb.tranches.map((t) => t.amount));
  const single = routes.filter((x) => x.ref && x.valid && !x.split).sort((a, b) => a.ref!.monthly - b.ref!.monthly)[0];
  const bankGap = routes.find((x) => x.ctx.pricing.tier.tier !== "nonbank" && x.gap);
  const why = `שתי הלוואות על ${nis(total)}: בבנק ${nis(bankLent)} לכל מטרה בשעבוד ראשון, עד גבול הוראה 329, ואצל ${lender} בשעבוד שני ${nis(nbLent)}, היתרה (כולל עלויות הפתיחה).`;
  const lead = `הדרך הזולה ביותר לגייס את הסכום: ${why} ${nis(line.metrics.monthly)} בחודש${single ? `, מול ${nis(single.ref!.monthly)} ${routeWhere(single)}` : ""}.${bankGap ? " הבנק לבדו לא ייתן את כל הסכום." : ""}`;
  return {
    ...line,
    goal: "cashOut",
    basis: "payment",
    label: LABEL.cashOut,
    tagline: `בבנק עד גבול הכללים, והיתרה אצל ${lender} בשעבוד שני. ${TAGLINE.cashOut}`,
    section: "cash",
    sameAs: undefined,
    twoLenders: true,
    structure: "secondLien",
    lender: sp.nb.lender,
    structureWhy: why,
    checks: line.checks.filter((c) => !c.label.startsWith("החזר חודשי במסגרת")),
    reasons: cashReasons(ctx, line, lead),
  };
}

/**
 * גיוס הסכום's reasons: the route (lead), and what the money costs against today: the payment, the forecast total
 * per shekel received, the term. (Against the reference a cash line is the reference itself: ₪0 of relief says nothing.)
 */
function cashReasons(ctx: Ctx, line: Proposal, lead: string): string[] {
  const cash = sum(ctx.debts.filter((d) => d.due?.kind === "cash").map((d) => d.balance));
  const t = ctx.today.metrics;
  const m = line.metrics;
  const out = [lead, `היום ההחזר ${nis(t.monthly)} בחודש, ועם הגיוס ${nis(m.monthly)}: ${nis(m.monthly - t.monthly)} יותר בחודש על ${nis(cash)}.`];
  const fp = m.outlook && t.outlook ? m.outlook.totalPaid - t.outlook.totalPaid : null;
  const alone = !ctx.debts.some((d) => (d.due && d.due.kind !== "cash") || d.called || (d.cure ?? 0) > 0);
  if (fp !== null && cash > 0 && alone) out.push(`בתחזית בנק ישראל ישולמו ${nis(fp)} יותר מהיום בסך הכול, כ-${(fp / cash).toFixed(2)} ₪ לכל שקל שמתקבל.`);
  out.push(`החוב כולו נגמר בעוד ${yrs(m.months)}${m.months !== t.months ? `, במקום ${yrs(t.months)}` : ""}.`);
  return out;
}

/** גיוס הסכום when no route stands: unavailable, with each structure's reason (the bank's cap, a lender's rules). */
function cashNoneOf(ctx: Ctx, routes: CashRoute[]): Proposal {
  const cash = sum(ctx.debts.filter((d) => d.due?.kind === "cash").map((d) => d.balance));
  const why = routes
    .map((x) => (x.gap ? `${routeWhere(x)}: ${x.gap}` : x.refused ? `${routeWhere(x)}: ${x.refused}` : null))
    .filter((x): x is string => !!x)
    .slice(0, 2);
  const note = routes.some((x) => x.costly)
    ? `הלוואה נפרדת על ${nis(cash)} יקרה ביחס לסכום${why.length ? `. ${why.join(" ")}` : ", בגלל העלויות החד־פעמיות."} עסקה רחבה יותר, שנותנת גם את הסכום, מופיעה בתמהילים שמוצעים, כשיש כזו.`
    : `אף מלווה בספר לא ייתן ${nis(cash)} נוספים לבדם${ctx.debts.some((d) => d.group === "mortgage") ? " לצד המשכנתא" : ""}${why.length ? `. ${why.join(" ")}` : "."} עסקה רחבה יותר, שנותנת גם את הסכום, מופיעה בתמהילים שמוצעים, כשיש כזו.`;
  const p = proposalOf(ctx, "cashOut", { plan: { ok: false, status: "x", refinance: [], amounts: {}, objective: NaN, setupHousing: 0, setupAp: 0 } });
  return { ...p, goal: "cashOut", status: "unavailable", note, label: LABEL.cashOut, tagline: TAGLINE.cashOut, section: "cash" };
}

/**
 * The small tracks of a cash route, measured (the goals' unsliver records its reason on the plan it tests, and the
 * line is built on rows read again: flow G r04 kept a ₪50,000 קל"צ with no reason). Each track under a tenth of its
 * segment: solved without it; it goes when the payment rises ₪5 a month or less, else it stays and says by how much.
 * Returns the plan and the reasons by track family (famOf).
 */
function cashSlivers(ctx: Ctx, spec: Spec, plan: Plan): { plan: Plan; why: Map<string, string> } {
  let cur = plan;
  const why = new Map<string, string>();
  for (let round = 0; round < 4; round++) {
    let dropped = false;
    for (const x of sliversOf(cur, ctx.cols)) {
      const fam = `${famOf(x)}`;
      if (why.has(fam)) continue;
      const p2 = solveTermsRaw(ctx.debts, ctx.cols.filter((c) => `${famOf(c)}` !== fam), spec, []);
      const up = p2.ok ? shown(ctx, p2).monthly - shown(ctx, cur).monthly : Infinity;
      if (p2.ok && up <= 5) {
        cur = p2;
        dropped = true;
        break;
      }
      why.set(fam, Number.isFinite(up) ? `מסלול קטן שנשאר: בלעדיו ההחזר גבוה ב-${nis(up)} בחודש` : "מסלול קטן שנשאר: בלעדיו אין דרך לכתוב את הסכום בכללי המלווה");
    }
    if (!dropped) break;
  }
  return { plan: cur, why };
}
/** A cash line's tranches with the measured reasons of its small tracks. */
function withCashSlivers(p: Proposal, why: Map<string, string>): Proposal {
  const tranches = p.tranches.map((t) => {
    if (t.keptSmall) return t;
    const r = why.get(`${famOf({ track: t.track, segment: t.segment, sched: t.schedule })}`);
    return r ? { ...t, keptSmall: r } : t;
  });
  return { ...p, tranches };
}

/** The synthetic debt id of סכום גיוס נוסף (ClientProfile.cashOut). */
const CASH_ID = "cash-out";

/** A debt due now, as a debt the solver must clear: nothing paid on it today, nothing priced. */
function dueDebtOf(d: DueDebt, row: ImportedLoan | null): Debt {
  const zeros = ECON.map(() => 0);
  const placeholder = row ?? ({ id: d.id, mix_id: MIX_ID, path_id: 2, amount: d.balance, rate: 0, months: 0, amortization_schedule_id: 1, grace_type_id: 1, grace_months: 0, group: "loan" } as ImportedLoan);
  return {
    id: d.id,
    group: "loan",
    segment: "allPurpose",
    lender: d.label,
    balance: d.balance,
    fee: 0,
    months: 0,
    fixed: false,
    linked: false,
    monthly: 0,
    paid: zeros,
    typedPaid: 0,
    typedInterest: 0,
    peak: zeros,
    early: ECON.map(() => EARLY.map(() => 0)),
    ahead: AHEAD.map(() => 0),
    lock: null,
    forced: true,
    row: placeholder,
    label: d.label,
    rate: Number(row?.rate) || 0,
    path: Number(row?.path_id) || 2,
    zak: false,
    interestOnly: false,
    feeEstimated: false,
    feeBasis: "חוב לפירעון מיידי",
    cpiAveraging: 0,
    priced: { typedMonthly: 0, typedInterest: 0, typedPaid: 0, typedPay: [], pay: ECON.map(() => []), bal: ECON.map(() => []), paid: zeros, pv: 0, typedPv: 0, peak: zeros, early: ECON.map(() => EARLY.map(() => 0)), ahead: AHEAD.map(() => 0) },
    due: d,
  };
}

/**
 * Bank Hapoalim prints one "עמלת פירעון מוקדם" per loan with the 0.1% notice fee
 * inside it (on every prime loan it is exactly 0.1% of the balance, 8 of 8 in
 * the fee study), and the parser shares that total among the loan's parts by
 * balance, so each part carries 0.1% of its own balance of it. The notice fee is
 * avoided by ten days' notice and is not charged at all on the part the same
 * bank refinances (fee order §3(2)), so it is not a cost of the move (audit P4:
 * ₪294 on ₪294,118 charged as a fee while the caveat called it avoidable).
 */
const NOTICE_FEE = 0.001;
const NOTICE_INSIDE = /^הפועלים$/;

function debtsOf(master: ImportedLoan[], input: AutoMixInput, f: Forecast, skipped: AutoMixResult["skipped"]): Debt[] {
  const out: Debt[] = [];
  for (const l of owedOnly(master)) {
    const amount = Number(l.amount) || 0;
    const months = Math.round(Number(l.months) || 0);
    const label = debtLabel(l);
    if (amount <= 0) continue;
    if (months <= 0) {
      // Under the override a debt past its due date is in the picture as debt due now (prepare).
      if (input.profile.override) continue;
      skipped.push({ id: l.id, label, why: "חוב שמועד פירעונו חלף ואין לו תקופה, ולכן אי אפשר לתמחר אותו. צריך להסדיר אותו מול המלווה." });
      continue;
    }
    const path = Number(l.path_id);
    const group = l.group === "loan" ? "loan" : "mortgage";
    const priced = priceRow(l, input.inflation, f, input.discountRate);
    const zak = !!l.source_eligibility;
    const sched = Number(l.amortization_schedule_id) || 1;
    let lock: string | null = null;
    if (isGrant(l)) lock = "מענק מותנה, ללא החזר חודשי, שנמחל בתום התקופה כל עוד תנאיו מתקיימים, ופירעונו מוותר על המענק";
    else if (zak) lock = "הלוואת זכאות, בריבית מסובסדת בחוק וללא עמלת פירעון, ומחזור מבטל את הזכאות";
    else if (!(Number(l.rate) > 0) && !(Number(l.source_monthly) > 0)) lock = "הריבית וההחזר לא דווחו, ואין על מה לבסס החלטה";
    else if (!(Number(l.rate) > 0)) lock = "הריבית לא דווחה בדוח, ולכן נשארת עד שתתקבל";
    // Fees: by the fee order on anything secured by a home; consumer loans are not estimated.
    let fee = 0;
    let feeEstimated = false;
    let feeBasis = "";
    let cpiAveraging = 0;
    let feeBand: { low: number; high: number } | undefined;
    if (group === "mortgage") {
      const q = prepaymentFee(l);
      fee = q.fee;
      feeEstimated = q.estimated;
      feeBasis = q.basis;
      cpiAveraging = q.cpiAveraging;
      feeBand = q.band;
      if (!q.estimated && q.fee > 0 && NOTICE_INSIDE.test(lenderKey(l))) {
        fee = Math.max(0, Math.round(q.fee - NOTICE_FEE * amount));
        feeBasis = `${q.basis}, בלי עמלת אי ההודעה (0.1% מהיתרה) שהבנק כולל בסכום ושאינה נגבית בהודעה מוקדמת`;
      }
    } else if (Number(l.prepayment_fee) > 0) {
      fee = Math.round(Number(l.prepayment_fee));
      feeBasis = "עמלת פירעון כפי שנמסרה";
    } else {
      feeEstimated = !(path === 1 || path === 4 || path === 5);
      feeBasis = feeEstimated ? "עמלת פירעון מוקדם בהלוואה צרכנית בריבית קבועה לא הוערכה, ויש לבקש מכתב יתרה" : "ריבית משתנה, עמלת פירעון זניחה";
    }
    out.push({
      id: l.id,
      group,
      segment: group === "loan" || isAllPurpose(l) ? "allPurpose" : "housing",
      lender: lenderKey(l),
      balance: amount,
      fee,
      months,
      fixed: isFixedPath(path),
      linked: isLinkedPath(path),
      monthly: priced.typedMonthly,
      bankCharge: bankCharge(l, priced.typedMonthly, priced.typedPay),
      paid: priced.paid,
      typedPaid: priced.typedPaid,
      typedInterest: priced.typedInterest,
      pv: priced.pv,
      typedPv: priced.typedPv,
      peak: priced.peak,
      early: priced.early,
      ahead: priced.ahead,
      lock,
      ...(isGrant(l) ? { grant: true } : {}),
      row: l,
      label,
      rate: Number(l.rate) || 0,
      path,
      track: TRACK_OF[path],
      zak,
      interestOnly: sched === 3 || sched === 4,
      bullet: sched === 3 || sched === 4,
      feeEstimated,
      feeBasis,
      cpiAveraging,
      ...(feeBand ? { feeBand } : {}),
      priced,
    });
  }
  return out;
}

/* ------------------------------------------------------------ building a proposal */

type Ctx = {
  input: AutoMixInput;
  /** The typed budget a today's-payment solve stands under (lowerCtx): קיצור שנים's 10% stretch never passes it. */
  stretchCap?: number;
  f: Forecast;
  market: MarketSnapshot;
  debts: Debt[];
  cols: (Column & { price: ReturnType<Pricing["rate"]> })[];
  pricing: Pricing;
  today: Book;
  budget: number;
  base: Spec;
  maxYears: number;
  apYears: number;
  /** The non-bank lender of the book this structure is priced at (tiers.ts NONBANK_LENDERS), and how many fit. */
  lender: LenderTrack | null;
  /** How likely that lender, or the bank of `bankTo`, is to take this client (acceptance.ts). null: nobody is named. */
  accept: Accept | null;
  /** On a bank structure: the bank the client goes to, their own or the one that suits them best (bankToOf). null: none is named. */
  bankTo: { id: BankId; own: boolean } | null;
  /** The bank that holds the mortgage, or the most of it. */
  held: BankId | null;
  lenders: number;
  /** Every other eligible product on this lien, including those outside the full solves. */
  peers: string[];
  /** That lender's LTV for this client (a senior product's by age), as a share; null = none stated or no lender. */
  lenderLtv: number | null;
  /** The borrower's age the new money must end by: the lender's own (lender-book.ts), else the market's AGE_AT_END. */
  ageEnd: number;
  /** Every mortgage on the home is a non-bank lender's today: a bank takes all of it or none (prepare's moveWhole). */
  homeNonbank: boolean;
  /** The advisor picked a bank that does not hold the mortgage: it lends on the home only with the whole mortgage moved to it. */
  elsewhere: boolean;
  /** The payment-to-income cap the new money is held to: the lender's own where it states one, else PTI_MAX. */
  ptiMax: number;
  propertyValue: number | null;
  valueSource: string | null;
  collateral: boolean;
  moveWhole: boolean;
  /**
   * Whose prices the new money carries. A partial refinance is done at the bank
   * that holds the mortgage (no other bank takes a second lien behind it), so it
   * is priced at THAT bank's rates; moving the whole mortgage can shop every bank
   * and is priced at the system average; a bank the advisor picked is its own.
   */
  priceBank: BankId;
  /**
   * The lender a new tranche is written under (its גוף מימון): the bank whose
   * prices it carries, in the wording the client's own rows use for that bank
   * (an internal refinance at מזרחי טפחות is "מזרחי טפחות", as the kept rows
   * beside it say). Null when no one lender is decided ("system" pricing).
   */
  newLender: string | null;
  /** The single bank that holds the mortgage today, when there is one (BankId). */
  incumbent: BankId | null;
  /**
   * What the new money's price rests on: the bank the advisor picked; the
   * incumbent's published difference; the client's own (lower) record there;
   * the system plus the client's premium; or the system average (a move).
   */
  priceBasis: "picked" | "incumbent" | "record" | "premium" | "system";
  /** Per-track shift over the system average the internal refinance is priced at. */
  priceExtra: Partial<Record<TrackKey, number>>;
  blocked: string | null;
  /** The client's condition (condition.ts). */
  cond: Condition;
  override: boolean;
  /** The override builds past at least one block: the payment goal takes the lowest payment at any price. */
  reliefFirst: boolean;
  /** The build behind the sheet's lowest-payment lines (AutoMixInput.lowest): the payment goal at LOWEST_PRICE_MAX. */
  lowest: boolean;
  /**
   * "Today, honestly": the reference every goal is measured against. Without
   * debt due now it IS today's read-out. With it (override), today's החזר חודשי
   * leaves out debt nobody is paying, so the reference adds the least monthly
   * payment that can carry it (`carry`) and its balance to everything still to
   * be paid — no goal can promise relief that is only the unpaid debt.
   */
  ref: { monthly: number; paid: number; typedPaid: number; typedCost: number; months: number; worst: number; due: number; carry: number; carryYears: number; carryRate?: number; book: Book | null; pv?: number | null; /** No lender writes the money asked for beside the mortgage: the totals are the lowest-payment deal's (its payment here), and `ref.monthly` is what the client can bear; `estimate`, the plain yardstick stands (buildIn). */ unwritten?: { monthly: number; estimate?: true; costly?: true } };
  /**
   * The structure this context prices: a bank (an internal refinance at the bank
   * that holds the mortgage, or the bank the advisor picked), the whole mortgage
   * moved to another bank, or a non-bank lender on the first or the second lien.
   */
  variant: Variant;
  /** Debts CHEAP_KEEP holds in this structure, and by how many points they are under new money. */
  cheapBy: Map<string, number>;
};

/** Plan → board rows, the money balanced per segment to the shekel. */
function rowsOf(ctx: Ctx, plan: Plan): { rows: ImportedLoan[]; tranches: NewTranche[] } {
  const rows: ImportedLoan[] = [];
  let n = 0;
  const refi = new Set(plan.refinance);
  for (const d of ctx.debts) if (!refi.has(d.id)) rows.push(keptRow(d.row, `keep-${++n}`));
  // Owed rows the engine could not use (no term) stay on the board as they are.
  for (const l of owedOnly(ctx.input.master))
    if (!ctx.debts.some((d) => d.id === l.id) && (Number(l.amount) || 0) > 0) rows.push(keptRow(l, `keep-${++n}`));
  // Guarantees travel with the mix, as the board's own copy of the master does:
  // shown in their section, never in a total (owedOnly).
  for (const l of ctx.input.master) if (l.is_guarantor) rows.push(keptRow(l, `keep-${++n}`));
  const tranches: NewTranche[] = [];
  const byKey = new Map(ctx.cols.map((c) => [c.key, c]));
  for (const seg of ["housing", "allPurpose"] as Segment[]) {
    const need =
      sum(ctx.debts.filter((d) => refi.has(d.id) && d.segment === seg).map((d) => d.balance + d.fee)) +
      (seg === "allPurpose" ? sum(ctx.debts.filter((d) => !refi.has(d.id) && !d.forced).map((d) => d.cure ?? 0)) : 0) +
      (seg === "housing" ? plan.setupHousing : plan.setupAp);
    const parts = Object.entries(plan.amounts)
      .map(([k, a]) => ({ c: byKey.get(k)!, a }))
      .filter((p) => p.c.segment === seg)
      .sort((x, y) => TRACKS.indexOf(x.c.track) - TRACKS.indexOf(y.c.track));
    if (!parts.length) continue;
    // Its סוג as the documents list the debts it replaces: housing money is a
    // משכנתא; all-purpose money is a משכנתא if any debt it replaces was one,
    // and a הלוואה only when it consolidates consumer loans alone.
    const replaced = ctx.debts.filter((d) => refi.has(d.id) && d.segment === seg);
    const family: "mortgage" | "loan" =
      seg === "housing" || !replaced.length || replaced.some((d) => d.group === "mortgage") ? "mortgage" : "loan";
    // Every tranche but one is rounded DOWN to ₪1,000 and the remainder goes to
    // the tranche with the lowest payment per shekel — so rounding can only
    // lower the month-one payment the solver promised, never raise it.
    const total = Math.round(need);
    const FIX = (t: TrackKey) => t === "klz" || t === "kz";
    const LNK = (t: TrackKey) => t === "kz" || t === "mz";
    const bankLaw = ctx.pricing.tier.tier !== "nonbank";
    // Every limit the solver held, re-tested on the rounded amounts: 329 §7 on
    // this segment (law, exact; at the bank that holds the mortgage only on all
    // its credit, Q&A 5.1); the fixed share of ALL the property's credit (§9,
    // law, exact); one track's share and the CPI share of all the property's
    // credit (the engine's own guardrails, ₪1,000 rounding may cross them by a
    // few hundred shekels). The other segment is taken at the solver's amounts.
    const other = Object.entries(plan.amounts)
      .map(([k, a]) => ({ c: byKey.get(k)!, a }))
      .filter((p) => p.c.segment !== seg);
    const keptMort = ctx.debts.filter((d) => d.group === "mortgage" && !refi.has(d.id));
    const sec = ctx.base.secured ?? { balance: 0, fixed: 0, linked: 0 };
    const keptBal = sum(keptMort.map((d) => d.balance)) + sec.balance + sum(other.map((p) => p.a));
    const keptFixed = sum(keptMort.filter((d) => d.fixed).map((d) => d.balance)) + sec.fixed + sum(other.filter((p) => FIX(p.c.track)).map((p) => p.a));
    const keptLinked = sum(keptMort.filter((d) => d.linked).map((d) => d.balance)) + sec.linked + sum(other.filter((p) => LNK(p.c.track)).map((p) => p.a));
    const phi = Math.min(FIXED_MIN, ctx.base.fixedToday);
    const bounds = ctx.base.bounds ?? null;
    const psi = linkedCap(bounds, ctx.base.linkedToday, ctx.base.linkedMax ?? LINKED_MAX);
    // The whole-mix track ceiling, held in the solve by every goal but stable (spec.shareCap).
    const keptOn = (t: TrackKey) =>
      sum(keptMort.filter((d) => d.track === t).map((d) => d.balance)) + (sec.tracks?.[t] ?? 0) + sum(other.filter((p) => p.c.track === t).map((p) => p.a));
    const todayBal = sum(ctx.debts.filter((d) => d.group === "mortgage").map((d) => d.balance)) + sec.balance;
    const todayOn = (t: TrackKey) => sum(ctx.debts.filter((d) => d.group === "mortgage" && d.track === t).map((d) => d.balance)) + (sec.tracks?.[t] ?? 0);
    const total0 = sum(parts.map((p) => p.a));
    const capHolds = (on: (t: TrackKey) => number, all: number, tol: number) =>
      SHARE_TRACKS.every((t) => keptOn(t) + on(t) <= Math.max(trackCap(todayBal > 0 ? todayOn(t) / todayBal : 0), boundMin(bounds, t)) * all + TRACK_SHARE_SLACK + SHARE_SLACK + tol * all);
    // The advisor's bounds (Spec.bounds), on the same base, re-tested on the rounded amounts.
    const boundsHold = (on: (t: TrackKey) => number, all: number, tol: number) =>
      boundTracks(bounds).every(
        (t) => keptOn(t) + on(t) >= boundMin(bounds, t) * all - SHARE_SLACK - tol * all && keptOn(t) + on(t) <= boundMax(bounds, t) * all + SHARE_SLACK + tol * all
      );
    // Held in the solve when the solver's own amounts keep it (the stable goal's do not have to).
    const shareCapOn = capHolds((t) => sum(parts.filter((p) => p.c.track === t).map((p) => p.a)), keptBal + total0, 1e-6);
    const attempt = (absorber: (typeof parts)[number], up: (t: TrackKey) => boolean) => {
      let used = 0;
      const amt = new Map<string, number>();
      for (const p of parts) {
        if (p === absorber) continue;
        const a = Math.max(MIN_TRANCHE, (up(p.c.track) ? Math.ceil : Math.floor)(p.a / 1000) * 1000);
        amt.set(p.c.key, a);
        used += a;
      }
      amt.set(absorber.c.key, total - used);
      const of = (pred: (t: TrackKey) => boolean) => sum(parts.filter((p) => pred(p.c.track)).map((p) => amt.get(p.c.key)!));
      const share = (pred: (t: TrackKey) => boolean) => of(pred) / total;
      const allBal = keptBal + total;
      const law =
        amt.get(absorber.c.key)! >= (parts.length > 1 ? MIN_TRANCHE : 1) &&
        (!bankLaw || ((ctx.base.sameBank || share(FIX) >= FIXED_MIN - 1e-9) && keptFixed + of(FIX) >= phi * allBal - SHARE_SLACK));
      // The advisor's bounds at no more than the final check's own tolerance (bounds.ts boundsBroken, 0.25pp): a
      // rounding loose by 0.4pp passed here and failed there (Astra review F13, 2026-12-12: L31 stable under prime
      // 25-35% read "unavailable" at 24.67% while its ₪1,000 neighbour held every rule, ₪2 a month dearer).
      const guard = (tol: number) =>
        keptLinked + of(LNK) <= psi * allBal + SHARE_SLACK + tol * allBal &&
        (!shareCapOn || capHolds((t) => of((x) => x === t), allBal, tol)) &&
        (!bounds || boundsHold((t) => of((x) => x === t), allBal, Math.min(tol, BOUND_TOL)));
      // Rounding may not raise the month-one payment the solver promised (the
      // budget holds on the board's read-out): an absorber dearer per shekel than
      // the cheapest may only be used where the payment does not rise.
      const pay = (f: (p: (typeof parts)[number]) => number) => sum(parts.map((p) => f(p) * p.c.monthly));
      const noRise = pay((p) => amt.get(p.c.key)!) <= pay((p) => p.a) + 0.5;
      return { amt, ok: law && guard(1e-9) && noRise, loose: law && guard(0.004) && noRise, held: law && guard(0.004) };
    };
    const byMonthly = [...parts].sort((x, y) => x.c.monthly - y.c.monthly);
    const cheapest = byMonthly[0];
    const fixedAbsorber = byMonthly.filter((p) => FIX(p.c.track))[0];
    const unlinkedAbsorber = byMonthly.filter((p) => !LNK(p.c.track))[0];
    const tries = [
      attempt(cheapest, () => false),
      attempt(cheapest, (t) => FIX(t) && !LNK(t)),
      ...(fixedAbsorber ? [attempt(fixedAbsorber, () => false)] : []),
      ...(unlinkedAbsorber ? [attempt(unlinkedAbsorber, FIX)] : []),
    ];
    // Still nothing: every tranche as the absorber, with every rounding direction.
    if (!tries.some((t) => t.ok))
      for (const ab of byMonthly) for (const up of [() => false, FIX, (t: TrackKey) => !LNK(t), (t: TrackKey) => FIX(t) && !LNK(t), () => true]) tries.push(attempt(ab, up));
    // Under the advisor's bounds, a bound held at a few shekels more a month before a bound broken (the budget is
    // checked on the rows after this, as for every mix).
    if (bounds && !tries.some((t) => t.ok || t.loose) && !tries.some((t) => t.held))
      for (const ab of byMonthly) for (const up of [() => false, FIX, (t: TrackKey) => !LNK(t), (t: TrackKey) => FIX(t) && !LNK(t), () => true]) tries.push(attempt(ab, up));
    const amt = (tries.find((t) => t.ok) ?? tries.find((t) => t.loose) ?? (bounds ? tries.find((t) => t.held) : undefined) ?? tries[0]).amt;
    // The renovation money it refinances, kept apart as מחזור לשיפוץ (owner,
    // 2026-12-07). Each track is split by the same share, so the renovation
    // loan carries the mix's own tracks and every limit the mix holds (329 §9's
    // fixed share among them) holds on each loan. A label only: priced as the
    // housing money it sits beside.
    const reno = seg === "housing" ? renovationShare(replaced) : 0;
    const renoOf = splitByShare(parts.map((p) => amt.get(p.c.key)!), reno, parts.map((p) => FIX(p.c.track)), bankLaw ? FIXED_MIN : 0);
    // The מחזור לשיפוץ loan's rows follow the מחזור לדיור loan's, as two loans read.
    const renoRows: ImportedLoan[] = [];
    parts.forEach((p, i) => {
      const a = amt.get(p.c.key)!;
      if (a <= 0) return;
      const row = trancheRow(p.c.track, p.c.years, seg, a, p.c.price, `new-${++n}`, family, p.c.sched ?? 1);
      // Written under the bank that prices it, on a bank structure (see newLender).
      if (isBankVariant(ctx.variant) && ctx.newLender) row.source_bank = ctx.newLender;
      const tm = typedRow(row, ctx.input.inflation).monthly;
      const r = renoOf[i];
      tranches.push({ track: p.c.track, segment: seg, amount: a, years: p.c.years, rate: Number(row.rate), monthly: tm, ...(p.c.sched ? { schedule: p.c.sched } : {}), ...(r > 0 ? { renovation: r } : {}) });
      if (r < a) rows.push(r > 0 ? { ...row, amount: a - r } : row);
      if (r > 0) renoRows.push({ ...row, id: r < a ? `new-${++n}` : row.id, amount: r, purpose: "refi_renovation" });
    });
    rows.push(...renoRows);
  }
  return { rows, tranches };
}

/**
 * The first month from which the client is ahead and stays ahead, if they
 * closed everything that month: cumulative (old − new payments) + (old − new
 * outstanding balance) ≥ 0. Costs are financed, so the new balance starts
 * higher by them. 0 = ahead from the first month ("מיידי"); null = never.
 * Relief bought by a longer term does not count as being ahead: the balance
 * falls more slowly, and the measure sees it.
 */
function breakEven(today: Book, prop: Book, switchCost: number): number | null {
  if (switchCost <= 0) return 0;
  const a = today.pay[0];
  const b = prop.pay[0];
  const ba = today.bal[0];
  const bb = prop.bal[0];
  const n = Math.max(a.length, b.length);
  let cum = 0;
  let hit: number | null = null;
  for (let m = 0; m < n; m++) {
    cum += (a[m] ?? 0) - (b[m] ?? 0);
    const d = cum + (ba[m] ?? 0) - (bb[m] ?? 0);
    if (d >= 0 && hit === null) hit = m + 1;
    if (d < 0) hit = null;
  }
  return hit === 1 ? 0 : hit;
}

/**
 * The whole-mix track ceiling (rules.ts TRACK_SHARE_MAX) on a finished mix: no
 * track but קל"צ above max(⅔, its share today) of all the property's credit
 * after the move. `tol` absorbs the ₪1,000 rounding of the tranches.
 */
function trackShareOk(ctx: Ctx, rows: ImportedLoan[], tol: number): boolean {
  const onProperty = owedOnly(rows).filter((r) => r.group !== "loan" || r.source_type === AUTOMIX_SOURCE);
  const T = sum(onProperty.map((r) => Number(r.amount) || 0));
  const sec = ctx.base.secured;
  const todayBal = sum(ctx.debts.filter((d) => d.group === "mortgage").map((d) => d.balance)) + (sec?.balance ?? 0);
  const todayOn = (t: TrackKey) => sum(ctx.debts.filter((d) => d.group === "mortgage" && d.track === t).map((d) => d.balance)) + (sec?.tracks?.[t] ?? 0);
  return SHARE_TRACKS.every(
    (t) =>
      sum(onProperty.filter((r) => TRACK_OF[Number(r.path_id)] === t).map((r) => Number(r.amount) || 0)) <=
      Math.max(trackCap(todayBal > 0 ? todayOn(t) / todayBal : 0), boundMin(ctx.base.bounds, t)) * T + TRACK_SHARE_SLACK + tol
  );
}

// BoI 329, Appendix A §§1.1–1.2, https://www.boi.org.il/media/ptciib1v/h2840.pdf
// The form supplies net household income. A retained consumer loan with
// more than 18 months remaining reduces that income. Secured credit is
// counted in the numerator instead, including a second lender's new loan
// temporarily marked as consumer debt while solving the mortgage alone.
function bankBurden(l: ImportedLoan, monthly: number, pay: number[]) {
  const secured = l.group !== "loan" || l.source_type === AUTOMIX_SOURCE || (l as Marked)[PART] === "cons";
  const sched = Number(l.amortization_schedule_id) || 1;
  const full = l.grace_full_months ?? (l.grace_type_id === 3 ? l.grace_months : 0);
  const partial = l.grace_partial_months ?? (l.grace_type_id === 2 ? l.grace_months : 0);
  const grace = Math.min(pay.length - 1, Math.max(0, Math.floor(full ?? 0)) + Math.max(0, Math.floor(partial ?? 0)));
  const amount = sched === 4 ? Math.max(monthly, Math.round(Number(l.amount) * (Number(l.rate) || 0) / 1200))
    : sched <= 2 && grace > 0 ? Math.max(monthly, Math.round(pay[grace])) : monthly;
  return { housing: secured ? amount : 0, expenses: !secured && Number(l.months) > 18 ? amount : 0 };
}

function bankCharge(l: ImportedLoan, monthly: number, pay: number[]) {
  const { housing, expenses } = bankBurden(l, monthly, pay);
  return housing + PTI_MAX * expenses;
}

/** On the loans' part of a pair: what the mortgage's part takes off the household's payments (separate, "the income of the pair"). */
const freedOf = (input: AutoMixInput) => Math.max(0, -(input.paidBeside ?? 0));
/**
 * לווה משלם: another borrower on the mortgage pays part of it (ClientProfile.coPays), and the client's income is held to the rest.
 * Read once on the household's own debts, and told apart by them on any rows of it.
 */
function coOf(input: AutoMixInput): CoShare | null {
  if (input.co !== undefined) return input.co;
  const typed = Number(input.profile.coPays) || 0;
  if (!(typed > 0)) return null;
  const owed = owedOnly(input.master).filter((l) => Number(l.amount) > 0);
  const mine = owed.filter((l) => l.group === "mortgage");
  const monthly = sum(mine.map((l) => typedRow(l, input.inflation).monthly));
  if (!(monthly > 0)) return null;
  const amt = (rs: ImportedLoan[]) => sum(rs.map((l) => Number(l.amount) || 0));
  const pays = Math.min(typed, monthly);
  return { pays, share: pays / monthly, mortgage: amt(mine), allPurpose: amt(mine.filter(isAllPurpose)), loans: amt(owed.filter((l) => l.group === "loan")) };
}
/**
 * What he pays on these rows, ₪ a month: his share of the mortgage's payment, on the part that stays and on the new money that
 * replaces the rest, and never more than he pays today. New money for any purpose is the mortgage's only for the part of it that
 * repaid the mortgage.
 */
function otherPays(input: AutoMixInput, rows: ImportedLoan[]): number {
  const co = coOf(input);
  if (!co) return 0;
  const owed = owedOnly(rows).filter((l) => Number(l.amount) > 0);
  const paid = (rs: ImportedLoan[]) => sum(rs.map((l) => typedRow(l, input.inflation).monthly));
  const amt = (rs: ImportedLoan[]) => sum(rs.map((l) => Number(l.amount) || 0));
  const fresh = owed.filter((l) => l.source_type === AUTOMIX_SOURCE);
  const stays = owed.filter((l) => l.source_type !== AUTOMIX_SOURCE);
  const kept = stays.filter((l) => l.group === "mortgage");
  const ap = Math.max(0, co.allPurpose - amt(kept.filter(isAllPurpose)));
  const other = Math.max(0, co.loans - amt(stays.filter((l) => l.group === "loan"))) + Math.max(0, Number(input.profile.cashOut) || 0);
  const moved = Math.max(0, co.mortgage - amt(kept)) > 0.5;
  const onAp = ap > 0.5 ? ap / (ap + other) : 0;
  return Math.min(co.pays, co.share * (paid(kept) + (moved ? paid(fresh.filter((l) => !isFreshAp(l))) + onAp * paid(fresh.filter(isFreshAp)) : 0)));
}
function affordability(rows: ImportedLoan[], inflation: number, income: number, bank: boolean, /** What another borrower pays of them (otherPays). */ other = 0) {
  let housing = 0;
  let expenses = 0;
  for (const l of owedOnly(rows)) {
    if (!(Number(l.amount) > 0)) continue;
    const t = typedRow(l, inflation);
    if (!bank) {
      // A lender outside the banks counts every payment the client is left with, whatever it is on (2026-12-24: read on the
      // mortgage alone, mixes were offered whose payments with the loans that stay were well over the lender's own limit).
      // None is known to leave out a loan about to end, as a bank does.
      housing += t.monthly;
      continue;
    }
    const burden = bankBurden(l, t.monthly, t.pay);
    housing += burden.housing;
    expenses += burden.expenses;
  }
  if (other > 0) housing = Math.max(0, housing - other);
  const available = income - expenses;
  const ratio = available > 0 ? housing / available : null;
  const value = ratio === null ? "אין הכנסה פנויה" :
    `${pct(ratio, 1)}${ratio > PTI_RISK && bank ? " (מעל 40%, משקל סיכון 100%)" : ""}`;
  const detail = expenses > 0 ? `, הכנסה פנויה ${nis(available)} אחרי ניכוי ${nis(expenses)} בחודש על הלוואות שנותרו להן מעל 18 חודשים` : "";
  return { housing, expenses, ratio, value: value + detail + (other > 0 ? `, בלי ${nis(other)} שלווה נוסף משלם` : "") };
}

function checksOf(ctx: Ctx, rows: ImportedLoan[], plan: Plan, metrics: MixMetrics, goal: GoalId, ceiling: number = ctx.budget): Check[] {
  const out: Check[] = [];
  const owed = owedOnly(rows);
  const fresh = owed.filter((r) => r.source_type === AUTOMIX_SOURCE);
  const freshH = fresh.filter((r) => !isFreshAp(r));
  const freshAp = fresh.filter(isFreshAp);
  const amt = (rs: ImportedLoan[]) => sum(rs.map((r) => Number(r.amount) || 0));
  const fixedOf = (rs: ImportedLoan[]) => amt(rs.filter((r) => isFixedPath(Number(r.path_id))));
  const nonbankLaw = ctx.pricing.tier.tier === "nonbank";
  if (nonbankLaw && fresh.length) {
    // The law that binds a non-bank lender: the Fair Credit Law's cost ceiling,
    // on the all-in cost (fee and linkage in), up to the amount threshold.
    const ceiling = policyRate(ctx.input) + FAIR_CREDIT_SPREAD;
    const fee = ctx.pricing.tier.openingFee;
    const top = Math.max(...fresh.map((r) => allInCost(Number(r.rate) || 0, Number(r.months) || 0, fee, isLinkedPath(Number(r.path_id)) ? ctx.input.inflation : 0)));
    const received = amt(fresh) * (1 - fee);
    const binds = received <= FAIR_CREDIT_THRESHOLD;
    out.push({
      label: "תקרת העלות בחוק אשראי הוגן",
      ok: !binds || top <= ceiling + 0.005,
      value: `${top.toFixed(2)}% מתוך ${ceiling.toFixed(2)}%${binds ? "" : `, התקרה אינה חלה מעל ${nis(FAIR_CREDIT_THRESHOLD)}`}${ctx.pricing.capped ? ", מחיר הדרגה נעצר בתקרה" : ""}`,
      rule: FAIR_CREDIT_RULE,
    });
  }
  // The new money's own third binds only when another bank lends it (329 Q&A
  // 5.1): at the bank that holds the mortgage the check below, on all the
  // credit the property secures, is the one the law applies.
  for (const [label, rs] of (nonbankLaw || ctx.base.sameBank ? [] : [["שליש בריבית קבועה, דיור", freshH], ["שליש בריבית קבועה, כל מטרה", freshAp]]) as [string, ImportedLoan[]][]) {
    if (!rs.length) continue;
    const share = fixedOf(rs) / amt(rs);
    out.push({ label, ok: share >= FIXED_MIN - 0.005, value: pct(share), rule: RULE.fixed });
  }
  const secured = owed.filter((r) => r.group !== "loan" || r.source_type === AUTOMIX_SOURCE);
  if (fresh.length && secured.length && !nonbankLaw) {
    const share = fixedOf(secured) / amt(secured);
    const before = ctx.base.fixedToday;
    out.push({
      label: "ריבית קבועה בכל האשראי בנכס",
      ok: share >= Math.min(FIXED_MIN, before) - 0.005,
      value: `${pct(share)} (היום ${pct(before)})`,
      rule: RULE.fixedAll,
    });
  }
  if (fresh.length && secured.length) {
    // The engine's CPI guardrail on all the property's credit (rules.ts LINKED_MAX).
    const linked = amt(secured.filter((r) => isLinkedPath(Number(r.path_id)))) / amt(secured);
    const before = ctx.base.linkedToday;
    // The advisor's bounds may ask for more CPI-linked money than the engine's own guardrail: theirs stands.
    const asked = linkedMin(ctx.base.bounds);
    out.push({
      label: "חשיפה למדד בכל האשראי בנכס",
      ok: linked <= linkedCap(ctx.base.bounds, before, ctx.base.linkedMax ?? LINKED_MAX) + 0.005,
      value: `${pct(linked)} (היום ${pct(before)})`,
      rule:
        asked > 0
          ? `לפי גבולות התמהיל שנקבעו: צמוד מדד לפחות ${pct(asked)}, והחשיפה למדד נקבעת בגבולות ולא במדיניות המנוע (עד שליש, או לא יותר מהיום)`
          : ctx.base.linkedMax
            ? `להחזר הנמוך ביותר: צמוד מדד עד ${pct(ctx.base.linkedMax)} מהאשראי בנכס, כפי שאושר במשרד ${nonbankLaw ? "אצל גופים חוץ בנקאיים" : "בבנקים"}`
            : "מדיניות התמהיל: צמוד מדד עד שליש מכל האשראי בנכס, או לא יותר מהיום (בשוק כ-10% מהאשראי החדש, לפי בנק ישראל)",
    });
  }
  // The advisor's bounds (AutoMixInput.bounds), each on the mortgage after the move.
  const bounds = ctx.base.bounds ?? null;
  if (bounds) {
    const { total, on } = propertyShares(rows);
    for (const t of boundTracks(bounds)) {
      const share = total > 0 ? on[t] / total : 0;
      out.push({
        label: boundWords(t, bounds[t]!),
        ok: share >= boundMin(bounds, t) - 0.0025 && share <= boundMax(bounds, t) + 0.0025,
        value: pct(share, share > 0 && share < 0.1 ? 1 : 0),
        rule: "גבולות התמהיל שנקבעו, מתוך כל המשכנתא אחרי המחזור",
      });
    }
  }
  const longest = Math.max(0, ...fresh.map((r) => Number(r.months) || 0));
  if (fresh.length) {
    out.push({ label: "תקופה", ok: longest <= TERM_MAX_YEARS * 12, value: yrs(longest), rule: RULE.term });
    if (ctx.input.profile.age) {
      const end = ctx.input.profile.age + longest / 12;
      const over = end > ctx.ageEnd + 0.01;
      // Practice, not law: the override lifts it, and the check says so instead of failing. A lender of the book
      // states its own (lender-book.ts ageEnd): LOANS WISE and קרדיטו 85, a senior product 90 and more.
      const own = ctx.pricing.tier.tier === "nonbank" && ctx.lender?.ageEnd ? ctx.lender : null;
      out.push({
        label: "גיל בסיום ההלוואה",
        ok: !over || ctx.override,
        value: `${Math.round(end)}${over && ctx.override ? `, מעל ${ctx.ageEnd} ונבנה למרות הנוהג` : ""}`,
        rule: own ? `מדיניות ${own.lender}: עד גיל ${ctx.ageEnd} בסיום ההלוואה` : `עד גיל ${AGE_AT_END} בסיום ההלוואה בבנק, לפי אישורים שהתקבלו בפועל (לא חוק)`,
      });
    }
  }
  if (goal !== "payment")
    out.push({
      label: "החזר חודשי במסגרת",
      ok: metrics.monthly <= ceiling + 0.5,
      value: `${nis(metrics.monthly)} מתוך ${nis(ceiling)}`,
      rule: ceiling > ctx.budget + 0.5 ? `המסגרת לקיצור שנים: ההחזר של היום ועוד עד ${Math.round(YEARS_STRETCH * 100)}%` : "המסגרת שנקבעה לתמהיל",
    });
  const income = ctx.input.profile.income;
  if (income && income > 0) {
    const { ratio, value } = affordability(rows, ctx.input.inflation, income, !nonbankLaw, otherPays(ctx.input, rows));
    out.push({
      label: "שיעור החזר מהכנסה",
      ok: ratio !== null && ratio - freedOf(ctx.input) / income <= ctx.ptiMax + (nonbankLaw ? 0.002 : 0),
      value,
      rule: nonbankLaw ? (ctx.lender?.pti ? `מדיניות ${ctx.lender.lender}: כל ההחזרים יחד עד ${pct(ctx.lender.pti)}` : NONBANK_PTI_RULE) : RULE.pti,
    });
  }
  // The lender's own loan size (lender-book.ts: its minimum and maximum), on the money it lends here.
  if (nonbankLaw && ctx.lender && fresh.length && (ctx.lender.minAmount || ctx.lender.maxAmount)) {
    const lent = amt(fresh);
    const lo = ctx.lender.minAmount ?? 0;
    const hi = ctx.lender.maxAmount ?? Infinity;
    out.push({
      label: `סכום ההלוואה אצל ${ctx.lender.lender}`,
      ok: lent >= lo - 0.5 && lent <= hi + 0.5,
      value: nis(lent),
      rule: `מדיניות ${ctx.lender.lender}: ${lo ? `מ-${nis(lo)}` : ""}${lo && hi < Infinity ? " " : ""}${hi < Infinity ? `עד ${nis(hi)}` : ""}`,
    });
  }
  if (ctx.propertyValue && nonbankLaw) {
    const total = amt(secured);
    const cap = ctx.lenderLtv ?? (ctx.variant === "secondLien" ? NONBANK_LTV.combined : NONBANK_LTV.first);
    out.push({
      label: ctx.variant === "secondLien" ? "שיעור מימון, שעבוד ראשון ושני" : "שיעור מימון, שעבוד ראשון",
      ok: total / ctx.propertyValue <= cap + 0.005,
      value: pct(total / ctx.propertyValue),
      rule: `מדיניות ${ctx.lender ? ctx.lender.lender : "המלווה החוץ־בנקאי"}: עד ${pct(cap)}${ctx.lender && isSenior(ctx.lender) ? ` בגיל ${ctx.input.profile.age}` : ""} (${ctx.valueSource})`,
    });
  }
  if (ctx.propertyValue && !nonbankLaw) {
    const housing = amt(owed.filter((r) => (r.source_type === AUTOMIX_SOURCE ? !isFreshAp(r) : r.group !== "loan")));
    const total = amt(secured);
    out.push({ label: "שיעור מימון, דיור", ok: housing / ctx.propertyValue <= LTV_MAX[ctx.input.profile.propertyType] + 0.005, value: pct(housing / ctx.propertyValue), rule: `${RULE.ltv} עד ${pct(LTV_MAX[ctx.input.profile.propertyType])} (${ctx.valueSource})` });
    if (freshAp.length) {
      const cap = Math.min(AP_LTV_RELIEF, AP_LTV + AP_RELIEF_CAP / ctx.propertyValue);
      out.push({ label: "שיעור מימון, כולל כל מטרה", ok: total / ctx.propertyValue <= cap + 0.005, value: pct(total / ctx.propertyValue), rule: RULE.ap });
    }
  }
  void plan;
  return out;
}

function stressOf(today: Book, prop: Book): StressRow[] {
  return ECON.map((e, k) => ({
    id: e.id,
    label: e.label,
    peakMonthly: Math.round(Math.max(0, ...prop.regular[k])),
    totalPaid: Math.round(prop.paid[k]),
    todayPeakMonthly: Math.round(Math.max(0, ...today.regular[k])),
    todayTotalPaid: Math.round(today.paid[k]),
  }));
}

/* ------------------------------------------------------------ goals */

/** Every final answer joins the pool the next solves start from (solve.ts Seed). */
let POOL: Seed[] = [];
/** Seeds every solve of the next runGoals starts with: the old rules' answers (LEGACY_GOALS). */
let SEED_EXTRA: Seed[] = [];
function addToPool(p: Plan, cols: Column[]) {
  const seed = { refinance: p.refinance.slice().sort(), terms: termsOf(p, cols) };
  const key = JSON.stringify(seed);
  if (!POOL.some((x) => JSON.stringify(x) === key)) POOL.push(seed);
}
function solveTerms(debts: SolverDebt[], cols: Column[], s: Spec): Plan {
  const p = solveTermsRaw(debts, cols, s, POOL);
  if (p.ok) addToPool(p, cols);
  return p;
}

/** A goal's answer, with the exact problem it answered (the polish pass re-solves it). */
type Solved = {
  plan: Plan;
  note?: string;
  meta?: Record<string, number | string>;
  spec?: Spec;
  cols?: Column[];
  /** The structure (context) it was solved in. */
  ctx?: Ctx;
  /** The best answer of the other structure, for the "why this structure" reason. */
  alt?: Solved;
  /** The other structure exists but had no answer. */
  altMissing?: Variant;
  /** The missing structure's lowest monthly payment, when it has one. */
  altFloor?: number;
  /** The five-year guard the solve held (payment, balanced, years). */
  guard?: Guard;
  /** The gates were held in the solve after its first answer failed one (runGoals, GATED_GOALS). */
  gated?: boolean;
  /** Solved without CHEAP_KEEP's holds: with them the goal had no answer, or (liftGain) a materially worse one. */
  cheapLifted?: boolean;
  /** What lifting CHEAP_KEEP bought on the goal's own measure: ₪ for the cost goals, months sooner for קיצור שנים. */
  liftGain?: number;
  /** liftGain is a lower bound (the held problem's LP relaxation), not the held answer's own figure. */
  liftAtLeast?: boolean;
  /** מאוזן lifted on the saving goal's verdict: liftGain is what holding costs the cheapest mix, not this one. */
  liftFromSavings?: boolean;
};

/**
 * The goals that lift CHEAP_KEEP when keeping the cheap debts costs them
 * materially (rules.ts): the cost goals on their own objective, קיצור שנים on its
 * end. מאוזן never lifts for its relief share (that is what stretched L44's
 * 3.03% קל"צ): it follows the saving goal's verdict on the same debts
 * (solveHolding). The payment goal and the consolidation never hold the rule.
 */
const LIFT_GOALS: GoalId[] = ["savings", "stable", "years"];
/**
 * What the answer without CHEAP_KEEP gains over the one with it, on the goal's
 * own measure, when that gain is material and the lifted answer moves a debt the
 * rule held; null otherwise. Savings and stability: the risk-weighted forecast
 * cost they minimise, by at least MATERIAL.cost (stability only when its
 * payment can rise no more than STABLE_BAND above the held answer's). קיצור
 * שנים: at least MATERIAL.months sooner. r02's budget goals: about ₪27k of
 * short loans at 3.7–4.75% folded free about ₪600 a month that shortens the
 * big tranches, ₪61k–₪230k of forecast cost.
 */
function liftGain(ctx: Ctx, goal: GoalId, held: Solved, lifted: Solved): number | null {
  if (!held.plan.ok || !lifted.plan.ok) return null;
  const hold = held.spec?.hold ?? [];
  if (!lifted.plan.refinance.some((id) => hold.includes(id))) return null;
  if (goal === "years") {
    const end = (sv: Solved) => (typeof sv.meta?.finish === "number" ? sv.meta.finish : Infinity);
    const sooner = end(held) - end(lifted);
    return Number.isFinite(sooner) && sooner >= MATERIAL.months ? sooner : null;
  }
  const hc = held.cols ?? ctx.cols;
  const lc = lifted.cols ?? ctx.cols;
  if (goal === "stable" && riseOf(ctx, lifted.plan, lc) > riseOf(ctx, held.plan, hc) + STABLE_BAND(ctx.ref.monthly)) return null;
  const lam = { lambda: lambdaOf(ctx, goal) } as Spec;
  const gain = (costObjective(ctx, lam, held.plan, hc) - costObjective(ctx, lam, lifted.plan, lc)) * U;
  return gain >= MATERIAL.cost(todayCostOf(ctx)) ? gain : null;
}

/**
 * A goal under CHEAP_KEEP, a default and not a wall (rules.ts). The goal is
 * solved free first: when its answer keeps every cheap debt the rule is not in
 * the way, and that answer stands (with the rule in its spec, so no later stage
 * moves them). When it moves one, holding is measured on the goal's own measure
 * (liftGain) and the free answer is taken only when holding costs materially
 * more and the free answer's status is no worse. The held answer's LP
 * relaxation bounds what holding costs: when that bound is already material the
 * held search is not run, and the reason says "at least" (r02: about ₪27k of
 * short loans folded, ₪61k–₪230k to its budget goals).
 *
 * מאוזן is a point between two anchors, not an optimum, and a held-against-free
 * comparison of its own costs a second full search in every structure (measured:
 * r01+r02 1.2 s → 2.0 s, r02 under a typical profile over 3 s). It takes the
 * saving goal's verdict instead (`savings`, the same book and structure): when
 * holding the cheap debts costs even the cheapest mix materially, מאוזן is
 * solved free; otherwise it holds, so a cheap debt is never moved for the
 * relief share alone (L44's 3.03% קל"צ stays). Held as a wall it cost r02
 * ₪138,015 and ₪707 a month, r01+r02 ₪78,599 and ₪664 a month. The free answer
 * stands only when it reads no worse than the held one would.
 */
function solveHolding(ctx: Ctx, goal: GoalId, solve: () => Solved, savings?: Solved): Solved {
  const hold = ctx.base.hold;
  if (goal === "payment" || goal === "consolidate" || !hold?.length) return solve();
  if (goal === "balanced" && savings?.cheapLifted && savings.plan.ok && savings.liftGain !== undefined) {
    const free = withoutHold(ctx, solve);
    const lifted: Solved = { ...free, cheapLifted: true, liftGain: savings.liftGain, liftAtLeast: savings.liftAtLeast, liftFromSavings: true };
    const freeV = free.plan.ok ? quickJudge(ctx, goal, free) : null;
    if (freeV?.status === "ok") return lifted;
    // Not ok free: the held answer decides (it costs the second search only here).
    const held = solve();
    const rank = (s: Proposal["status"]) => (s === "ok" ? 0 : s === "no-gain" ? 1 : 2);
    if (!held.plan.ok) return free.plan.ok ? lifted : held;
    const heldV = quickJudge(ctx, goal, held);
    if (freeV && rank(freeV.status) < rank(heldV.status)) return lifted;
    // Neither offered, and the free answer refused only by a gate (its saving is there, its costs come back too
    // late): it goes on to the gates' own search (runGoals, THE GATES IN THE SEARCH), which the held answer, with
    // no gate to name, never reaches (seed 4242 F28: ₪292,846 saved within the ten-year break-even, lost to "no gain").
    if (freeV?.gate && heldV.status !== "ok" && !heldV.gate) return lifted;
    return held;
  }
  if (!LIFT_GOALS.includes(goal)) {
    const held = solve();
    return held.plan.ok ? held : { ...withoutHold(ctx, solve), cheapLifted: true };
  }
  const free = withoutHold(ctx, solve);
  if (!free.plan.ok) return free;
  if (!free.plan.refinance.some((id) => hold.includes(id))) return { ...free, ...(free.spec ? { spec: { ...free.spec, hold } } : {}) };
  const freeOk = quickJudge(ctx, goal, free).status === "ok";
  const bound = freeOk ? heldBound(ctx, goal, free) : null;
  if (bound !== null) return { ...free, cheapLifted: true, liftGain: bound, liftAtLeast: true };
  const held = solve();
  if (!held.plan.ok) return { ...free, cheapLifted: true };
  const gain = liftGain(ctx, goal, held, free);
  const rank = (s: Proposal["status"]) => (s === "ok" ? 0 : s === "no-gain" ? 1 : 2);
  // Never at the price of the status (r06 stable: the free mix saved more and read no-gain on its price).
  if (gain !== null && rank(freeOk ? "ok" : quickJudge(ctx, goal, free).status) <= rank(quickJudge(ctx, goal, held).status)) return { ...free, cheapLifted: true, liftGain: gain };
  return held;
}

/**
 * A lower bound on what holding CHEAP_KEEP costs the goal against its free
 * answer, from the held problem's LP relaxation, when that bound is already
 * material; null otherwise (and always for stability, whose test also weighs
 * the rise). Savings: the LP's risk-weighted cost above the free answer's, ₪.
 * קיצור שנים: the first deadline the held LP reaches within the higher ceiling
 * and no guard, months after the free answer's end.
 */
function heldBound(ctx: Ctx, goal: GoalId, free: Solved): number | null {
  const unlock = eligibilityIds(ctx);
  if (goal === "savings") {
    const lp = solveOnce(ctx.debts, ctx.cols, costSpec(ctx, goal), true);
    if (!lp.ok) return null;
    const gain = (lp.objective - costObjective(ctx, { lambda: lambdaOf(ctx, goal) } as Spec, free.plan, free.cols ?? ctx.cols)) * U;
    return gain >= MATERIAL.cost(todayCostOf(ctx)) ? gain : null;
  }
  if (goal !== "years" || typeof free.meta?.finish !== "number") return null;
  const T = free.meta.finish;
  const stretch = ctx.input.profile.budget && ctx.input.profile.budget > 0 ? ctx.budget : Math.min(Math.round(ctx.ref.monthly * (1 + YEARS_STRETCH)), ctx.stretchCap ?? Infinity);
  const reaches = (finish: number) => solveOnce(ctx.debts, ctx.cols, specFor(ctx, { wMonthly: 1, wCost: 1e-3, lambda: 0, budget: Math.max(ctx.budget, stretch), finish, peakCap: null, ...yearsCaps(ctx), ...(unlock.length ? { unlock } : {}) }), true).ok;
  if (reaches(T + MATERIAL.months - 1)) return null;
  const cands = Array.from(new Set([...Array.from({ length: ctx.maxYears }, (_, i) => 12 * (i + 1)), ...ctx.debts.map((d) => d.months)])).filter((m) => m >= T + MATERIAL.months).sort((a, b) => a - b);
  const first = cands.find((m) => reaches(m));
  return first === undefined ? null : first - T;
}

/** Runs f with CHEAP_KEEP's holds lifted (every spec built inside reads ctx.base). */
function withoutHold<T>(ctx: Ctx, f: () => T): T {
  const h = ctx.base.hold;
  ctx.base.hold = undefined;
  try {
    return f();
  } finally {
    ctx.base.hold = h;
  }
}
/** Runs f with the given holds in ctx.base (the holds another solve of the same goal ran with). */
function withHold<T>(ctx: Ctx, hold: string[] | undefined, f: () => T): T {
  const h = ctx.base.hold;
  ctx.base.hold = hold;
  try {
    return f();
  } finally {
    ctx.base.hold = h;
  }
}

/** A plan's verdict as its proposal would read it (rows built and priced, no reasons written). */
function quickJudge(ctx: Ctx, goal: GoalId, sv: Solved): Verdict {
  const { rows, tranches } = rowsOf(ctx, sv.plan);
  return judge(ctx, goal, sv, sv.plan, bookOf(rows, ctx.input, ctx.f), rows, tranches);
}

/**
 * The cost goals' gates held in the solve: the one-off costs' share of the new
 * money (override off) and the break-even position at every AHEAD month,
 * against the reference. Asked for only when the goal's own optimum failed a
 * gate (audit W1: r06 savings and stable read "no-gain", fee ₪62,812 and
 * break-even 131 months, while keeping the mortgage and moving only the consumer
 * and all-purpose debt saved about ₪125k in the forecast, broke even at month 84
 * and fit the budget, ₪7,952 of ₪8,048).
 */
function gateRows(ctx: Ctx, goal: GoalId): Partial<Spec> {
  const share = ctx.override ? {} : { costShareMax: REFI_COST_MAX };
  // איחוד הלוואות answers to one gate only, the costs' share (judge): it is a
  // relief goal, and its fallback says what the relief costs in total, so the
  // break-even rows would refuse the very answers it is built to state.
  if (goal === "consolidate") return share;
  const ref = ctx.ref.book ?? ctx.today;
  return { ...share, ahead: { cap: aheadOf(ref.pay[0], ref.bal[0]) } };
}
/**
 * The goals solved again with their gates as rows when their first answer fails
 * one. Consolidation joined them (audit 3 M4: r02 under a typical profile was
 * refused for costs of 5.62% of ₪54,270 while consolidations under 5% existed;
 * with the share row it folds ₪84,081 into ₪87,129 over 10 years, costs 3.5%,
 * ₪725 a month of relief).
 */
const GATED_GOALS: GoalId[] = ["savings", "balanced", "stable", "consolidate"];

function specFor(ctx: Ctx, over: Partial<Spec>): Spec {
  return { ...ctx.base, ...over };
}

/**
 * The five-year payment guard, in one of three forms (Solved.guard.kind):
 *   1  absolute — in every economy, for five years, no payment above the cap
 *      (today's payment; קיצור שנים: the ceiling it is held to);
 *   2  relative — today's own mix already rises above the cap in a stress
 *      economy (L07; L11, 81% CPI-linked), so no mix that keeps any of it can
 *      hold the absolute guard: in each economy the new mix pays no more than
 *      TODAY'S MIX would there at its own five-year peak, never less than the cap;
 *   0  none — neither holds, and the proposal says so.
 * `caps` is the cap per economy (ECONOMIES order).
 */
type Guard = { kind: 0 | 1 | 2; caps: number[] };

/** The reference's highest payment in each economy over the next five years, month one as the read-out shows it. */
function refPeak5(ctx: Ctx): number[] {
  const b = ctx.ref.book ?? ctx.today;
  // Up to the agora, as the reference totals (referenceOf): the last bits follow the master's row order (fuzz seed 31 Z396).
  return ECON.map((_, k) => agoraUp(Math.max(ctx.ref.monthly, ...b.regular[k].slice(1, 60))));
}
/** The two guards at cap c, strongest first. */
function guardTiers(ctx: Ctx, c: number): Guard[] {
  const abs: Guard = { kind: 1, caps: ECON.map(() => c) };
  const rel: Guard = { kind: 2, caps: refPeak5(ctx).map((p) => Math.max(c, p)) };
  // When today's own peak never exceeds the cap the relative guard IS the absolute one.
  return rel.caps.every((x, k) => x <= abs.caps[k] + 0.5) ? [abs] : [abs, rel];
}
const capOf = (g: Guard): number | number[] => (g.caps.every((x) => Math.abs(x - g.caps[0]) < 1e-9) ? g.caps[0] : g.caps);

/** A mix's highest payment over the next five years in each economy, month one as the read-out shows it (every month, not the guard's samples). */
function peak5Of(book: Book): number[] {
  return ECON.map((_, k) => Math.max(book.metrics.monthly, ...book.regular[k].slice(1, 60)));
}
/** Does a mix's own rows hold the guard on every month 1–60 in every economy (₪1 of rounding)? */
const guardHolds = (book: Book, g: Guard) => peak5Of(book).every((p, k) => p <= g.caps[k] + 1);

/** A plan's payment at the guard's sample months, as the solver states it, under the caps? */
function earlyOk(ctx: Ctx, plan: Plan, cols: Column[], caps: number[]): boolean {
  const byKey = new Map(cols.map((c) => [c.key, c]));
  const refi = new Set(plan.refinance);
  return ECON.every((_, k) =>
    EARLY.every((_, i) => {
      let x = 0;
      for (const d of ctx.debts) if (!refi.has(d.id)) x += d.early[k][i];
      for (const [key, a] of Object.entries(plan.amounts)) x += (byKey.get(key)?.early[k][i] ?? 0) * a;
      return x <= caps[k] + 1;
    })
  );
}

/** A guard row at month m of economy k (solve.ts Spec.guardAt): every debt's own payment there (a balloon's lump excluded) and every column's per ₪1. */
function guardRowAt(ctx: Ctx, k: number, m: number, cap: number): NonNullable<Spec["guardAt"]>[number] {
  const debt: Record<string, number> = {};
  for (const d of ctx.debts) debt[d.id] = m === lumpMonth(d.row) ? 0 : d.priced.pay[k]?.[m - 1] ?? 0;
  const col: Record<string, number> = {};
  for (const c of ctx.cols) col[c.key] = c.pay60?.[k]?.[m - 1] ?? 0;
  return { cap, debt, col };
}

/** Do a plan's own rows, as the board prices them, hold the guard on every month 1–60? */
const rowsHold = (ctx: Ctx, plan: Plan, g: Guard) => guardHolds(bookOf(rowsOf(ctx, plan).rows, ctx.input, ctx.f), g);
/** What guard repairs did across builds (the corpus prints it): answers re-solved under a lower cap, and those that still could not hold. */
const GUARD_REPAIR = { n: 0, failed: 0 };

/**
 * The five-year guard on a proposal's OWN rows. The solve holds it at the
 * sample months (solve.ts EARLY) on the unrounded amounts, so the rows can
 * break it between two samples or by the ₪1,000 rounding (audit 3 R4: L44
 * קיצור שנים sat at the ₪19,192 ceiling at month 25 in the CPI shock, and a kept
 * debt ending after month 27 let the payment climb to ₪19,220 before it fell).
 * The goal's own problem is solved again with a guard row at each economy's
 * worst month on the rows (solve.ts Spec.guardAt), at the cap less the
 * rounding (₪1, then ₪3, ₪5), up to three times; `widen` is tried when that
 * problem has no answer within the goal's own budget (קיצור שנים: its band
 * around the lowest payment, then its ceiling). null when no mix of the goal's
 * problem holds the guard on its rows.
 */
function holdGuard(ctx: Ctx, sv: Solved, g: Guard, widen?: Partial<Spec>): Solved | null {
  if (!g.kind || !sv.spec || !sv.plan.ok) return null;
  const cols = sv.cols ?? ctx.cols;
  const rows = [...(sv.spec.guardAt ?? [])];
  let plan = sv.plan;
  let spec = sv.spec;
  for (let i = 0; i <= 3; i++) {
    const book = bookOf(rowsOf(ctx, plan).rows, ctx.input, ctx.f);
    if (guardHolds(book, g)) {
      if (plan !== sv.plan) GUARD_REPAIR.n++;
      return plan === sv.plan ? sv : { ...sv, plan, spec };
    }
    if (i === 3 || book.metrics.monthly > Math.min(...g.caps) + 1) break;
    ECON.forEach((_, k) => {
      let worst = 0;
      for (let m = 2; m <= 60; m++) if ((book.regular[k][m - 1] ?? 0) > g.caps[k] + 1 && (book.regular[k][m - 1] ?? 0) > (book.regular[k][worst - 1] ?? -Infinity)) worst = m;
      if (worst) rows.push(guardRowAt(ctx, k, worst, g.caps[k] - 1 - 2 * i));
    });
    let next: Plan | null = null;
    for (const over of [{}, ...(widen ? [widen] : [])]) {
      const s = { ...sv.spec, ...over, guardAt: rows.slice() };
      const p = solveGuarded(ctx, s, POOL, undefined, restart(ctx, plan, s, cols), ctx.debts, cols);
      if (p.ok) {
        next = p;
        spec = s;
        break;
      }
    }
    if (!next) break;
    plan = next;
  }
  GUARD_REPAIR.failed++;
  return null;
}

/** A plan's typed month-one payment as the budget row reads it: kept debts, new money, and the read-out's rounding room per opened track. */
function budgetRowOf(ctx: Ctx, plan: Plan, cols: Column[]): number {
  const byKey = new Map(cols.map((c) => [c.key, c]));
  const refi = new Set(plan.refinance);
  let x = 0;
  for (const d of ctx.debts) if (!refi.has(d.id)) x += d.monthly;
  const fams = new Set<string>();
  for (const [key, a] of Object.entries(plan.amounts)) {
    const c = byKey.get(key);
    if (!c) continue;
    x += c.monthly * a;
    fams.add(`${famOf(c)}`);
  }
  return x + ROUNDING * fams.size;
}

/**
 * The lowest payment under every guardrail — and, when it can be had, a payment
 * that survives the bad economies (the absolute guard, else the relative one).
 * Then, at that payment (within SLIVER_GIVE.monthly, the sliver pass's own
 * tolerance), the cheapest mix: the payment objective weighs cost at 1/1000,
 * too little for branch and bound to break ties on (round 6's open question 2).
 */
function solvePayment(ctx: Ctx, extra: Partial<Spec> = {}): Solved {
  const unlock = eligibilityIds(ctx);
  const s = specFor(ctx, { wMonthly: 1, wCost: paymentWCost(ctx), lambda: 0, budget: paymentCeiling(ctx), hold: undefined, ...(unlock.length ? { unlock } : {}), ...extra });
  // The unguarded optimum first: it is cheap, and when it already keeps the
  // guard it is the guarded optimum too (the guard only removes mixes). The
  // guarded MILP is the hard one (r04: 1.3s at the node cap against 8ms), so it
  // runs only when the free answer breaks the guard.
  const free = solveTerms(ctx.debts, ctx.cols, s);
  // MATERIALITY BEFORE THE TIER, as קיצור שנים: the strongest guard tier whose answer relieves the payment
  // materially wins; only when no tier does, the strongest with any answer (audit 2026-12-02, L10: ₪162 a month
  // under the absolute guard, under the ₪182 bar, where the relative guard holds ₪237 that also costs ₪12,802 less).
  let pick: { plan: Plan; spec: Spec; guard: Guard } | null = null;
  let first: { plan: Plan; spec: Spec; guard: Guard } | null = null;
  const materialAt = (p: Plan) => ctx.ref.monthly - shown(ctx, p).monthly >= MATERIAL.monthly(ctx.ref.monthly);
  const pricedAt = (p: Plan) => {
    const b = bookOf(rowsOf(ctx, p).rows, ctx.input, ctx.f);
    return b.paid[0] - ctx.ref.paid <= payPrice(ctx) * (ctx.ref.monthly - b.metrics.monthly);
  };
  for (const g of guardTiers(ctx, ctx.ref.monthly)) {
    const gs = { ...s, peakCap: capOf(g) };
    let got: Plan | null = null;
    if (free.ok) {
      const keys = new Set(Object.keys(free.amounts));
      const held = solveOnce(ctx.debts, ctx.cols.filter((c) => keys.has(c.key)), { ...gs, fixZ: free.refinance });
      if (held.ok && held.objective <= free.objective + 1e-6 * Math.max(1, Math.abs(free.objective))) got = held;
    }
    if (!got) {
      const guarded = solveTerms(ctx.debts, ctx.cols, gs);
      if (guarded.ok) got = guarded;
    }
    // The other side of the hinge (payValue, paymentBoth): the lowest payment that pays no more than the reference
    // in total, under the same guard. N1 (Jerusalem, 2026-12-04): ₪6,949 priced against the saving, where relief
    // that costs nothing against today went further.
    let gotSpec: Spec = gs;
    if (!ctx.reliefFirst && !ctx.lowest) {
      const gSpec: Spec = { ...gs, wMonthly: 1, wCost: 1e-3, lambda: 0, paidCap: ctx.ref.paid };
      const gr = solveGuarded(ctx, gSpec);
      const v = (p: Plan) => payValue(ctx, bookOf(rowsOf(ctx, p).rows, ctx.input, ctx.f));
      if (gr.ok && (!got || v(gr) < v(got) - 0.5)) {
        got = gr;
        gotSpec = gSpec;
      }
      // And the measure itself, as one objective (solve.ts paidHinge): the two above are its two sides and can
      // both miss its optimum across whole-year terms (Astra review F1, 2026-12-12). Taken only where it measures
      // lower, so it never replaces a better answer.
      const hSpec = hingeSpec(ctx, gs);
      const hr = solveGuarded(ctx, hSpec);
      if (hr.ok && (!got || v(hr) < v(got) - 0.5)) {
        got = hr;
        gotSpec = hSpec;
      }
    }
    if (!got) continue;
    first ??= { plan: got, spec: gotSpec, guard: g };
    // Material AND at the price of relief (RELIEF_PRICE_MAX): the guard can hold the goal's own optimum above
    // today's mix on its own measure, and then the bar below looks for a relief that pays (out-of-sample audit
    // 2026-12-02, seed 4242 F17: under the absolute guard ₪273 a month for ₪116,985 more in the forecast, ₪428
    // per ₪1, while ₪154 a month at the bar costs ₪11,121 LESS than today).
    if (ctx.lowest) {
      // The lowest-payment lines: the lowest month one of the two five-year guards. The relative one still keeps the
      // client no worse off in any economy than today's own mix would be there, so a deeper relief under it is a
      // real one; it replaces the absolute guard's only by a material step (the stronger promise is worth a shekel).
      if (!pick || shown(ctx, got).monthly < shown(ctx, pick.plan).monthly - MATERIAL.monthly(ctx.ref.monthly)) pick = { plan: got, spec: gotSpec, guard: g };
      continue;
    }
    if (ctx.reliefFirst || (materialAt(got) && pricedAt(got))) {
      pick = { plan: got, spec: gotSpec, guard: g };
      break;
    }
  }
  pick ??= first ?? { plan: free, spec: s, guard: { kind: 0, caps: ECON.map(() => ctx.ref.monthly) } };
  // AT THE BAR. The value test can score a relief under the bar and one over it the same (audit 2026-12-02, L10:
  // ₪162 a month, ₪11,692 cheaper in total, against ₪236 for ₪14,969 more, ₪63 per ₪1, both 12,285 or so): the
  // first reads "no-gain", the second is an offer. Under the bar, the same problem with the payment held at it,
  // taken when its relief keeps to the price (RELIEF_PRICE_MAX). Each guard tier in order, as above.
  if (!ctx.reliefFirst && !ctx.lowest && pick.plan.ok && !(materialAt(pick.plan) && pricedAt(pick.plan))) {
    const bar = Math.floor(ctx.ref.monthly - MATERIAL.monthly(ctx.ref.monthly)) - 3;
    for (const g of guardTiers(ctx, ctx.ref.monthly)) {
      const gs: Spec = { ...s, peakCap: capOf(g), budget: Math.min(s.budget ?? bar, bar) };
      const q = solveTerms(ctx.debts, ctx.cols, gs);
      if (!q.ok || !materialAt(q)) continue;
      if (!pricedAt(q)) continue;
      // The bar stays in the answer's spec: the polish re-solves each goal under its own spec, and without the bar
      // it returned the priced answer the bar step had just replaced (Astra review verification 2026-12-12: r07's
      // ₪208 a month undone; under a one-track bound L33, L37).
      pick = { plan: q, spec: gs, guard: g };
      break;
    }
  }
  if (!pick.plan.ok) return { plan: pick.plan, meta: { guard: 0 }, spec: pick.spec, cols: ctx.cols, guard: pick.guard };
  // The cost stage: the same rules, the payment held within the tolerance of the lowest.
  const low = budgetRowOf(ctx, pick.plan, ctx.cols);
  // Never above the reference, and a material relief stays material: the stage only breaks ties.
  const material = ctx.ref.monthly - MATERIAL.monthly(ctx.ref.monthly);
  // Materiality is read on the board's month one (materialAt), the roof is a budget row: the row carries the
  // read-out's rounding room, so a relief material by ₪0.26 on the board read as not material here and the stage
  // drifted to no-gain (L10: ₪5,876 → ₪5,889).
  const shownLow = shown(ctx, pick.plan).monthly;
  const roof = shownLow <= material ? material + (low - shownLow) : ctx.ref.monthly - 1;
  const s2: Spec = { ...pick.spec, wMonthly: 0, wCost: 1, lambda: 0, budget: low + Math.min(SLIVER_GIVE.monthly(ctx.ref.monthly), Math.max(0, roof - low)) };
  const p1 = solveGuarded(ctx, s2, POOL, 2, restart(ctx, pick.plan, s2, ctx.cols));
  // Then one debt in and one out with the terms re-solved around the answer's:
  // the term walk holds the decisions and the flips hold the terms, so a swap
  // that only fits once a term moves is never seen (audit 3 F2 and the last OLD
  // MIX BETTER line of the regress proof: r01+r02 typical, a 6% מ"צ of ₪48,642
  // moved and a ₪22,675 מל"צ kept, the all-purpose term two years longer: the
  // same payment, ₪89,330 cheaper in the forecast).
  const p2 = swapRepair(ctx, p1.ok ? p1 : restart(ctx, pick.plan, s2, ctx.cols) ?? p1, s2);
  // (And a material relief stays material on the board: rounding can still land the stage's mix a shekel over.)
  const cheaper =
    p2.ok && frontierPoint(ctx, p2, ctx.cols).saving > frontierPoint(ctx, pick.plan, ctx.cols).saving + 1 && (!materialAt(pick.plan) || materialAt(p2));
  if (cheaper) {
    PAYMENT_STAGE.n++;
    PAYMENT_STAGE.saved = Math.max(PAYMENT_STAGE.saved, frontierPoint(ctx, p2, ctx.cols).saving - frontierPoint(ctx, pick.plan, ctx.cols).saving);
    addToPool(p2, ctx.cols);
  }
  // THE GUARD IT WAS SOLVED UNDER, ON ITS OWN ROWS. The solve holds the five-year guard at sample months; rounded
  // into rows the mix can break it between them, and then it was stated as holding the weaker tier while solved for
  // the stronger: cheaper mixes of that weaker tier were never searched (Astra review F14; verification 2026-12-12,
  // L44: ₪7,037 at ₪2,630,473 stated "relative" where ₪7,028 at ₪2,604,345 held it). Repaired here, inside the
  // payment goal's own problem and ahead of the sheet's ordering (proposalOf does not repair this goal: a re-solve
  // there undid the display order, L43), and kept only where its relief stays material and within the ceiling.
  let plan = cheaper ? p2 : pick.plan;
  let spec = cheaper ? s2 : pick.spec;
  if (pick.guard.kind && plan.ok && !guardHolds(bookOf(rowsOf(ctx, plan).rows, ctx.input, ctx.f), pick.guard)) {
    const fixed = holdGuard(ctx, { plan, spec, cols: ctx.cols, guard: pick.guard }, pick.guard);
    if (fixed && fixed.plan.ok && fixed.plan !== plan && fixed.spec && (!materialAt(plan) || materialAt(fixed.plan)) && shown(ctx, fixed.plan).monthly <= (s.budget ?? Infinity) + 0.5) {
      plan = fixed.plan;
      spec = fixed.spec;
    }
  }
  return { plan, meta: { guard: pick.guard.kind, low }, spec, cols: ctx.cols, guard: pick.guard };
}
/**
 * The payment goal never raises the payment: with a price on relief its objective could otherwise buy a cheaper
 * mix ABOVE today's payment (L07: ₪1,529 against ₪1,403 for ₪83k less), which is the savings goal's job.
 * Under relief first it is the old lowest-payment search, with no ceiling.
 */
function paymentCeiling(ctx: Ctx): number | null {
  return ctx.reliefFirst ? null : ctx.ref.monthly;
}
/**
 * What ₪1 a month of relief may cost in total payments on the payment goal: the owner's ₪360 wherever another goal
 * weighs relief against saving, and no price on the lowest-payment lines themselves (rules.ts LOWEST_PRICE_MAX).
 */
const payPrice = (ctx: Pick<Ctx, "lowest">): number => (ctx.lowest ? LOWEST_PRICE_MAX : RELIEF_PRICE_MAX);
/** The payment goal's cost weight: total paid at 1/RELIEF_PRICE_MAX of month one (in the solver's ₪ thousands), none under the override. */
function paymentWCost(ctx: Ctx): number {
  return ctx.reliefFirst ? 1e-3 : U / payPrice(ctx);
}
/**
 * The payment goal's own measure on a priced mix: month one, plus what it pays in total ABOVE the reference, at
 * 1/RELIEF_PRICE_MAX (month one alone under the override). Relief that costs nothing against today's mix is free;
 * only the part bought with more money is priced. Owner, 2026-12-04, on the Jerusalem letter N1: the measure was
 * month one + the whole total / 360, and on a file whose refinance saves a lot it priced relief against the saving
 * the savings goal already offers, so החזר חודשי נמוך collapsed onto מאוזן's mix (₪7,066 a month, ₪351,596
 * saved; an outside search on that measure went higher still, ₪7,447) while ₪6,6xx a month cost no more than
 * today. "Both options should be available, each by its goal": the saving side is מאוזן's and חיסכון מקסימלי's.
 * Where every relief costs more than today (no free relief), this is the old measure less a constant: those
 * files keep their answers.
 */
function payValue(ctx: Ctx, book: Book): number {
  return book.metrics.monthly + (ctx.reliefFirst ? 0 : Math.max(0, book.paid[0] - ctx.ref.paid) / payPrice(ctx));
}
/**
 * The payment goal's measure is a hinge (payValue), so one linear objective cannot carry it: its optimum is either
 * the lowest payment that pays no more than the reference in total (paidCap at the reference, cost as a tie-break)
 * or the old priced optimum (month one + total / RELIEF_PRICE_MAX), whichever measures lower. `solve` runs one spec.
 */
function paymentBoth(ctx: Ctx, spec: Spec, solve: (s: Spec) => Plan): { plan: Plan; spec: Spec } {
  const priced = solve(spec);
  if (ctx.reliefFirst || ctx.lowest) return { plan: priced, spec };
  const gSpec: Spec = { ...spec, wMonthly: 1, wCost: 1e-3, lambda: 0, paidCap: ctx.ref.paid };
  const gratis = solve(gSpec);
  const v = (p: Plan) => payValue(ctx, bookOf(rowsOf(ctx, p).rows, ctx.input, ctx.f));
  let best: { plan: Plan; spec: Spec } = !gratis.ok ? { plan: priced, spec } : !priced.ok ? { plan: gratis, spec: gSpec } : v(gratis) < v(priced) - 0.5 ? { plan: gratis, spec: gSpec } : { plan: priced, spec };
  // The measure itself as a third (solve.ts paidHinge), taken only where it measures lower.
  const hSpec = hingeSpec(ctx, spec);
  const hinge = solve(hSpec);
  if (hinge.ok && (!best.plan.ok || v(hinge) < v(best.plan) - 0.5)) best = { plan: hinge, spec: hSpec };
  return best;
}
/** The payment goal's measure as one objective: month one, and the total paid above the reference at 1/RELIEF_PRICE_MAX. */
function hingeSpec(ctx: Ctx, spec: Spec): Spec {
  return { ...spec, wMonthly: 1, wCost: 1e-3, lambda: 0, paidCap: undefined, paidHinge: { at: ctx.ref.paid, w: paymentWCost(ctx) } };
}
/** מאוזן's weighing of two answers on different guard tiers: month one + total paid / RELIEF_PRICE_MAX (lower is better). */
const balancedWorth = (book: Book) => book.metrics.monthly + book.paid[0] / RELIEF_PRICE_MAX;
/**
 * One debt in and one out of a plan at once (or one in alone), the terms
 * re-solved around the plan's own (±SWAP_SPAN years, one term per track), the
 * goal's spec unchanged: the best that improves its objective, polished by the
 * usual local search. The debts tried in are the kept ones whose own forecast
 * payments exceed what the plan's new money of their segment costs for their
 * balance (the moves that save), at most SWAP_IN of them, largest saving first;
 * every moved debt is tried out against each. Measured on r01+r02 under a typical
 * profile (32 debts): 4 × 21 swaps, each a one-term MILP on a few columns with
 * every decision fixed, 2 ms apiece.
 */
function swapRepair(ctx: Ctx, plan: Plan, spec: Spec): Plan {
  if (!plan.ok) return plan;
  const byKey = new Map(ctx.cols.map((c) => [c.key, c]));
  const yearsOf = new Map<string, number>();
  const perShekel = new Map<Segment, { paid: number; amount: number }>();
  for (const [k, a] of Object.entries(plan.amounts)) {
    const c = byKey.get(k);
    if (!c) return plan;
    yearsOf.set(`${famOf(c)}`, c.years);
    const x = perShekel.get(c.segment) ?? { paid: 0, amount: 0 };
    x.paid += c.paid[0] * a;
    x.amount += a;
    perShekel.set(c.segment, x);
  }
  const near = ctx.cols.filter((c) => {
    const y = yearsOf.get(`${famOf(c)}`);
    return y !== undefined && Math.abs(c.years - y) <= SWAP_SPAN;
  });
  const free = (d: Debt) => !d.forced && (!d.lock || !!spec.unlock?.includes(d.id)) && !spec.hold?.includes(d.id) && (d.group === "mortgage" ? !spec.keepMortgage && !spec.moveWhole : spec.loansAllowed) && perShekel.has(d.segment);
  const moved = new Set(plan.refinance);
  const saveIf = (d: Debt) => {
    const x = perShekel.get(d.segment)!;
    return d.paid[0] - (d.balance + d.fee) * (x.paid / x.amount);
  };
  const ins = ctx.debts.filter((d) => free(d) && !moved.has(d.id) && saveIf(d) > 0).sort((a, b) => saveIf(b) - saveIf(a)).slice(0, SWAP_IN);
  const outs = ctx.debts.filter((d) => free(d) && moved.has(d.id));
  let best = plan;
  for (const x of ins)
    for (const y of [null, ...outs]) {
      const z = plan.refinance.filter((id) => id !== y?.id).concat(x.id);
      const q = solveOnce(ctx.debts, near, { ...spec, fixZ: z }, false, true, FIRST_CAP);
      if (q.ok && q.objective < best.objective - 1e-6 * Math.max(1, Math.abs(best.objective))) best = q;
    }
  if (best === plan) return plan;
  SWAP_STATS.n++;
  const polished = solveTermsRaw(ctx.debts, ctx.cols, spec, [], best, 2);
  return polished.ok && polished.objective < best.objective ? polished : best;
}
const SWAP_SPAN = 3;
const SWAP_IN = 4;
/** How often the swap repair improved an answer across builds (the corpus prints it). */
const SWAP_STATS = { n: 0 };

/** What the payment goal's cost stage recovered across builds (the corpus prints it): answers changed, the most forecast saving, ₪. */
const PAYMENT_STAGE = { n: 0, saved: 0 };

function costSpec(ctx: Ctx, goal: GoalId, over: Partial<Spec> = {}): Spec {
  // No balloon for stability: its lump at the end is the opposite of a steady payment (rules.ts BALLOON).
  return specFor(ctx, { wMonthly: 0, wCost: 1, lambda: lambdaOf(ctx, goal), budget: ctx.base.budget, ...pvCapOf(ctx, goal), ...(goal === "stable" ? { balloon: null } : {}), ...over });
}
/**
 * Savings and balanced may not cost more than the reference in present value
 * (the board's discount rate, forecast economy): the same test the proposal's
 * gate applies, held inside the solve so the optimum never fails it.
 */
function pvCapOf(ctx: Ctx, goal: GoalId): Partial<Spec> {
  if (goal !== "savings" && goal !== "balanced") return {};
  // With the forecast off the gate reads the typed read-out's present value (judge), so the solve holds that one
  // (Astra review F3, 2026-12-12: a 15-year mix refused for PV +₪6,314, where 17 years passed and saved ₪125k).
  if (!ctx.input.forecastOn) {
    const tpv = (ctx.ref.book ?? ctx.today).metrics.pv;
    return typeof tpv === "number" && Number.isFinite(tpv) ? { typedPvCap: agoraUp(tpv) } : {};
  }
  // A back-test's base shift moves the solver's present values off the board's
  // forecast (the debts and columns are priced in the shifted base economy), so
  // the cap is today's present value in that same economy.
  const shifted = ctx.input.tuning?.baseShift && !ctx.ref.book ? sum(ctx.debts.map((d) => d.pv ?? 0)) : null;
  const pv = shifted ?? ctx.ref.pv ?? (ctx.ref.book ?? ctx.today).metrics.outlook?.pv;
  return typeof pv === "number" ? { pvCap: agoraUp(pv) } : {};
}
function solveCost(ctx: Ctx, goal: GoalId, over: Partial<Spec> = {}): Plan {
  return solveTerms(ctx.debts, ctx.cols, costSpec(ctx, goal, over));
}

/**
 * קיצור שנים. The earliest month the whole debt can end, at two ceilings: today's
 * payment (ctx.budget) and — when the advisor set no budget — up to
 * YEARS_STRETCH above it. The higher payment is taken only when it ends the
 * debt at least MATERIAL.months sooner; otherwise the payment stays as today's.
 * A state-eligibility loan is free to repay here (no fee, and its subsidy is
 * the only thing lost): when it alone would hold the end date, it is repaid.
 */
function solveYears(ctx: Ctx): Solved {
  const unlock = eligibilityIds(ctx);
  const given = ctx.input.profile.budget && ctx.input.profile.budget > 0;
  const ceiling = given ? ctx.budget : Math.min(Math.round(ctx.ref.monthly * (1 + YEARS_STRETCH)), ctx.stretchCap ?? Infinity);
  // The ceiling holds in the stress economies too, for five years (the guard the
  // payment goal and מאוזן carry), at the ceiling each search is held to: the
  // back-test found קיצור שנים above its ceiling in real terms in 421 of 636
  // builds (65–67% prime for 2018–2021 originations: the lowest payment per
  // shekel buys the shortest term), 90 with the guard. The relative guard stands
  // in when today's own mix breaks the absolute one; no guard when neither holds.
  const tiersAt = (c: number): Guard[] => [...guardTiers(ctx, c), { kind: 0, caps: ECON.map(() => c) }];
  const levels = Math.max(tiersAt(ctx.budget).length, ceiling > ctx.budget + 0.5 ? tiersAt(ceiling).length : 0);
  const at = (lvl: number) => {
    const gAt = (c: number) => {
      const t = tiersAt(c);
      return t[Math.min(lvl, t.length - 1)];
    };
    const g0 = gAt(ctx.budget);
    const base = earliestFinish(ctx, ctx.budget, unlock, g0);
    const g1 = ceiling > ctx.budget + 0.5 ? gAt(ceiling) : null;
    const stretched = g1 ? earliestFinish(ctx, ceiling, unlock, g1) : null;
    const useStretch = !!stretched?.ok && (!base.ok || base.T - stretched.T >= MATERIAL.months);
    let pick = useStretch ? stretched! : base;
    let g = useStretch ? g1! : g0;
    // A typed budget above the default ceilings: whatever the default ceilings reach under the same guard tier
    // fits under it too, so the search may never end later than they do (fuzz Z33: 180 months at today's
    // payment + 10%, 204 under a typed ₪22,824 — the guarded searches are bounded and not monotone in the cap).
    for (const c of given ? [ctx.ref.monthly, Math.round(ctx.ref.monthly * (1 + YEARS_STRETCH))] : []) {
      if (c >= ctx.budget - 0.5) continue;
      const gc = gAt(c);
      if (gc.kind !== g.kind) continue;
      const alt = earliestFinish(ctx, c, unlock, gc);
      if (alt.ok && (!pick.ok || alt.T < pick.T)) {
        pick = alt;
        g = gc;
      }
    }
    return { base, stretched, useStretch, pick, g };
  };
  // Materiality before the tier: the strongest guard tier with a MATERIAL
  // shortening wins (absolute, then relative, then none with its caveat); only
  // when no tier has one does the strongest guarded answer stand, and it reads
  // no-gain. (L14: 9 months under the absolute guard, 21 under the relative one;
  // L18: 6 and 18.)
  type Tier = ReturnType<typeof at>;
  // A tier's answer at its end, solved and read on its own rows: the guard it
  // states holds on every month 1–60 (holdGuard lowers the caps until it does),
  // or the answer does not hold it. Each tier is settled once.
  // When the tier's earliest end cannot hold it, the next two ends (whole years
  // and kept debts' own ends) are tried while the shortening stays material: the
  // strongest tier with a material shortening still wins, a little later.
  const settled = new Map<Tier, { sv: Solved; holds: boolean; T: number }>();
  const settle = (r: Tier): { sv: Solved; holds: boolean; T: number } => {
    const known = settled.get(r);
    if (known) return known;
    const at1 = (T: number, sv: Solved): { sv: Solved; holds: boolean; T: number } | null => {
      if (!r.g.kind || !sv.plan.ok || rowsHold(ctx, sv.plan, r.g)) return { sv, holds: true, T };
      const held = holdGuard(ctx, sv, r.g, { budget: r.pick.budget });
      return held ? { sv: held, holds: true, T } : null;
    };
    const sv0 = yearsAtFrom(ctx, r.pick.T, r.pick.ok ? r.pick.seed?.() : undefined, r.pick.budget, unlock, r.g);
    let out = at1(r.pick.T, sv0);
    // Holding the guard can push the end out (holdGuard lowers the caps, so the terms lengthen), and the earliest
    // end that holds may lie between: fuzz Z33 under a ₪22,824 budget, the LP's early end broke the absolute guard
    // in the stress economies, holding it lowered the budget to ₪13,979 and ended at 204 months (the age cap),
    // while a 180-month mix holds it as it is. So every later end is tried, while the shortening stays material
    // and the end is earlier than what is in hand (the owner allows the time, 2026-12-01).
    const endOf = (x: { sv: Solved } | null) => (x?.sv.plan.ok ? shown(ctx, x.sv.plan).months : Infinity);
    if (!out || endOf(out) > r.pick.T) {
      const later = Array.from(new Set([...Array.from({ length: ctx.maxYears }, (_, i) => 12 * (i + 1)), ...ctx.debts.map((d) => d.months)]))
        .filter((m) => m > r.pick.T && m < endOf(out) && ctx.ref.months - m >= MATERIAL.months)
        .sort((a, b) => a - b);
      for (const T of later) {
        if (T >= endOf(out)) break;
        const sv = yearsAtFrom(ctx, T, undefined, r.pick.budget, unlock, r.g);
        const o2 = sv.plan.ok ? at1(T, sv) : null;
        if (o2 && endOf(o2) < endOf(out)) out = o2;
        if (out && endOf(out) <= T) break;
      }
    }
    const res = out ?? { sv: sv0, holds: false, T: r.pick.T };
    settled.set(r, res);
    return res;
  };
  let first: Tier | null = null;
  let chosen: Tier | null = null;
  // The tier without a guard (the last), as the verdict read it: the ceiling it
  // held an unguarded shortening to (today's payment unless the stretch was
  // worth a year over it) and today's payment's end. yearsNote states them.
  let free: Tier | null = null;
  for (let lvl = 0; lvl < levels; lvl++) {
    const r = at(lvl);
    if (lvl === levels - 1 && r.g.kind === 0) free = r;
    if (!r.pick.ok) continue;
    first ??= r;
    // A tier whose material shortening cannot hold its guard on its rows is no
    // answer at that tier: the next, weaker one is tried (audit 3 R4: L44).
    if (ctx.ref.months - r.pick.T >= MATERIAL.months && settle(r).holds) {
      chosen = r;
      // THE RELATIVE GUARD WHEN IT IS WORTH A YEAR (2026-12-03). The absolute guard holds the payment under the
      // ceiling in every economy; the relative one under what today's own mix would pay there at its five-year
      // peak, so the client is never more exposed than today. The headroom study (typical profile, 55 files) found
      // the strongest-tier-first rule costing the goal its point: without guards 23 files ended 643 months sooner
      // in all, with a LOWER worst-economy total. The relative tier is taken over the absolute one when, held on
      // its own rows, it ends at least MATERIAL.months sooner; "none" stays the last resort.
      if (r.g.kind === 1 && lvl + 1 < levels) {
        const r2 = at(lvl + 1);
        if (r2.g.kind === 2 && r2.pick.ok) {
          const s1 = settle(r);
          const s2 = settle(r2);
          const end = (x: { sv: Solved }) => (x.sv.plan.ok ? shown(ctx, x.sv.plan).months : Infinity);
          if (s2.holds && end(s2) <= end(s1) - MATERIAL.months) chosen = r2;
        }
      }
      break;
    }
  }
  const use = chosen ?? first;
  if (use) {
    const { base, stretched, useStretch, pick } = use;
    if (!pick.ok) return { plan: { ok: false, status: "infeasible", refinance: [], amounts: {}, objective: NaN, setupHousing: 0, setupAp: 0 } };
    const { sv, holds, T: end } = settle(use);
    // An answer that cannot hold its tier's guard on its rows is stated as holding none.
    const g: Guard = holds ? use.g : { kind: 0, caps: use.g.caps };
    // The end of the ceiling taken is the settled one (a later end when the earliest could not hold the guard).
    const ends = { atToday: base.ok ? (useStretch ? base.T : end) : undefined, atStretch: stretched?.ok ? (useStretch ? end : stretched.T) : undefined };
    // The guarded end the caveat quotes when the shortening is offered without the
    // guard: a guarded tier that reached only an immaterial shortening.
    const guardedAt =
      chosen && g.kind === 0 && first && first !== chosen && first.g.kind !== 0 && first.pick.ok && ctx.ref.months - first.pick.T < MATERIAL.months ? first.pick.T : undefined;
    return {
      ...sv,
      guard: g,
      meta: {
        ...(sv.meta ?? {}),
        budget: pick.budget,
        guard: g.kind,
        // What the other ceiling reaches, for the reason: today's payment's end when
        // the stretch is taken; the stretch's end when it was not worth a year.
        ...(stretched?.ok ? { ...(ends.atToday !== undefined ? { atToday: ends.atToday } : {}), atStretch: ends.atStretch!, stretchBudget: ceiling, stretched: useStretch ? 1 : 0 } : {}),
        ...(guardedAt !== undefined ? { guardedAt } : {}),
        ...(free && !chosen ? { freeCeiling: free.useStretch ? ceiling : ctx.budget, ...(free.base.ok ? { freeToday: free.base.T } : {}) } : {}),
      },
    };
  }
  return { plan: { ok: false, status: "infeasible", refinance: [], amounts: {}, objective: NaN, setupHousing: 0, setupAp: 0 } };
}

// The seed is solved only for the ceiling taken (each guarded one ran ~1 s on fuzz Z567), from the pool as it stood when the deadline was found.
type Finish = { ok: true; T: number; budget: number; seed?: () => { plan: Plan; spec: Spec } | undefined } | { ok: false; T: number; budget: number };

/**
 * קיצור שנים never costs more than the reference: everything still to be paid,
 * in the forecast AND on the typed read-out, at most the reference's, in every
 * solve of the goal. A shorter mortgage built from money dearer than the debts
 * it replaces pays more in total (L20: all fixed at 3.95%, +₪178 a month to end
 * 37 months sooner for ₪33,494 more in the forecast and ₪91,355 more in the
 * worst case; L41: +₪262 a month, 22 months sooner, +₪18,626): a client who can
 * pay more each month and holds debts cheaper than new money should prepay
 * them, and the goal's note says so (yearsWhatItTakes).
 */
function yearsCaps(ctx: Ctx): Partial<Spec> {
  // (No balloon either: it does not end the debt sooner, it moves it to one payment — rules.ts BALLOON.)
  return { paidCap: ctx.ref.paid, typedPaidCap: ctx.ref.typedPaid, balloon: null };
}
/** The same test on a mix as the board prices its rows (the neutral residue allowed): may קיצור שנים adopt it? */
function costsNoMore(ctx: Ctx, plan: Plan): boolean {
  if (!plan.ok) return false;
  const b = bookOf(rowsOf(ctx, plan).rows, ctx.input, ctx.f);
  const n = MATERIAL.neutral(ctx.ref.paid);
  return b.paid[0] <= ctx.ref.paid + n && b.metrics.totalPaid <= ctx.ref.typedPaid + n;
}

/** קיצור שנים: the unguarded lowest payment at each deadline, per structure (earliestFinish). */
const FREE_AT = new WeakMap<Ctx, Map<string, Plan>>();
/**
 * Node cap of the last guarded test of a deadline (every decision free). A
 * test that finds no point runs to its cap at ~8 ms a node on a 32-year
 * deadline (fuzz Z88: 5.4 s at 500 nodes). Over fuzz seeds 7, 23, 31, 11
 * (2,400 households) the test ran 726 times: of the 90 that found a point at
 * 500 nodes, 88 found it at 250 (both misses at today's end, where the next,
 * weaker guard tier is then tried), 83 at 150, 66 at 80. No corpus answer changes.
 */
const PROBE_CAP = 250;

/** The earliest feasible finish month within `budget` (binary search over whole years and the debts' own ends). */
function earliestFinish(ctx: Ctx, budget: number, unlock: string[], guard?: Guard): Finish {
  // Candidate finish months: whole years for new money, and every kept debt's own end.
  const cands = new Set<number>();
  for (let y = 1; y <= ctx.maxYears; y++) cands.add(y * 12);
  for (const d of ctx.debts) cands.add(d.months);
  const sorted = Array.from(cands).sort((a, b) => a - b);
  const todayEnd = Math.max(0, ...ctx.debts.map((d) => d.months));
  const found = new Map<number, { plan: Plan; spec: Spec }>();
  const peakCap = guard?.kind ? capOf(guard) : null;
  const specAt = (T: number) => specFor(ctx, { wMonthly: 1, wCost: 1e-3, lambda: 0, budget, finish: T, peakCap, ...yearsCaps(ctx), ...(unlock.length ? { unlock } : {}) });
  const colsAt = (T: number) => ctx.cols.filter((c) => c.years * 12 <= T);
  // Under the guard a deadline is feasible when the unguarded answer, its
  // decisions held, holds the guard on its own tracks or on any; only then the
  // full guarded search. The search's own lowest payment is solved once, at the
  // deadline found (it anchors yearsAtFrom's band). Each full guarded search ran
  // 80–230 ms on r01 with a profile, five or six per ceiling.
  const feasible = (T: number) => {
    const spec = specAt(T);
    const cols = colsAt(T);
    let p: Plan;
    if (peakCap === null) p = solveTerms(ctx.debts, cols, spec);
    else {
      // The unguarded search at a deadline does not depend on the guard: solved once per deadline and ceiling, for every guard tried.
      const memo = FREE_AT.get(ctx) ?? new Map<string, Plan>();
      FREE_AT.set(ctx, memo);
      const key = `${budget}|${T}|${unlock.join(",")}|${(ctx.base.hold ?? []).join(",")}`;
      const free = memo.get(key) ?? solveTerms(ctx.debts, cols, { ...spec, peakCap: null });
      memo.set(key, free);
      if (!free.ok) return false;
      const keys = new Set(Object.keys(free.amounts));
      p = solveOnce(ctx.debts, cols.filter((c) => keys.has(c.key)), { ...spec, fixZ: free.refinance });
      // A guard no point of the relaxation meets is out of reach at once.
      if (!p.ok && !solveOnce(ctx.debts, cols, spec, true).ok) return false;
      if (!p.ok) p = solveOnce(ctx.debts, cols, { ...spec, fixZ: free.refinance }, false, true, FIRST_CAP);
      // Then one capped MILP with every decision free; a deadline none of these reaches is read as out of
      // reach (the full multi-round search per deadline took fuzz Z344 to 11 s and Z59 to 2.5 s).
      if (!p.ok) p = solveOnce(ctx.debts, cols, spec, false, true, PROBE_CAP);
    }
    if (p.ok) found.set(T, { plan: p, spec });
    return p.ok;
  };
  const seedAt = (T: number) => {
    const pool = POOL.slice();
    return () => {
      if (peakCap === null) return found.get(T);
      const spec = specAt(T);
      const p = solveGuarded(ctx, spec, pool, undefined, undefined, ctx.debts, colsAt(T));
      return p.ok ? { plan: p, spec } : found.get(T);
    };
  };
  let lo = 0;
  let hi = sorted.findIndex((T) => T >= todayEnd);
  if (hi < 0) hi = sorted.length - 1;
  if (!feasible(sorted[hi])) {
    // Clearing debt due now can make today's end date unreachable within the budget: the goal is then the
    // earliest finish that is reachable at all (it will not read "ok" unless it is earlier than today's).
    // (Without debt due now a later end is no answer at all: the scan is skipped. Under the guard it ran a full search per deadline: fuzz Z344, 11 s.)
    if (!ctx.ref.due) return { ok: false, T: Infinity, budget };
    const later = sorted.slice(hi + 1).findIndex((T) => feasible(T));
    if (later < 0) return { ok: false, T: Infinity, budget };
    const T = sorted[hi + 1 + later];
    return { ok: true, T, budget, seed: seedAt(T) };
  }
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (feasible(sorted[mid])) hi = mid;
    else lo = mid + 1;
  }
  // Under the guard a deadline is read with capped MILPs, which can call a reachable one out of reach. The three
  // deadlines before the one found are tried with the full guarded search, the earliest kept.
  if (peakCap !== null)
    for (let k = hi - 1, tries = 0; k >= 0 && tries < 3; k--, tries++) {
      const spec = specAt(sorted[k]);
      const p = solveGuarded(ctx, spec, POOL.slice(), undefined, undefined, ctx.debts, colsAt(sorted[k]));
      if (p.ok) {
        found.set(sorted[k], { plan: p, spec });
        hi = k;
        tries = -1;
      }
    }
  const T = sorted[hi];
  return { ok: true, T, budget, seed: seedAt(T) };
}

/**
 * The cheapest mix that ends by T, started from the mix the search already
 * found there: the cost stage (with its stress rows) can read a feasible problem
 * as infeasible (yalps drops cycled nodes), and a goal that HAS an answer must
 * not read "unavailable" (corpus Z39: a larger budget made years unavailable).
 */
function yearsAtFrom(ctx: Ctx, T: number, seed?: { plan: Plan; spec: Spec }, budget: number = ctx.base.budget ?? ctx.budget, unlock: string[] = [], guard?: Guard): Solved {
  // At the earliest end T, the payment stays within a material margin of the
  // LOWEST payment that reaches T (the search's own answer), and within that band
  // the cheapest, risk-weighted mix wins. Cheapest-within-the-ceiling filled the
  // ceiling with all-fixed money: dearer in the forecast (r01: ₪21k, r02: ₪68k),
  // a higher payment, and a mix that drifted with the ceiling (r02 at −0.05pp).
  // The band is anchored on the lowest payment, so it does not move with it.
  const low = seed?.plan.ok ? shown(ctx, seed.plan).monthly : null;
  const band = low !== null ? Math.min(budget, Math.ceil(low + Math.max(low * YEARS_BAND, YEARS_BAND_MIN))) : budget;
  const at = yearsAt(ctx, T, seed?.plan.ok ? seed.plan : undefined, band, unlock, guard);
  if (at.plan.ok || !seed) return at;
  const again = yearsAt(ctx, T, seed.plan, budget, unlock, guard);
  if (again.plan.ok) return again;
  return { plan: seed.plan, meta: { finish: T }, spec: seed.spec, cols: ctx.cols.filter((c) => c.years * 12 <= T), ...(guard ? { guard } : {}) };
}

/**
 * For a years goal that cannot shorten by a year at no extra cost: the debt
 * that holds today's end, and the lowest payment that would end everything a
 * year sooner without paying more in total (one solve, no ceiling). r06: a
 * ₪797k interest-only balloon holds the end, and no +10% reaches a year. When
 * no payment does it, the debts are cheaper than new money (L20, L41): the note
 * gives the two rates and the move that shortens the mortgage at their price.
 *
 * The note states what the verdict used (audit 3 R6: L14 read no-gain while its
 * note said a year took ₪3,345, under its ₪3,526 ceiling). The figure is the
 * lowest payment of a mix under the verdict's own rules but the ceiling: the
 * debts it held (CHEAP_KEEP), no more paid in total on the rows as the board
 * prices them. When it sits under the answer's ceiling, the note names the rule
 * that refused it: the five-year guard the answer holds, broken by that mix in a
 * stress economy, and the stretch rule (a payment above today's is taken only
 * when it ends the debt a year sooner than today's payment can).
 */
function yearsWhatItTakes(ctx: Ctx, refMonths: number, ceiling: number, solved?: Solved): string {
  const T = refMonths - MATERIAL.months;
  if (!(T > 0)) return "";
  const last = [...ctx.debts].filter((d) => !d.forced).sort((a, b) => b.months - a.months || b.balance - a.balance)[0];
  const unlock = eligibilityIds(ctx);
  const spec = specFor(ctx, { wMonthly: 1, wCost: 1e-3, lambda: 0, budget: null, finish: T, ...yearsCaps(ctx), ...(unlock.length ? { unlock } : {}) });
  const solveIt = () => solveTerms(ctx.debts, ctx.cols.filter((c) => c.years * 12 <= T), { ...spec, hold: ctx.base.hold });
  const p = solved?.spec ? withHold(ctx, solved.spec.hold, solveIt) : solveIt();
  const holder = last ? ` את המועד קובע ${last.label} של ${nis(last.balance)}${last.interestOnly ? " בריבית בלבד" : ""}, שנגמר בעוד ${yrs(last.months)}.` : "";
  // "Without paying more in total" on the rows themselves, the verdict's own test.
  const need = p.ok && costsNoMore(ctx, p) ? shown(ctx, p).monthly : null;
  let refused = "";
  if (need !== null && need <= ceiling + 0.5) {
    const g = solved?.guard;
    const book = bookOf(rowsOf(ctx, p).rows, ctx.input, ctx.f);
    if (g?.kind && !guardHolds(book, g))
      refused += `, אבל בתרחיש לחץ ההחזר שלו עולה בחמש השנים הקרובות עד ${nis(Math.max(...peak5Of(book)))}, מעל ${g.kind === 2 ? "מה שהתמהיל של היום היה מגיע אליו" : `התקרה של ${nis(ceiling)}`}`;
    const free = solved?.meta?.freeCeiling;
    if (typeof free === "number" && need > free + 0.5) {
      const today = solved?.meta?.freeToday;
      refused += `${refused ? ", ו" : ", "}בלי מגבלת חמש השנים התקרה היא ${nis(free)}: תקרה גבוהה יותר נלקחת רק כשהיא מקצרת את החוב בשנה לפחות יותר מההחזר של היום${typeof today === "number" ? `, שבו הוא נגמר בעוד ${yrs(today)}` : ""}`;
    }
  }
  const takes = need !== null ? ` קיצור של שנה, ל-${yrs(T)}, בלי לשלם יותר בסך הכול, מחייב החזר של ${nis(need)} בחודש${need > ceiling + 0.5 ? `, מעל התקרה של ${nis(ceiling)}` : refused}.` : "";
  return `${holder}${takes}${cheaperThanNewMoney(ctx, need === null)}`;
}

/**
 * Why no refinance shortens the debt without paying more: the debts it could
 * refinance cost less than new money for the same tracks (balance-weighted,
 * today's effective rate against this client's price for new money), so a
 * shorter term at the dearer price pays more in total. A partial early
 * repayment of the existing tracks shortens the mortgage at their own rate.
 * Without that, and when no payment shortens it at all (`none`), one sentence
 * says there is no such refinance.
 */
function cheaperThanNewMoney(ctx: Ctx, none = true): string {
  let w = 0;
  let own = 0;
  let mkt = 0;
  for (const d of ctx.debts) {
    if (d.lock || d.forced || !(d.rate > 0)) continue;
    const m = marketRateFor(ctx, d);
    if (m === null) continue;
    w += d.balance;
    own += d.balance * ownCost(d, effectiveRate(ctx, d)).rate;
    mkt += d.balance * m;
  }
  const what = ctx.debts.some((d) => d.group === "mortgage") ? "המשכנתא" : "החוב";
  if (w > 0 && mkt / w > own / w + 0.05)
    return ` המסלולים הקיימים, בריבית ממוצעת של ${(own / w).toFixed(2)}%, זולים מכסף חדש לאותם מסלולים (${(mkt / w).toFixed(2)}%), ולכן מחזור שמקצר את ${what} מייקר את סך התשלומים או מחייב החזר גבוה בהרבה. פירעון מוקדם חלקי של המסלולים הקיימים מקצר את ${what} בלי המחיר הזה.`;
  return none ? ` גם בהחזר גבוה יותר אין מחזור שמקצר את ${what} בשנה בלי לשלם יותר בסך הכול.` : "";
}

/** קיצור שנים's band over the lowest payment that reaches the earliest end (see yearsAtFrom). */
const YEARS_BAND = 0.01;
const YEARS_BAND_MIN = 100;

/** The cheapest (λ = 0.35) mix within budget whose last payment is by month T, under the goal's guard. */
function yearsAt(ctx: Ctx, T: number, start?: Plan, budget: number = ctx.base.budget ?? ctx.budget, unlock: string[] = [], guard?: Guard): Solved {
  const cols = ctx.cols.filter((c) => c.years * 12 <= T);
  const peakCap = guard?.kind ? capOf(guard) : null;
  const spec = specFor(ctx, { wMonthly: 0, wCost: 1, lambda: lambdaOf(ctx, "years"), budget, finish: T, peakCap, ...yearsCaps(ctx), ...(unlock.length ? { unlock } : {}) });
  // A start from another spec (the search's lowest payment, another goal's mix) is re-priced under this one.
  const from = start ? restart(ctx, start, spec, cols) : undefined;
  const plan =
    peakCap !== null
      ? solveGuarded(ctx, spec, POOL, undefined, from, ctx.debts, cols)
      : from
        ? solveTermsRaw(ctx.debts, cols, spec, POOL, from)
        : solveTerms(ctx.debts, cols, spec);
  if (peakCap !== null && plan.ok && !start) addToPool(plan, cols);
  return { plan, meta: { finish: T }, spec, cols, ...(guard ? { guard } : {}) };
}

/**
 * מאוזן — payment relief and total saving in equal measure: the
 * Kalai–Smorodinsky point between the two, under balanced's own rules (the
 * relief budget, the five-year payment guard, the PV cap, and the typed
 * read-out never above the reference's total).
 *
 *   R  the free relief: the most relief that pays no more in total than the
 *      reference (forecast AND typed read-out);
 *   S  the most forecast saving the relief budget allows (the cheapest mix).
 *
 * Balanced is the largest t with relief ≥ t·R and saving ≥ t·S, and at that t
 * the cheapest risk-weighted mix (λ = 0.5) inside the two caps. On a concave
 * frontier t ≥ ½: at least half the free relief AND at least half the most
 * saving. The most free relief alone, capped half-way to the lowest payment,
 * offers relief with nothing saved where ₪102,695 can be (L42: −₪462 a
 * month, ₪56 saved) and refuses real savings for want of relief
 * (L11: −₪104,831 in the forecast at −₪2 a month).
 *
 * t is read off the frontier g(m) = the least forecast total paid at a payment
 * of m, each probe solved cold (a start from the previous probe stayed in its
 * neighbourhood and read 10 to 25 points less saving on r01): the first probe
 * where the chord between the two anchors crosses relief/R = saving/S, then
 * regula falsi on the bracket, at most BALANCED_PROBES, stopping when the two
 * shares are within BALANCED_TOL of each other. Every probe payment is a
 * continuous function of the anchors, so the answer moves with the inputs.
 *
 * Degenerate cases: R below MATERIAL.monthly → the saving anchor is the answer;
 * S below MATERIAL.cost → the relief anchor (the free relief, then the cheapest
 * mix at its payment); both → the relief anchor, which reads "no-gain".
 */
const BALANCED_PROBES = 3;
const BALANCED_TOL = 0.03;
/** A probe reads the frontier's shape; the final answer (box) gets the full search with the best probe as a seed. */
const BALANCED_PROBE_ROUNDS = 2;

/**
 * A plan's relief and saving against the reference, as the solver states them:
 * relief on the budget row (the payment plus the read-out's rounding room per
 * opened tranche, solve.ts ROUNDING) and saving on the forecast total-paid row,
 * so a cap set from them holds the plan they came from.
 */
function frontierPoint(ctx: Ctx, plan: Plan, cols: Column[]): { relief: number; saving: number } {
  const byKey = new Map(cols.map((c) => [c.key, c]));
  const refi = new Set(plan.refinance);
  let monthly = 0;
  let paid = 0;
  let open = 0;
  for (const d of ctx.debts)
    if (!refi.has(d.id)) {
      monthly += d.monthly;
      paid += d.paid[0];
    }
  for (const [k, a] of Object.entries(plan.amounts)) {
    const c = byKey.get(k);
    if (!c) continue;
    monthly += c.monthly * a;
    paid += c.paid[0] * a;
    open++;
  }
  return { relief: ctx.ref.monthly - monthly - ROUNDING * open, saving: ctx.ref.paid - paid };
}

const seedOf = (p: Plan, cols: Column[]): Seed => ({ refinance: p.refinance.slice().sort(), terms: termsOf(p, cols) });

/**
 * A solve under the five-year payment guard (peakCap), which rarely binds: the
 * unguarded optimum first, kept when it holds the guard at the same objective
 * (the guard only removes mixes, so it is then the guarded optimum too); else
 * the guarded search. The guard's 50 rows are what make the MILP hard: r01+r02's
 * free-relief anchor took 325 ms guarded (its first MILP at the node cap) and
 * 16 ms unguarded, the same answer. solvePayment does the same.
 */
function solveGuarded(ctx: Ctx, spec: Spec, seeds: Seed[] = POOL, rounds?: number, start?: Plan, debts: SolverDebt[] = ctx.debts, cols: Column[] = ctx.cols): Plan {
  if (spec.peakCap == null) return solveTermsRaw(debts, cols, spec, seeds, start, rounds);
  const free = solveTermsRaw(debts, cols, { ...spec, peakCap: null }, seeds, start, rounds);
  if (free.ok) {
    const keys = new Set(Object.keys(free.amounts));
    const held = solveOnce(debts, cols.filter((c) => keys.has(c.key)), { ...spec, fixZ: free.refinance });
    if (held.ok && held.objective <= free.objective + 1e-6 * Math.max(1, Math.abs(free.objective))) return held;
  }
  return solveTermsRaw(debts, cols, spec, seeds, start, rounds);
}

/** Today's remaining cost under the forecast (debt due now excluded): what MATERIAL.cost is measured on. */
/**
 * Today's remaining cost, the base of the cost materiality (MATERIAL.cost). Under איחוד הלוואות (scope "loans")
 * the product is the consumer loans, so the base is theirs (forecast paid less balance): a saving of ₪27,171 on
 * r01's ₪246,384 of loans at 6–14% was refused against 2% of the whole household's cost, mortgage included
 * (₪39,681), which the איחוד does not touch.
 */
const todayCostOf = (ctx: Ctx) =>
  ctx.input.scope === "loans"
    ? sum(ctx.debts.filter((d) => d.group === "loan" && !d.due && !d.lock).map((d) => Math.max(0, d.paid[0] - d.balance)))
    : ctx.today.paid[0] - sum(ctx.debts.filter((d) => !d.due).map((d) => d.balance));

/**
 * The solves hold "pays no more than the reference" at the reference's own
 * totals, and the gate in proposalOf allows the neutral residue above them
 * (rules.ts MATERIAL.neutral): the cap is the aim, inside the gate by the
 * residue the ₪1,000 rounding of the tranches leaves. With no residue allowed,
 * that rounding pushes the board's figures over the caps by tens to hundreds of
 * shekels (audit W2: L44 own-bank typed +₪75 on an ₪878 relief, L12 +₪145, L46
 * +₪252, L05 +₪91), refuses the answer and flips its status on a 0.05-point
 * price change (L02, L16, L18, L43, L44). A cap further below the reference's
 * totals would remove real answers: the typed read-out often cannot fall ₪250
 * under today's while the forecast saves ₪22k–₪105k (L07, L11).
 */
/**
 * מאוזן at the strongest five-year guard that gives it an OFFER. The tier loop below takes the first guard any mix
 * can hold; when the answer there fails the offer test (its gates, or the guard between the solver's samples), the
 * next tier is searched, and its answer stands only when it is offered (seed 4242 F28: the absolute guard's best,
 * ₪263,661 saved, pays its ₪3,108 back in 128 months and reads no-gain; under the relative guard ₪292,846 is saved
 * and back in 120). The proposal states the guard it holds, as it does for every goal.
 */
function solveBalanced(ctx: Ctx, extra: Partial<Spec> = {}, fromGuard?: Guard["kind"]): Solved {
  const first = solveBalancedAt(ctx, extra, fromGuard);
  const k = first.guard?.kind;
  if (!k) return first;
  const offered = (sv: Solved) => sv.plan.ok && quickJudge(ctx, "balanced", sv).status === "ok" && (!sv.guard?.kind || rowsHold(ctx, sv.plan, sv.guard));
  if (offered(first)) {
    // The strongest tier's offer against the next tier's, weighed as losesTo weighs answers across tiers: the
    // absolute guard narrows the frontier (r02: ₪226k of saving at most under it, ₪628k under the relative guard),
    // and its balance point can give up more saving than its extra relief is worth at the owner's price.
    if (k !== 1) return first;
    const next = solveBalanced(ctx, extra, 2);
    if (next.guard?.kind === k || !offered(next)) return first;
    const w = (sv: Solved) => balancedWorth(bookOf(rowsOf(ctx, sv.plan).rows, ctx.input, ctx.f));
    const tol = SLIVER_GIVE.monthly(ctx.ref.monthly) + MATERIAL.neutral(ctx.ref.paid) / RELIEF_PRICE_MAX;
    return w(next) < w(first) - tol ? next : first;
  }
  // A guard broken only between the solver's sample months is repaired at the same tier (holdGuard, as proposalOf
  // does) before a weaker tier is searched: r02 at balance ×1.01 broke the absolute guard between samples and fell
  // to the relative tier, at ×1.00 it held, and the answer flipped between the two structures on a 1% change.
  if (first.plan.ok && quickJudge(ctx, "balanced", first).status === "ok") {
    const fixed = holdGuard(ctx, first, first.guard!);
    if (fixed && offered(fixed)) return fixed;
  }
  const next = solveBalanced(ctx, extra, k === 1 ? 2 : 0);
  return next.guard?.kind !== k && offered(next) ? next : first;
}
function solveBalancedAt(ctx: Ctx, extra: Partial<Spec> = {}, fromGuard?: Guard["kind"]): Solved {
  const B = reliefBudget(ctx);
  const budget = Math.min(ctx.base.budget ?? B, B);
  const M0 = ctx.ref.monthly;
  const P0 = ctx.ref.paid;
  const rules: Partial<Spec> = { peakCap: M0, typedPaidCap: ctx.ref.typedPaid, ...pvCapOf(ctx, "balanced"), ...extra };
  const cheapestAt = (m: number) => specFor(ctx, { wMonthly: 0, wCost: 1, lambda: 0, budget: Math.min(budget, m), ...rules });
  let sSpec: Spec = cheapestAt(budget);
  let sPlan: Plan = { ok: false, status: "x", refinance: [], amounts: {}, objective: NaN, setupHousing: 0, setupAp: 0 };
  let rSpec: Spec = sSpec;
  let rPlan: Plan = sPlan;
  // The five-year guard compares with today's payment, and today's own mix can
  // break it (CPI-linked or prime rows rise in the stress economies: L11, 81%
  // linked; L07). Then the relative guard holds instead (Guard), and when no mix
  // holds even that the anchors are solved without one and the proposal says so.
  let guard: Guard = { kind: 0, caps: ECON.map(() => M0) };
  // (A re-solve under the gates starts at the guard its first answer held: the stronger ones already had no anchor.)
  const rank = (k: Guard["kind"]) => (k === 1 ? 0 : k === 2 ? 1 : 2);
  for (const g of [...guardTiers(ctx, M0), guard].filter((x) => fromGuard === undefined || rank(x.kind) >= rank(fromGuard))) {
    rules.peakCap = g.kind ? capOf(g) : null;
    sSpec = cheapestAt(budget);
    sPlan = solveGuarded(ctx, sSpec);
    rSpec = specFor(ctx, { wMonthly: 1, wCost: 1e-3, lambda: 0, budget, paidCap: P0, ...rules });
    rPlan = solveGuarded(ctx, rSpec);
    // The relief anchor's mix meets every constraint of the saving anchor's problem (the same budget and rules, no
    // cap on the total), so a saving anchor with no answer beside it is the search's miss, retried from that mix:
    // r01+r02 מחזור ואיחוד יחד at balance ×1.01 lost its saving anchor under the absolute guard, read "relief only"
    // and offered ₪6,098 a month for ₪1M more paid than the ₪3,670 and ₪949k saved at ×1.00.
    if (!sPlan.ok && rPlan.ok) sPlan = solveGuarded(ctx, sSpec, POOL, undefined, restart(ctx, rPlan, sSpec, ctx.cols));
    guard = g;
    if (sPlan.ok || rPlan.ok) break;
  }
  const at = (p: Plan) => frontierPoint(ctx, p, ctx.cols);
  const R = rPlan.ok ? Math.max(0, at(rPlan).relief) : 0;
  const S = sPlan.ok ? Math.max(0, at(sPlan).saving) : 0;
  const materialR = R >= MATERIAL.monthly(M0);
  const materialS = S >= MATERIAL.cost(todayCostOf(ctx));
  const anchors = { reliefMax: R, savingMax: S, guard: guard.kind };
  // An offer as the proposal will read it: the goal's gates, and the guard on the rows of every month 1–60 (the
  // solver holds it at sample months; a mix that breaks it between them is repaired in proposalOf, and the repair
  // can cost the gain: out-of-sample F25, ₪10,861 offered, repaired to ₪10,904 and "no-gain").
  const give = 0.5 * MATERIAL.cost(todayCostOf(ctx));
  const offers = (sv: Solved) => sv.plan.ok && quickJudge(ctx, "balanced", sv).status === "ok" && (!guard.kind || rowsHold(ctx, sv.plan, guard));
  // A candidate that passes the gates but breaks the guard between the samples, repaired first (holdGuard, as the
  // proposal would), then judged.
  const held = (sv: Solved): Solved => {
    if (!guard.kind || !sv.plan.ok || offers(sv) || quickJudge(ctx, "balanced", sv).status !== "ok") return sv;
    const h = holdGuard(ctx, { ...sv, guard }, guard);
    return h && offers(h) ? h : sv;
  };
  // The cheapest risk-weighted mix with at least `relief` and at least `saving`,
  // started from the mix known to hold both caps (the box is a small region
  // around it: a cold search cost r01+r02 under a typical profile 1.2 s more for
  // the same answer).
  const box = (relief: number, saving: number, from: Plan[], mode: string, debts: SolverDebt[] = ctx.debts, cols: Column[] = ctx.cols): Solved => {
    const spec = costSpec(ctx, "balanced", { budget: Math.min(budget, M0 - relief + 0.01), paidCap: Math.min(P0 - saving + 0.5, P0), ...rules });
    // The starts re-priced under the box's own objective (restart). A probe is
    // solved for the cheapest FORECAST (λ 0); carried in as it is, its objective
    // is lower than any risk-weighted one, so the search below and the polish in
    // runGoals kept it as unbeatable and the box never moved off the probe
    // (audit 3 F1, F3, F4: r01 ₪44,024, r04 ₪45,045, r01+r02 typical ₪172,636 of
    // saving left at the same relief).
    const starts = from.map((x) => restart(ctx, x, spec, ctx.cols)).filter((x): x is Plan => !!x?.ok);
    const p = solveGuarded(ctx, spec, [...POOL, ...from.map((x) => seedOf(x, ctx.cols))], undefined, starts[0] ?? from[0], debts, cols);
    const bestStart = starts.reduce<Plan | undefined>((b, x) => (!b || x.objective < b.objective ? x : b), undefined);
    const plan = p.ok && (!bestStart || p.objective <= bestStart.objective + 1e-9) ? p : bestStart ?? (p.ok ? p : from[0]);
    if (plan.ok) addToPool(plan, ctx.cols);
    return { plan, meta: { ...anchors, mode }, spec, cols: ctx.cols, guard };
  };
  if (!rPlan.ok && !sPlan.ok) {
    // Nothing meets the rules with a relief or a saving: the cheapest mix within
    // the relief budget stands in, and reads "no-gain" unless it happens to gain.
    const spec = costSpec(ctx, "balanced", { budget, ...extra });
    return { plan: solveTerms(ctx.debts, ctx.cols, spec), meta: { ...anchors, mode: "none" }, spec, cols: ctx.cols, guard };
  }
  if (!materialR && materialS && sPlan.ok) {
    addToPool(sPlan, ctx.cols);
    const sv0: Solved = { plan: sPlan, meta: { ...anchors, mode: "saving" }, spec: sSpec, cols: ctx.cols, guard };
    // The saving anchor is held to the offer test like every other answer: its guard on every month 1–60 and the
    // gates. Unchecked, a mix that broke the guard between the solver's samples went to the read-out, whose repair
    // spent its gain (out-of-sample audit 2026-12-02, seed 2027 F25: ₪10,246 saved, repaired to ₪3,358 and
    // "no-gain", where ₪11,963 at ₪308 a month less held every rule). Repaired first; then the cheapest risk-weighted
    // mix within half a materiality of the anchor's saving, at no relief and at the relief the anchor search found.
    if (offers(sv0)) return sv0;
    const h0 = held(sv0);
    if (offers(h0)) return h0;
    for (const rel of rPlan.ok ? [0, R] : [0]) {
      const bx = held(box(rel, Math.max(0, S - give), rPlan.ok ? [sPlan, rPlan] : [sPlan], "saving"));
      if (offers(bx)) return bx;
    }
    return sv0;
  }
  if (!materialS || !sPlan.ok || !materialR) {
    if (!rPlan.ok) return { plan: sPlan, meta: { ...anchors, mode: "none" }, spec: sSpec, cols: ctx.cols, guard };
    const atR = held(box(R, 0, [rPlan], materialR ? "relief" : "none"));
    if (offers(atR)) return atR;
    // The most relief can fail the gates where a smaller, still material relief passes them (audit 2026-12-02,
    // L16: ₪220 a month whose costs never came back, where ₪202 also saves ₪6,486), and the relief anchor's own
    // search can stop under the bar where a material relief at no cost exists (L31: ₪132 found, ₪150 reached).
    // The cheapest mix at the least material relief (₪5 over the bar: tranches round to ₪1,000), when it passes.
    // (Over the bar by ₪5, then ₪2, then ₪0.5: L31's material relief sits at the bar itself.)
    for (const over of [5, 2, 0.5]) {
      const low = held(box(MATERIAL.monthly(M0) + over, 0, [rPlan, atR.plan], "relief"));
      if (offers(low)) return low;
    }
    return atR;
  }
  // Both anchors material: the frontier search. Shares f = relief/R, s = saving/S;
  // `a` keeps s ≥ f (the saving side), `b` keeps f ≥ s (the relief side).
  type Pt = { plan: Plan; f: number; s: number };
  const pt = (p: Plan): Pt => {
    const x = at(p);
    return { plan: p, f: x.relief / R, s: x.saving / S };
  };
  const tOf = (x: Pt) => Math.min(x.f, x.s);
  // Between the two anchors a debt both of them refinance is refinanced, and one
  // both keep is kept: the probes and the box decide only the debts the anchors
  // disagree on. On a consolidating file (r01 with a property value, 25 debts)
  // that is the difference between 25 binaries per probe and a handful.
  const between: SolverDebt[] = ctx.debts.map((d) => {
    const inS = sPlan.refinance.includes(d.id);
    const inR = rPlan.refinance.includes(d.id);
    return inS && inR ? { ...d, forced: true } : !inS && !inR && !d.forced ? { ...d, lock: d.lock ?? "kept by both anchors" } : d;
  });
  // And the new money between them: each track either anchor uses, at terms from
  // the shorter anchor's to the longer's (±3 years), plus every other track of the
  // segments they open at those terms. A probe's first MILP then runs on a
  // fraction of the grid (r02 typical: 93 columns, 98 ms a probe).
  const span = new Map<string, [number, number]>();
  for (const p of [sPlan, rPlan])
    for (const k of Object.keys(p.amounts)) {
      const [track, seg, y] = k.split("|");
      const f = `${track}|${seg}`;
      const [lo, hi] = span.get(f) ?? [Infinity, -Infinity];
      span.set(f, [Math.min(lo, Number(y)), Math.max(hi, Number(y))]);
      const any = `*|${seg}`;
      const [alo, ahi] = span.get(any) ?? [Infinity, -Infinity];
      span.set(any, [Math.min(alo, Number(y)), Math.max(ahi, Number(y))]);
    }
  const near = ctx.cols.filter((c) => {
    const r = span.get(`${famOf(c)}`) ?? span.get(`*|${c.segment}`);
    return !!r && c.years >= r[0] - 3 && c.years <= r[1] + 3;
  });
  let a = pt(sPlan);
  let b = pt(rPlan);
  let best = tOf(a) >= tOf(b) ? a : b;
  for (let k = 0; k < BALANCED_PROBES; k++) {
    const ga = a.s - a.f;
    const gb = b.s - b.f;
    if (!(ga > 0) || !(gb < 0)) break;
    const u = ga / (ga - gb);
    const f = a.f + u * (b.f - a.f);
    // Restricted to what lies between the anchors, and on the whole problem when
    // that restriction has no mix (fuzz Z381: t fell to 0.03 when the first probe failed).
    let p = solveGuarded(ctx, cheapestAt(M0 - f * R), POOL, BALANCED_PROBE_ROUNDS, undefined, between, near);
    if (!p.ok) p = solveGuarded(ctx, cheapestAt(M0 - f * R), POOL, BALANCED_PROBE_ROUNDS);
    if (!p.ok) break;
    const q = pt(p);
    if (tOf(q) > tOf(best)) best = q;
    if (Math.abs(q.s - q.f) <= BALANCED_TOL) break;
    if (q.s >= q.f) a = q;
    else b = q;
  }
  // THE POINT AS ONE PROBLEM: the largest balance between the anchors (solve.ts balanceT), beside the probes'. They
  // interpolate a relief and ask for the cheapest mix at it; across whole-year terms that can return the same endpoint
  // again and again (Astra review F2, 2026-12-12: 23 years at t 0.22 where 22 years held 0.58 and every rule, on a
  // one-track bound; L34, L43 under all קל"צ ₪14k-22k of saving). Taken only where it balances higher by more than
  // the probes' own tolerance (BALANCED_TOL): within it the two are equally balanced, and the box at a point a hair
  // higher could buy that hair with the worst economy (verification 2026-12-12, L45: +₪4,104 for ₪86k worse there).
  if (tOf(best) < 1 - BALANCED_TOL) {
    const tSpec = specFor(ctx, { wMonthly: 0, wCost: 0, lambda: 0, budget, ...rules, balanceT: { R, S, M0, P0 } });
    let p = solveGuarded(ctx, tSpec, [...POOL, seedOf(best.plan, ctx.cols)], BALANCED_PROBE_ROUNDS, undefined, between, near);
    if (!p.ok) p = solveGuarded(ctx, tSpec, [...POOL, seedOf(best.plan, ctx.cols)], BALANCED_PROBE_ROUNDS);
    if (p.ok) {
      const q = pt(p);
      if (tOf(q) > tOf(best) + BALANCED_TOL) best = q;
    }
  }
  // THE POINT, refined on the whole problem. The probes run between the anchors
  // on two rounds; at the point they found, the most forecast saving at the same
  // relief is searched again with every debt free, every term on the grid, and
  // the other goals' answers and the Bank of Israel's uniform baskets as starts
  // (audit 3: r01 ₪44,024 and r04 ₪45,045 more saving at the same relief lay
  // outside the anchors' region, keeping a debt both anchors move or at terms
  // more than three years off theirs; on r04 basket 1, all קל"צ at 21 years,
  // gave more relief and more saving than the answer).
  const refine = (q: Pt): Pt => {
    const spec = cheapestAt(M0 - q.f * R);
    const start = restart(ctx, q.plan, spec, ctx.cols);
    const p = solveGuarded(ctx, spec, [...POOL, seedOf(q.plan, ctx.cols), ...basketSeeds(ctx, q.plan)], undefined, start, ctx.debts, ctx.cols);
    const r = p.ok ? pt(p) : null;
    return r && r.s > q.s && r.f >= q.f - 1e-9 ? r : q;
  };
  const point = refine(best);
  const t = tOf(point);
  // The box: the cheapest risk-weighted mix (λ 0.5) at the point's relief and,
  // within half the materiality of a saving, its saving: never less relief or
  // materially less saving than the point it improves, a better worst economy
  // where one is to be had.
  const at0 = held(box(point.f * R, Math.max(t * S, point.s * S - give), [point.plan, best.plan], "both"));
  // ALONG THE FRONTIER WHEN A GATE REFUSES THE POINT. The balance point's relief can need costs that never pay
  // back in time (out-of-sample audit 2026-12-02: households whose point failed break-even at 155-168 months
  // while points nearer the saving end passed, saving ₪77k-82k). Toward the saving end, a quarter of the relief at a
  // time, the first point that passes is the answer; at the end, the saving anchor itself (a saving at no
  // higher a payment is a מאוזן offer). Only when none passes does the point stand, and read "no-gain".
  if (offers(at0)) return at0;
  // At each step the saving is measured from the most forecast saving at THAT relief, not from the refused
  // point's: less relief frees saving, and the box (risk-weighted) may give up only half a materiality of it
  // (out-of-sample audit 2026-12-02, seed 2027: F8 and F10 kept ₪20k-30k of saving on the table at 75% of the
  // relief, held to the refused point's saving).
  for (const keep of [0.75, 0.5, 0.25]) {
    const f = point.f * keep;
    const spec = cheapestAt(M0 - f * R);
    const start = restart(ctx, point.plan, spec, ctx.cols) ?? undefined;
    const top = solveGuarded(ctx, spec, [...POOL, seedOf(point.plan, ctx.cols), seedOf(sPlan, ctx.cols), ...basketSeeds(ctx, point.plan)], undefined, start, ctx.debts, ctx.cols);
    const q = top.ok ? pt(top) : null;
    const floor = Math.max(0, (q && q.f >= f - 1e-9 ? Math.max(q.s, point.s) : point.s) * S - give);
    const sv = held(box(f * R, floor, q && q.f >= f - 1e-9 ? [top, point.plan, sPlan] : [point.plan, sPlan], "both"));
    if (offers(sv)) return sv;
    // The top saving can itself fail a gate where less of it passes: the step as it was.
    const old = Math.max(0, point.s * S - give);
    if (floor > old + 1) {
      const sv2 = held(box(f * R, old, [point.plan, sPlan], "both"));
      if (offers(sv2)) return sv2;
    }
  }
  const sav: Solved = held({ plan: sPlan, meta: { ...anchors, mode: "saving" }, spec: sSpec, cols: ctx.cols, guard });
  return offers(sav) ? sav : at0;
}

/**
 * The Bank of Israel's three uniform baskets (all קל"צ; ⅓ קל"צ ⅓ פריים ⅓ מ"צ; ½ קל"צ
 * ½ פריים) as search starts on a plan's own debts: the housing money on the
 * basket's tracks at the plan's weighted term, three years either side and every
 * five years, the all-purpose money on the plan's own terms. Each start is
 * re-solved under the goal's spec (solve.ts seeds), so its amounts follow the
 * rules, not the basket's thirds.
 */
function basketSeeds(ctx: Ctx, plan: Plan): Seed[] {
  if (!plan.ok) return [];
  const housing = Object.entries(plan.amounts).filter(([k]) => k.split("|")[1] === "housing");
  const N = sum(housing.map(([, a]) => a));
  if (!(N > 0)) return [];
  const avg = Math.round(sum(housing.map(([k, a]) => a * Number(k.split("|")[2]))) / N);
  const ap: Record<string, number> = {};
  for (const [f, y] of Object.entries(termsOf(plan, ctx.cols))) if (f.endsWith("|allPurpose")) ap[f] = y;
  const keys = new Set(ctx.cols.map((c) => c.key));
  const years = Array.from(new Set([avg - 3, avg, avg + 3, 10, 15, 20, 25, 30])).filter((y) => y >= MIN_YEARS.prime && y <= ctx.maxYears);
  const out: Seed[] = [];
  for (const y of years)
    for (const tracks of [["klz"], ["klz", "prime", "mz"], ["klz", "prime"]] as TrackKey[][]) {
      const terms: Record<string, number> = { ...ap };
      for (const tr of tracks) {
        const yy = Math.max(MIN_YEARS[tr], y);
        if (keys.has(`${tr}|housing|${yy}`)) terms[`${tr}|housing`] = yy;
      }
      out.push({ refinance: plan.refinance.slice().sort(), terms });
    }
  return out;
}

/**
 * Relief is measured from today's payment (the reference): a budget the advisor
 * set ABOVE it is room the client can carry, not relief, so the two relief goals
 * (balanced, consolidate) are solved at the budget they would have had by default.
 */
function reliefBudget(ctx: Ctx): number {
  const given = ctx.input.profile.budget;
  return given && given > ctx.ref.monthly ? ctx.ref.monthly + (ctx.ref.due > 0 ? 3 : 0) : ctx.budget;
}

/** The monthly ceiling a goal was held to: years its own (today's, or up to YEARS_STRETCH more), the relief goals the relief budget, the rest the budget. */
function ceilingOf(ctx: Ctx, goal: GoalId, solved?: Solved): number {
  if (goal === "years" && typeof solved?.meta?.budget === "number") return solved.meta.budget;
  if (goal === "balanced" || goal === "consolidate") return reliefBudget(ctx);
  // (Another goal's mix, solved at today's payment beside a higher typed budget: the typed one is its ceiling. Held to
  // today's payment, a saving of the client's own budget read as no gain. 2026-12-24.)
  if (solved?.meta?.adopted && typeof solved.meta.typedCeiling === "number") return Math.max(ctx.budget, solved.meta.typedCeiling);
  return ctx.budget;
}

/** Does a plan move a debt the goal's spec holds (CHEAP_KEEP)? */
const movesHeld = (plan: Plan, spec?: Spec) => !!spec?.hold?.length && plan.refinance.some((id) => spec.hold!.includes(id));

/** Does a plan repay a debt that is locked for every goal but the one that unlocked it (קיצור שנים, an eligibility loan)? */
function lockedIn(ctx: Ctx, plan: Plan, allowed: string[] = []): boolean {
  return plan.refinance.some((id) => !!ctx.debts.find((d) => d.id === id)?.lock && !allowed.includes(id));
}

/**
 * State-eligibility loans the two goals that measure payment and time may
 * repay: no prepayment fee, only the subsidy is lost. קיצור שנים, when one alone
 * holds the end date; החזר חודשי נמוך, when a short one carries a heavy payment
 * (corpus Z566: kept, it held the lowest payment at ₪20,781 while repaying it
 * reached ₪12,855). The cost goals keep them: subsidised money is cheap.
 */
function eligibilityIds(ctx: Ctx): string[] {
  return ctx.debts.filter((d) => d.zak && !d.forced).map((d) => d.id);
}

function reliefSolve(ctx: Ctx, goal: "balanced" | "consolidate", payMin: number, reach: number, over: Partial<Spec>): Solved {
  const B = reliefBudget(ctx);
  const floor = Math.floor(B - reach * (B - payMin));
  const caps = { paidCap: ctx.ref.paid, typedPaidCap: ctx.ref.typedPaid, ...pvCapOf(ctx, goal) };
  const s1 = specFor(ctx, { wMonthly: 1, wCost: 1e-3, lambda: 0, budget: Math.min(ctx.base.budget ?? B, B), floor, ...caps, ...over });
  const p1 = solveTerms(ctx.debts, ctx.cols, s1);
  if (p1.ok) {
    const P = bookOf(rowsOf(ctx, p1).rows, ctx.input, ctx.f).metrics.monthly;
    const s2 = costSpec(ctx, goal, { budget: P, ...caps, ...over });
    const p2 = solveTermsRaw(ctx.debts, ctx.cols, s2, POOL, p1);
    const plan = p2.ok ? p2 : p1;
    const phi = B > payMin ? (B - P) / (B - payMin) : 0;
    return { plan, meta: { phi, payMin, floor }, spec: p2.ok ? s2 : s1, cols: ctx.cols };
  }
  return { plan: p1, meta: { phi: 0, payMin } };
}

/**
 * A plan's rise as the solver states it: the worst economy's sum of every row's
 * own peak payment over its whole life (an upper bound of the mix's peak there),
 * less the typed month-one payment, ₪ a month.
 */
function riseOf(ctx: Ctx, plan: Plan, cols: Column[]): number {
  const byKey = new Map(cols.map((c) => [c.key, c]));
  const refi = new Set(plan.refinance);
  let m1 = 0;
  const P = ECON.map(() => 0);
  for (const d of ctx.debts)
    if (!refi.has(d.id)) {
      m1 += d.monthly;
      d.peak.forEach((x, k) => (P[k] += x));
    }
  for (const [key, a] of Object.entries(plan.amounts)) {
    const c = byKey.get(key);
    if (!c) continue;
    m1 += c.monthly * a;
    c.peak.forEach((x, k) => (P[k] += x * a));
  }
  return Math.max(...P) - m1;
}

/**
 * יציבות מרבית is a promise the client can read: in the worst economy, over the
 * whole life, the payment never rises more than MATERIAL.monthly of the mix's
 * OWN month one (3%, ₪150 at least) above that month one. The answer is the
 * cheapest risk-weighted mix (λ = LAMBDA.stable) under the goal's rules that
 * keeps it, measured on the TRUE peak (the peak of the summed payments, per
 * economy); only where no mix keeps it (debts it must keep, the budget) the
 * least excess over it, then the cheapest within STABLE_BAND of that excess.
 * Against its own month one, stretching a variable debt buys nothing. History:
 * measured in worst-economy cost (round 6) stability took 42–62% prime for
 * 2016–2020 originations and a realised peak of 1.13–1.14 times month one;
 * measured as the least shekel rise (wave 2) it bought the last shekel at any
 * price the test against today allowed (L44 −₪119,292 with ₪416k of 30-year
 * prime; L16 +₪32,798 at 360 months); priced at the margin against the cheaper
 * candidate it went back to 30% prime and 1.12 (wave 3, not kept).
 */
/**
 * Stability's spec; `slack`, room in its budget row (Spec.budgetSlack). The board
 * reads the budget as met at month one ≤ budget + ₪0.5 (the gates, proposalOf's
 * repair); the solve's row keeps ROUNDING (₪0.6) a tranche of room for the
 * read-out's rounding, so a mix the board reads AT the budget is out of its reach
 * (regress: L05, all קל"צ over 16 years read ₪5,261 against ₪5,261, keeping the
 * promise ₪11,391 cheaper). STABLE_SLACK lets a one-tranche mix sit up to ₪0.5
 * over in the row; a candidate solved with it is kept only as its rows read
 * within the budget + ₪0.5 (solveStableAt, budgetHeld).
 */
const STABLE_SLACK = 0.5 + ROUNDING;
function stableSpec(ctx: Ctx, over: Partial<Spec>, slack = 0): Spec {
  const s = costSpec(ctx, "stable", over);
  return s.budget != null && slack > 0 ? { ...s, budgetSlack: slack } : s;
}

/**
 * יציבות מרבית. Solved as the budget row has always read it, and again at the
 * budget's edge (STABLE_SLACK) where the answer sits at the budget; the edge
 * answer stands only where it is MATERIALLY better on stability's own measure
 * (stableEdgeWins). Every other goal's search keeps the strict row, so a
 * stability mix within ₪1 of the budget that is not materially better would show
 * a lower cost than the saving goal can reach, and the sheet's own order would
 * then move the saving goal off its own optimum (L13: ₪1,588 worse on its
 * objective, for a stability mix ₪1,764 cheaper).
 */
function solveStable(ctx: Ctx, extra: Partial<Spec> = {}, others: Plan[] = []): Solved {
  const strict = solveStableAt(ctx, extra, others, 0);
  const cap = costSpec(ctx, "stable", extra).budget;
  if (!strict.plan.ok || cap == null) return strict;
  // Tried wherever a budget caps it, not only when the strict answer sits within ₪3 of it: one term shorter can
  // reach the budget's edge from far under it (Astra review F8, 2026-12-12: 21 years at ₪6,331 under ₪6,510,
  // where 20 years read ₪6,510 on the board and ₪6,510.77 on the row, ₪33,109 cheaper). The edge answer stands
  // only where it is materially better on stability's own measure (stableEdgeWins), as before.
  const edge = solveStableAt(ctx, extra, others, STABLE_SLACK);
  // And never an offer turned into no-gain: the edge mix can be cheaper on the measure and still lower today's worst
  // peak too little to offer (verification 2026-12-12, r03: 9 years at ₪8,821, ₪43 off the worst peak, against the
  // offered 12 years at ₪8,544).
  const offers = (sv: Solved) => sv.plan.ok && quickJudge(ctx, "stable", sv).status === "ok";
  return edge.plan.ok && stableEdgeWins(ctx, edge, strict) && (offers(edge) || !offers(strict)) ? edge : strict;
}

/**
 * A goal that gains nothing from a longer loan, solved inside the age every bank takes (approvals.ts bankAgeAsk) as well
 * as up to the age some approved. The longer menu opens a stronger five-year guard, and the strongest guard with a
 * material answer wins: קיצור שנים ended nine years LATER for having three more years to lend (2026-12-20, 56 years old,
 * 312 months against 204 on the same prices). null where the two ages are one menu. The pool is the caller's own after it.
 */
function atBankAge(ctx: Ctx, solve: (x: Ctx) => Solved): Solved | null {
  const age = ctx.input.profile.age;
  if (!age || ctx.override || ctx.lowest || !isBankVariant(ctx.variant) || ctx.pricing.tier.tier === "nonbank") return null;
  const top = Math.max(MIN_YEARS.prime, Math.floor(APPROVALS.bankAgeAsk - age));
  if (top >= ctx.maxYears) return null;
  const held = POOL;
  POOL = held.slice();
  try {
    return solve({ ...ctx, maxYears: top, apYears: Math.min(top, ctx.apYears), cols: ctx.cols.filter((c) => c.years <= top) });
  } finally {
    POOL = held;
  }
}

/**
 * קיצור שנים inside the age every bank takes (`early`) against the longer menu's answer (`own`): the sooner end is taken
 * where it costs no more, in the forecast and in the worst case, or ends a material step sooner within a material step
 * on the goal's own measure (LAMBDA.years: 65% forecast, 35% worst case), or is the only offer of the two. Otherwise the guarded, cheaper one stands and the sooner end is said on it
 * (review, 2026-12-20: a client of 66, a year sooner for ₪110,542 more and no guard on the payment).
 */
function soonestOf(ctx: Ctx, own: Solved, early: Solved | null): Solved {
  if (!early?.plan.ok) return own;
  if (!own.plan.ok) return early;
  const fig = (sv: Solved) => {
    const book = bookOf(rowsOf(ctx, sv.plan).rows, ctx.input, ctx.f);
    return { end: book.metrics.months, monthly: book.metrics.monthly, paid: book.paid[0], worst: Math.max(...book.paid), held: !!sv.guard?.kind, offer: quickJudge(ctx, "years", sv).status === "ok" };
  };
  const [e, o] = [fig(early), fig(own)];
  if (e.end >= o.end || (o.offer && !e.offer)) return own;
  const step = MATERIAL.cost(todayCostOf(ctx));
  const sooner = o.end - e.end >= MATERIAL.months;
  const J = (x: { paid: number; worst: number }) => (1 - LAMBDA.years) * x.paid + LAMBDA.years * x.worst;
  const taken = (e.offer && !o.offer) || (e.paid <= o.paid + 1 && e.worst <= o.worst + 1) || (sooner && J(e) <= J(o) + step);
  if (taken) return { ...early, meta: { ...(early.meta ?? {}), ...(o.offer && o.held && !e.held ? { heldEnd: o.end, heldMonthly: o.monthly } : {}) } };
  if (!sooner) return own;
  return { ...own, meta: { ...(own.meta ?? {}), soonEnd: e.end, soonMonthly: e.monthly, soonPaid: e.paid - o.paid, soonWorst: e.worst - o.worst, soonBare: o.held && !e.held ? 1 : 0 } };
}

/** The edge answer against the strict one, on stability's own measure: the promise kept, then the risk-weighted cost; where neither keeps it, the worst excess and the cost (each by its materiality). */
function stableEdgeWins(ctx: Ctx, edge: Solved, strict: Solved): boolean {
  const lam = lambdaOf(ctx, "stable");
  const fig = (sv: Solved) => {
    const book = bookOf(rowsOf(ctx, sv.plan).rows, ctx.input, ctx.f);
    const m1 = book.metrics.monthly;
    const excess = Math.max(...lifePeak(book, m1)) - m1 - MATERIAL.monthly(m1);
    return { m1, excess, J: (1 - lam) * book.paid[0] + lam * Math.max(...book.paid) };
  };
  const e = fig(edge);
  const s = fig(strict);
  const matC = MATERIAL.cost(todayCostOf(ctx));
  const matM = MATERIAL.monthly(ctx.ref.monthly);
  const neutral = MATERIAL.neutral(ctx.ref.paid);
  const keepsE = e.excess <= 0.5;
  const keepsS = s.excess <= 0.5;
  if (keepsE !== keepsS) return keepsE;
  if (keepsE) return e.J < s.J - matC;
  // (Where neither keeps it: the selection's own band on the excess, STABLE_BAND, as solveStableAt ranks them.)
  void matM;
  return (e.excess < s.excess - STABLE_BAND(ctx.ref.monthly) && e.J <= s.J + neutral) || (e.J < s.J - matC && e.excess <= s.excess + 0.5);
}

function solveStableAt(ctx: Ctx, extra: Partial<Spec>, others: Plan[], slack: number): Solved {
  const s0 = stableSpec(ctx, { shareCap: false, ...extra }, slack);
  // The promise in the solve: the bound on the peak (every row's own peak summed,
  // at least the true peak) at most month one plus MATERIAL.monthly of it, so a
  // mix the solve returns keeps the promise on its rows.
  const share = MATERIAL.monthly(1e9) / 1e9;
  const floor = MATERIAL.monthly(0);
  const promise: Partial<Spec> = share * ctx.ref.monthly >= floor ? { riseShare: share } : { riseCap: floor };
  const sP: Spec = { ...s0, ...promise };
  // excess: over the promise in the worst economy (what the proposal states, its
  // real worst peak against its own month one); total: summed over the economies.
  type Cand = { sv: Solved; cost: number; m1: number; peak: number; excess: number; total: number };
  // Solved with the budget slack (stableSpec), a mix is kept as it is when its rows read within the budget + ₪0.5;
  // else its amounts are re-solved under the strict row, its debts and tracks held (budgetHeld).
  const cap = s0.budget;
  const budgetHeld = (sv: Solved): Solved | null => {
    if (!sv.plan.ok || cap == null || !slack) return sv;
    if (bookOf(rowsOf(ctx, sv.plan).rows, ctx.input, ctx.f).metrics.monthly <= cap + 0.5) return sv;
    const strict: Spec = { ...(sv.spec ?? s0), budgetSlack: 0 };
    const r = restart(ctx, sv.plan, strict, sv.cols ?? ctx.cols);
    return r ? { ...sv, plan: r, spec: strict } : null;
  };
  const add = (sv: Solved) => {
    const f = budgetHeld(sv);
    if (f?.plan.ok) cands.push(of(f));
  };
  const of = (sv: Solved): Cand => {
    const book = bookOf(rowsOf(ctx, sv.plan).rows, ctx.input, ctx.f);
    const m1 = book.metrics.monthly;
    const peaks = lifePeak(book, m1);
    const over = peaks.map((p) => Math.max(0, p - m1 - MATERIAL.monthly(m1)));
    return { sv, cost: costObjective(ctx, s0, sv.plan, sv.cols ?? ctx.cols), m1, peak: Math.max(...peaks), excess: Math.max(...over), total: sum(over) };
  };
  // The goal's own test against today (judge): the worst peak falls materially.
  const todayPeak = Math.max(...lifePeak(ctx.ref.book ?? ctx.today, refPay(ctx.ref)));
  const fallsEnough = (c: Cand) => todayPeak - c.peak >= MATERIAL.monthly(ctx.ref.monthly);
  const offerOf = (c: Cand) => fallsEnough(c) && quickJudge(ctx, "stable", c.sv).status === "ok";
  const cands: Cand[] = [];
  const sT: Spec = { ...sP, peakTop: todayPeak - MATERIAL.monthly(ctx.ref.monthly) };
  // (At the budget's edge the solves leave the pool alone: it seeds every goal's polish, whose rows are strict.)
  const solve = (s: Spec) => (slack ? solveTermsRaw(ctx.debts, ctx.cols, s, POOL) : solveTerms(ctx.debts, ctx.cols, s));
  for (const s of [sT, sP]) {
    const p = solve(s);
    if (p.ok) add({ plan: p, spec: s, cols: ctx.cols });
  }
  // The other goals' answers, re-solved under stability's rules: on the TRUE
  // peak (the peak of the summed payments) one of them may keep the promise
  // cheaper than the bound lets the solve see.
  for (const p of others) {
    const r = restart(ctx, p, s0, ctx.cols);
    if (r) add({ plan: r, spec: { ...s0, riseCap: riseOf(ctx, r, ctx.cols) }, cols: ctx.cols });
  }
  const cheapest = (xs: Cand[]) => xs.reduce((b, x) => (x.cost < b.cost - 1e-9 ? x : b), xs[0]);
  // The cheapest that keeps the promise AND lowers today's worst peak materially (L08: a 9-year קל"צ, ₪1,359 → ₪743), else the cheapest that keeps it.
  const keeping = (): Solved | null => {
    const kept = cands.filter((c) => c.excess <= 0.5 && Number.isFinite(c.cost));
    if (!kept.length) return null;
    const falls = kept.filter(fallsEnough);
    const best = cheapest(falls.length ? falls : kept);
    // Held to the promise from here on (the polish keeps it on the bound, or on the rows it was solved on).
    const held = best.sv.spec === sP || best.sv.spec === sT || best.sv.spec?.lifeAt ? best.sv.spec : { ...s0, riseCap: Math.max(best.sv.spec?.riseCap ?? 0, riseOf(ctx, best.sv.plan, ctx.cols)) };
    return { ...best.sv, spec: held, meta: { ...(best.sv.meta ?? {}), stablePromise: 1 } };
  };
  const first = keeping();
  if (first) {
    // THE PROMISE ON THE TRUE PEAK, where the bound already keeps it. The bound sums every row's own peak, so a mix
    // that keeps a variable debt reads as breaking the promise when its rows peak in different months; the cheapest
    // mix that keeps it on the peak of the summed payments is searched too, and taken when it keeps it, costs less
    // and stays an offer wherever the bound's answer is one (seed 4242 F31: all three mortgages into קל"צ at
    // ₪1,031,903 risk-weighted, where keeping the 1.23% מ"צ kept the promise, a worst rise of ₪20, ₪10,717 cheaper).
    if (slack) return first;
    const c0 = of(first);
    // (Where the bound's answer lowers today's worst peak materially, so must this one: the ceiling in the search too,
    // started also from the uncapped search's answer, whose structure is the cheaper one: from the bound's answer
    // alone the capped rounds can find nothing.)
    const top = fallsEnough(c0) ? todayPeak - MATERIAL.monthly(ctx.ref.monthly) - 3 : null;
    const free = solveCostAtExcess(ctx, { shareCap: false, ...extra }, first.plan, 0, true, null, true);
    const tries: Solved[] = free ? [free] : [];
    if (top !== null)
      for (const st of [first.plan, ...(free?.plan.ok ? [free.plan] : [])]) {
        const r = solveCostAtExcess(ctx, { shareCap: false, ...extra }, st, 0, true, top, true);
        if (r) tries.push(r);
      }
    let pick: Cand | null = null;
    for (const r of tries) {
      const h = budgetHeld(r);
      if (!h?.plan.ok) continue;
      const c = of(h);
      if (c.excess <= 0.5 && Number.isFinite(c.cost) && c.cost < (pick ?? c0).cost - 1e-6 && (!fallsEnough(c0) || fallsEnough(c)) && (!offerOf(c0) || offerOf(c))) pick = c;
    }
    if (pick) return { ...pick.sv, meta: { ...(pick.sv.meta ?? {}), stablePromise: 1 } };
    return first;
  }
  // No mix keeps it (debts it must keep, the budget): the least excess over the
  // promise in the worst economy, then the cheapest within STABLE_BAND of it,
  // the sum over the economies breaking a tie. The proposal states the worst
  // economy's peak; ranked on the excess summed over the economies, a mix that
  // breaks the promise by more where it matters could win on the others (the
  // offer stated a peak the choice did not minimise).
  const least = solveLeastRise(ctx, extra, slack);
  if (least.plan.ok) add(least);
  // And on the window rows: the least rise there, from the bound's choice, then
  // the cheapest within STABLE_BAND of it (r04: a mix that keeps the promise,
  // where the bound read every mix as breaking it; L10, L44: a lower worst peak).
  const winLeast = slack ? null : solveWindowLeast(ctx, extra, slack, least.plan.ok ? least.plan : undefined);
  if (winLeast?.plan.ok) add(winLeast);
  // Then the cheapest at no higher worst excess than the least found so far, on
  // the TRUE peak (solveCostAtExcess): the least-rise searches are led by bounds
  // and can miss a mix lower on both (r01+r02 typical: ₪65,492 cheaper at ₪63
  // less excess, all קל"צ at 18 and 14 years).
  if (!slack && cands.length) {
    const ok = cands.filter((c) => Number.isFinite(c.excess) && Number.isFinite(c.cost));
    const lead = ok.reduce((b, x) => (x.excess < b.excess || (x.excess === b.excess && x.cost < b.cost) ? x : b), ok[0]);
    if (lead) {
      const p = solveCostAtExcess(ctx, { shareCap: false, ...extra }, lead.sv.plan, Math.max(0, lead.excess));
      if (p) add(p);
      // And the promise itself, on the TRUE peak: the cheapest at no excess at all, from the families of every
      // candidate (audit 2026-12-02: r01's mortgage-only יציבות מרבית kept the promise at ₪11,419 with מל"צ, ק"צ
      // and קל"צ over 30 years, where the bound-led searches read every mix as breaking it).
      if (lead.excess > 0.5) {
        const q = solveCostAtExcess(ctx, { shareCap: false, ...extra }, lead.sv.plan, 0, true);
        if (q) add(q);
        // Where the promise cannot be kept, the least excess is the answer: the same true-peak search at levels
        // under the least found (audit 2026-12-02: r02 at ₪13,381 where ₪12,971 holds at the same forecast cost).
        else {
          for (const f of [0.25, 0.5, 0.75]) {
            const r = solveCostAtExcess(ctx, { shareCap: false, ...extra }, lead.sv.plan, lead.excess * f, true);
            if (r) {
              add(r);
              break;
            }
          }
          // And the goal's own test on the true peak: today's worst peak falling materially at a price the
          // protection allows (audit 2026-12-02, r06: ₪9,107 → ₪8,957 offered as no-gain, under the ₪241 bar,
          // where ₪8,834 holds every rule). At no extra forecast cost first, then at any.
          if (!ok.some((c) => offerOf(c))) {
            const top = todayPeak - MATERIAL.monthly(ctx.ref.monthly) - 3;
            for (const paid of [{ paidCap: ctx.ref.paid }, {}]) {
              const r = solveCostAtExcess(ctx, { shareCap: false, ...extra, ...paid }, lead.sv.plan, 0, true, top);
              if (r) {
                add(r);
                if (offerOf(of(r))) break;
              }
            }
          }
        }
      }
    }
  }
  if (!cands.length) return least;
  // A mix the fallback's own searches find can keep the promise after all (r04, on the window rows: the
  // saving goal's mix it offered broke the promise by ₪299; קל"צ over 12 years and all-purpose קל"צ over 10 keep it).
  const later = keeping();
  if (later) return later;
  // (A candidate whose figures are not finite, a mix the book cannot price, takes no part.)
  const finite = cands.filter((c) => Number.isFinite(c.total) && Number.isFinite(c.cost));
  if (!finite.length) return least.plan.ok ? least : cands[0].sv;
  // Mixes the goal would offer first (its own judge: today's worst peak falls materially, at a price the
  // protection allows): the least excess among those, then among all (a lower excess that is no offer is not a
  // better answer).
  const pool = finite.some(offerOf) ? finite.filter(offerOf) : finite;
  const minEx = Math.min(...pool.map((c) => c.excess));
  const band = pool.filter((c) => c.excess <= minEx + STABLE_BAND(ctx.ref.monthly));
  const least0 = Math.min(...band.map((c) => c.cost));
  let best = band.filter((c) => c.cost <= least0 + 1e-9).reduce((b, x) => (x.total < b.total ? x : b));
  // THE ANSWER'S OWN LEVEL. The true-peak searches above ran at the lead's excess and at fractions of it; the
  // answer chosen can stand at another excess, and the cheapest mix at no more than ITS excess was never searched
  // (out-of-sample audit 2026-12-02, seed 2027 F13: ₪110k cheaper risk-weighted at a ₪34 lower worst peak). From the
  // answer, on its own tracks and then on every amortizing track; taken when no higher in excess, cheaper, and an
  // offer wherever the answer is one.
  if (!slack && Number.isFinite(best.excess) && best.excess > 0.5)
    for (const wide of [false, true]) {
      const r = solveCostAtExcess(ctx, { shareCap: false, ...extra }, best.sv.plan, best.excess + (wide ? 3 : 0), wide);
      const h = r ? budgetHeld(r) : null;
      if (!h?.plan.ok) continue;
      const c = of(h);
      if (Number.isFinite(c.cost) && c.excess <= best.excess + 0.5 && c.cost < best.cost - 1e-6 && (!offerOf(best) || offerOf(c))) best = c;
    }
  // The price of the full promise: the lowest month one of a mix that keeps it with no budget (L11: about ₪5,370 against ₪4,915).
  const full = solveTerms(ctx.debts, ctx.cols, { ...sP, budget: null, wMonthly: 1, wCost: 1e-3, lambda: 0 });
  const fullMonthly = full.ok ? bookOf(rowsOf(ctx, full).rows, ctx.input, ctx.f).metrics.monthly : null;
  return { ...best.sv, meta: { ...(least.meta ?? {}), ...(best.sv.meta ?? {}), stablePromise: 0, ...(fullMonthly !== null ? { promiseMonthly: Math.round(fullMonthly) } : {}) } };
}

/**
 * Stability's peak on WINDOWS (solve.ts Spec.lifeAt): the life cut into
 * STABLE_WINDOW months, and in each window of each economy every row at its own
 * highest payment there. Their sum is still at least the true peak of the summed
 * payments in that window, so a mix that keeps the promise on these rows keeps
 * it on its own; but rows that peak in different windows are no longer summed,
 * which the whole-life bound (every row's own peak, whenever it falls) did: a
 * mix whose rows end or rise at different times read as breaking a promise it
 * keeps (r04: on the bound no mix kept it; on these rows one does). One solve,
 * no cutting planes.
 */
const STABLE_WINDOW = 60;
const WINDOWS = new WeakMap<Ctx, NonNullable<Spec["lifeAt"]>>();
function windowRows(ctx: Ctx): NonNullable<Spec["lifeAt"]> {
  const had = WINDOWS.get(ctx);
  if (had) return had;
  const H = Math.max(ctx.maxYears * 12, ...ctx.debts.map((d) => d.months), 1);
  const out: NonNullable<Spec["lifeAt"]> = [];
  ECON.forEach((_, k) => {
    for (let a = 1; a <= H; a += STABLE_WINDOW) {
      const b = Math.min(H, a + STABLE_WINDOW - 1);
      const debt: Record<string, number> = {};
      let any = false;
      let base = 0;
      for (let m = a; m <= b; m++) {
        let inDebts = 0;
        for (const d of ctx.debts) {
          const v = m === lumpMonth(d.row) ? 0 : d.priced.pay[k]?.[m - 1] ?? 0;
          inDebts += v;
          if (v > (debt[d.id] ?? 0)) debt[d.id] = v;
        }
        base = Math.max(base, (ctx.today.regular[k]?.[m - 1] ?? 0) - inDebts);
      }
      const col: Record<string, number> = {};
      for (const c of ctx.cols) {
        let x = 0;
        const path = c.payLife?.[k] ?? [];
        for (let m = a; m <= b && m <= path.length; m++) if (path[m - 1] > x) x = path[m - 1];
        if (x > 0) {
          col[c.key] = x;
          any = true;
        }
      }
      if (any || Object.keys(debt).length) out.push({ base: Math.max(0, base), debt, col });
    }
  });
  WINDOWS.set(ctx, out);
  return out;
}

/** A plan's highest sum on the window rows (windowRows), the P that Spec.peakTop caps when lifeAt is given (₪0.01 of room). */
function windowPeak(ctx: Ctx, plan: Plan): number {
  const refi = new Set(plan.refinance);
  let P = 0;
  for (const g of windowRows(ctx)) {
    let x = g.base;
    for (const d of ctx.debts) if (!refi.has(d.id)) x += g.debt[d.id] ?? 0;
    for (const [key, amt] of Object.entries(plan.amounts)) x += (g.col[key] ?? 0) * amt;
    if (x > P) P = x;
  }
  return P + 0.01;
}

/** A plan's rise on the window rows (windowRows): their highest sum less the typed month one, the figure Spec.riseCap caps when lifeAt is given. */
function windowRise(ctx: Ctx, plan: Plan, rows: NonNullable<Spec["lifeAt"]>): number {
  const refi = new Set(plan.refinance);
  let P = 0;
  for (const g of rows) {
    let x = g.base;
    for (const d of ctx.debts) if (!refi.has(d.id)) x += g.debt[d.id] ?? 0;
    for (const [key, amt] of Object.entries(plan.amounts)) x += (g.col[key] ?? 0) * amt;
    if (x > P) P = x;
  }
  return P - budgetRowOf(ctx, plan, ctx.cols) + ROUNDING * Object.keys(plan.amounts).length;
}

/**
 * The cheapest risk-weighted mix (stability's cost) whose TRUE worst-economy
 * excess over its own promise is at most `excess`: the promise row with that
 * slack (Spec.riseShare + riseSlack, or riseCap in the floor's range) on the
 * peak of the summed payments, by cutting planes (lifeRowAt) at each answer's
 * worst month per economy. Each round is one MILP, the debts free, one term per
 * track, on קל"צ at every term and the start's own tracks (where the steadiest
 * cheap mixes are; the whole grid ran each round to its node cap), on
 * COST_AT_EXCESS_NODES nodes, two rounds (r02 typical: 3.2 s on the opening cap
 * and three rounds, 0.3 s so, the same answers on r02 and r01+r02). null when no
 * round answers within the rows.
 */
const COST_AT_EXCESS_NODES = 100;
function solveCostAtExcess(ctx: Ctx, over: Partial<Spec>, start: Plan, excess: number, wide = false, absTop: number | null = null, andPromise = false): Solved | null {
  const share = MATERIAL.monthly(1e9) / 1e9;
  const floor = MATERIAL.monthly(0);
  // (The promise search aims ₪3 under it: tranches rounded to ₪1,000 move the read-out by up to a shekel, r01 ₪0.82.)
  const aim = wide ? excess - 3 : excess;
  // (`absTop`: an absolute ceiling on the true worst peak instead of the promise relative to month one.)
  // (`andPromise`: both, the ceiling and the promise.)
  const promiseCap: Partial<Spec> = share * ctx.ref.monthly >= floor ? { riseShare: share, riseSlack: aim } : { riseCap: floor + aim };
  const cap: Partial<Spec> = absTop !== null ? { peakTop: absTop, ...(andPromise ? promiseCap : {}) } : promiseCap;
  const fams = new Set(Object.keys(start.amounts).map((k) => k.split("|").slice(0, 2).join("|")));
  // (`wide`: every amortizing track, for the promise itself, which another track family may be what keeps.)
  const cols = ctx.cols.filter((c) => (wide ? !c.sched : c.track === "klz" || fams.has(`${famOf(c)}`)));
  const rows: NonNullable<Spec["lifeAt"]> = [];
  const seen = new Set<string>();
  const worst = (book: Book) => {
    let added = 0;
    ECON.forEach((_, k) => {
      const reg = book.regular[k] ?? [];
      let mm = 0;
      for (let m = 1; m <= reg.length; m++) if (mm === 0 || (reg[m - 1] ?? 0) > (reg[mm - 1] ?? 0)) mm = m;
      if (mm && !seen.has(`${k}|${mm}`)) {
        seen.add(`${k}|${mm}`);
        rows.push(lifeRowAt(ctx, k, mm));
        added++;
      }
    });
    return added;
  };
  worst(ctx.today);
  worst(bookOf(rowsOf(ctx, start).rows, ctx.input, ctx.f));
  let out: Solved | null = null;
  // (At no excess the peak moves month to month as rows are added: the promise search takes more rounds.)
  for (let i = 0; i < (wide ? 8 : 2); i++) {
    const s = stableSpec(ctx, { ...over, ...cap, lifeAt: rows.slice() });
    const p = solveOnce(ctx.debts, cols, s, false, true, COST_AT_EXCESS_NODES);
    if (!p.ok) break;
    const book = bookOf(rowsOf(ctx, p).rows, ctx.input, ctx.f);
    const m1 = book.metrics.monthly;
    const ex = Math.max(...lifePeak(book, m1)) - m1 - MATERIAL.monthly(m1);
    // Handed on under the window rows at its own rise there (an upper bound): the months listed here are a
    // subset, and a later re-solve under them could peak at another month.
    if (absTop !== null ? Math.max(...lifePeak(book, m1)) <= absTop + 0.5 : ex <= excess + 0.5) out = { plan: p, spec: stableSpec(ctx, { ...over, lifeAt: windowRows(ctx), riseCap: windowRise(ctx, p, windowRows(ctx)), ...(absTop !== null ? { peakTop: Math.max(absTop, windowPeak(ctx, p)) } : {}) }), cols };
    if (!worst(book)) break;
  }
  return out;
}

/** One true-peak row (solve.ts Spec.lifeAt): every debt's payment in economy k at month m (a balloon's lump out, as the stress panel reads it), every column's per shekel, and what no debt row carries. */
function lifeRowAt(ctx: Ctx, k: number, m: number): NonNullable<Spec["lifeAt"]>[number] {
  const debt: Record<string, number> = {};
  let inDebts = 0;
  for (const d of ctx.debts) {
    const v = m === lumpMonth(d.row) ? 0 : d.priced.pay[k]?.[m - 1] ?? 0;
    debt[d.id] = v;
    inDebts += v;
  }
  const col: Record<string, number> = {};
  for (const c of ctx.cols) col[c.key] = c.payLife?.[k]?.[m - 1] ?? 0;
  return { base: Math.max(0, (ctx.today.regular[k]?.[m - 1] ?? 0) - inDebts), debt, col };
}

/** Stability's fallback on the window rows: the least rise there, then the cheapest within STABLE_BAND of it. */
function solveWindowLeast(ctx: Ctx, extra: Partial<Spec>, slack: number, start?: Plan): Solved | null {
  const rows = windowRows(ctx);
  // On קל"צ at every term and the start's own tracks (the whole grid made each solve run to its node cap: r04, 2.9 s more).
  const fams = new Set(Object.keys(start?.amounts ?? {}).map((k) => k.split("|").slice(0, 2).join("|")));
  const cols = ctx.cols.filter((c) => c.track === "klz" || fams.has(`${famOf(c)}`));
  const solve = (s: Spec, from?: Plan) => solveTermsRaw(ctx.debts, cols, s, [], from?.ok ? restart(ctx, from, s, cols) : undefined, 2);
  const s1 = stableSpec(ctx, { shareCap: false, wCost: 1e-4, wRise: 1, ...extra, lifeAt: rows }, slack);
  const a = solve(s1, start);
  if (!a.ok) return null;
  const s2 = stableSpec(ctx, { shareCap: false, riseCap: windowRise(ctx, a, rows) + STABLE_BAND(ctx.ref.monthly), ...extra, lifeAt: rows }, slack);
  const b = solve(s2, a);
  return b.ok ? { plan: b, spec: s2, cols } : { plan: a, spec: s1, cols };
}

/** A mix's worst-economy excess over stability's promise, on its own rows: the true life peak less its month one and MATERIAL.monthly of it. */
function stableExcess(ctx: Ctx, plan: Plan): number {
  const book = bookOf(rowsOf(ctx, plan).rows, ctx.input, ctx.f);
  const m1 = book.metrics.monthly;
  return Math.max(...lifePeak(book, m1)) - m1 - MATERIAL.monthly(m1);
}

/** Does a mix keep stability's promise on its rows: in every economy the life peak at most month one plus MATERIAL.monthly of it? */
const stableKept = (book: Book, monthly: number) => Math.max(...lifePeak(book, monthly)) - monthly <= MATERIAL.monthly(monthly) + 0.5;

/** The least-rise mix within the budget, then the cheapest within STABLE_BAND of that rise (stability's fallback when no mix keeps its promise). */
function solveLeastRise(ctx: Ctx, extra: Partial<Spec> = {}, slack = 0): Solved {
  const s1 = stableSpec(ctx, { shareCap: false, wCost: 1e-4, wRise: 1, ...extra }, slack);
  const solve = (s: Spec) => (slack ? solveTermsRaw(ctx.debts, ctx.cols, s, POOL) : solveTerms(ctx.debts, ctx.cols, s));
  let p1 = solve(s1);
  if (!p1.ok) {
    // The rise objective is degenerate (every all-קל"צ mix has none) and branch and
    // bound can drop every node of a feasible problem (L47: no answer, where the
    // same rules have one). The cheapest risk-weighted mix under the same rules is
    // then the start, and stands in when the rise search still finds nothing.
    const s0 = stableSpec(ctx, { shareCap: false, ...extra }, slack);
    const p0 = solve(s0);
    if (!p0.ok) return { plan: p0, spec: s0, cols: ctx.cols };
    const again = solveTermsRaw(ctx.debts, ctx.cols, s1, POOL, restart(ctx, p0, s1, ctx.cols));
    p1 = again.ok ? again : p0;
  }
  const r1 = riseOf(ctx, p1, ctx.cols);
  const s2 = stableSpec(ctx, { shareCap: false, riseCap: r1 + STABLE_BAND(ctx.ref.monthly), ...extra }, slack);
  // The cost stage on the tracks the least rise uses, and קל"צ (no rise at
  // all), every term: within a band of a few tens of shekels another track can
  // barely enter, and on the whole grid the rise cap made each one-term
  // neighbourhood MILP run to its node cap (r02: 150 ms each, three of them).
  const fams = new Set(Object.keys(p1.amounts).map((k) => k.split("|").slice(0, 2).join("|")));
  const cols = ctx.cols.filter((c) => c.track === "klz" || fams.has(`${famOf(c)}`));
  const p2 = solveTermsRaw(ctx.debts, cols, s2, POOL, restart(ctx, p1, s2, cols));
  // (A plan solved at the budget's edge stays out of the pool: the pool seeds every goal's polish, whose own rows are strict.)
  if (p2.ok && !slack) addToPool(p2, ctx.cols);
  return p2.ok ? { plan: p2, spec: s2, cols, meta: { rise: r1 } } : { plan: p1, spec: s1, cols: ctx.cols, meta: { rise: r1 } };
}

/**
 * A plan carried into another spec's search as its start, re-priced under that
 * spec (its decisions and columns held): solveTerms keeps a start it cannot
 * improve on by comparing objectives, and an objective from another spec is on
 * another scale (stability's rise in ₪ a month against a cost in ₪ thousands:
 * r03 kept a 5-year term where 4 years was ₪3,500 cheaper). undefined when the
 * plan does not satisfy the new spec.
 */
function restart(ctx: Ctx, plan: Plan, spec: Spec, cols: Column[]): Plan | undefined {
  if (!plan.ok) return undefined;
  const keys = new Set(Object.keys(plan.amounts));
  const p = solveOnce(ctx.debts, cols.filter((c) => keys.has(c.key)), { ...spec, fixZ: plan.refinance });
  return p.ok ? p : undefined;
}

/** Every shekel still to be paid under a plan — in the forecast, and on the board's typed read-out. */
function paidOfPlan(ctx: Ctx, plan: Plan): { forecast: number; typed: number } {
  const { rows } = rowsOf(ctx, plan);
  const b = bookOf(rows, ctx.input, ctx.f);
  return { forecast: b.paid[0], typed: b.metrics.totalPaid };
}

/**
 * איחוד הלוואות — the mortgage untouched; consumer debt folded into
 * all-purpose money. The most relief (up to ¾ of the way to the lowest
 * consolidated payment) that does not cost more overall; when every relief
 * costs more, half the way — and the proposal says what it costs. `extra`:
 * the gate rows (runGoals, GATED_GOALS), held in every solve of the goal, so
 * "the lowest consolidated payment" and "half the way" are measured among the
 * mixes that pass them.
 */
function solveConsolidate(ctx: Ctx, extra: Partial<Spec> = {}): Solved {
  // (Consolidation folds consumer debt by design: CHEAP_KEEP does not hold it.)
  const over: Partial<Spec> = { keepMortgage: true, loansAllowed: true, shareCap: false, hold: undefined, ...extra };
  const s = specFor(ctx, over);
  const minSpec = { ...s, wMonthly: 1, wCost: 1e-3, lambda: 0, budget: null };
  const min = solveTerms(ctx.debts, ctx.cols, minSpec);
  if (!min.ok) return { plan: min };
  const payMin = bookOf(rowsOf(ctx, min).rows, ctx.input, ctx.f).metrics.monthly;
  const neutral = reliefSolve(ctx, "consolidate", payMin, 0.75, over);
  // "Keep everything" satisfies "no more relief than costs nothing" — for consolidation that is not an answer:
  // when no material relief is free, take half the way and say what it costs.
  if (neutral.plan.ok && neutral.plan.refinance.length && ctx.ref.monthly - shown(ctx, neutral.plan).monthly >= MATERIAL.monthly(ctx.ref.monthly)) return neutral;
  const B = reliefBudget(ctx);
  const cap = Math.floor(B - 0.5 * (B - payMin));
  const spec = { ...s, wMonthly: 0, wCost: 1, lambda: lambdaOf(ctx, "consolidate"), budget: cap };
  const plan = solveTerms(ctx.debts, ctx.cols, spec);
  // The lowest consolidated payment stands in with the problem it answered, so the sliver pass can read it.
  return plan.ok ? { plan, meta: { phi: 0.5, costs: 1, payMin, cap }, spec, cols: ctx.cols } : { plan: min, spec: minSpec, cols: ctx.cols };
}

/** Why this structure: the chosen one in a sentence, with the other structure's figures. */
function structureText(ctx: Ctx, solved: Solved, book: Book, refi: Set<string>): string | null {
  if (isBankVariant(ctx.variant)) return bankStructureText(ctx, solved, book);
  const mortgageBal = sum(ctx.debts.filter((d) => d.group === "mortgage").map((d) => d.balance));
  // No mortgage today: the new loan is the first lien, and there is no structure to choose.
  if (!mortgageBal) return null;
  // (What really moves: a lender whose share of the home holds part of the loans leaves the others where they are.)
  const loans = ctx.debts.filter((d) => d.group === "loan");
  const taken = loans.filter((d) => refi.has(d.id)).length;
  const goes = taken === loans.length ? ", וכל החוב עובר" : `${taken ? `, ואיתה ${taken} מתוך ${loans.length} ההלוואות` : ""}, והחוב הזה עובר`;
  const here =
    ctx.variant === "secondLien"
      ? `המשכנתא של היום, ${nis(mortgageBal)}, נשארת, וההלוואה החדשה נרשמת בשעבוד שני מאחוריה`
      : `המשכנתא של היום, ${nis(mortgageBal)}, נפרעת${goes} לשעבוד ראשון אצל המלווה`;
  if (solved.alt?.plan.ok && solved.alt.ctx) {
    const a = bookOf(rowsOf(solved.alt.ctx, solved.alt.plan).rows, solved.alt.ctx.input, solved.alt.ctx.f);
    const there = solved.alt.ctx.variant === "secondLien" ? "בשעבוד שני לצד המשכנתא" : "בהעברת הכול לשעבוד ראשון";
    return `${here}. ${there} ההחזר היה ${nis(a.metrics.monthly)} בחודש וסך התשלומים ${nis(a.paid[0])}, מול ${nis(book.metrics.monthly)} ו-${nis(book.paid[0])} כאן.`;
  }
  if (solved.altMissing) {
    const there = solved.altMissing === "secondLien" ? "בשעבוד שני לצד המשכנתא" : "בשעבוד ראשון";
    return solved.altFloor !== undefined && solved.altFloor > ctx.budget + 0.5
      ? `${here}, כי ${there} ההחזר הנמוך ביותר הוא ${nis(solved.altFloor)}, מעל המסגרת של ${nis(ctx.budget)}.`
      : `${here}, כי ${there} אין תמהיל שעומד ביעד ובכללים.`;
  }
  return `${here}.`;
}

/**
 * A bank: an internal refinance at the bank that holds the mortgage (its own
 * prices), or the whole mortgage moved to another bank (the market's average).
 * Said only when both were solved and the answer touches the mortgage.
 */
function bankStructureText(ctx: Ctx, solved: Solved, book: Book): string | null {
  const own = ctx.incumbent ? BANKS.find((b) => b.id === ctx.incumbent)?.label : null;
  if (!own || !(solved.alt || solved.altMissing)) return null;
  const movesMortgage = solved.plan.refinance.some((id) => ctx.debts.find((d) => d.id === id)?.group === "mortgage");
  const mortgageBal = sum(ctx.debts.filter((d) => d.group === "mortgage" && !d.lock).map((d) => d.balance));
  if (ctx.variant === "bank" && !movesMortgage) return null;
  const here =
    ctx.variant === "bank"
      ? `המחזור נעשה בבנק ${own}, שבו המשכנתא של ${nis(mortgageBal)}, ולכן הכסף החדש תומחר ${ctx.priceBasis === "record" ? `לפי מה ש${own} גבה מהלקוח עצמו, מתחת לממוצע של הבנק` : `בריביות של ${own}`}`
      : `כל המשכנתא בבנק ${own}, ${nis(mortgageBal)}, עוברת לבנק אחר, בתמחור הממוצע של הבנקים`;
  if (solved.alt?.plan.ok && solved.alt.ctx) {
    const a = bookOf(rowsOf(solved.alt.ctx, solved.alt.plan).rows, solved.alt.ctx.input, solved.alt.ctx.f);
    const there = solved.alt.ctx.variant === "bank" ? `במחזור פנימי בבנק ${own}` : "בהעברת כל המשכנתא לבנק אחר";
    return `${here}. ${there} ההחזר היה ${nis(a.metrics.monthly)} בחודש וסך התשלומים ${nis(a.paid[0])}, מול ${nis(book.metrics.monthly)} ו-${nis(book.paid[0])} כאן.`;
  }
  if (solved.altMissing) {
    const there = solved.altMissing === "bank" ? `במחזור פנימי בבנק ${own}` : "בהעברת כל המשכנתא לבנק אחר";
    return solved.altFloor !== undefined && solved.altFloor > ctx.budget + 0.5
      ? `${here}, כי ${there} ההחזר הנמוך ביותר הוא ${nis(solved.altFloor)}, מעל המסגרת של ${nis(ctx.budget)}.`
      : `${here}, כי ${there} אין תמהיל שעומד ביעד ובכללים.`;
  }
  return `${here}.`;
}

/** The typed read-out of a plan's rows: what the new tab's rail will show. */
function shown(ctx: Ctx, plan: Plan) {
  return bookOf(rowsOf(ctx, plan).rows, ctx.input, ctx.f).metrics;
}

/** Does a plan satisfy a goal's rules (its spec), whatever its objective? */
function fits(ctx: Ctx, plan: Plan, sv: Solved): boolean {
  // A mix that moves a debt this goal holds (CHEAP_KEEP) is outside its rules: fixZ cannot move a held debt, and the
  // test would pass on a different mix (fuzz seed 11 Z436: savings adopted years' lifted mix at ₪1,209 over its ₪1,101).
  if (!sv.spec || !plan.ok || movesHeld(plan, sv.spec)) return false;
  const keys = new Set(Object.keys(plan.amounts));
  const cols = (sv.cols ?? ctx.cols).filter((c) => keys.has(c.key));
  if (cols.length !== keys.size) return false;
  return solveOnce(ctx.debts, cols, { ...sv.spec, fixZ: plan.refinance }).ok;
}

const BUDGET_GOALS: GoalId[] = ["years", "savings", "stable", "balanced", "consolidate"];

function enforceDisplayOrder(ctx: Ctx, solvedBy: Map<GoalId, Solved>) {
  const pay = solvedBy.get("payment");
  if (pay?.plan.ok) {
    // On the payment goal's own measure (payValue: month one + what it pays above the reference / RELIEF_PRICE_MAX): another goal's
    // lower payment bought at more than the price of relief is not a better answer to this goal.
    const valueOf = (p: Plan) => payValue(ctx, bookOf(rowsOf(ctx, p).rows, ctx.input, ctx.f));
    let best = valueOf(pay.plan);
    for (const [g, sv] of Array.from(solvedBy.entries())) {
      if (g === "payment" || !sv.plan.ok || crosses(ctx, "payment", g) || lockedIn(ctx, sv.plan, eligibilityIds(ctx))) continue;
      const m = valueOf(sv.plan);
      // Never above the payment goal's ceiling (paymentCeiling: it never raises the payment).
      const ceil = paymentCeiling(ctx);
      if (ceil !== null && shown(ctx, sv.plan).monthly > ceil + 0.5) continue;
      if (m < best - 0.5 && keepsOffer(ctx, solvedBy.get("payment")!.plan, sv.plan)) {
        // A goal with tighter rules reached a better payment for its price: the payment goal takes that mix.
        solvedBy.set("payment", { ...pay, plan: sv.plan, meta: { ...pay.meta, guard: 0, adopted: g } });
        best = m;
      }
    }
  }
  // Savings shows the least COST (interest + indexation) on the typed read-out,
  // when that costs savings' own objective (the forecast and the worst economy)
  // no more than DISPLAY_GIVE and never turns an offered saving into "no-gain"
  // (audit S1). Not סה״כ ריבית: it leaves out indexation, and "least interest"
  // would steer savings into CPI-linked tracks whose cost that column cannot see.
  // When another goal then shows a lower typed figure, savings' typed-versus-
  // forecast caveat explains why.
  const sav = solvedBy.get("savings");
  if (sav?.plan.ok && sav.spec) {
    const give = DISPLAY_GIVE(ctx.ref.paid) / U;
    const ownObjective = costObjective(ctx, sav.spec, sav.plan, sav.cols ?? ctx.cols);
    const wasOk = quickJudge(ctx, "savings", sav).status === "ok";
    for (let round = 0; round < 3; round++) {
      const cur = solvedBy.get("savings")!;
      const own = shown(ctx, cur.plan).totalCost;
      let rival: { g: GoalId; plan: Plan; cost: number } | null = null;
      for (const g of BUDGET_GOALS) {
        if (g === "savings" || crosses(ctx, "savings", g)) continue;
        const sv = solvedBy.get(g);
        if (!sv?.plan.ok || lockedIn(ctx, sv.plan)) continue;
        const c = shown(ctx, sv.plan).totalCost;
        if (c < own - 0.5 && (!rival || c < rival.cost) && fits(ctx, sv.plan, sav)) rival = { g, plan: sv.plan, cost: c };
      }
      if (!rival) break;
      // The cap AT the rival's cost keeps the rival itself feasible, so it is a
      // real start (one shekel under it was infeasible for the rival too, and the
      // MILP spent its whole node cap proving there was no answer: r01, 1.4s).
      const spec = { ...sav.spec, typedCostCap: rival.cost };
      // Two starts — the rival's mix (feasible) and savings' own (cheaper, may break the cap) — the better wins.
      // Each shown within savings' budget too: the search keeps a start it cannot improve on without testing it
      // against the spec, and the rival's own mix can be over savings' budget (fuzz Z309: קיצור שנים's ₪8,805
      // came back as savings' answer under ₪8,503).
      const tries = [solveTermsRaw(ctx.debts, sav.cols ?? ctx.cols, spec, POOL, rival.plan), solveTermsRaw(ctx.debts, sav.cols ?? ctx.cols, spec, POOL, cur.plan)].filter(
        (p) => p.ok && shown(ctx, p).totalCost <= rival!.cost + 0.5 && shown(ctx, p).monthly <= (sav.spec?.budget ?? Infinity) + 0.5
      );
      tries.sort((x, y) => x.objective - y.objective);
      // The rival's own mix stands in only within savings' budget: fits() proved a re-solve of its structure
      // fits, not the mix as the rival priced it (fuzz Z309: קיצור שנים's ₪8,805 shown as savings over ₪8,503).
      if (!tries.length && shown(ctx, rival.plan).monthly > (sav.spec.budget ?? Infinity) + 0.5) break;
      const next: Solved = tries.length ? { ...sav, plan: tries[0], spec } : { ...sav, plan: rival.plan, meta: { ...(sav.meta ?? {}), adopted: rival.g } };
      const worse = costObjective(ctx, sav.spec, next.plan, sav.cols ?? ctx.cols) - ownObjective;
      if (worse > give || (wasOk && quickJudge(ctx, "savings", next).status !== "ok")) {
        DISPLAY_STATS.held++;
        break;
      }
      solvedBy.set("savings", next);
    }
  }
}
/** How often savings kept its own answer over the display repair (the corpus prints it). */
const DISPLAY_STATS = { held: 0 };

/**
 * A second search at the actual payment the client was offered. The main
 * search alternates changing debts on fixed terms and changing terms with
 * the debts held. Here both can change together, with one term per track
 * from the start. The old offer is always available outside the solver.
 */
function refineOffer(ctx: Ctx, goal: GoalId, sv: Solved, old: Proposal, peers: () => Ctx[]): Proposal {
  // A single-track plan can jump by a full year when the solver reserves
  // a fraction of a shekel for rounding. Check the real budget edge before
  // telling the customer there is no saving. No extra room on the board.
  if (goal === "savings" && old.status === "no-gain" && sv.spec && sv.plan.ok && !ctx.ref.due) {
    const spec = { ...sv.spec, budgetSlack: STABLE_SLACK };
    const cols = sv.cols ?? ctx.cols;
    const plan = solveTermsRaw(ctx.debts, cols, spec);
    if (!plan.ok || movesHeld(plan, spec)) return old;
    const edge = settleSlivers(ctx, goal, { ...sv, plan, spec });
    const candidate = proposalOf(ctx, goal, edge);
    return candidate.status === "ok" && candidate.metrics.monthly <= ctx.budget + 0.5 && candidate.checks.every((c) => c.ok) ? candidate : old;
  }
  if (old.status !== "ok" || !sv.spec || !old.tranches.length || hasBalloon(sv.plan) || ctx.ref.due > 0) return old;
  if (!["balanced", "savings", "years", "payment", "consolidate", "stable"].includes(goal)) return old;
  const m = old.metrics;
  const worst = (p: Proposal) => Math.max(...p.stress.map((s) => s.totalPaid));
  const peak = (p: Proposal) => Math.max(...p.stress.map((s) => s.peakMonthly));
  const lambda = lambdaOf(ctx, goal);
  const score = (p: Proposal) => (1 - lambda) * p.stress[0].totalPaid + lambda * worst(p);
  const spec: Spec = {
    ...sv.spec, wCost: 1, wMonthly: 0, wRise: 0, lambda,
    paidHinge: null, balanceT: null, balloon: null,
    budget: m.monthly, finish: m.months,
    paidCap: old.stress[0].totalPaid, worstPaidCap: worst(old),
    typedPaidCap: m.totalPaid,
  };
  const cols = (sv.cols ?? ctx.cols).filter((c) => !c.sched && c.years * 12 <= m.months);
  const terms = termsOf(sv.plan, ctx.cols);
  const near = cols.filter((c) => {
    const y = terms[famOf(c)];
    return y ? Math.abs(y - c.years) <= 2 : Object.values(terms).some((t) => Math.abs(t - c.years) <= 1);
  });
  let best = old;
  // Rank challengers on the primary goal before using cost as a tie-break.
  const wins = (p: Proposal) => {
    if (goal === "years" && p.metrics.months !== best.metrics.months) return p.metrics.months < best.metrics.months;
    if (goal === "payment" || goal === "consolidate") {
      const value = (x: Proposal) => x.metrics.monthly + (ctx.reliefFirst ? 0 : Math.max(0, x.stress[0].totalPaid - ctx.ref.paid) / payPrice(ctx));
      if (Math.abs(value(p) - value(best)) > 0.5) return value(p) < value(best);
    }
    return score(p) < score(best) - 1;
  };
  const tryPlan = (plan: Plan, c = ctx, problem = spec) => {
    if (!plan.ok || hasBalloon(plan) || sliversOf(plan, c.cols).length || movesHeld(plan, problem)) return;
    const candidate = { ...sv, ctx: c, plan, spec: problem, cols: c.cols };
    const book = bookOf(rowsOf(c, plan).rows, c.input, c.f);
    if (book.metrics.monthly > m.monthly || book.metrics.months > m.months || book.metrics.totalPaid > m.totalPaid ||
        Math.round(book.paid[0]) > old.stress[0].totalPaid || Math.round(Math.max(...book.paid)) > worst(old) ||
        (sv.guard?.kind && !guardHolds(book, sv.guard))) return;
    const cost = (1 - lambda) * Math.round(book.paid[0]) + lambda * Math.round(Math.max(...book.paid));
    if (cost >= score(best) - 1 && book.metrics.monthly >= best.metrics.monthly && book.metrics.months >= best.metrics.months) return;
    const p = proposalOf(c, goal, candidate);
    if (p.status !== "ok" || p.checks.some((c) => !c.ok) || p.metrics.monthly > m.monthly || p.metrics.months > m.months ||
        p.metrics.totalPaid > m.totalPaid || p.metrics.totalCost > m.totalCost || p.stress[0].totalPaid > old.stress[0].totalPaid ||
        worst(p) > worst(old) || peak(p) > peak(old)) return;
    if (goal === "stable" && (peak(p) - p.metrics.monthly > peak(old) - m.monthly ||
        (peak(old) - m.monthly <= MATERIAL.monthly(m.monthly) && peak(p) - p.metrics.monthly > MATERIAL.monthly(p.metrics.monthly)))) return;
    if (wins(p)) best = p;
  };
  // The budget row reserves ROUNDING per tranche. Probe that room too, but
  // only the board's price after rounding can actually qualify.
  const slack = ROUNDING * old.tranches.length;
  tryPlan(solveOnce(ctx.debts, near, { ...spec, budgetSlack: slack }, false, true, FIRST_CAP));
  tryPlan(solveOnce(ctx.debts, cols, spec, false, true, FIRST_CAP));
  tryPlan(solveOnce(ctx.debts, cols, { ...spec, budgetSlack: slack, fixZ: sv.plan.refinance }, false, true, FIRST_CAP));
  if (goal === "payment" || goal === "consolidate") {
    const lower = { ...spec, wMonthly: 1, wCost: 1e-3, budgetSlack: slack };
    tryPlan(solveOnce(ctx.debts, cols, lower, false, true, FIRST_CAP), ctx, lower);
  }
  // The exact terms of the incumbent have very few integer decisions.
  // Sample the rounding boundary on that slice independently of node caps.
  if (old.tranches.length > 1) {
    const fixed = cols.filter((c) => terms[famOf(c)] === c.years);
    for (const delta of [0, 0.5, 1, 2]) {
      tryPlan(solveOnce(ctx.debts, fixed, { ...spec, budgetSlack: slack + delta, fixZ: sv.plan.refinance }));
    }
  }
  // A blended quote on all balances is a poor proxy for the cost of moving
  // only part of them. Challenge the incumbent at every fitting product on
  // this lien, using that product's own fees, limits, terms and price columns.
  // The incumbent's cuts indexed by column are not transferable. Its guard
  // and the goal's gates are checked again on the challenger's actual rows.
  if (ctx.lender && !sv.cheapLifted && !sv.meta?.typedCeiling) {
    for (const other of peers()) {
      if (other.lender?.key === ctx.lender.key || other.blocked || lessSure(other, ctx)) continue;
      const menu = other.cols.filter((x) => !x.sched && x.years * 12 <= m.months);
      if (!menu.length) continue;
      const probe: Spec = {
        ...other.base, keepMortgage: spec.keepMortgage, loansAllowed: spec.loansAllowed,
        balloon: null, finish: m.months, budget: m.monthly, budgetSlack: slack,
        paidCap: spec.paidCap, worstPaidCap: spec.worstPaidCap, typedPaidCap: m.totalPaid,
        pvCap: spec.pvCap, typedPvCap: spec.typedPvCap, peakCap: spec.peakCap,
        lambda, wCost: 1, wMonthly: 0,
      };
      tryPlan(solveOnce(other.debts, menu, probe, false, true, FIRST_CAP), other, probe);
    }
  }
  return best;
}

/**
 * TWO MIXES ON EQUAL TERMS (pace.ts). Each offer's cost in every economy when all of them, and today's loans, are paid
 * the same sum each month; beside it what a client who keeps the difference in the pocket sees (the present value at
 * the board's discount rate) and what one who closes everything after five or ten years sees (paid until then and the
 * balance left), and the highest payment in the worst economy. `rise`: the highest regular
 * payment of the mix in the forecast. (Where a mix's payment climbs past the common sum, the sum climbs with it, for all of
 * them alike: `top` is how high it gets, and a sentence that says "the same sum" says that too. Holding the others at the
 * first month's sum instead would let the climbing one pay more a month and win on it.)
 */
type Fair = { race: number[]; months: number; rise: number; pv: number; five: number; ten: number; peak: number };
function fairOf(ctx: Ctx, offers: Proposal[]): { floor: number; top: (a: number, b: number) => number; offers: Fair[] } {
  const all = [ctx.input.master, ...offers.map((x) => x.rows)];
  const floor = Math.max(ctx.today.metrics.monthly, ...offers.map((x) => x.metrics.monthly));
  const out: Fair[] = all.map((_, i) => ({ race: [], months: 0, rise: 0, pv: 0, five: 0, ten: 0, peak: i ? Math.max(...offers[i - 1].stress.map((s) => s.peakMonthly)) : 0 }));
  let shared: number[] = [];
  ECON.forEach((e, k) => {
    const legs = all.map((rows) => legsOf(rows, ctx.f, e, lumpMonth));
    const H = Math.max(...legs.map(lengthOf));
    const regular = legs.map((x) => regularOf(x, H));
    const stream = streamOf(floor, regular);
    if (!k) shared = stream;
    legs.forEach((x, i) => {
      const r = raceOf(x, stream);
      out[i].race.push(r.total);
      if (k) return;
      out[i].months = r.months;
      out[i].rise = Math.max(0, ...regular[i]);
      const paid = Array.from({ length: H }, (_, m) => sum(x.map((l) => l.pay[m] ?? 0)));
      out[i].pv = pvOf(paid, ctx.input.discountRate);
      const until = (m: number) => sum(paid.slice(0, m)) + sum(x.map((l) => l.bal[m - 1] ?? 0));
      out[i].five = until(60);
      out[i].ten = until(120);
    });
  });
  const offered = out.slice(1);
  return { floor, top: (a, b) => Math.max(floor, ...shared.slice(0, Math.max(offered[a].months, offered[b].months))), offers: offered };
}
/** The common sum of fairOf in words: the first month's, and how high it gets (whichever mix, or today's loans, lifts it). */
const sumWords = (floor: number, top: number) => (top - floor >= 50 ? `${nis(floor)} בחודש, ועד ${nis(top)} בהמשך` : `${nis(floor)} בחודש`);
/** A cost goal's own measure, its λ of the worst economy, on the equal-payment totals. */
const fairCost = (x: Fair, lambda: number) => (1 - lambda) * x.race[0] + lambda * Math.max(...x.race);
/**
 * `x` hurts no kind of client against `inc`: the one who pays the same either way, the one who pockets the difference and
 * the one who leaves after ten years are no worse off; the one who leaves after five is not materially worse off (a
 * mix with cheaper money can take longer to earn its costs), and the worst economy asks for no materially higher payment.
 */
function fairlyHolds(ctx: Ctx, x: Fair, inc: Fair): boolean {
  const neutral = MATERIAL.neutral(ctx.ref.paid);
  return (
    x.race[0] <= inc.race[0] + neutral && x.pv <= inc.pv + neutral && x.ten <= inc.ten + neutral &&
    x.five <= inc.five + MATERIAL.cost(todayCostOf(ctx)) && x.peak <= inc.peak + MATERIAL.monthly(ctx.ref.monthly)
  );
}
/** …and it is materially cheaper at an equal payment, and cheaper on the goal's own measure of it. */
const fairlyBeats = (ctx: Ctx, x: Fair, inc: Fair, lambda: number) =>
  inc.race[0] - x.race[0] >= MATERIAL.cost(todayCostOf(ctx)) && fairCost(x, lambda) < fairCost(inc, lambda) - MATERIAL.neutral(ctx.ref.paid) && fairlyHolds(ctx, x, inc);

/**
 * חיסכון בהחזר יציב (owner, 2026-12-21). חיסכון מקסימלי is solved for the least shekels paid in all, and that total
 * favours a mix whose payment climbs and ends sooner over one with cheaper money. The mix that is cheapest when the same
 * sum is paid every month is another answer, for another client: the one who keeps paying it. So it never takes the
 * saving's place (a client who spends the difference pays more in all with it), and stands as a line of its own where it
 * beats the saving on every reading of fairlyBeats. It is found by solving for the least present value, which ranks
 * mixes nearly as an equal payment does and which the solver can minimise, and by reading the other goals' mixes, all
 * under savings' own rules (proposalOf, judge). It travels on the saving as Proposal.twin until steadyLines sets it out.
 */
const FAIR_LAMBDAS = [0, 0.25, 0.5];
function fairSaving(ctx: Ctx, sv: Solved, own: Proposal, solvedBy: Map<GoalId, Solved>): Proposal | null {
  const c = sv.ctx ?? ctx;
  if (own.status !== "ok" || !sv.spec || !sv.plan.ok || !ctx.input.forecastOn || ctx.ref.due > 0 || hasBalloon(sv.plan)) return null;
  const cands: Proposal[] = [];
  const seen = new Set<Plan>([sv.plan]);
  const add = (x0: Solved) => {
    // (What holding the cheap debts would cost was measured on the saving's own mix: said as that.)
    const x: Solved = x0.cheapLifted && x0.liftGain !== undefined ? { ...x0, liftFromSavings: true } : x0;
    if (!x.plan.ok || seen.has(x.plan) || hasBalloon(x.plan) || movesHeld(x.plan, sv.spec) || lockedIn(x.ctx ?? ctx, x.plan)) return;
    seen.add(x.plan);
    const p = proposalOf(x.ctx ?? ctx, "savings", x);
    if (p.status === "ok" && p.metrics.monthly <= ctx.budget + 0.5 && p.checks.every((k) => k.ok) && !sameMix(p, own)) cands.push(p);
  };
  const cols = sv.cols ?? c.cols;
  const seeds: Seed[] = [seedOf(sv.plan, cols)];
  for (const [g, o] of Array.from(solvedBy.entries())) {
    // (In savings' own structure and at its own lender only: another one is the structure choice's to make.)
    if (g === "savings" || g === "payment" || !o.plan.ok || (o.ctx ?? ctx) !== c || crosses(ctx, "savings", g)) continue;
    seeds.push(seedOf(o.plan, o.cols ?? c.cols));
    // (A goal that looks at fewer terms brings its columns beside the whole grid's: a kept debt is priced at its own term.)
    const own = new Set((o.cols ?? []).map((x) => x.key));
    const grid = o.cols && [...o.cols, ...c.cols.filter((x) => !own.has(x.key))];
    // (Its objective is that goal's: what the line says of a small tranche or a moved debt is measured on savings' own.)
    const plan: Plan = { ...o.plan, objective: costObjective(c, sv.spec, o.plan, grid ?? c.cols) };
    const kept = KEEP_SLIVER.get(o.plan);
    if (kept) KEEP_SLIVER.set(plan, kept);
    if (!seen.has(o.plan)) add({ ...sv, plan, cols: grid, meta: { ...(sv.meta ?? {}), adopted: g, fair: 1 } });
    seen.add(o.plan);
  }
  for (const lambda of FAIR_LAMBDAS) {
    const spec: Spec = { ...sv.spec, measure: "pv", lambda, typedCostCap: null };
    const plan = solveTermsRaw(c.debts, cols, spec, seeds, sv.plan, 2);
    if (plan.ok) add(settleSlivers(c, "savings", { ...sv, plan, spec }));
  }
  if (!cands.length) return null;
  const lambda = lambdaOf(ctx, "savings");
  const f = fairOf(ctx, [own, ...cands]);
  let at = 0;
  for (let i = 1; i < f.offers.length; i++) if (fairlyBeats(ctx, f.offers[i], f.offers[0], lambda) && (!at || fairCost(f.offers[i], lambda) < fairCost(f.offers[at], lambda))) at = i;
  if (!at) return null;
  return { ...cands[at - 1], label: LABEL.steady };
}

/* ------------------------------------------------------------ the proposal */

function proposalOf(ctx: Ctx, goal: GoalId, solved: Solved): Proposal {
  const { plan } = solved;
  const empty = (status: Proposal["status"], note: string): Proposal => ({
    goal,
    label: LABEL[goal],
    tagline: TAGLINE[goal],
    status,
    note,
    rows: [],
    target: 0,
    metrics: ctx.today.metrics,
    delta: { monthly: 0, months: 0, totalPaid: 0, totalCost: 0, totalInterest: 0, pv: 0 },
    costs: { prepaymentFees: 0, feesEstimated: false, setup: 0, financed: true, breakEvenMonths: null },
    moves: [],
    tranches: [],
    reasons: [],
    caveats: [],
    checks: [],
    stress: [],
  });
  if (ctx.blocked) return empty("unavailable", ctx.blocked);
  if (!plan.ok) {
    const mortgageBal = sum(ctx.debts.filter((d) => d.group === "mortgage").map((d) => d.balance));
    const overLtv = ctx.propertyValue && mortgageBal / ctx.propertyValue > LTV_MAX[ctx.input.profile.propertyType];
    const gap = equityGap(ctx);
    // Under the advisor's bounds (AutoMixInput.bounds) it is the bounds, with the rules, that leave no mix.
    const bounded = !!ctx.base.bounds;
    const why = gap
      ? gap
      : overLtv
        ? `שיעור המימון היום ${pct(mortgageBal / ctx.propertyValue!)}, מעל ${pct(LTV_MAX[ctx.input.profile.propertyType])}. מחזור אסור להגדיל אותו (הוראה 329 סעיף 9), ועמלות ועלויות שממומנות בהלוואה מגדילות אותו, ולכן יש לשלם אותן במזומן.`
        : goal === "years" || goal === "savings" || goal === "stable"
          ? bounded
            ? `אין תמהיל בגבולות שנקבעו שעומד בכל הכללים בהחזר של עד ${nis(ctx.budget)}.`
            : `אין תמהיל שעומד בכל הכללים בהחזר של עד ${nis(ctx.budget)}. המסגרת נמוכה מדי לתנאי השוק של הלקוח.`
          : bounded
            ? "אין תמהיל בגבולות שנקבעו שעומד בכל הכללים יחד."
            : "אין תמהיל שעומד בכל הכללים יחד.";
    return empty("unavailable", why);
  }
  let { rows, tranches } = rowsOf(ctx, plan);
  let book = bookOf(rows, ctx.input, ctx.f);
  // Rounding the tranches can move the typed payment by a few shekels: re-solve
  // under a tighter budget. The rows, the book and the plan are always the same
  // mix (the last re-solve that had an answer).
  let used = plan;
  let usedSpec = solved.spec;
  for (let i = 0; i < 3 && goal !== "payment" && book.metrics.monthly > ctx.budget + 0.5; i++) {
    const over = book.metrics.monthly - ctx.budget;
    // The goal's own problem, its budget tightened by the overshoot.
    const base = solved.spec ?? costSpec(ctx, goal);
    const cap = Math.min(base.budget ?? ctx.budget, ctx.budget) - over - 2 * (i + 1);
    const spec = { ...base, budget: cap };
    // (The mix itself is a start only when it meets the tightened budget: a start the search cannot improve on is kept as it is, over the budget: fuzz seed 11 Z175.)
    const q = solveTermsRaw(ctx.debts, solved.cols ?? ctx.cols, spec, POOL, restart(ctx, used, spec, solved.cols ?? ctx.cols));
    if (!q.ok) break;
    used = q;
    usedSpec = spec;
    ({ rows, tranches } = rowsOf(ctx, used));
    book = bookOf(rows, ctx.input, ctx.f);
  }
  // A re-solved mix is read for slivers and for debts cheaper to keep under the
  // spec it was solved to, and kept when the read-out still holds the budget.
  if (used !== plan && usedSpec) {
    const sv2 = keepCheaper(ctx, unsliver(ctx, goal, { ...solved, plan: used, spec: usedSpec }));
    if (sv2.plan !== used) {
      const r2 = rowsOf(ctx, sv2.plan);
      const b2 = bookOf(r2.rows, ctx.input, ctx.f);
      if (b2.metrics.monthly <= ctx.budget + 0.5) {
        used = sv2.plan;
        ({ rows, tranches } = r2);
        book = b2;
      }
    }
  }
  // The five-year guard the solve held, on these rows (holdGuard): a mix that
  // breaks it between the solver's sample months or by the rounding is solved
  // again under a lower cap, within the goal's own ceiling; one that still
  // cannot hold it is stated as holding none (guardOf). Not the payment goal's,
  // nor a mix adopted from another goal: the display order made them the lowest
  // payment of all, and a re-solve here would undo it (corpus L43 budget-low:
  // payment adopted מאוזן's ₪6,879 and its repair under payment's own problem
  // came back at ₪6,994). Their guard is what their rows hold.
  const g5 = solved.guard;
  if (g5?.kind && usedSpec && goal !== "payment" && solved.meta?.adopted === undefined && !guardHolds(book, g5)) {
    const fixed = holdGuard(ctx, { ...solved, plan: used, spec: usedSpec }, g5);
    if (fixed && fixed.plan !== used) {
      const r2 = rowsOf(ctx, fixed.plan);
      const b2 = bookOf(r2.rows, ctx.input, ctx.f);
      if (b2.metrics.monthly <= ceilingOf(ctx, goal, solved) + 0.5) {
        used = fixed.plan;
        usedSpec = fixed.spec;
        ({ rows, tranches } = r2);
        book = b2;
        // The repaired mix is read for slivers under the spec it was repaired to,
        // and the leaner mix is kept when its rows still hold the ceiling and the
        // guard; where they do not, the sliver stays and says so. (Corpus L43 at
        // 0% inflation: the repair left קל"צ ₪53,000 and מ"צ ₪50,000 of
        // ₪1,177,425 with no reason, and nothing read them again.)
        const sv3 = keepCheaper(ctx, unsliver(ctx, goal, { ...solved, plan: used, spec: usedSpec }));
        if (sv3.plan !== used) {
          const r3 = rowsOf(ctx, sv3.plan);
          const b3 = bookOf(r3.rows, ctx.input, ctx.f);
          if (b3.metrics.monthly <= ceilingOf(ctx, goal, solved) + 0.5 && guardHolds(b3, g5)) {
            used = sv3.plan;
            ({ rows, tranches } = r3);
            book = b3;
          } else {
            const why = new Map(SLIVER_REASON.get(used) ?? []);
            for (const x of sliversOf(used, solved.cols ?? ctx.cols)) {
              const k = `${famOf(x)}`;
              if (!why.has(k)) why.set(k, "מסלול קטן שנשאר כי בלעדיו ההחזר עולה מעל התקרה בחמש השנים הקרובות בתרחישי הלחץ");
            }
            SLIVER_REASON.set(used, why);
          }
        }
      }
    }
  }
  if (usedSpec !== solved.spec) solved = { ...solved, spec: usedSpec };
  const refi = new Set(used.refinance);
  const t = ctx.today.metrics;
  const m = book.metrics;
  const fees = sum(ctx.debts.filter((d) => refi.has(d.id)).map((d) => d.fee));
  const feesEstimated = ctx.debts.some((d) => refi.has(d.id) && d.feeEstimated);
  const setup = used.setupHousing + used.setupAp;
  const verdict = judge(ctx, goal, solved, used, book, rows, tranches);
  const be = verdict.be;

  // What each decision is worth: the goal's own problem re-solved with that one
  // debt's decision flipped (terms held). The number every "why" leads with.
  const flips = flipEffects(ctx, solved, used);
  const worstK = 1 + book.paid.slice(1).reduce((b, x, k, a) => (x > a[b] ? k : b), 0);
  const fc: FlipCtx = { monthlyNow: book.metrics.monthly, budget: ceilingOf(ctx, goal, solved), budgetGoal: goal !== "payment", goal, months: book.metrics.months, worstK, variant: ctx.variant, keepTest: (d) => keepTest(ctx, goal, solved, used, d), full: (d) => fullHome(ctx, rows, d) };
  // Moves, each with the figures that decided it.
  const moves: DebtMove[] = ctx.debts.map((d) => {
    const moved = refi.has(d.id);
    const action: DebtMove["action"] = !moved ? "keep" : d.group === "loan" ? "consolidate" : "refinance";
    const todayRate = d.priced.pay[0].length ? effectiveRate(ctx, d) : d.rate;
    let why: string;
    if (!moved) {
      if (d.lock) why = d.lock;
      else if (goal === "consolidate" && d.group === "mortgage") why = "המשכנתא נשארת כמות שהיא באיחוד הלוואות";
      else why = whyKept(ctx, d, flips.get(d.id), fc, todayRate);
    } else {
      why = whyMoved(ctx, d, flips.get(d.id), fc, todayRate, goal);
      if (solved.cheapLifted && ctx.cheapBy.has(d.id)) why += ` ${liftWords(ctx.cheapBy.get(d.id)!, goal, solved.liftGain, !!solved.liftAtLeast, !!solved.liftFromSavings)}.`;
    }
    return {
      id: d.id,
      label: d.label,
      group: d.group,
      segment: d.segment,
      balance: Math.round(d.balance),
      rate: d.rate,
      months: d.months,
      action,
      why,
      fee: moved ? d.fee : 0,
      feeEstimated: moved ? d.feeEstimated : false,
      ...(d.due || d.called ? { due: true } : {}),
      ...(!moved && (d.cure ?? 0) > 0 ? { cure: Math.round(d.cure!) } : {}),
      ...(solved.spec?.hold?.includes(d.id) && ctx.cheapBy.has(d.id) ? { heldCheap: Math.round(ctx.cheapBy.get(d.id)! * 100) / 100 } : {}),
    };
  });

  const delta = {
    monthly: m.monthly - t.monthly,
    months: m.months - t.months,
    totalPaid: m.totalPaid - t.totalPaid,
    totalCost: m.totalCost - t.totalCost,
    totalInterest: m.totalInterest - t.totalInterest,
    pv: m.pv - t.pv,
  };
  // Measured against ctx.ref — today's read-out, plus (override) the debt due now that it leaves out.
  const R = ctx.ref;
  const fPaidDelta = book.paid[0] - R.paid;
  const typedPaidDelta = m.totalPaid - R.typedPaid;
  const worst = (b: Book) => Math.max(...b.paid.slice(1));
  const worstDelta = worst(book) - R.worst;
  const relief = R.monthly - m.monthly;

  // Status: judge (each goal on its own measure, then the gates).
  let status = verdict.status;
  let note = verdict.note;
  const held = ceilingOf(ctx, goal, solved);
  const newMoney = sum(tranches.map((x) => x.amount));
  const balance = goal === "balanced" ? balanceOf(solved, relief, -fPaidDelta) : undefined;
  tranches = tranches.map((x) => {
    const why = sliverWhy(ctx, goal, solved, used, x, tranches);
    return why ? { ...x, keptSmall: why } : x;
  });
  // An all-purpose loan under the bank minimum stands only under the rule's own
  // exception (rules.ts BANK_AP_MIN): the tranche says which, and so does a caveat.
  const apSmall = apSmallWhy(ctx, refi, tranches);
  if (apSmall) tranches = tranches.map((x) => (x.segment === "allPurpose" ? { ...x, keptSmall: apSmall } : x));

  const reasons = reasonsOf(ctx, goal, book, tranches, refi, fPaidDelta, worstDelta, be, fees + setup, solved);
  const structureWhy = structureText(ctx, solved, book, refi);
  if (structureWhy) reasons.splice(Math.min(2, reasons.length), 0, structureWhy);
  // Five at most; the sentence on the debt due now is never the one dropped.
  const dueText = R.due > 0 ? nis(R.due) : null;
  while (reasons.length > 5) {
    let i = reasons.length - 1;
    while (i > 0 && dueText && reasons[i].includes(dueText)) i--;
    reasons.splice(i, 1);
  }
  const caveats = caveatsOf(ctx, goal, book, refi, fPaidDelta, delta, solved, rows);
  if (apSmall) caveats.push(apSmall);
  // An estimated fee the break-even rests on: offered when it pays back at the
  // band's low end, and said when it does not at its high end (fees.ts FEE_BAND).
  const band = verdict.band;
  if (status === "ok" && band && (goal === "savings" || goal === "balanced" || goal === "stable")) {
    const within = (x: number | null) => x !== null && x <= BREAK_EVEN_MAX;
    const range = `${nis(band.feeLow)} עד ${nis(band.feeHigh)}`;
    if (!within(band.high))
      caveats.push(
        within(be)
          ? `עמלות הפירעון הן הערכה, ${range}. בהערכה עצמה העלויות חוזרות תוך ${be} חודשים, ובקצה העליון של הטווח ${band.high === null ? "הן לא חוזרות" : `רק אחרי ${band.high} חודשים`}. יש לבקש מכתב יתרה לפני ההגשה.`
          : within(band.low)
            ? `עמלות הפירעון הן הערכה, ${range}, והעלויות חוזרות תוך ${BREAK_EVEN_MAX / 12} שנים רק אם הבנק גובה את הנמוך שבטווח: אז הן חוזרות תוך ${band.low} חודשים, ובהערכה עצמה ${be === null ? "הן לא חוזרות" : `רק אחרי ${be} חודשים`}. יש לבקש מכתב יתרה לפני ההגשה.`
            : // (יציבות מרבית alone may cost more than it returns, by design: judge.)
              `עמלות הפירעון הן הערכה, ${range}, וגם בנמוך שבטווח העלויות ${band.low === null ? "לא חוזרות" : `חוזרות רק אחרי ${band.low} חודשים`}: כאן משלמים על היציבות. יש לבקש מכתב יתרה לפני ההגשה.`
      );
  }
  // Under the override, the proposal the cost-share gate would have refused says so.
  if (status === "ok" && ctx.override && newMoney > 0 && fees + setup > REFI_COST_MAX * newMoney)
    caveats.push(`העלויות החד־פעמיות של המחזור, ${nis(fees + setup)}, הן ${shareText((fees + setup) / newMoney)} מהכסף החדש (${nis(newMoney)}), גבוהות מדי ביחס לחוב, והתמהיל נבנה למרות זאת.`);
  const checks = checksOf(ctx, rows, used, m, goal, held);
  if (status === "ok" && checks.some((c) => !c.ok)) {
    status = "unavailable";
    note = `נכשלה בדיקה: ${checks.filter((c) => !c.ok).map((c) => c.label).join(", ")}`;
  }
  const guard = guardOf(ctx, goal, solved, book);
  const moveGroups = moveGroupsOf(moves);
  return {
    goal,
    label: LABEL[goal],
    // Stability that cannot keep its promise within the budget says what it is instead.
    tagline: goal === "stable" && !stableKept(book, m.monthly) ? "התמהיל היציב ביותר בתוך ההחזר של היום" : TAGLINE[goal],
    status,
    note,
    ...(goal !== "payment" ? { budget: Math.round(held) } : {}),
    structure: isBankVariant(ctx.variant) ? "bank" : ctx.variant,
    ...(structureWhy ? { structureWhy } : {}),
    // Always set on a bank structure: "move" when the whole mortgage goes to another
    // bank (the move structure, or a bank the advisor picked that does not hold it).
    ...(isBankVariant(ctx.variant) ? { refinance: ctx.variant === "bankMove" || ctx.moveWhole ? ("move" as const) : ("internal" as const) } : {}),
    ...(isBankVariant(ctx.variant) ? { priceBank: ctx.priceBank } : {}),
    ...(isBankVariant(ctx.variant) && ctx.bankTo ? { bankTo: { ...ctx.bankTo, name: BANK_RECORD[ctx.bankTo.id]!, /* (An old mortgage badly late is said, and is no mark: it turns no choice.) */ ...(ctx.accept?.signs.length ? { accept: viewOf(ctx.accept) } : ctx.accept?.was ? { accept: { ...viewOf(ctx.accept), doubt: 0 as const } } : {}) } } : {}),
    ...(ctx.lender ? { lender: lenderLineOf(ctx) } : {}),
    rows,
    target: Math.round(sum(owedOnly(rows).map((r) => Number(r.amount) || 0))),
    metrics: m,
    delta,
    ...(balance ? { balance } : {}),
    costs: { prepaymentFees: fees, feesEstimated, setup, financed: true, breakEvenMonths: be },
    moves,
    ...(moveGroups ? { moveGroups } : {}),
    tranches,
    ...(guard ? { guard } : {}),
    reasons,
    caveats,
    checks,
    // With debt due now the stress panel's "today" is the reference: today cannot go on as it is.
    stress: stressOf(ctx.ref.book ?? ctx.today, book),
  };
}

/**
 * Debt due now that the property cannot carry: every mortgage row stays secured
 * on it (kept, or refinanced into the new loan), the due debt and its cures must
 * be paid from new money on it, and the one-off costs come on top. When that is
 * more than the lender's cap on the property, no goal can be built, and the note
 * says by how much (audit U7: r05 under a non-bank and the override, a ₪760,000
 * property: ₪418k of mortgage and ₪381k due against the lender's 80%, ₪608k).
 */
function equityGap(ctx: Ctx): string | null {
  const ltv = ctx.base.ltv;
  if (!ltv || !ctx.propertyValue || !(ctx.ref.due > 0)) return null;
  const mortgage = sum(ctx.debts.filter((d) => d.group === "mortgage" && !d.due).map((d) => d.balance)) + (ctx.base.secured?.balance ?? 0);
  const fees = sum(ctx.debts.filter((d) => d.forced && d.group === "mortgage").map((d) => d.fee + (d.openFee ?? 0))) + sum(ctx.debts.filter((d) => d.due).map((d) => d.openFee ?? 0));
  const setup = ctx.base.setupAp + (ctx.debts.some((d) => d.forced && d.group === "mortgage") ? ctx.base.setupHousing - (ctx.base.setupApShared ?? 0) : 0);
  const need = mortgage + ctx.ref.due + fees + setup;
  const share = ltv.withAp;
  const cap = share * ltv.value;
  if (need <= cap + 1) return null;
  const what = ctx.debts.every((d) => !d.due || d.due.kind === "cash") ? "הסכום הנוסף" : "החוב שעומד לפירעון";
  return `${what}, ${nis(ctx.ref.due)}, יחד עם המשכנתא (${nis(mortgage)}) ועלויות המחזור, הם ${nis(need)} בביטחון הנכס, מעל ${nis(cap)} שהמלווה מממן (${pct(share)} משווי של ${nis(ltv.value)}). חסרים כ-${nis(Math.ceil((need - cap) / 1000) * 1000)}: הון עצמי, ביטחון נוסף או שמאות גבוהה יותר.`;
}

/** The lender's room for the client's request on this structure, ₪ (equityGap's own measure, the request left out); null unknown. */
function cashRoom(ctx: Ctx): number | null {
  const ltv = ctx.base.ltv;
  if (!ltv || !ctx.propertyValue) return null;
  const cash = sum(ctx.debts.filter((d) => d.due?.kind === "cash").map((d) => d.balance));
  const mortgage = sum(ctx.debts.filter((d) => d.group === "mortgage" && !d.due).map((d) => d.balance)) + (ctx.base.secured?.balance ?? 0);
  const fees = sum(ctx.debts.filter((d) => d.forced && d.group === "mortgage").map((d) => d.fee + (d.openFee ?? 0))) + sum(ctx.debts.filter((d) => d.due).map((d) => d.openFee ?? 0));
  const setup = ctx.base.setupAp + (ctx.debts.some((d) => d.forced && d.group === "mortgage") ? ctx.base.setupHousing - (ctx.base.setupApShared ?? 0) : 0);
  return ltv.withAp * ltv.value - (mortgage + (ctx.ref.due - cash) + fees + setup);
}

/**
 * Proposal.moveGroups: rows under SMALL_MOVE of one lender, track and decision
 * folded into one line with their count and sum (audit P1: L44 מאוזן listed 14
 * moved rows, some of ₪1,014 to ₪2,542, each with its own sentence). Every other
 * move stays a line of its own, in order. undefined when nothing folds.
 */
function moveGroupsOf(moves: DebtMove[]): MoveGroup[] | undefined {
  const key = (m: DebtMove) => `${m.label}|${m.action}|${m.segment}`;
  const small = new Map<string, DebtMove[]>();
  for (const m of moves) if (m.balance < SMALL_MOVE && !m.due) small.set(key(m), [...(small.get(key(m)) ?? []), m]);
  if (!Array.from(small.values()).some((xs) => xs.length > 1)) return undefined;
  const out: MoveGroup[] = [];
  const done = new Set<string>();
  const verb: Record<DebtMove["action"], string> = { keep: "נשארים", refinance: "ממוחזרים", consolidate: "מאוחדים" };
  for (const m of moves) {
    const xs = m.balance < SMALL_MOVE && !m.due ? small.get(key(m)) : undefined;
    if (xs && xs.length > 1) {
      if (done.has(key(m))) continue;
      done.add(key(m));
      const balance = sum(xs.map((x) => x.balance));
      const fee = sum(xs.map((x) => x.fee));
      out.push({
        ids: xs.map((x) => x.id),
        label: m.label,
        action: m.action,
        count: xs.length,
        balance,
        fee,
        why: `${xs.length} מסלולים של ${m.label}, כל אחד מתחת ל-${nis(SMALL_MOVE)} ובסך הכול ${nis(balance)}, ${verb[m.action]} יחד${fee > 0 ? `, עם עמלות פירעון של ${nis(fee)}` : ""}.`,
      });
    } else out.push({ ids: [m.id], label: m.label, action: m.action, count: 1, balance: m.balance, fee: m.fee, why: m.why });
  }
  return out;
}

/** What a proposal's status rests on: the status, its note, the gate (if any) that refused a material gain, and the break-even figures. */
type Verdict = {
  status: Proposal["status"];
  note?: string;
  /**
   * The gate that turned a material gain into "no-gain" (runGoals then looks
   * for the best mix that passes it): break-even, present value, the costs'
   * share, savings' typed read-out (the owner's rule that a saving the board
   * contradicts is not claimed), stability's price.
   */
  gate: "breakEven" | "pv" | "share" | "typed" | "price" | null;
  /** Stability's figures, for the price test's levels (stable only). */
  stable?: { now: number; next: number; protection: number };
  be: number | null;
  /** Estimated fees (fees.ts FEE_BAND): break-even at the band's low and high fee, months (null = never). */
  band: { low: number | null; high: number | null; feeLow: number; feeHigh: number } | null;
};

/**
 * A proposal's status: each goal on its own measure (rules.ts MATERIAL), then
 * the gates an advisor applies before filing a cost goal: the switching costs
 * come back within BREAK_EVEN_MAX months and (savings, balanced) the saving is
 * not only payments moved earlier (present value). Break-even is measured
 * against the reference, like every other "versus today" figure: with debt due
 * now today's payments leave that debt out, and against today a proposal is
 * never ahead (audit W5: r05 under the override at a bank tier read savings
 * "the costs never return" while it saved ₪429,281 against the reference). An
 * estimated fee is tested at both ends of its band: a move that cannot pay back
 * even at the band's low fee is refused; one that pays back only at the point
 * estimate or the low end is offered with a caveat (caveatsOf). The one-off
 * costs' share of the new money binds every goal.
 */
function judge(ctx: Ctx, goal: GoalId, solved: Solved, used: Plan, book: Book, rows: ImportedLoan[], tranches: NewTranche[]): Verdict {
  const R = ctx.ref;
  const m = book.metrics;
  const refi = new Set(used.refinance);
  const moved = ctx.debts.filter((d) => refi.has(d.id));
  const fees = sum(moved.map((d) => d.fee));
  const setup = used.setupHousing + used.setupAp;
  const refBook = R.book ?? ctx.today;
  const be = refi.size ? breakEven(refBook, book, fees + setup) : null;
  const band = refi.size ? bandBreakEven(ctx, refBook, book, rows, moved, fees + setup) : null;
  const fPaidDelta = book.paid[0] - R.paid;
  const typedPaidDelta = m.totalPaid - R.typedPaid;
  const relief = R.monthly - m.monthly;
  let gate: Verdict["gate"] = null;
  let stable: Verdict["stable"];

  const neutral = MATERIAL.neutral(R.paid);
  const monthlyGain = relief >= MATERIAL.monthly(R.monthly);
  const todayCost = todayCostOf(ctx);
  // A saving is claimed only when the forecast shows it AND the board's typed
  // read-out does not contradict it (shows no more than the neutral residue).
  const costGain = -fPaidDelta >= MATERIAL.cost(todayCost) && typedPaidDelta <= neutral;
  let status: Proposal["status"] = "ok";
  let note: string | undefined;
  const mortgageNow = sum(ctx.debts.filter((d) => d.group === "mortgage").map((d) => d.balance));
  const overLtv = !!ctx.propertyValue && mortgageNow / ctx.propertyValue > LTV_MAX[ctx.input.profile.propertyType];
  const curedKept = ctx.debts.filter((d) => !refi.has(d.id) && !d.forced && (d.cure ?? 0) > 0);
  if (!refi.size && !curedKept.length) {
    status = "no-gain";
    note = overLtv
      ? `שיעור המימון היום ${pct(mortgageNow / ctx.propertyValue!)}, מעל ${pct(LTV_MAX[ctx.input.profile.propertyType])}. מחזור אסור להגדיל אותו (הוראה 329 סעיף 9), ולכן אין מהלך שממומן בהלוואה. מחזור שבו העלויות משולמות במזומן ייבדק ידנית.`
      : goal === "years"
        ? yearsNote(ctx, m, solved)
        : "שום מהלך לא משפר את התמהיל הנוכחי ביעד הזה, ועדיף להשאיר אותו כמות שהוא.";
  } else if (goal === "payment" || goal === "consolidate") {
    // With debt due now there is no "stay as you are": clearing it IS the goal's answer.
    if (!monthlyGain && R.due === 0) {
      status = "no-gain";
      note = `ההחזר יורד רק ב-${nis(relief)}, פחות מהסף של ${nis(MATERIAL.monthly(R.monthly))} שמצדיק מחזור.`;
    }
    // The price of relief (rules.ts RELIEF_PRICE_MAX): a relief that costs more than it can pay back, even
    // kept 30 years, leaves the client worse off than today on the goal's own measure (seed 4242 F17).
    else if (goal === "payment" && R.due === 0 && !ctx.reliefFirst && book.paid[0] - ctx.ref.paid > payPrice(ctx) * relief) {
      status = "no-gain";
      note = `ההחזר יורד ב-${nis(relief)}, אבל כל שקל הקלה בחודש עולה כ-${nis((book.paid[0] - ctx.ref.paid) / Math.max(1, relief))} בסך התשלומים בתחזית, יותר מ-₪${RELIEF_PRICE_MAX} שהקלה יכולה להחזיר גם אם תימשך 30 שנה.`;
    }
  } else if (goal === "years") {
    // Shortening never costs more than the reference (yearsCaps): the solves hold
    // it, and this holds it on the rows as the board prices them.
    const dearer = fPaidDelta > neutral || typedPaidDelta > neutral;
    if (R.months - m.months < MATERIAL.months || dearer) {
      status = "no-gain";
      note =
        dearer && R.months - m.months >= MATERIAL.months
          ? `קיצור של ${R.months - m.months} חודשים עולה ${nis(Math.max(fPaidDelta, typedPaidDelta))} יותר בסך הכול.${cheaperThanNewMoney(ctx, false)}`
          : yearsNote(ctx, m, solved);
    }
  } else if (goal === "savings") {
    if (!costGain) {
      status = "no-gain";
      note =
        typedPaidDelta > neutral && -fPaidDelta >= MATERIAL.cost(todayCost)
          ? `בתחזית חוסכים ${nis(-fPaidDelta)}, אבל לפי הריבית המוקלדת בלוח סך התשלומים עולה ב-${nis(typedPaidDelta)}, ולא מציגים חיסכון שהלוח סותר.`
          : `החיסכון בתחזית הוא ${nis(Math.max(0, -fPaidDelta))}, פחות מהסף של ${nis(MATERIAL.cost(todayCost))} שמצדיק את העלויות והטרחה.`;
      if (typedPaidDelta > neutral && -fPaidDelta >= MATERIAL.cost(todayCost)) gate = "typed";
    }
  } else if (goal === "balanced") {
    // Either measure carries it: a material relief that costs no more than the
    // neutral residue, or a material saving (the savings test) at a payment no
    // higher than the reference's.
    const reliefOk = monthlyGain && fPaidDelta <= neutral && typedPaidDelta <= neutral;
    const savingOk = costGain && relief >= -0.5;
    if (!reliefOk && !savingOk) {
      status = "no-gain";
      note =
        monthlyGain && (fPaidDelta > neutral || typedPaidDelta > neutral)
          ? `ההקלה של ${nis(relief)} בחודש מייקרת את סך התשלומים ב-${nis(Math.max(fPaidDelta, typedPaidDelta))}, יותר מעיגול הסכומים, ומאוזן אינו מייקר אותו.`
          : -fPaidDelta >= MATERIAL.cost(todayCost) && typedPaidDelta > neutral
            ? `בתחזית חוסכים ${nis(-fPaidDelta)}, אבל לפי הריבית המוקלדת בלוח סך התשלומים עולה ב-${nis(typedPaidDelta)}, ולא מציגים חיסכון שהלוח סותר.`
            : "אין הקלה משמעותית בהחזר בלי לשלם יותר בסך הכול, ואין חיסכון משמעותי במסגרת ההחזר.";
    }
  } else if (goal === "stable") {
    // Stability is claimed in the payment it promises: the highest payment over
    // the whole life, in the worst economy, falls materially against today's mix.
    // Its price is stated and capped: the forecast extra cost may not exceed
    // STABLE_PRICE of the payments it removes in that economy.
    const s = stabilityOf(refBook, refPay(R), book, m.monthly);
    stable = { now: s.now, next: s.next, protection: s.protection };
    if (s.now - s.next < MATERIAL.monthly(R.monthly)) {
      status = "no-gain";
      note =
        s.next < s.now
          ? `בתרחיש הגרוע ההחזר הגבוה ביותר יורד רק ב-${nis(s.now - s.next)}, מ-${nis(s.now)} ל-${nis(s.next)}, פחות מהסף של ${nis(MATERIAL.monthly(R.monthly))}, ואין יציבות שמצדיקה מחזור.`
          : `בתרחיש הגרוע ההחזר הגבוה ביותר לא יורד (${nis(s.next)} מול ${nis(s.now)} היום), ואין יציבות שמצדיקה מחזור.`;
    } else if (fPaidDelta > neutral && fPaidDelta > STABLE_PRICE * s.protection) {
      status = "no-gain";
      note = `היציבות עולה ${nis(fPaidDelta)} בתחזית, יותר מרבע מהתשלומים שהיא חוסכת בתרחיש הגרוע (${nis(s.protection)} לאורך התקופה), ולכן יקרה מדי.`;
      gate = "price";
    }
  }
  if (status === "ok" && (goal === "savings" || goal === "balanced" || goal === "stable") && fees + setup > 0) {
    // Forecast present value when the forecast is on, the typed read-out's otherwise.
    const base = refBook.metrics;
    const pvNow = ctx.input.forecastOn ? base.outlook?.pv : base.pv;
    const pvNew = ctx.input.forecastOn ? m.outlook?.pv : m.pv;
    // Never ahead: a saving or a balanced relief that never pays its costs back is
    // not one (stability may, by design: it buys protection, capped by its own rule).
    // With an estimated fee the test is at the band's low end (it cannot pay at all otherwise).
    const test = band ? band.low : be;
    if ((test !== null && test > BREAK_EVEN_MAX) || (test === null && goal !== "stable")) {
      status = "no-gain";
      gate = "breakEven";
      const low = band ? `, וגם בעמלה הנמוכה בטווח ההערכה (${nis(band.feeLow + setup)}) ${band.low === null ? "הן לא חוזרות" : `רק אחרי ${band.low} חודשים`}` : "";
      note =
        be === null
          ? `העמלות והעלויות, ${nis(fees + setup)}, לא חוזרות לאורך חיי ההלוואה${low}, ולכן המחזור לא כדאי ביעד הזה.`
          : `העמלות והעלויות, ${nis(fees + setup)}, חוזרות רק אחרי ${be} חודשים, יותר מ-${BREAK_EVEN_MAX / 12} שנים${low}, ולכן המחזור לא כדאי ביעד הזה.`;
    } else if (goal !== "stable" && pvNow !== undefined && pvNew !== undefined && pvNew > pvNow + 1) {
      // (Stability may cost a little by design: its own rule caps that price.)
      status = "no-gain";
      gate = "pv";
      note = `בערך נוכחי, בהיוון של ${ctx.input.discountRate}% בשנה, התמהיל עולה ${nis(pvNew - pvNow)} יותר מהיום: החיסכון בסך התשלומים בא מתשלום מוקדם יותר, לא מריבית זולה יותר.`;
    }
  }
  // Debt due now with no budget given: the default budget is the reference's own
  // payment, which leaves a budget goal no room. Say so, and what would open it.
  if (status === "no-gain" && R.due > 0 && goal !== "payment" && goal !== "consolidate" && !(ctx.input.profile.budget && ctx.input.profile.budget > 0))
    note = `${note ?? ""} המסגרת היא ${nis(ctx.budget)}, ${ctx.budget - R.monthly > 0.5 ? `כמעט בדיוק ההחזר הנמוך ביותר שמסלק את החוב העומד לפירעון (${nis(R.monthly)})` : "ההחזר הנמוך ביותר שמסלק את החוב העומד לפירעון"}, ובה אין מקום ל${goal === "years" ? "קיצור" : goal === "savings" ? "חיסכון" : goal === "stable" ? "יציבות" : "שיפור"}. תקציב חודשי גבוה יותר שהלקוח יכול לשאת יפתח את היעד הזה.`.trim();
  // A budget-holding goal must hold it on the board's own read-out.
  const held = ceilingOf(ctx, goal, solved);
  if (status === "ok" && goal !== "payment" && m.monthly > held + 0.5) {
    status = "no-gain";
    note = `ההחזר ${nis(m.monthly)} חורג מהמסגרת ${nis(held)}`;
  }
  // One-off costs out of proportion to the debt (rules.ts REFI_COST_MAX), for
  // every goal: the override builds it anyway and says so in a caveat. It is the
  // first reason such a refinance is not offered, so its note replaces another
  // goal's own (L26 payment: −₪24 a month, and ₪3,130 of costs on ₪12,950).
  const newMoney = sum(tranches.map((x) => x.amount));
  // …unless the refinance plainly pays for them (rules.ts COST_EARNED).
  const pvBase = refBook.metrics;
  const pvToday = ctx.input.forecastOn ? pvBase.outlook?.pv : pvBase.pv;
  const pvMix = ctx.input.forecastOn ? m.outlook?.pv : m.pv;
  const pvGain = pvToday !== undefined && pvMix !== undefined ? pvToday - pvMix : null;
  const earned = pvGain !== null && pvGain >= COST_EARNED.pvMultiple * (fees + setup) && be !== null && be <= COST_EARNED.months;
  if (!ctx.override && newMoney > 0 && fees + setup > REFI_COST_MAX * newMoney && !earned) {
    if (status === "ok") gate = "share";
    status = "no-gain";
    note = costShareNote(newMoney, fees, setup);
  }
  return { status, note, gate, be, band, ...(stable ? { stable } : {}) };
}

/** The highest payment over a mix's whole life in each economy (month one as the read-out shows it). */
function lifePeak(book: Book, monthly: number): number[] {
  // As the stress panel shows it (stressOf): every regular payment of the forecast schedule, a balloon's lump excluded.
  void monthly;
  return book.regular.map((r) => Math.max(0, ...r));
}

/**
 * Stability in payment, against the reference: the worst economy's highest
 * payment over the whole life, today and in the mix, and what the mix removes
 * there month by month (₪ in total: the payments today's mix would make in that
 * economy above the mix's own).
 */
function stabilityOf(refBook: Book, refMonthly: number, book: Book, monthly: number): { now: number; next: number; k: number; protection: number } {
  const a = lifePeak(refBook, refMonthly);
  const b = lifePeak(book, monthly);
  const k = a.reduce((best, x, i) => (x > a[best] ? i : best), 0);
  const ra = refBook.regular[k];
  const rb = book.regular[k];
  let protection = 0;
  for (let i = 0; i < Math.max(ra.length, rb.length); i++) protection += Math.max(0, (ra[i] ?? 0) - (rb[i] ?? 0));
  return { now: Math.max(...a), next: Math.max(...b), k, protection };
}

/** breakEven on raw arrays: today's and the proposal's forecast payments and balances. */
function breakEvenOn(a: number[], ba: number[], b: number[], bb: number[]): number | null {
  const n = Math.max(a.length, b.length);
  let cum = 0;
  let hit: number | null = null;
  for (let m = 0; m < n; m++) {
    cum += (a[m] ?? 0) - (b[m] ?? 0);
    const d = cum + (ba[m] ?? 0) - (bb[m] ?? 0);
    if (d >= 0 && hit === null) hit = m + 1;
    if (d < 0) hit = null;
  }
  return hit === 1 ? 0 : hit;
}

/**
 * Break-even at the two ends of the estimated fees' band (fees.ts FEE_BAND): the
 * fee is financed, so a different fee changes the new money of its segment pro
 * rata, and with it that segment's payments and balances (a tranche's schedule
 * is linear in its principal). null when no moved debt's fee is an estimate with a band.
 */
function bandBreakEven(ctx: Ctx, refBook: Book, book: Book, rows: ImportedLoan[], moved: Debt[], cost: number): Verdict["band"] {
  const banded = moved.filter((d) => d.feeBand && d.fee > 0);
  if (!banded.length) return null;
  const per = (seg: Segment) => {
    const fresh = owedOnly(rows).filter((r) => r.source_type === AUTOMIX_SOURCE && (isFreshAp(r) ? "allPurpose" : "housing") === seg);
    const N = sum(fresh.map((r) => Number(r.amount) || 0));
    const pay: number[] = [];
    const bal: number[] = [];
    for (const r of fresh) {
      const s = scheduleIn(r, ctx.f, ECON[0]);
      addInto(pay, s.pay);
      addInto(bal, s.bal);
    }
    return N > 0 ? { pay: pay.map((x) => x / N), bal: bal.map((x) => x / N) } : null;
  };
  const unit = { housing: per("housing"), allPurpose: per("allPurpose") };
  const at = (end: "low" | "high") => {
    const pay = book.pay[0].slice();
    const bal = book.bal[0].slice();
    for (const d of banded) {
      const u = unit[d.segment];
      if (!u) continue;
      const delta = d.feeBand![end] - d.fee;
      for (let i = 0; i < u.pay.length; i++) {
        pay[i] = (pay[i] ?? 0) + delta * u.pay[i];
        bal[i] = (bal[i] ?? 0) + delta * u.bal[i];
      }
    }
    return cost + sum(banded.map((d) => d.feeBand![end] - d.fee)) <= 0 ? 0 : breakEvenOn(refBook.pay[0], refBook.bal[0], pay, bal);
  };
  const fees = sum(moved.map((d) => d.fee));
  return {
    low: at("low"),
    high: at("high"),
    feeLow: fees + sum(banded.map((d) => d.feeBand!.low - d.fee)),
    feeHigh: fees + sum(banded.map((d) => d.feeBand!.high - d.fee)),
  };
}

/** A share in words: two decimals near the 5% limit, one under 10%, none above. */
const shareText = (x: number) => pct(x, x < 0.06 ? 2 : x < 0.1 ? 1 : 0);

/** The cost-share note (rules.ts REFI_COST_MAX): the amount, the costs, their share, and that they are out of proportion to the debt. */
function costShareNote(newMoney: number, fees: number, setup: number): string {
  const cost = fees + setup;
  const parts = fees > 0 ? ` (עמלות פירעון ${nis(fees)} ועלויות פתיחה ${nis(setup)})` : "";
  const size =
    newMoney < BANK_AP_MIN
      ? ` הלוואה בגודל כזה גם קטנה מ-${nis(BANK_AP_MIN)}, ההלוואה הקטנה ביותר לכל מטרה בביטחון דירה שבנק מפרסם (מזרחי טפחות, ומסלול ירוק של ₪10,000 עד ₪60,000 רק ללקוחות המשכנתא שלו).`
      : "";
  return `הכסף החדש ${nis(newMoney)}, והעלויות החד־פעמיות של המחזור, ${nis(cost)}${parts}, הן ${shareText(cost / newMoney)} ממנו, יותר מ-${pct(REFI_COST_MAX)}. העלויות גבוהות מדי ביחס לחוב, ועדיף לפרוע אותו ממקור אחר או להשאיר אותו כמות שהוא.${size}`;
}

/**
 * A bank all-purpose loan under BANK_AP_MIN (rules.ts): the exception that
 * allows it, in one sentence (the tranche's keptSmall and a caveat), or null
 * when there is none to state. The solve holds the floor everywhere else
 * (solve.ts Spec.apMin), so a null here with a small loan is a broken rule
 * (scripts/automix-verify.mts says so).
 */
function apSmallWhy(ctx: Ctx, refi: Set<string>, tranches: NewTranche[]): string | null {
  if (ctx.pricing.tier.tier === "nonbank") return null;
  const N = sum(tranches.filter((x) => x.segment === "allPurpose").map((x) => x.amount));
  if (!(N > 0 && N < BANK_AP_MIN)) return null;
  const head = `הלוואה לכל מטרה של ${nis(N)}, פחות מ-${nis(BANK_AP_MIN)}, ההלוואה הקטנה ביותר לכל מטרה בביטחון דירה שבנק מפרסם`;
  const ap = ctx.debts.filter((d) => d.segment === "allPurpose");
  if (ap.some((d) => refi.has(d.id) && (d.due || d.called)) || ctx.debts.some((d) => !refi.has(d.id) && !d.forced && (d.cure ?? 0) > 0))
    return `${head}: היא נדרשת לפירעון החוב שעומד לפירעון, ובנק עשוי שלא לכתוב הלוואה בגודל כזה. יש לאמת מול המלווה.`;
  if ((ctx.variant === "bankMove" || ctx.moveWhole) && ap.some((d) => refi.has(d.id) && d.group === "mortgage"))
    return `${head}: מסלול המשכנתא שמטרתו כל מטרה עובר עם כל המשכנתא לבנק האחר. יש לוודא שהבנק החדש כותב אותו בסכום הזה.`;
  if (ctx.base.apMin === AP_GREEN.min && N >= AP_GREEN.min)
    return `${head}: מזרחי טפחות מציע ללקוחות המשכנתא שלו שיש להם חשבון עו"ש בבנק הלוואה לכל מטרה במסלול ירוק, ${nis(AP_GREEN.min)} עד ${nis(AP_GREEN.max)}. יש לוודא שללקוח יש שם חשבון עו"ש.`;
  return null;
}

/** Why קיצור שנים reads "no-gain": a locked debt holds the end, or no shortening of a year comes without paying more within the ceiling. */
function yearsNote(ctx: Ctx, m: MixMetrics, solved: Solved): string {
  const pin = ctx.debts.filter((d) => d.lock && d.months >= m.months - 1).sort((a, b) => b.months - a.months)[0];
  if (pin) return `החוב נגמר בעוד ${yrs(m.months)} בגלל ${pin.label} של ${nis(pin.balance)} שנשאר (${pin.lock}).`;
  const short = Math.max(0, ctx.ref.months - m.months);
  const head = short > 0 ? `הקיצור הוא ${short} חודשים, פחות משנה, ולא מצדיק מחזור.` : "במסגרת ההחזר אין מחזור שמקצר את החוב בלי לשלם יותר בסך הכול.";
  return `${head}${yearsWhatItTakes(ctx, ctx.ref.months, ceilingOf(ctx, "years", solved), solved)}`;
}

/** Proposal.balance for מאוזן: the two measures as shown, against the anchors it balanced. */
function balanceOf(solved: Solved, relief: number, saving: number): Proposal["balance"] {
  if (typeof solved.meta?.reliefMax !== "number" || typeof solved.meta?.savingMax !== "number") return undefined;
  const R = Number(solved.meta.reliefMax);
  const S = Number(solved.meta.savingMax);
  const fr = R >= 1 ? relief / R : 0;
  const sv = S >= 1 ? saving / S : 0;
  // (A share of what can be had: where nothing can, a shekel of rounding is no share of it.)
  const t = solved.meta.mode === "both" ? Math.min(fr, sv) : solved.meta.mode === "saving" ? sv : fr;
  return { relief: Math.round(relief), reliefMax: Math.round(R), saving: Math.round(saving), savingMax: Math.round(S), t: Math.round(t * 1000) / 1000 };
}

/** מאוזן's own sentence: what share of the free relief and of the most saving the client gets, each with its figures. */
function balancedSentence(ctx: Ctx, solved: Solved, relief: number, saving: number): string | null {
  const R = Number(solved.meta?.reliefMax ?? 0);
  const S = Number(solved.meta?.savingMax ?? 0);
  const share = (x: number, of: number) => `${Math.round((100 * x) / of)}%`;
  const mode = solved.meta?.mode;
  if (mode === "both" && R > 0 && S > 0 && relief > 0 && saving > 0)
    return `ההחזר יורד ב-${nis(relief)}, ${share(relief, R)} מההקלה הגדולה ביותר שאינה מייקרת את סך התשלומים (${nis(R)} בחודש), וסך התשלומים בתחזית יורד ב-${nis(saving)}, ${share(saving, S)} מהחיסכון הגדול ביותר במסגרת ההחזר (${nis(S)}).`;
  if (mode === "relief" && relief > 0)
    return `זו ההקלה הגדולה ביותר שאינה מייקרת את סך התשלומים, ${nis(relief)} בחודש. ${S >= 1000 ? `במסגרת ההחזר אפשר לחסוך בסך התשלומים רק ${nis(S)}, פחות מהסף של ${nis(MATERIAL.cost(todayCostOf(ctx)))}.` : "במסגרת ההחזר אין חיסכון של ממש בסך התשלומים."}`;
  // The saving anchor where a material relief anchor existed too: every point with relief failed the offer test
  // (gates, or the guard on every month), and the saving at no higher a payment carries it (corpus seed 2027 Z143:
  // relief up to ₪821 of a ₪732 bar, ₪142,620 of ₪147,387 saved). The sentence says so, with all four figures.
  if (mode === "saving" && saving > 0 && R >= MATERIAL.monthly(ctx.ref.monthly) && S > 0)
    return `ההחזר ${relief >= 0 ? "יורד" : "עולה"} ב-${nis(Math.abs(relief))} וסך התשלומים בתחזית יורד ב-${nis(saving)}, ${share(saving, S)} מהחיסכון הגדול ביותר במסגרת ההחזר (${nis(S)}). הקלה בהחזר שאינה מייקרת את סך התשלומים, עד ${nis(R)} בחודש, לא עמדה בתנאי ההצעה (העלויות, נקודת האיזון וההגנה לחמש שנים), ולכן התמהיל נשען על החיסכון.`;
  if (mode === "saving" && saving > 0)
    return `סך התשלומים בתחזית יורד ב-${nis(saving)}, החיסכון הגדול ביותר במסגרת ההחזר. ${R >= 1 ? `הקלה בהחזר שאינה מייקרת את סך התשלומים מגיעה רק ל-${nis(R)} בחודש, פחות מהסף של ${nis(MATERIAL.monthly(ctx.ref.monthly))}.` : "אין הקלה בהחזר שאינה מייקרת את סך התשלומים."}`;
  return null;
}

/* ------------------------------------------------------------ slivers */

/**
 * Why each sliver a plan kept stays (unsliver records it; the plan object
 * carries it to whichever goal adopts the mix).
 */
const SLIVER_REASON = new WeakMap<Plan, Map<string, string>>();
/** What the sliver pass did across builds (the check and corpus scripts print it): answers changed, the most a cost goal (₪, risk-weighted) and the payment goal (₪ a month) gave up. */
const SLIVER_STATS = { dropped: 0, cost: 0, monthly: 0 };

/** What a goal may give up on its own objective to drop slivers (rules.ts SLIVER_GIVE), in objective units. */
const sliverGive = (ctx: Ctx, spec: Spec) => (spec.wMonthly > 0 ? SLIVER_GIVE.monthly(ctx.ref.monthly) : SLIVER_GIVE.cost(ctx.ref.paid) / U);

/**
 * A plan's tranches under SLIVER_SHARE of their segment's new money, smallest
 * first, with the ₪1,000 the rounding in rowsOf can take off a tranche (a
 * tranche at 10.1% here can show 9.9% on the board).
 */
function sliversOf(plan: Plan, cols: Column[]): { track: TrackKey; segment: Segment; sched?: 3 | 4; amount: number }[] {
  const byKey = new Map(cols.map((c) => [c.key, c]));
  const out: { track: TrackKey; segment: Segment; sched?: 3 | 4; amount: number }[] = [];
  for (const seg of ["housing", "allPurpose"] as Segment[]) {
    // By track family (famOf): a balloon is its own tranche beside an amortizing one of the same track.
    const byFam = new Map<string, { track: TrackKey; sched?: 3 | 4; a: number }>();
    for (const [k, a] of Object.entries(plan.amounts)) {
      const c = byKey.get(k);
      if (c?.segment !== seg) continue;
      const f = famOf(c);
      const cur = byFam.get(f) ?? { track: c.track, ...(c.sched ? { sched: c.sched } : {}), a: 0 };
      cur.a += a;
      byFam.set(f, cur);
    }
    if (byFam.size < 2) continue;
    const N = sum(Array.from(byFam.values()).map((x) => x.a));
    for (const x of Array.from(byFam.values())) if (x.a < SLIVER_SHARE * N + 1000) out.push({ track: x.track, segment: seg, ...(x.sched ? { sched: x.sched } : {}), amount: x.a });
  }
  return out.sort((a, b) => a.amount - b.amount || TRACKS.indexOf(a.track) - TRACKS.indexOf(b.track) || a.segment.localeCompare(b.segment));
}

/**
 * The goal's own problem without one track of one segment, the debt decisions
 * held, three ways in turn: every other tranche's term held (one LP); the
 * terms free near the mix's own (each track in use ±3 years, one term per
 * track); and the same with a track not in the mix allowed in near the dropped
 * one's term. The first that gives up no more than SLIVER_GIVE against `base`
 * (the objective before any sliver was dropped) AND leaves no sliver the plan
 * did not already have is the answer: trading one ₪50,000 track for another
 * is not a drop (L18 payment swapped קל"צ 50k for מל"צ 50k and back). Else why
 * the sliver stays, with what removing it costs.
 */
function sliverTest(ctx: Ctx, goal: GoalId, spec: Spec, cols: Column[], plan: Plan, track: TrackKey, segment: Segment, base: number, sched?: 3 | 4): { plan: Plan | null; why: string } {
  // The sliver's own family (famOf): a balloon is dropped as a balloon, an amortizing tranche as one.
  const fam = (c: Column) => c.track === track && c.segment === segment && c.sched === sched;
  const self = famOf({ track, segment, sched });
  const byKey = new Map(cols.map((c) => [c.key, c]));
  const inUse = new Map<string, number[]>();
  for (const k of Object.keys(plan.amounts)) {
    const c = byKey.get(k);
    if (!c) continue;
    const f = `${famOf(c)}`;
    inUse.set(f, [...(inUse.get(f) ?? []), c.years]);
  }
  const dropped = inUse.get(self) ?? [];
  const before = new Set(sliversOf(plan, cols).map((x) => `${famOf(x)}`));
  before.delete(self);
  const give = sliverGive(ctx, spec);
  const held = { ...spec, fixZ: plan.refinance };
  const near = (entering: boolean) =>
    cols.filter((c) => {
      if (fam(c)) return false;
      const ys = inUse.get(`${famOf(c)}`);
      if (ys) return ys.some((y) => Math.abs(c.years - y) <= 3);
      return entering && c.segment === segment && dropped.some((y) => Math.abs(c.years - y) <= 3);
    });
  const attempts = [
    () => solveOnce(ctx.debts, cols.filter((c) => !fam(c) && c.key in plan.amounts), held),
    () => solveOnce(ctx.debts, near(false), held, false, true, FIRST_CAP),
    () => solveOnce(ctx.debts, near(true), held, false, true, FIRST_CAP),
  ];
  let best: Plan | null = null;
  let swap = false;
  for (const attempt of attempts) {
    const p = attempt();
    if (!p.ok) continue;
    const within = p.objective <= base + give;
    if (within && sliversOf(p, cols).every((x) => before.has(`${famOf(x)}`))) return { plan: p, why: "" };
    if (within) swap = true;
    else if (!best || p.objective < best.objective) best = p;
  }
  const p = best;
  const lost = p ? p.objective - plan.objective : 0;
  return {
    plan: null,
    why: swap && !p
      ? "מסלול קטן שנשאר כי בלעדיו התמהיל עומד בכללים רק עם מסלול קטן אחר במקומו"
      : !p
      ? "מסלול קטן שנשאר כי בלעדיו התמהיל אינו עומד בכללים"
      : spec.wMonthly > 0
        ? `מסלול קטן שנשאר כי בלעדיו ההחזר עולה ב-${nis(lost)} בחודש`
        : `מסלול קטן שנשאר כי בלעדיו העלות${spec.measure === "pv" ? " בערך של היום" : ""} עולה בכ-${nis(lost * U)}`,
  };
}

/**
 * Drops the slivers a goal's answer can do without (rules.ts SLIVER_SHARE,
 * SLIVER_GIVE), under the goal's own rules (its spec: every cap and the budget
 * it held), so every law, guardrail and display cap still holds. After a drop
 * the slivers are read again from the new plan; the whole pass may give up at
 * most SLIVER_GIVE against the answer it started from.
 */
function unsliver(ctx: Ctx, goal: GoalId, sv: Solved): Solved {
  if (!sv.plan.ok || !sv.spec) return sv;
  const cols = sv.cols ?? ctx.cols;
  const base = sv.plan.objective;
  // A cap on the SHOWN cost (savings after the display order) is held on the
  // rows as the board prices them, not only in the solve: a drop that the
  // ₪1,000 rounding takes over it would undo the order (L01 budget-low: savings
  // ₪85 above מאוזן).
  const capOk = (p: Plan) => sv.spec!.typedCostCap == null || shown(ctx, p).totalCost <= sv.spec!.typedCostCap + 0.5;
  let cur = sv.plan;
  let why = new Map<string, string>();
  for (let round = 0; round < 6; round++) {
    let dropped = false;
    why = new Map();
    for (const x of sliversOf(cur, cols)) {
      const r = sliverTest(ctx, goal, sv.spec, cols, cur, x.track, x.segment, base, x.sched);
      if (r.plan && capOk(r.plan)) {
        cur = r.plan;
        dropped = true;
        break;
      }
      why.set(`${famOf(x)}`, r.plan ? "מסלול קטן שנשאר כי בלעדיו העלות בלוח עולה מעל זו של יעד אחר" : r.why);
    }
    if (!dropped) break;
  }
  // A drop holds the debt decisions of the mix it came from; without the sliver
  // one of them can be worth undoing (r01+r02 budget-low savings kept moving a
  // ₪4,927 קל"צ that cost ₪1,281 more than keeping it). One flip at a time on the
  // new mix's own tracks and terms, kept when it is better and adds no sliver.
  if (cur !== sv.plan) {
    const spec = sv.spec;
    const known = new Set(sliversOf(cur, cols).map((x) => `${famOf(x)}`));
    // In the canonical order (solve.ts): the first improving flip is taken, so the board's row order may not decide which.
    const flippable = (canonical(ctx.debts) as Debt[]).filter((d) => !d.forced && (!d.lock || !!spec.unlock?.includes(d.id)) && !spec.hold?.includes(d.id) && (d.group === "mortgage" ? !spec.keepMortgage : spec.loansAllowed) && flipsAlone(d, spec));
    for (const d of flippable) {
      const keys = new Set(Object.keys(cur.amounts));
      const z = cur.refinance.includes(d.id) ? cur.refinance.filter((id) => id !== d.id) : [...cur.refinance, d.id];
      const p = solveOnce(ctx.debts, cols.filter((c) => keys.has(c.key)), { ...spec, fixZ: z });
      if (p.ok && p.objective < cur.objective - 1e-6 && capOk(p) && sliversOf(p, cols).every((x) => known.has(`${famOf(x)}`))) cur = p;
    }
  }
  // One term per segment where the tracks' terms differ by a year or two: a
  // contract of 20, 21 and 19 years (audit P3: L05 מאוזן) says nothing a single
  // term does not, and aligning them is accepted within the same allowance.
  cur = alignTerms(ctx, sv.spec, cols, cur, base + sliverGive(ctx, sv.spec), capOk);
  SLIVER_REASON.set(cur, why);
  if (cur !== sv.plan) {
    SLIVER_STATS.dropped++;
    const lost = cur.objective - base;
    if (sv.spec.wMonthly > 0) SLIVER_STATS.monthly = Math.max(SLIVER_STATS.monthly, lost);
    else SLIVER_STATS.cost = Math.max(SLIVER_STATS.cost, lost * U);
  }
  return cur === sv.plan ? sv : { ...sv, plan: cur };
}

/** Terms of one segment within this many years of each other are aligned when it costs no more than SLIVER_GIVE. */
const ALIGN_SPAN = 2;
const ALIGN_STATS = { n: 0 };

/**
 * One common term per segment whose tracks' terms differ by at most ALIGN_SPAN
 * years: every term from the shortest to the longest tried, the debt decisions
 * and the other segment held (one LP each), the best kept when it stays within
 * `limit` on the goal's own objective, passes `ok`, and adds no sliver.
 */
function alignTerms(ctx: Ctx, spec: Spec, cols: Column[], plan: Plan, limit: number, ok: (p: Plan) => boolean): Plan {
  const byKey = new Map(cols.map((c) => [c.key, c]));
  let cur = plan;
  for (const seg of ["housing", "allPurpose"] as Segment[]) {
    const used = Object.keys(cur.amounts)
      .map((k) => byKey.get(k))
      .filter((c): c is Column => !!c && c.segment === seg);
    const fams = Array.from(new Set(used.map((c) => c.track)));
    if (fams.length < 2) continue;
    const ys = used.map((c) => c.years);
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    if (hi === lo || hi - lo > ALIGN_SPAN) continue;
    const other = Object.keys(cur.amounts).filter((k) => byKey.get(k)?.segment !== seg);
    const known = new Set(sliversOf(cur, cols).map((x) => `${famOf(x)}`));
    let best: Plan | null = null;
    for (let T = lo; T <= hi; T++) {
      const keys = new Set([...other, ...fams.map((t) => `${t}|${seg}|${T}`)]);
      const set = cols.filter((c) => keys.has(c.key));
      if (set.length !== keys.size) continue;
      const p = solveOnce(ctx.debts, set, { ...spec, fixZ: cur.refinance });
      if (!p.ok || p.objective > limit || !ok(p) || !sliversOf(p, cols).every((x) => known.has(`${famOf(x)}`))) continue;
      if (!best || p.objective < best.objective - 1e-9) best = p;
    }
    if (best) {
      cur = best;
      ALIGN_STATS.n++;
    }
  }
  return cur;
}

/** Moved debts keepCheaper would have kept but for the sliver keeping them leaves (the "why" says so). */
const KEEP_SLIVER = new WeakMap<Plan, string[]>();

/**
 * A moved debt that is cheaper to keep (its flip shows keeping saves in the
 * forecast) is kept when keeping it is better on the goal's OWN objective under
 * its own rules, every other decision and term held; the first such debt in the
 * canonical order, then again, a few times. Audit P2 and fuzz (seed 7: Z86,
 * Z232, Z355 payment) found answers that moved a 0.8–2.4% debt into dearer
 * money with nothing in the goal needing it: the search's node cap and the tiny
 * weight on cost in the payment goal let it stand. A plan is never made worse,
 * a cap on the shown cost is held, and no sliver is added.
 */
/**
 * Whether a debt's decision may be flipped on its own. When the whole mortgage
 * moves (the move structure, or a bank the advisor picked that does not hold it)
 * a lender's mortgage rows go together, as in the solver (solve.ts moveWhole):
 * keeping one of them alone leaves a lien behind the new bank's first lien. The
 * sliver pass and keepCheaper flipped one at a time and did (check
 * move-to-discount: מאוזן kept the 2.4% ק"צ and moved the bank's other three).
 */
const flipsAlone = (d: Debt, spec: Spec) => !(spec.moveWhole && d.group === "mortgage");

function keepCheaper(ctx: Ctx, sv: Solved): Solved {
  if (!sv.plan.ok || !sv.spec) return sv;
  const spec = sv.spec;
  const cols = sv.cols ?? ctx.cols;
  const capOk = (p: Plan) => spec.typedCostCap == null || shown(ctx, p).totalCost <= spec.typedCostCap + 0.5;
  let cur = sv.plan;
  for (let round = 0; round < 4; round++) {
    const flips = flipEffects(ctx, { ...sv, plan: cur }, cur);
    const known = new Set(sliversOf(cur, cols).map((x) => `${famOf(x)}`));
    const keys = new Set(Object.keys(cur.amounts));
    let changed = false;
    for (const d of canonical(ctx.debts) as Debt[]) {
      if (!cur.refinance.includes(d.id) || d.forced || !flipsAlone(d, spec) || (flips.get(d.id)?.paid ?? 0) > -100) continue;
      const p = solveOnce(ctx.debts, cols.filter((c) => keys.has(c.key)), { ...spec, fixZ: cur.refinance.filter((id) => id !== d.id) });
      // Better on the goal's objective, or no worse and cheaper in the forecast: the
      // payment goal weighs cost at 1/1000, too little for its search to see (Z426).
      const tol = 1e-6 * Math.max(1, Math.abs(cur.objective));
      const gain = p.ok && (p.objective < cur.objective - tol || (p.objective <= cur.objective + tol && frontierPoint(ctx, p, cols).saving > frontierPoint(ctx, cur, cols).saving + 100));
      const noSliver = !gain || sliversOf(p, cols).every((x) => known.has(`${famOf(x)}`));
      if (gain && capOk(p) && noSliver) {
        cur = p;
        changed = true;
        break;
      }
      if (gain && !noSliver) KEEP_SLIVER.set(cur, [...(KEEP_SLIVER.get(cur) ?? []), d.id]);
    }
    if (!changed) break;
  }
  if (cur === sv.plan) return sv;
  const held = KEEP_SLIVER.get(sv.plan);
  if (held) KEEP_SLIVER.set(cur, [...(KEEP_SLIVER.get(cur) ?? []), ...held]);
  // Its slivers are among the plan's own: their reasons carry over.
  const reasons = SLIVER_REASON.get(sv.plan);
  if (reasons) SLIVER_REASON.set(cur, reasons);
  return { ...sv, plan: cur };
}

/** A shown tranche's keptSmall: why a sliver of the final rows stays (recorded by unsliver, or tested here when the rows were re-solved after it). */
function sliverWhy(ctx: Ctx, goal: GoalId, solved: Solved, plan: Plan, x: NewTranche, all: NewTranche[]): string | null {
  const seg = all.filter((t) => t.segment === x.segment);
  if (seg.length < 2 || !(x.amount < SLIVER_SHARE * sum(seg.map((t) => t.amount)))) return null;
  // (A NewTranche names its schedule `schedule`; the family key reads `sched`.)
  const known = SLIVER_REASON.get(plan)?.get(famOf({ track: x.track, segment: x.segment, sched: x.schedule }));
  if (known) return known;
  if (!solved.spec) return null;
  const r = sliverTest(ctx, goal, solved.spec, solved.cols ?? ctx.cols, plan, x.track, x.segment, plan.objective, x.schedule);
  // (It could go within the allowance, and stayed because the rows were solved again after the pass: said as it is.)
  return r.plan ? "מסלול קטן שאפשר לוותר עליו: בלעדיו התמהיל כמעט זהה" : r.why;
}

/**
 * A decision's measured effect. `monthly`/`paid`: flipping it (a kept debt
 * refinanced, a moved one kept). `refi`: the payment change of refinancing it;
 * `rateOnly`: the same at the debt's own remaining term (the price of the new
 * money alone); `term`: the new money's term, months (share-weighted).
 */
type Flip = {
  monthly: number;
  paid: number;
  carried?: boolean;
  refi?: number;
  rateOnly?: number;
  term?: number;
  /** The same as `paid`, per economy (0 = the forecast, then the stress economies). */
  paidBy?: number[];
  /** Moved by the structure (the whole mortgage to another bank, or behind a non-bank first lien): keeping it is not an option here. */
  structural?: boolean;
} | null;

/**
 * What one decision is worth, at the margin: the mix's structure held (its
 * tracks, terms and the share of each segment's money on each), the money the
 * flip adds or removes spread over that segment's tranches, and the difference
 * priced — the month-one payment and everything still to be paid (forecast).
 * No re-optimisation: that would blend the decision with a reshuffle. A
 * segment with no tranche yet is priced at the plan's own housing structure
 * (mortgage debt) or at a קל"צ all-purpose tranche on the plan's longest term.
 * The same money at the debt's own remaining term separates the price of new
 * money from the effect of its term (L09: a 4.22% debt "added ₪2,302 to the
 * payment and saved ₪312,935" only because the mix's tranches are shorter).
 */
function flipEffects(ctx: Ctx, solved: Solved, plan: Plan): Map<string, Flip> {
  const out = new Map<string, Flip>();
  if (!plan.ok) return out;
  const colsAll = solved.cols ?? ctx.cols;
  const byKey = new Map(colsAll.map((c) => [c.key, c]));
  // Every column of the full grid by family, for the debt's own term (the years
  // goal's columns stop at its deadline; the price at another term is the grid's).
  const family = new Map<string, Column[]>();
  for (const c of ctx.cols) {
    const f = `${famOf(c)}`;
    if (!family.has(f)) family.set(f, []);
    family.get(f)!.push(c);
  }
  const atTerm = (c: Column, months: number) =>
    (family.get(`${famOf(c)}`) ?? [c]).reduce((b, x) => (Math.abs(x.years * 12 - months) < Math.abs(b.years * 12 - months) ? x : b), c);
  const seg = (d: Debt): Segment => d.segment;
  const sharesOf = (sg: Segment) => {
    const xs = Object.entries(plan.amounts).filter(([k]) => byKey.get(k)?.segment === sg);
    const tot = sum(xs.map(([, x]) => x));
    return tot > 0 ? xs.map(([k, x]) => ({ c: byKey.get(k)!, w: x / tot })) : [];
  };
  // A segment with no tranche: housing debt at the plan's housing structure when
  // it has one, else one קל"צ tranche (it keeps 329's fixed third on its own) at
  // the debt's own remaining term, so the flip prices the new money, not a term
  // change. Audit W9: on a mix that keeps everything, a 10-year קל"צ explained a
  // 20-year ₪75,840 מל"צ with "+₪310" where a same-term refinance moves it ~₪30 (L35).
  const fallback = (sg: Segment, d: Debt) => {
    const h = sharesOf("housing");
    if (sg === "housing" && h.length) return h;
    const want = Math.max(1, Math.round(d.months / 12));
    const pickCol = colsAll
      .filter((c) => c.segment === sg && c.track === "klz")
      .reduce<Column | null>((b, c) => (!b || Math.abs(c.years - want) < Math.abs(b.years - want) ? c : b), null);
    return pickCol ? [{ c: pickCol, w: 1 }] : [];
  };
  const spec = solved.spec;
  const movable = ctx.debts.filter((d) => !d.lock && (d.group === "mortgage" ? !(spec?.keepMortgage ?? false) : spec?.loansAllowed ?? true));
  for (const d of movable) {
    const on = plan.refinance.includes(d.id);
    const sg = seg(d);
    const shares = sharesOf(sg).length ? sharesOf(sg) : fallback(sg, d);
    if (!shares.length) {
      out.set(d.id, null);
      continue;
    }
    // Only debt due now (nothing paid on it today) is "carried": its whole new
    // loan is an addition. A row the STRUCTURE moves (bankMove, firstLien) has
    // payments of its own that stop, so it takes the net branch below. Audit W4:
    // L07 years (move) read "מוסיף ₪784 להחזר החודשי ו-₪239,208 לסך התשלומים"
    // for a ₪114,135 debt at 7.02% refinanced at 6.32%.
    if (d.due || d.called) {
      // Cleared in any case: what carrying it in the new money costs.
      let monthly = 0;
      let paid = 0;
      for (const { c, w } of shares) {
        monthly += c.monthly * d.balance * w;
        paid += c.paid[0] * d.balance * w;
      }
      out.set(d.id, { monthly, paid, carried: true });
      continue;
    }
    // Refinanced → kept: its money leaves the new tranches and its own payments return.
    const sign = on ? -1 : 1;
    const money = sign * (d.balance + d.fee);
    let monthly = -sign * d.monthly;
    let paid = -sign * d.paid[0];
    let refi = -d.monthly;
    let rateOnly = -d.monthly;
    let term = 0;
    const paidBy = d.paid.map((x) => -sign * x);
    for (const { c, w } of shares) {
      monthly += c.monthly * money * w;
      paid += c.paid[0] * money * w;
      c.paid.forEach((x, k) => (paidBy[k] += x * money * w));
      refi += c.monthly * (d.balance + d.fee) * w;
      rateOnly += atTerm(c, d.months).monthly * (d.balance + d.fee) * w;
      term += c.years * 12 * w;
    }
    // A mortgage row moved by the structure, or with its lender's whole mortgage to a bank the advisor picked.
    const structural = d.forced || (on && !!spec?.moveWhole && d.group === "mortgage");
    out.set(d.id, { monthly, paid, refi, rateOnly, term, paidBy, ...(structural ? { structural: true } : {}) });
  }
  return out;
}

/**
 * Does refinancing this debt change the payment mainly because of the new
 * money's TERM, not its price? Then a "why" says the term changes, with both
 * terms, instead of putting the payment (or a saving) on the debt itself.
 */
function termDriven(d: Debt, f: Flip | undefined): f is NonNullable<Flip> & { refi: number; rateOnly: number; term: number } {
  if (!f || f.carried || f.refi === undefined || f.rateOnly === undefined || f.term === undefined) return false;
  return Math.abs(f.term - d.months) >= 12 && Math.abs(f.refi) >= 1 && Math.abs(f.refi - f.rateOnly) > Math.abs(f.rateOnly);
}
const termWords = (d: Debt, term: number) => `${term < d.months ? "מקצר" : "מאריך"} את התקופה מ-${yrs(d.months)} ל-${yrs(Math.round(term))}`;

/**
 * The forecast cost of a debt as an annual rate: the rate at which its forecast
 * payments are worth its balance. For a CPI-linked debt it includes the
 * indexation the forecast expects, which its stated rate leaves out.
 */
function forecastRate(d: Debt): number | null {
  return irrOf(d.priced.pay[0], d.balance);
}

/** The annual rate (monthly × 12, %) at which a payment stream is worth `principal`; null outside −4.8%…60%. */
function irrOf(pay: number[] | undefined, principal: number): number | null {
  if (!pay?.length || !(principal > 0)) return null;
  const pv = (r: number) => {
    let s = 0;
    let df = 1;
    for (const x of pay) s += x * (df /= 1 + r);
    return s;
  };
  let lo = -0.004;
  let hi = 0.05;
  if (pv(lo) < principal || pv(hi) > principal) return null;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (pv(mid) > principal) lo = mid;
    else hi = mid;
  }
  return ((lo + hi) / 2) * 1200;
}

/**
 * A debt's price against new money, on comparable terms: a CPI-linked debt
 * refinanced into unlinked money (all-purpose money is unlinked) costs its rate
 * plus the indexation, so it is compared at its forecast rate (r07: a 4.80%
 * CPI-linked loan costs about 7% against 6.32% for new money).
 */
function ownCost(d: Debt, todayRate: number): { rate: number; indexed: boolean } {
  if (isLinkedPath(d.path) && d.segment === "allPurpose") {
    const r = forecastRate(d);
    if (r !== null) return { rate: r, indexed: true };
  }
  return { rate: todayRate, indexed: false };
}

/**
 * A kept debt's reason. When new money costs more than the debt, that is the
 * reason and it leads, with its two rates; what refinancing would do to the
 * payment follows only as the term's effect or the price's, and a term effect
 * is never presented as a saving (L09: "מחזורו מוסיף ₪2,302 להחזר החודשי וחוסך
 * ₪312,935 מסך התשלומים" of a 4.22% debt against 6.32% money).
 */
function whyKept(ctx: Ctx, d: Debt, f: Flip | undefined, c: FlipCtx, todayRate: number): string {
  // (First of all: where the home has no room for it, what closing it would have saved is no reason.)
  const full = c.full(d);
  if (full) return full;
  const mkt = marketRateFor(ctx, d);
  const own = ownCost(d, todayRate);
  const over = (x: number) => (c.budgetGoal && x > 0.5 && c.monthlyNow + x > c.budget + 0.5 ? `, אל ${nis(c.monthlyNow + x)}, מעל המסגרת של ${nis(c.budget)}` : "");
  if (mkt !== null && mkt > own.rate + 0.05) {
    const out = [
      own.indexed
        ? `עם המדד הצפוי הוא עולה כ-${own.rate.toFixed(2)}% בשנה, וכסף חדש עולה ${mkt.toFixed(2)}%, ולכן הוא נשאר`
        : `הריבית עליו ${own.rate.toFixed(2)}% וכסף חדש עולה ${mkt.toFixed(2)}%, ולכן הוא נשאר`,
    ];
    if (f === null) out.push("מחזורו גם מוציא את התמהיל מהכללים");
    else if (termDriven(d, f)) out.push(`מחזורו בתמהיל הזה היה ${termWords(d, f.term)}, ולכן ההחזר היה ${f.refi > 0 ? "עולה" : "יורד"} ב-${nis(f.refi)}${over(f.refi)}`);
    else if (f && !f.carried && f.monthly >= 1) out.push(`מחזורו היה מעלה את ההחזר ב-${nis(f.monthly)}${over(f.monthly)}${f.paid >= 100 ? ` ומוסיף ${nis(f.paid)} לסך התשלומים` : ""}`);
    if (d.interestOnly) out.push(`זה מסלול ריבית בלבד של ${nis(d.balance)}, והמרתו ללוח שפיצר מעלה את ההחזר`);
    if (d.fee > 0) out.push(feeWords(d));
    return whyOf("", out);
  }
  if (termDriven(d, f)) {
    const pd = Math.abs(f.paid) >= 100 ? ` וסך התשלומים ${f.paid > 0 ? "עולה" : "יורד"} ב-${nis(f.paid)}` : "";
    return whyOf(`מחזורו בתמהיל הזה ${termWords(d, f.term)}, ולכן ההחזר ${f.refi > 0 ? "עולה" : "יורד"} ב-${nis(f.refi)}${over(f.refi)}${over(f.refi) ? "" : pd}`, keepDetail(ctx, d, todayRate));
  }
  return whyOf(flipText(f, false, c), keepDetail(ctx, d, todayRate));
}

/**
 * What moving a debt buys when keeping it is cheaper in the forecast, with its
 * figure: the ceiling a budget goal holds, the payment the payment goal and the
 * relief goals lower, the worst economy the cost goals weigh, the end the years
 * goal reaches. null when none of them needs it.
 */
function movedFor(d: Debt, f: NonNullable<Flip>, c: FlipCtx): string | null {
  const up = f.monthly;
  const relief = c.goal === "balanced" || c.goal === "consolidate";
  if (c.budgetGoal && !relief && up > 0.5 && c.monthlyNow + up > c.budget + 0.5) return `מחזורו נדרש כדי שההחזר יישאר במסגרת של ${nis(c.budget)}: בלעדיו ההחזר ${nis(c.monthlyNow + up)}`;
  if (c.goal === "payment" && up >= 1) return `מחזורו נדרש להחזר הנמוך: בלעדיו ההחזר גבוה ב-${nis(up)}`;
  if (relief && up >= 1) return `מחזורו נדרש להקלה בהחזר: בלעדיו ההחזר גבוה ב-${nis(up)}`;
  const w = f.paidBy?.[c.worstK];
  if (w !== undefined && w >= 100) return `מחזורו נדרש להגנה מפני תרחיש גרוע: בו השארתו עולה ${nis(w)} יותר`;
  if (c.goal === "years" && d.months > c.months) return `מחזורו נדרש לקיצור: היום הוא נגמר בעוד ${yrs(d.months)}, אחרי סוף התמהיל בעוד ${yrs(c.months)}`;
  // קיצור שנים holds the payment near the lowest that reaches its end: a debt
  // whose payment the move lowers funds the shortening (r02: short loans folded in).
  if (c.goal === "years" && up >= 1) return `מחזורו נדרש לקיצור במסגרת ההחזר: בלעדיו ההחזר גבוה ב-${nis(up)}`;
  return c.keepTest(d);
}

/**
 * The goal's own problem with this one debt kept, everything else held (its
 * terms, the other decisions, every cap): what the move buys when no single
 * figure above says it. Rules → it is needed for them; a worse objective → by
 * how much. A keep that is no worse returns null: the move is the search's
 * choice between equals, and the "why" lint reports it.
 */
function keepTest(ctx: Ctx, goal: GoalId, solved: Solved, plan: Plan, d: Debt): string | null {
  if (!solved.spec || !plan.ok) return null;
  const keys = new Set(Object.keys(plan.amounts));
  const p = solveOnce(ctx.debts, (solved.cols ?? ctx.cols).filter((c) => keys.has(c.key)), { ...solved.spec, fixZ: plan.refinance.filter((id) => id !== d.id) });
  if (!p.ok) return "מחזורו נדרש כדי שהתמהיל יעמוד בכללים ובמסגרת שלו";
  if (KEEP_SLIVER.get(plan)?.includes(d.id)) return "מחזורו נדרש כדי שהכסף החדש לא יתפצל למסלול קטן נוסף";
  const worse = p.objective - plan.objective;
  // A mix adopted from another goal (the display order) moves what THAT goal needed.
  const from = typeof solved.meta?.adopted === "string" ? (solved.meta.adopted as GoalId) : null;
  if (from && from !== goal) return `מחזורו נדרש לתמהיל של יעד "${LABEL[from]}", שמוצג גם כאן כי ${goal === "payment" ? "ההחזר בו נמוך יותר" : solved.meta?.fair ? "הוא משתלם יותר כשמשלמים כל חודש אותו סכום" : "העלות בו בלוח נמוכה יותר"}`;
  if (!(worse > 1e-6 * Math.max(1, Math.abs(plan.objective)))) return null;
  return solved.spec.wMonthly > 0
    ? `מחזורו נדרש להחזר הנמוך: בלעדיו ההחזר גבוה ב-${nis(worse)}`
    : `מחזורו נדרש כי בלעדיו העלות${solved.spec.measure === "pv" ? " בערך של היום" : ""}, בתחזית ובתרחישי הלחץ יחד, גבוהה בכ-${nis(worse * U)}`;
}

/**
 * A moved debt's reason. When the term of the new money is what moves the
 * payment, it says so with both terms. When the debt's own rate is below new
 * money's and moving it still saves, the saving's source is named (the
 * indexation of a CPI-linked debt, or the balloon it removes); a saving the
 * engine cannot trace to a source is not claimed.
 */
function whyMoved(ctx: Ctx, d: Debt, f: Flip | undefined, c: FlipCtx, todayRate: number, goal: GoalId): string {
  const detail = moveDetail(ctx, d, todayRate, goal);
  if (!f || f.carried || d.due || d.called) return whyOf(flipText(f, true, c), detail);
  // Moved by the structure: it goes with the whole mortgage, and the sentence is
  // what that does to this debt's own payment and total, net (audit W4).
  if (f.structural) {
    const where = c.variant === "firstLien" ? "למלווה החדש, בשעבוד ראשון" : "לבנק אחר";
    const mo = Math.abs(f.refi ?? 0) >= 1 ? `ההחזר עליו ${(f.refi ?? 0) > 0 ? "עולה" : "יורד"} ב-${nis(f.refi ?? 0)}` : "ההחזר עליו כמעט לא משתנה";
    const term = termDriven(d, f) ? `, כי המחזור ${termWords(d, f.term)}` : "";
    const pd = Math.abs(f.paid) >= 100 ? `, וסך התשלומים עליו ${f.paid > 0 ? "יורד" : "עולה"} ב-${nis(f.paid)}` : "";
    return whyOf(`הוא עובר עם כל המשכנתא ${where}: ${mo}${term}${pd}`, detail);
  }
  // Moved although keeping it is cheaper in the forecast: the sentence names
  // what the move buys, with its figure (audit P2: L44 balanced moved a 3.03%
  // קל"צ while saying "השארתו … חוסכת ₪222,523"; r02 moved three short loans
  // at 3.7–4.75% into 17-year money, each freeing about ₪200 of the payment).
  if (f.paid <= -100) {
    const buys = movedFor(d, f, c);
    const cost = termDriven(d, f)
      ? `מחזורו ${termWords(d, f.term)}, ולכן ההחזר ${f.refi > 0 ? "עולה" : "יורד"} ב-${nis(f.refi)} וסך התשלומים עליו עולה ב-${nis(f.paid)}`
      : `השארתו הייתה חוסכת ${nis(f.paid)} מסך התשלומים`;
    return whyOf(buys ?? "", [cost, ...detail]);
  }
  if (termDriven(d, f)) {
    const pd = Math.abs(f.paid) >= 100 ? `, וסך התשלומים ${f.paid > 0 ? "יורד" : "עולה"} ב-${nis(f.paid)}` : "";
    return whyOf(`מחזורו ${termWords(d, f.term)}, ולכן ההחזר ${f.refi > 0 ? "עולה" : "יורד"} ב-${nis(f.refi)}${pd}`, detail);
  }
  const mkt = marketRateFor(ctx, d);
  if (mkt !== null && mkt > todayRate + 0.05 && f.paid >= 100) {
    const own = ownCost(d, todayRate);
    const source = own.indexed && own.rate > mkt
      ? `החיסכון בא מההצמדה: עם המדד הצפוי הוא עולה כ-${own.rate.toFixed(2)}% בשנה, יותר מ-${mkt.toFixed(2)}% לכסף חדש`
      : d.interestOnly
        ? "החיסכון בא מפירעון הקרן כל חודש במקום בתשלום אחד בסוף, ולא מריבית זולה יותר"
        : null;
    return source ? whyOf(flipText(f, true, c), [source, ...detail]) : whyOf(flipText({ ...f, paid: 0 }, true, c), detail);
  }
  return whyOf(flipText(f, true, c), detail);
}

/** What a "why" needs of its proposal: the payment, the ceiling it held, the goal, its end, its worst economy, its structure. */
type FlipCtx = { monthlyNow: number; budget: number; budgetGoal: boolean; goal: GoalId; months: number; worstK: number; variant: Variant; keepTest: (d: Debt) => string | null; /** The lender's share of the home has no room for it. */ full: (d: Debt) => string | null };

/** The measured effect of one decision, as one sentence (no full stop). */
function flipText(f: Flip | undefined, moved: boolean, c: FlipCtx): string {
  if (f === undefined) return "";
  if (f === null) return moved ? "בלעדיו אין תמהיל שעומד בכללים" : "מחזורו מוציא את התמהיל מהכללים";
  if (f.carried) return `פירעונו מהכסף החדש מוסיף ${nis(f.monthly)} להחזר החודשי ו-${nis(f.paid)} לסך התשלומים`;
  if (!moved && c.budgetGoal && f.monthly > 0.5 && c.monthlyNow + f.monthly > c.budget + 0.5)
    return `מחזורו מעלה את ההחזר ב-${nis(f.monthly)}, אל ${nis(c.monthlyNow + f.monthly)}, מעל המסגרת של ${nis(c.budget)}`;
  // "השארתו" takes feminine verbs, "מחזורו" masculine ones.
  const v = moved ? { add: "מוסיפה", cut: "מורידה", save: "חוסכת" } : { add: "מוסיף", cut: "מוריד", save: "חוסך" };
  const mo = Math.abs(f.monthly) >= 1 ? { up: f.monthly > 0, text: f.monthly > 0 ? `${nis(f.monthly)} להחזר החודשי` : `${nis(f.monthly)} מההחזר החודשי` } : null;
  const pd = Math.abs(f.paid) >= 100 ? { up: f.paid > 0, text: f.paid > 0 ? `${nis(f.paid)} לסך התשלומים` : `${nis(f.paid)} מסך התשלומים` } : null;
  const who = moved ? "השארתו" : "מחזורו";
  if (!mo && !pd) return moved ? "השארתו כמעט לא משנה, והוא נכלל כדי לפשט את התמהיל" : "מחזורו כמעט לא משנה";
  const verb = (x: { up: boolean }, isPaid: boolean) => (x.up ? v.add : isPaid ? v.save : v.cut);
  if (mo && pd) {
    // One verb for both when they go the same way ("מוסיפה ₪257 להחזר החודשי ו-₪131,040 לסך התשלומים").
    if (mo.up === pd.up && mo.up) return `${who} ${v.add} ${mo.text} ו-${pd.text}`;
    return `${who} ${verb(mo, false)} ${mo.text} ו${verb(pd, true)} ${pd.text}`;
  }
  const one = (mo ?? pd)!;
  return `${who} ${verb(one, !mo)} ${one.text}`;
}

/**
 * Why a debt cheaper than new money (rules.ts CHEAP_KEEP) is moved after all:
 * what keeping the cheap debts would cost this goal, with its figure.
 */
function liftWords(by: number, goal: GoalId, gain: number | undefined, atLeast = false, fromSavings = false): string {
  const cheap = `הוא זול מכסף חדש ב-${by.toFixed(2)} נקודות האחוז`;
  if (gain === undefined) return `${cheap}, אבל בלי לגעת בחובות הזולים אין ליעד הזה תמהיל שעומד בכללים`;
  // מאוזן follows the saving goal: the figure is what holding costs the cheapest mix, said as that.
  if (fromSavings) return `${cheap}, ובכל זאת כדאי לגעת בו: גם התמהיל החסכוני ביותר שמשאיר את החובות הזולים עולה ${atLeast ? "לפחות " : "בכ-"}${nis(gain)} יותר, בתחזית ובתרחישי הלחץ יחד`;
  return goal === "years"
    ? `${cheap}, ובכל זאת כדאי לגעת בו: התמהיל שמשאיר את החובות הזולים נגמר ${atLeast ? "לפחות " : ""}${Math.round(gain)} חודשים מאוחר יותר`
    : `${cheap}, ובכל זאת כדאי לגעת בו: התמהיל שמשאיר את החובות הזולים עולה ${atLeast ? "לפחות" : "בכ-"}${atLeast ? " " : ""}${nis(gain)} יותר, בתחזית ובתרחישי הלחץ יחד`;
}

/** A debt's reason: the measured effect, then the figures behind it — plain sentences. */
function whyOf(effect: string, detail: string[]): string {
  const sentences = [effect, ...detail].filter(Boolean);
  return sentences.map((x) => `${x}.`).join(" ");
}

const shareOfTrack = (m: MixMetrics, t: TrackKey) => m.shares.find((s) => s.track === t)?.share ?? 0;

/** The rate a debt actually costs today (forecast month one): prime re-anchored to today's prime. */
function effectiveRate(ctx: Ctx, d: Debt): number {
  if (d.path === 1 && d.row.anchor_margin !== null && d.row.anchor_margin !== undefined && Number.isFinite(Number(d.row.anchor_margin))) {
    const prime = primeOf(ctx.input);
    return prime + Number(d.row.anchor_margin);
  }
  return d.rate;
}

/**
 * What new money of this debt's kind costs this client, %: the same track and
 * term for housing debt; for all-purpose debt the cheaper of all-purpose prime
 * and קל"צ, both unlinked. A CPI-linked all-purpose debt is therefore compared at
 * its forecast all-in rate (ownCost, compareWords), never at its stated real rate.
 */
function marketRateFor(ctx: Ctx, d: Debt): number | null {
  const track = TRACK_OF[d.path];
  if (!track) return null;
  const years = Math.max(MIN_YEARS[track], Math.min(ctx.maxYears, Math.round(d.months / 12)));
  if (d.segment === "allPurpose") {
    const y = Math.min(ctx.apYears, Math.max(4, years));
    return Math.min(ctx.pricing.rate("prime", y, "allPurpose").rate, ctx.pricing.rate("klz", y, "allPurpose").rate);
  }
  if (!ctx.pricing.tier.tracks.includes(track)) return null;
  return ctx.pricing.rate(track, years, "housing").rate;
}

const feeWords = (d: Debt) => (d.fee > 0 ? `עמלת הפירעון ${nis(d.fee)}${d.feeEstimated ? " בהערכה" : ""}` : d.group === "mortgage" ? "אין עמלת היוון" : "");
const rateWords = (todayRate: number, mkt: number | null) => (mkt === null ? "" : `הריבית היום ${todayRate.toFixed(2)}% מול ${mkt.toFixed(2)}% לכסף חדש`);
/** A debt against new money in one sentence, like for like (a CPI-linked all-purpose debt at its forecast all-in rate: new all-purpose money is unlinked). */
function compareWords(ctx: Ctx, d: Debt, todayRate: number): string {
  const own = ownCost(d, todayRate);
  const mkt = marketRateFor(ctx, d);
  return own.indexed && mkt !== null ? `עם המדד הצפוי הוא עולה כ-${own.rate.toFixed(2)}% בשנה מול ${mkt.toFixed(2)}% לכסף חדש` : rateWords(todayRate, mkt);
}

function keepDetail(ctx: Ctx, d: Debt, todayRate: number): string[] {
  const out: string[] = [];
  if (d.interestOnly) out.push(`זה מסלול ריבית בלבד של ${nis(d.balance)}, והמרתו ללוח שפיצר מעלה את ההחזר`);
  out.push(compareWords(ctx, d, todayRate));
  if (d.fee > 0) out.push(feeWords(d));
  return out;
}

function moveDetail(ctx: Ctx, d: Debt, todayRate: number, goal: GoalId): string[] {
  if (d.called) return ["בפיגור של 90 יום ומעלה, והמלווה מעמיד אותו לפירעון מלא", compareWords(ctx, d, todayRate)];
  if (d.due)
    return [
      d.due.kind === "cash" ? "הכסף הנוסף שהלקוח מבקש, לכל מטרה" : d.due.kind === "past-due" ? "מועד פירעונו חלף והוא עומד לפירעון מיידי" : d.due.kind === "enforcement" ? "תיק בהוצאה לפועל שנפרע ונסגר" : "חוב בפיגור מחוץ לתמהיל, לפירעון מיידי",
      "היום לא משולם עליו דבר",
      d.rate > 0 ? `הריבית בדוח ${d.rate.toFixed(2)}%` : "",
    ];
  if (d.zak)
    return [
      `הלוואת זכאות בריבית מסובסדת של ${d.rate.toFixed(2)}%, נפרעת והסבסוד אובד`,
      feeWords(d),
      goal === "years" ? `היום היא נגמרת בעוד ${yrs(d.months)}, וכל עוד היא נשארת החוב לא נגמר לפני כן` : `ההחזר עליה היום ${nis(d.monthly)} בחודש, עד ${yrs(d.months)}`,
    ];
  const out: string[] = [compareWords(ctx, d, todayRate), feeWords(d)];
  if (d.interestOnly) out.push("המסלול עובר מריבית בלבד לפירעון קרן חודשי");
  if (d.group === "mortgage" && d.segment === "allPurpose") out.push("מטרתו כל מטרה, ולכן הוא ממוחזר ככסף לכל מטרה");
  if (goal === "years") out.push(`היום הוא נגמר בעוד ${yrs(d.months)}`);
  if (d.group === "loan") out.push(`ההחזר עליו היום ${nis(d.monthly)} בחודש`);
  return out;
}

function reasonsOf(ctx: Ctx, goal: GoalId, book: Book, tranches: NewTranche[], refi: Set<string>, fPaidDelta: number, worstDelta: number, be: number | null, switchCost: number, solved: Solved): string[] {
  const t = ctx.today.metrics;
  const m = book.metrics;
  const out: string[] = [];
  const moved = ctx.debts.filter((d) => refi.has(d.id));
  // Arrears on a kept debt, brought current from new money (override).
  const cured = ctx.debts.filter((d) => !refi.has(d.id) && !d.forced && (d.cure ?? 0) > 0);
  if (!moved.length && !cured.length) return [`התמהיל הנוכחי נשאר כמות שהוא, ${nis(t.monthly)} בחודש למשך ${yrs(t.months)}.`];
  const dm = m.monthly - t.monthly;
  // THE COST COLUMN. The sheet shows the typed cost (interest + indexation). When
  // it and the forecast disagree in sign, or a goal that claims a cost result
  // shows a HIGHER typed cost than today, the first reason says so, with both figures.
  // With debt due now both are measured from the reference (today + clearing it).
  // The forecast side is everything paid in the forecast, fees and costs
  // included: the figure of the totals sentence, the typed-versus-forecast
  // caveat and the stress panel (stress[0]), one source for every forecast
  // sentence. It was interest and indexation net of the costs financed into the
  // new balances, a second figure for the same cost (audit 3 R5: L16 stability,
  // "יורדות ב-₪3,464" in the first reason against "תוספת של ₪17,293" in the fourth).
  const R = ctx.ref;
  const typedCost = m.totalCost - R.typedCost;
  const way = (x: number) => (x > 0 ? "עולות" : "יורדות");
  // Within the neutral residue (rules.ts MATERIAL.neutral) two totals are the same cost.
  const neutral = MATERIAL.neutral(R.paid);
  const disagree = Math.abs(typedCost) >= 1000 && Math.abs(fPaidDelta) > Math.max(1000, neutral) && Math.sign(typedCost) !== Math.sign(fPaidDelta);
  const costClaim = goal === "savings" || goal === "balanced" || goal === "stable";
  const paidWords = `סך התשלומים${switchCost > 0 ? ", כולל העמלות והעלויות," : ""} ${fPaidDelta > 0 ? "עולה" : "יורד"} ב-${nis(fPaidDelta)}`;
  let lead = "";
  if (disagree) lead = `בלוח התמהיל, לפי הריבית המוקלדת, הריבית וההצמדה ${way(typedCost)} ב-${nis(typedCost)}, ובתחזית בנק ישראל ${paidWords}.`;
  else if (costClaim && typedCost > neutral) {
    // Stability's price is said against what it buys, in payment.
    const s = goal === "stable" ? stabilityOf(R.book ?? ctx.today, refPay(R), book, m.monthly) : null;
    lead = `הריבית וההצמדה בלוח עולות ב-${nis(typedCost)}${fPaidDelta > neutral ? `, ובתחזית ${paidWords}` : ""}${s ? `, תמורת החזר שבתרחיש הגרוע לא עולה על ${nis(s.next)} במקום ${nis(s.now)}` : ""}.`;
  }
  // With debt due now the end is measured from the reference, whose last payment clears it.
  const end =
    R.due > 0
      ? m.months === R.months
        ? `החוב כולו נגמר בעוד ${yrs(m.months)}`
        : `החוב כולו נגמר בעוד ${yrs(m.months)} במקום ${yrs(R.months)} בהחזר הנמוך ביותר שמסלק את החוב העומד לפירעון`
      : m.months === t.months
        ? `החוב נגמר באותו מועד, בעוד ${yrs(m.months)}`
        : `החוב כולו נגמר בעוד ${yrs(m.months)} במקום ${yrs(t.months)}`;
  const mix = tranches.map((x) => `${TRACK_SHORT[x.track]}${x.segment === "allPurpose" ? " לכל מטרה" : ""} ${nis(x.amount)} ל-${x.years} שנים ב-${x.rate.toFixed(2)}%${x.schedule ? ` ${BALLOON_WORDS[x.schedule]}` : ""}`).join(", ");
  const cureSum = sum(cured.map((d) => d.cure ?? 0));
  const cureWords = cured.length ? `${cured.map((d) => d.label).join(", ")} נשאר${cured.length > 1 ? "ים" : ""}, והפיגור ${cured.length > 1 ? "בהם" : "בו"}, ${nis(cureSum)}, נפרע מהכסף החדש` : "";
  // Debt due now is paid off, not refinanced.
  const payOff = moved.every((d) => d.due || d.called);
  const mixLine = moved.length
    ? `${payOff ? "פורעים" : "ממחזרים"} ${moved.length === 1 ? "חוב אחד" : `${moved.length} חובות`} בסך ${nis(sum(moved.map((d) => d.balance)))} ${payOff ? "מכסף חדש" : "לכסף חדש"}: ${mix}.${cured.length ? ` ${cureWords}.` : ""}`
    : `${cureWords}: ${mix}.`;
  const costs = switchCost > 0 ? `, כולל עמלות ועלויות מעבר של ${nis(switchCost)}${fPaidDelta < 0 && be !== null ? (be === 0 ? " שחוזרות מיד" : ` שחוזרות תוך ${be} חודשים`) : ""}` : "";
  const totals =
    R.due > 0 && Math.abs(fPaidDelta) < 1
      ? `בתחזית בנק ישראל משלמים בסך הכול ${nis(book.paid[0])}${costs}. זה התמהיל שההשוואה נמדדת מולו, ההחזר הנמוך ביותר שמסלק את החוב העומד לפירעון.`
      : Math.abs(fPaidDelta) <= neutral
        ? `בתחזית בנק ישראל סך התשלומים נשאר כמו ${R.due > 0 ? "בתמהיל של היום ונשיאת החוב שעומד לפירעון" : "היום"}, ${nis(book.paid[0])}${costs}.`
        : `בתחזית בנק ישראל משלמים בסך הכול ${nis(book.paid[0])} במקום ${nis(R.paid)}${R.due > 0 ? ` (${refWords(R)})` : ""}, ${fPaidDelta <= 0 ? `חיסכון של ${nis(fPaidDelta)}` : `תוספת של ${nis(fPaidDelta)}`}${costs}.`;
  if (goal === "payment" && fPaidDelta > neutral && dm < 0) {
    // The lowest payment says its price first, in words.
    const costNow = ctx.today.paid[0] - t.balance;
    const costNew = book.paid[0] - m.balance;
    out.push(
      `ההחזר יורד ב-${nis(dm)} בחודש, אל ${nis(m.monthly)}, והמחיר הוא ${nis(fPaidDelta)} יותר בסך התשלומים בתחזית${costNow > 0 ? ` (הריבית וההצמדה שנותרו גדלות פי ${(costNew / costNow).toFixed(1)})` : ""}.`
    );
    out.push(mixLine);
    out.push(`${end}.`);
  } else {
    out.push(mixLine);
    out.push(dm === 0 ? `ההחזר החודשי נשאר ${nis(m.monthly)}, ו${end}.` : `ההחזר החודשי ${dm < 0 ? "יורד" : "עולה"} מ-${nis(t.monthly)} ל-${nis(m.monthly)}, ו${end}.`);
    out.push(totals);
  }
  if (goal === "balanced" || goal === "savings") {
    const w = (b: Book) => Math.max(...b.paid.slice(1));
    out.push(`בתרחיש הגרוע מבין ארבעת תרחישי הלחץ משלמים ${nis(w(book))} במקום ${nis(w(R.book ?? ctx.today))}${R.book ? " בתמהיל של היום ונשיאת החוב שעומד לפירעון" : " היום"}.`);
  }
  // Stability says what it promises, in payment.
  if (goal === "stable") {
    const s = stabilityOf(R.book ?? ctx.today, refPay(R), book, m.monthly);
    out.push(`בתרחיש הלחץ הקשה ביותר ההחזר הגבוה ביותר לאורך כל התקופה הוא ${nis(s.next)}, מול ${nis(s.now)} בתמהיל של ${R.book ? "היום ונשיאת החוב שעומד לפירעון" : "היום"}.`);
    // The promise, with its figure, on the rows as the board prices them; where
    // the budget does not allow it, what the mix is instead, first, and what the
    // promise would cost (the budget the advisor can type).
    const peak = Math.max(...lifePeak(book, m.monthly));
    const rise = Math.max(0, peak - m.monthly);
    if (stableKept(book, m.monthly)) out.push(`גם בתרחיש הגרוע ההחזר לא עולה ביותר מ-${nis(Math.ceil(rise))} מעל ההחזר הראשון, לאורך כל התקופה.`);
    else {
      const full = solved.meta?.promiseMonthly;
      // One reason, first, so the price of the promise is never cut from the list.
      out.unshift(`זה התמהיל היציב ביותר בתוך ההחזר של היום: בתרחיש הגרוע ההחזר מגיע עד ${nis(peak)}, ${nis(rise)} (${pct(rise / Math.max(1, m.monthly))}) מעל ההחזר הראשון, מול ${nis(s.now)} בתמהיל של היום.` + (typeof full === "number" ? " " + `תמהיל שההחזר בו לא עולה ביותר מ-${pct(MATERIAL.monthly(1e9) / 1e9)} מעל ההחזר הראשון גם בתרחיש הגרוע מתחיל ב-${nis(full)} בחודש, מול ${nis(R.monthly)} היום. מסגרת חודשית כזו תציג אותו.` : ""));
    }
  }
  const g = guardLine(ctx, goal, solved, book);
  if (g) out.push(g);
  // מאוזן says first what it balances: its share of the free relief and of the most saving.
  if (goal === "balanced") {
    const s = balancedSentence(ctx, solved, R.monthly - m.monthly, R.paid - book.paid[0]);
    if (s) out.unshift(s);
  }
  // Repaying a state-eligibility loan gives up its subsidy: say what it is worth.
  // The value of a below-market loan = its balance less the present value of its
  // remaining payments (forecast) at what new money of the same track and term
  // costs this client (nominal: a CPI-linked rate plus the typed inflation). An
  // estimate. Summing the payments instead overstated it (r04: ₪257k vs ₪91k).
  const zakMoved = moved.filter((d) => d.zak && !d.forced);
  if (zakMoved.length) {
    const extra = sum(
      zakMoved.map((d) => {
        const track = TRACK_OF[Number(d.row.path_id)];
        if (!track || !ctx.pricing.tier.tracks.includes(track)) return 0;
        const y = Math.max(MIN_YEARS[track], Math.min(ctx.maxYears, Math.round(d.months / 12)));
        const r = ctx.pricing.rate(track, y, "housing").rate + (isLinkedPath(Number(d.row.path_id)) ? ctx.input.inflation : 0);
        const pay = d.priced.pay[0] ?? [];
        return Math.max(0, d.balance - pvOf(pay.map((x, i) => (i === 0 ? d.priced.typedMonthly : x)), r));
      })
    );
    const bal = sum(zakMoved.map((d) => d.balance));
    const last = Math.max(...zakMoved.map((d) => d.months));
    out.splice(
      Math.min(1, out.length),
      0,
      `${zakMoved.length === 1 ? "הלוואת הזכאות" : `${zakMoved.length} הלוואות הזכאות`}, ${nis(bal)}, ${zakMoved.length === 1 ? "נפרעת" : "נפרעות"}, ${goal === "years" ? `כי ${zakMoved.length === 1 ? "בלעדיה" : "בלעדיהן"} החוב לא נגמר לפני ${yrs(last)}` : `כי ההחזר ${zakMoved.length === 1 ? "עליה" : "עליהן"} כבד`}. ${extra >= 1000 ? `הסבסוד שאובד שווה כ-${nis(extra)} בערך נוכחי, בריבית שכסף חדש מאותו סוג עולה ללקוח (הערכה).` : "הסבסוד שאובד זניח."}`
    );
  }
  if (goal === "years" && typeof solved.meta?.atStretch === "number" && typeof solved.meta?.stretchBudget === "number") {
    const B0 = ctx.budget;
    const B1 = solved.meta.stretchBudget;
    const T0 = typeof solved.meta.atToday === "number" ? solved.meta.atToday : null;
    const T1 = solved.meta.atStretch;
    if (solved.meta.stretched)
      out.push(
        T0 !== null
          ? `במסגרת של היום, ${nis(B0)}, החוב היה נגמר בעוד ${yrs(T0)}. תקרה גבוהה ב-${nis(B1 - B0)} בחודש (עד ${Math.round(YEARS_STRETCH * 100)}% יותר) מקצרת אותו ל-${yrs(T1)}.`
          : `במסגרת של היום, ${nis(B0)}, אין תמהיל שמקצר את החוב. בתקרה של ${nis(B1)} (עד ${Math.round(YEARS_STRETCH * 100)}% יותר) הוא נגמר בעוד ${yrs(T1)}.`
      );
    else if (T0 !== null && T0 > T1)
      out.push(`תקרה גבוהה עד ${Math.round(YEARS_STRETCH * 100)}%, ${nis(B1)}, הייתה מקצרת רק ב-${T0 - T1} חודשים, פחות משנה, ולכן ההחזר נשאר במסגרת של היום, ${nis(B0)}.`);
  }
  if (goal === "payment" && typeof solved.meta?.adopted === "string") out.push(`זה התמהיל של יעד "${LABEL[solved.meta.adopted as GoalId]}", שמגיע להחזר הנמוך המשתלם ביותר מכל היעדים, ${nis(book.metrics.monthly)} בחודש.`);
  // Debt due now: today's החזר חודשי leaves it out, and every "versus today" figure says so.
  if (ctx.ref.due > 0) out.unshift(dueSentence(ctx));
  if (lead) out.unshift(lead);
  const steadiest = out.findIndex((x) => x.startsWith("זה התמהיל היציב ביותר בתוך ההחזר של היום"));
  // Into the first reason, beside a cost lead the laws want there (the typed and forecast costs).
  if (steadiest > 0) out[0] = `${out.splice(steadiest, 1)[0]} ${out[0]}`;
  return out.slice(0, 5);
}

/**
 * The guard a proposal's own rows hold on every month 1–60 in every economy:
 * the absolute guard at the goal's cap, else the relative guard (the one the
 * solve held, or the goal's own at its cap), else none (Proposal.guard). Only
 * what the rows hold is stated: an absolute or relative guard always holds,
 * and a mix that breaks the guard its solve held reads "none", with that
 * tier's caveat (audit 3 R4: L44 קיצור שנים read "absolute, does not hold").
 */
function guardOf(ctx: Ctx, goal: GoalId, solved: Solved, book: Book): Proposal["guard"] {
  if (goal !== "payment" && goal !== "balanced" && goal !== "years") return undefined;
  const c = goal === "years" ? ceilingOf(ctx, goal, solved) : ctx.ref.monthly;
  const abs: Guard = { kind: 1, caps: ECON.map(() => c) };
  if (guardHolds(book, abs)) return { kind: "absolute", caps: abs.caps.map(Math.ceil), holds: true };
  const rel = solved.guard?.kind === 2 ? solved.guard : guardTiers(ctx, c).find((x) => x.kind === 2);
  if (rel && guardHolds(book, rel)) return { kind: "relative", caps: rel.caps.map(Math.ceil), holds: true };
  return { kind: "none", caps: abs.caps.map(Math.ceil), holds: false };
}

/** The guard's sentence for the payment goal and קיצור שנים, stated only as strongly as the rows hold it. */
function guardLine(ctx: Ctx, goal: GoalId, solved: Solved, book: Book): string | null {
  if (goal !== "payment" && goal !== "years") return null;
  const g = guardOf(ctx, goal, solved, book);
  if (!g || g.kind === "none") return null;
  const peak = Math.max(...peak5Of(book));
  const c = g.caps[0];
  const today = ctx.ref.due > 0 ? `${nis(ctx.ref.monthly)}, ההחזר של היום כולל נשיאת החוב שעומד לפירעון` : `${nis(ctx.ref.monthly)} שמשלמים היום`;
  const cap = goal === "years" ? `התקרה של ${nis(c)}` : today;
  if (g.kind === "absolute" && g.holds) return `בחמש השנים הקרובות, גם בתרחיש הלחץ הקשה ביותר, ההחזר לא עולה על ${cap}.`;
  if (g.kind === "relative" && g.holds) {
    const todayPeak = Math.max(...refPeak5(ctx));
    return `התמהיל של היום עצמו עולה בתרחישי הלחץ עד ${nis(todayPeak)} בחמש השנים הקרובות. בכל תרחיש התמהיל הזה לא עולה על מה שהתמהיל של היום היה מגיע אליו באותו תרחיש, ובתרחיש הקשה ביותר הוא מגיע לכל היותר ל-${nis(peak)}.`;
  }
  return `בחמש השנים הקרובות, בתרחיש הלחץ הקשה ביותר, ההחזר מגיע לכל היותר ל-${nis(peak)}, מול ${cap}.`;
}

/**
 * The reference a saving is claimed against when debt is due now, named in the
 * same sentence (audit P5: r05 years "saves ₪950,837" against a 30-year loan at
 * a grade-D price, with no word of what it was measured from).
 */
function refWords(R: Ctx["ref"]): string {
  const loan = R.carryYears > 0 ? `, בהלוואה ל-${R.carryYears} שנים${R.carryRate !== undefined ? ` ב-${R.carryRate.toFixed(2)}%` : ""}` : "";
  return `התמהיל של היום ונשיאת החוב שעומד לפירעון, ${nis(R.due)}${loan}`;
}

/** What is due now and what the comparison is measured from, in one or two sentences (override). */
function dueSentence(ctx: Ctx, goal?: GoalId): string {
  const t = ctx.today.metrics;
  const R = ctx.ref;
  const cash = ctx.debts.filter((d) => d.due?.kind === "cash");
  const items = ctx.debts.filter((d) => d.due && d.due.kind !== "cash");
  const called = ctx.debts.filter((d) => d.called);
  const cures = ctx.debts.filter((d) => !d.forced && (d.cure ?? 0) > 0);
  const parts: string[] = [];
  if (cash.length) parts.push(`הלקוח מבקש ${nis(sum(cash.map((d) => d.balance)))} נוספים לכל מטרה, וכל תמהיל כולל אותם`);
  if (items.length)
    parts.push(
      t.monthly > 0
        ? `${nis(sum(items.map((d) => d.balance)))} עומדים לפירעון מיידי ואינם בהחזר של היום (${nis(t.monthly)})`
        : `${nis(sum(items.map((d) => d.balance)))} עומדים לפירעון מיידי, והיום לא משולם עליהם דבר`
    );
  if (called.length)
    parts.push(
      `${called.map((d) => d.label).join(", ")} בפיגור של 90 יום ומעלה, והמלווה מעמיד את ${called.length > 1 ? "יתרתם" : "יתרתו"}, ${nis(sum(called.map((d) => d.balance)))}, לפירעון מלא`
    );
  if (cures.length) parts.push(`${nis(sum(cures.map((d) => d.cure ?? 0)))} בפיגור על ${cures.map((d) => d.label).join(", ")} נפרעים כדי שההלוואה תמשיך`);
  // On a first lien the mortgage is cleared in full, its arrears with it: the
  // reference (shared by every structure) still counts them, so say where they went.
  const moot = R.due - sum(cash.map((d) => d.balance)) - sum(items.map((d) => d.balance)) - sum(called.map((d) => d.balance)) - sum(cures.map((d) => d.cure ?? 0));
  if (moot > 0.5) parts.push(`${nis(moot)} בפיגור על המשכנתא נפרעים עם פירעונה המלא`);
  const total = parts.length > 1 ? `, ובסך הכול ${nis(R.due)}` : "";
  const alone = `אף מלווה לא ייתן את הסכום לבדו${ctx.debts.some((d) => d.group === "mortgage") ? " לצד המשכנתא" : ""}, ולכן`;
  const typed = ctx.input.profile.budget;
  const versus = R.unwritten?.costly
    ? `הלוואה נפרדת על הסכום לבדו יקרה ביחס אליו, בגלל העלויות החד־פעמיות. ההשוואה היא מול התמהיל של היום ועוד הלוואה כזו, ${nis(R.monthly)} בחודש ו-${nis(R.paid)} בסך הכול בתחזית.`
    : R.unwritten?.estimate
    ? `${alone} ההשוואה היא מול הערכה: התמהיל של היום ועוד הלוואה כזו, ${nis(R.monthly)} בחודש ו-${nis(R.paid)} בסך הכול בתחזית.`
    : R.unwritten
    ? `${alone} ההשוואה היא מול העסקה בהחזר הנמוך ביותר שמלווה כן ייתן, ${nis(R.unwritten.monthly)} בחודש ו-${nis(R.paid)} בסך הכול בתחזית. מסגרת ההחזר כאן היא עד ${nis(typed && typed > 0 ? typed : R.monthly)} בחודש${goal === "years" ? ", ועד 10% יותר כשזה מקצר בשנה לפחות" : ""}.`
    : cash.length && !items.length && !called.length && !cures.length
    ? `ההשוואה היא מול התמהיל של היום ועוד ${wayWord(ctx)} ${signsOf(ctx.input.analysis).length ? "לגייס את הסכום" : "שמלווה ייתן בה את הסכום"}, כלומר ${nis(R.monthly)} בחודש.`
    : items.length && !called.length && !cures.length
      ? `ההשוואה היא מול התמהיל של היום ועוד ההלוואה בהחזר הנמוך ביותר שמסלקת את החוב הזה, כלומר ${nis(R.monthly)} בחודש.`
      : `ההשוואה היא מול הדרך לסלק זאת בהחזר החודשי הנמוך ביותר, ${nis(R.monthly)} בחודש.`;
  return `${parts.join(", ")}${total}. ${versus}`;
}

/** Days since the debt was given (its start date), or null when the row has none. */
function ageOf(d: Debt): number | null {
  const s = d.row.source_start_date ? parseDate(d.row.source_start_date) : null;
  if (!s) return null;
  const days = (startOfToday().getTime() - s.getTime()) / 864e5;
  return days >= 0 ? days : null;
}

/**
 * Why the board's typed read-out and the BoI forecast disagree on a proposal's
 * total, attributed from the rows that change (a kept row is the same on both
 * sides and cancels): a prime row printed at the report day's prime, prime and
 * the five-year tracks moving along the curve, and CPI against the board's
 * typed inflation. Audit W6: the caveat blamed "פריים שהודפסו בפריים של יום
 * הדוח" on 844 proposals, 485 of them in builds with no such row (L02 payment:
 * the מ"צ rows' resets +₪141,341 and prime on the forward curve +₪95,211).
 */
function gapWords(ctx: Ctx, rows: ImportedLoan[], refi: Set<string>, gap: number): string {
  const generic = "ההפרש נובע מכך שהלוח מחזיק את הריבית והמדד כפי שהוקלדו, ותחזית בנק ישראל מזיזה את הפריים, את המסלולים המשתנים כל חמש שנים ואת המדד לפי ציפיות השוק.";
  if (ctx.ref.due > 0 || Math.abs(gap) < 1) return generic;
  const prime = primeOf(ctx.input);
  const parts = { stale: 0, prime: 0, bond: 0, cpi: 0 };
  const add = (l: ImportedLoan, sign: number) => {
    if (!(Number(l.months) > 0) || !(Number(l.amount) > 0)) return;
    const typed = typedRow(l, ctx.input.inflation).totalPaid;
    const g = typed - scheduleIn(l, ctx.f, ECON[0]).totalPaid;
    const path = Number(l.path_id);
    if (path === 1) {
      const mg = Number(l.anchor_margin);
      const stale =
        l.anchor_margin !== null && l.anchor_margin !== undefined && Number.isFinite(mg) && Math.abs(Number(l.rate) - (prime + mg)) >= 0.1
          ? typed - typedRow({ ...l, rate: round2(prime + mg) }, ctx.input.inflation).totalPaid
          : 0;
      parts.stale += sign * stale;
      parts.prime += sign * (g - stale);
    } else if (path === 4 || path === 5) parts.bond += sign * g;
    else if (path === 3) parts.cpi += sign * g;
  };
  for (const d of ctx.debts) if (refi.has(d.id)) add(d.row, -1);
  for (const r of owedOnly(rows)) if (r.source_type === AUTOMIX_SOURCE) add(r, 1);
  const words: Record<keyof typeof parts, string> = {
    stale: "משורות פריים שהודפסו בפריים של יום הדוח, ולא בפריים של היום",
    prime: "מהפריים, שהלוח מחזיק כמו היום ותחזית בנק ישראל מזיזה לפי העקום",
    bond: "מהמסלולים המשתנים כל חמש שנים, שהתחזית מעדכנת לפי העקום",
    cpi: `מהמדד, שהלוח מחשב ב-${ctx.input.inflation}% בשנה והתחזית לפי ציפיות האינפלציה`,
  };
  const top = (Object.keys(parts) as (keyof typeof parts)[])
    .filter((k) => Math.sign(parts[k]) === Math.sign(gap) && Math.abs(parts[k]) >= 0.25 * Math.abs(gap))
    .sort((a, b) => Math.abs(parts[b]) - Math.abs(parts[a]))
    .slice(0, 2);
  if (!top.length) return generic;
  return `ההפרש נובע בעיקר ${words[top[0]]}${top[1] ? ` ו${words[top[1]]}` : ""}.`;
}

function caveatsOf(ctx: Ctx, goal: GoalId, book: Book, refi: Set<string>, fPaidDelta: number, delta: Proposal["delta"], solved: Solved, rows: ImportedLoan[] = []): string[] {
  const balloonOut = balloonCaveat(ctx, rows);
  const out: string[] = [];
  if (balloonOut) out.push(balloonOut);
  else if ((LOWEST_LINES as string[]).includes(goal) && isBankVariant(ctx.variant) && (ctx.input.profile.age ?? 0) >= BALLOON.ageMin && APPROVALS.bankBalloons.granted === 0)
    out.push(`הלוואת בלון, שבה הקרן נפרעת בסוף, הייתה מורידה את ההחזר עוד. יש בנק שמפרסם אותה מגיל ${BALLOON.ageMin}, אבל בנקים כמעט לא מאשרים אותה, ולכן היא לא בחישוב.`);
  const moved = ctx.debts.filter((d) => refi.has(d.id));
  const tier = ctx.pricing.tier;
  if (tier.tier !== "bank") out.push(`תמחור ${tier.tier === "nonbank" ? "של גוף חוץ־בנקאי" : `של בנק בתוספת סיכון של ${tier.premium.toFixed(2)} נק׳`}. ${tier.why} יש לאמת מול המלווה.`);
  else if (tier.smaller) {
    // The tier was read for the whole refinance. A mix that borrows much less is
    // the size of the loans the client paid a premium on: say so, with the figure.
    const lent = sum(Object.values(solved.plan.amounts ?? {}));
    const alike = tier.smaller.events.filter((e) => e.orig >= EVENT_SHARE * lent);
    if (lent > 0 && alike.length) {
      const lvl = alike.reduce((a, e) => a + e.excess * Math.max(1, e.orig), 0) / alike.reduce((a, e) => a + Math.max(1, e.orig), 0);
      if (lvl >= PREMIUM_EVIDENCE)
        out.push(
          `הכסף החדש בתמהיל הזה ${nis(lent)}, והלוואות המשכנתא של הלקוח בגודל כזה נלקחו ${lvl.toFixed(2)} נק׳ מעל ממוצע הבנקים. התמהיל תומחר בתנאי השוק, ובנק עשוי לתמחר הלוואה בגודל הזה ביוקר יותר. יש לאמת מול המלווה.`
        );
    }
  }
  if (moved.some((d) => d.feeEstimated && d.group === "mortgage" && d.fee > 0))
    out.push("עמלות הפירעון חושבו לפי צו הבנקאות וטבלאות בנק ישראל ואינן מחייבות. יש לבקש מכתב יתרה לסילוק מכל בנק.");
  if (moved.some((d) => d.group === "loan" && d.feeEstimated)) out.push("עמלת פירעון מוקדם על הלוואות צרכניות בריבית קבועה לא חושבה. יש לבקש מכתב יתרה.");
  // The age and the payment share past the figures lenders print (approvals.ts): the office has seen them approved, and
  // each file is still the lender's to approve.
  const fresh = rows.filter((r) => r.source_type === AUTOMIX_SOURCE && !r.is_guarantor);
  const endAge = ctx.input.profile.age && fresh.length ? Math.round(ctx.input.profile.age + Math.max(...fresh.map((r) => Number(r.months) || 0)) / 12) : 0;
  if (endAge > APPROVALS.bankAgeAsk && !ctx.override) {
    const lender = tier.tier === "nonbank" ? ctx.lender : null;
    const seen = lender && APPROVALS.lenders[lender.key]?.ageEnd;
    out.push(
      `ההלוואה מסתיימת בגיל ${endAge}. ${
        lender ? `${lender.lender} מלווה עד גיל ${ctx.ageEnd}${seen ? " לפי אישורים שהתקבלו במשרד" : " לפי ספר גופי המימון"}` : tier.tier === "nonbank" ? `לא כל המלווים מאשרים סיום אחרי גיל ${APPROVALS.bankAgeAsk}` : `חלק מהבנקים עוצרים בגיל ${APPROVALS.bankAgeAsk}`
      }, ויש לקבל את אישור ${lender ? lender.lender : tier.tier === "nonbank" ? "המלווה" : "הבנק"} לתקופה לפני ההגשה.${lender?.ageAsk && endAge > lender.ageAsk ? ` הכלל אצל ${lender.lender} הוא גיל ${lender.ageAsk}, ומעבר לו רק באישור מיוחד.` : ""}`
    );
  }
  const net = ctx.input.profile.income;
  const paysAll = book.metrics.monthly - otherPays(ctx.input, rows);
  if (tier.tier === "nonbank" && net && net > 0 && paysAll / net > PTI_MAX)
    out.push(`כל ההחזרים יחד הם ${pct(paysAll / net)} מההכנסה נטו, מעל ${pct(PTI_MAX)}. יש לוודא שנשאר ללקוח מספיק למחיה, ולקבל את אישור המלווה.`);
  const cpi = sum(moved.map((d) => d.cpiAveraging));
  if (cpi > 0) out.push(`פירעון המסלולים הצמודים אחרי ה-15 בחודש חוסך עמלת מיצוע מדד של כ-${nis(cpi)} (סעיף 5 לצו).`);
  // The fee order's notice fee is on prepaying a home-secured loan, and not on the
  // part a new loan from the SAME bank refinances (§3(2)); debt due now is paid,
  // not prepaid. It is never charged here (Hapoalim's printed figure is net of it,
  // NOTICE_FEE), so it is said only where it would otherwise be due.
  const internal = ctx.variant === "bank" && !ctx.moveWhole && !!ctx.incumbent;
  if (!internal && moved.some((d) => d.group === "mortgage" && !d.due && !d.called)) out.push("הודעה מוקדמת של 10 ימים לפחות חוסכת עמלה של 0.1% מהסכום (סעיף 3(2) לצו).");
  // A tranche refinanced within a year of being given (audit U6: L35, six weeks).
  const young = moved
    .map((d) => ({ d, age: ageOf(d) }))
    .filter((x): x is { d: Debt; age: number } => x.age !== null && x.age < SEASONING_MONTHS * 30.44 && x.d.group === "mortgage" && !x.d.due);
  if (young.length) {
    const y = young.reduce((a, b) => (b.age < a.age ? b : a));
    const ageWords = y.age < 60 ? `${Math.max(1, Math.round(y.age / 7))} שבועות` : `${Math.round(y.age / 30.44)} חודשים`;
    out.push(
      `${young.length === 1 ? `${y.d.label} ניתן` : `${young.length} מהמסלולים הממוחזרים ניתנו בשנה האחרונה, הצעיר שבהם`} לפני ${ageWords} בלבד. מחזור של משכנתא שניתנה לא מזמן יש לבדוק מול הבנק ומול הלקוח לפני שמציגים אותו.`
    );
  }
  if (moved.some((d) => d.interestOnly)) out.push("מסלולי ריבית בלבד מוחלפים במסלולים שמחזירים קרן כל חודש, ולכן חלק משינוי ההחזר הוא פירעון קרן ולא ריבית.");
  if (moved.some((d) => d.group === "mortgage" && d.segment === "allPurpose")) out.push("מסלולי משכנתא שמטרתם כל מטרה ממוחזרים ככסף לכל מטרה, כפי שבנק מתמחר אותם.");
  const neutral = MATERIAL.neutral(ctx.ref.paid);
  if (goal === "payment" && fPaidDelta > neutral) {
    const relief = ctx.ref.monthly - book.metrics.monthly;
    const yearsOfRelief = relief > 0 ? fPaidDelta / (relief * 12) : Infinity;
    out.push(
      `${ctx.ref.due > 0 ? `ההחזר הנמוך עולה ${nis(fPaidDelta)} יותר בסך הכול מנשיאת החוב לצד התמהיל של היום` : `ההקלה בהחזר עולה ${nis(fPaidDelta)} בסך הכול`}${Number.isFinite(yearsOfRelief) ? `, כ-${yearsOfRelief.toFixed(1)} שנים של ההקלה עצמה` : ""}. יש לומר זאת ללקוח במפורש.`
    );
  }
  if (goal === "consolidate" && solved.meta?.costs && fPaidDelta > neutral) out.push(`איחוד ההלוואות מוריד את ההחזר אבל מייקר את סך התשלומים ב-${nis(fPaidDelta)}, כי הפריסה ארוכה יותר.`);
  // Which five-year guard the rows hold (Proposal.guard): none is said here, and the
  // relative one by מאוזן and קיצור שנים (the payment goal says it in its reasons).
  const guard = guardOf(ctx, goal, solved, book);
  const sm = solved.meta ?? {};
  if (goal === "years" && typeof sm.soonEnd === "number" && sm.soonEnd < book.metrics.months) {
    const [more, worse] = [Number(sm.soonPaid), Number(sm.soonWorst)];
    const price = [
      ...(more > 1 ? [`סך התשלומים גבוה ב-${nis(more)} מאשר כאן`] : []),
      ...(worse > 1 ? [`${more > 1 ? "בתרחיש הגרוע" : "בתרחיש הגרוע סך התשלומים גבוה"} ב-${nis(worse)}${more > 1 ? "" : " מאשר כאן"}`] : []),
      ...(sm.soonBare ? ["בלי הגנה מפני עליית ההחזר בחמש השנים הקרובות"] : []),
    ];
    out.push(`אפשר לסיים מוקדם יותר, בעוד ${yrs(sm.soonEnd)}, בהחזר של ${nis(Number(sm.soonMonthly))}${more < -1 ? ` ובסך תשלומים נמוך ב-${nis(-more)} בתחזית` : ""}, אבל ${price.join(", ו")}.`);
  }
  if (guard?.kind === "none" && goal === "years" && typeof sm.heldEnd === "number")
    out.push(`בתרחיש לחץ ההחזר עלול לעלות בחמש השנים הקרובות עד ${nis(Math.max(...peak5Of(book)))}, מעל התקרה של ${nis(guard.caps[0])}. תמהיל שמוגן מפני עלייה כזאת נגמר בעוד ${yrs(sm.heldEnd)}, בהחזר של ${nis(Number(sm.heldMonthly))}.`);
  else if (guard?.kind === "none" && goal === "years" && typeof solved.meta?.guardedAt === "number")
    out.push(
      `בתרחיש לחץ ההחזר עלול לעלות בחמש השנים הקרובות עד ${nis(Math.max(...peak5Of(book)))}, מעל התקרה של ${nis(guard.caps[0])}. תמהיל שנשאר מתחת לתקרה גם בתרחיש הלחץ מקצר רק ${ctx.ref.months - solved.meta.guardedAt} חודשים, פחות משנה, ולכן זה הקיצור שמוצע.`
    );
  else if (guard?.kind === "none")
    out.push(
      goal === "years"
        ? `בתרחיש לחץ ההחזר עלול לעלות בחמש השנים הקרובות מעל התקרה של ${nis(guard.caps[0])}, ואין תמהיל שמונע זאת ומקצר את החוב.`
        : `בתרחיש לחץ ההחזר עלול לעלות בחמש השנים הקרובות מעל ${nis(ctx.ref.monthly)}${ctx.ref.due > 0 ? ", ההחזר של היום כולל נשיאת החוב שעומד לפירעון" : " שמשלמים היום"}, ואין תמהיל שמונע זאת בהחזר הזה.`
    );
  else if (guard?.kind === "relative" && goal !== "payment")
    out.push(
      `התמהיל של היום עצמו עולה בתרחישי הלחץ עד ${nis(Math.max(...refPeak5(ctx)))} בחמש השנים הקרובות, מעל ${goal === "years" ? `התקרה של ${nis(ceilingOf(ctx, goal, solved))}` : `ההחזר של היום, ${nis(ctx.ref.monthly)}`}, ולכן אין תמהיל שנשאר תמיד מתחתיה. התמהיל הזה נבנה כך שבכל תרחיש לא יעלה על מה שהתמהיל של היום היה מגיע אליו באותו תרחיש.`
    );
  const typedPaidDelta = book.metrics.totalPaid - ctx.ref.typedPaid;
  void delta;
  if (Math.abs(typedPaidDelta - fPaidDelta) > Math.max(10_000, 0.2 * Math.abs(fPaidDelta))) {
    const word = (x: number) => (Math.abs(x) <= neutral ? "סך תשלומים כמו היום" : x <= 0 ? `חיסכון של ${nis(x)}` : `תוספת של ${nis(x)}`);
    out.push(
      `לוח התמהיל מחשב לפי הריבית כפי שהוקלדה ומראה ${word(typedPaidDelta)} בסך התשלומים, ותחזית בנק ישראל, בפריים של היום ובתחזית הריבית והמדד, מראה ${word(fPaidDelta)}. ${gapWords(ctx, rows, refi, typedPaidDelta - fPaidDelta)}`
    );
  }
  if (ctx.ref.due > 0 && ctx.debts.some((d) => (d.due && d.due.kind !== "cash") || d.called || (d.cure ?? 0) > 0)) {
    const arrearsCap = (policyRate(ctx.input) + FAIR_CREDIT_SPREAD) * FAIR_CREDIT_ARREARS;
    // (The client's request for more money accrues nothing: only the debt due now does.)
    const dueDebt = ctx.ref.due - sum(ctx.debts.filter((d) => d.due?.kind === "cash").map((d) => d.balance));
    out.push(
      `החובות העומדים לפירעון נלקחו ביתרה שבדוח. עד הפירעון מצטברת עליהם ריבית פיגורים (עד ${arrearsCap.toFixed(2)}% בשנה לפי חוק אשראי הוגן), ובתיק בהוצאה לפועל גם אגרה של 1% ושכר טרחה של 3% עד 5% ועוד מע"מ, פעם נוספת אם החוב לא שולם. בשנה הראשונה זה כ-${Math.round(DUE_GROWTH.low * 100)}% עד ${Math.round(DUE_GROWTH.high * 100)}% מהחוב (הערכה), כלומר עד ${nis(Math.round((dueDebt * DUE_GROWTH.high) / 1000) * 1000)} יותר. יש לקבל מכתב סילוק מכל נושה, וההלוואה צריכה לכסות את הסכום שבו.`
    );
  }
  // A loan far below what home-secured lenders write: say so, with the setup's share of it.
  const newMoney = sum(Object.values(solved.plan.amounts));
  if (newMoney > 0 && newMoney < SMALL_LOAN && (ctx.ref.due > 0 || tier.tier === "nonbank")) {
    const setup = solved.plan.setupHousing + solved.plan.setupAp;
    out.push(
      `הלוואה של ${nis(newMoney)} קטנה בהרבה מהמקובל בהלוואות בביטחון נכס (בתיק השעבוד השני של מימון ישיר ההלוואה הממוצעת ${nis(408_723)}), ועלויות ההקמה, ${nis(setup)}, הן חלק גדול ממנה. אם אפשר, עדיף לשלם ממקור אחר.`
    );
  }
  if (tier.tier === "nonbank" && tier.grade === "D")
    out.push(
      `לא נמצא מלווה שמציע בפומבי אשראי ללווה בהליך חדלות פירעון. המחיר הוא הגבוה בטווח המפורסם ללווים שבנק מסרב להם (פריים ועוד 10.5), ואת ההיתכנות יש לבדוק מול מלווים לפני שמציגים ללקוח.`
    );
  if (ctx.lender?.exit) out.push(`עמלת פירעון מוקדם אצל ${ctx.lender.lender}: ${ctx.lender.exit}.`);
  if (ctx.lender?.valueAsk && ctx.propertyValue && ctx.propertyValue < ctx.lender.valueAsk)
    out.push(`באתר של ${ctx.lender.lender} כתוב שההלוואה הזו ניתנת על נכס ששווה יותר מ-${nis(ctx.lender.valueAsk)}, והנכס כאן שווה פחות: לוודא מול המלווה.`);
  if (ctx.lender?.dear) out.push(`${ctx.lender.lender} מלווה מעל חצי מההכנסה, עד ${pct(ctx.ptiMax)}, במחיר גבוה יותר. המחיר הזה לא נמסר, והריביות כאן הן הערכה שלנו: דרגת סיכון אחת מעל הלקוח.`);
  if (ctx.priceBank === "Discount" && rows.some((r) => r.source_type === AUTOMIX_SOURCE && r.purpose === "refi_any" && Number(r.months) > 12 * DISCOUNT_AP_YEARS))
    out.push(`באתר של בנק דיסקונט כתוב שהלוואה לכל מטרה ניתנת ל-5 עד ${DISCOUNT_AP_YEARS} שנים, וכאן היא ארוכה יותר: לוודא מול הבנק.`);
  if (ctx.lender?.minValue && !ctx.propertyValue) out.push(`${ctx.lender.lender} מלווה על נכס בשווי ${nis(ctx.lender.minValue)} לפחות, והשווי לא הוזן.`);
  if (ctx.lender && isSenior(ctx.lender) && ctx.lender.conditions) out.push(`משכנתא לגיל השלישי אצל ${ctx.lender.lender}: ${ctx.lender.conditions}.`);
  if (ctx.variant === "secondLien") out.push(`לפני הגשה: ${ctx.homeNonbank ? "הסכמת המלווה שמחזיק בשעבוד הראשון לרישום שעבוד מדרגה שנייה" : SECOND_LIEN_CONDITION}.`);
  else if (ctx.variant === "firstLien" && moved.some((d) => d.group === "mortgage")) out.push(`לפני הגשה: ${FIRST_LIEN_CONDITION}.`);
  else if (ctx.moveWhole && moved.some((d) => d.group === "mortgage"))
    out.push(
      `מעבר לבנק אחר מחייב להעביר את כל המשכנתא שבאותו בנק, וכך נבנה התמהיל${ctx.variant === "bankMove" ? ", בתמחור הממוצע של הבנקים (בנק ישראל, TamInt010). הצעה בפועל תלויה בבנק שייבחר" : ""}.${ctx.debts.some((d) => d.group === "mortgage" && d.lock) ? " הלוואת הזכאות נשארת כפי שהיא, ואת העברתה יש לתאם עם הבנק." : ""}`
    );
  else if (moved.some((d) => d.group === "mortgage"))
    out.push(
      ctx.incumbent && (ctx.priceBasis === "incumbent" || ctx.priceBasis === "record" || ctx.priceBasis === "premium")
        ? `התמהיל הוא מחזור פנימי של מסלולים נבחרים בבנק ${BANKS.find((b) => b.id === ctx.incumbent)?.label}, ולכן הכסף החדש תומחר ${
            ctx.priceBasis === "record" ? "לפי מה שהבנק הזה גבה מהלקוח עצמו, מתחת לממוצע שלו" : ctx.priceBasis === "premium" ? (TRACKS.some((t) => (ctx.priceExtra[t] ?? 0) > 0) ? "בריביות של הבנק הזה, שגבוהות מממוצע הבנקים ועוד תוספת הסיכון המוערכת של הלקוח" : "בממוצע הבנקים ועוד תוספת הסיכון של הלקוח") : "בריביות של הבנק הזה"
          }. מעבר לבנק אחר מעביר את כל המשכנתא.`
        : "התמהיל מניח מחזור פנימי של מסלולים נבחרים בבנק הקיים. מעבר לבנק אחר מעביר את כל המשכנתא."
    );
  if (!ctx.propertyValue && (moved.length || ctx.ref.due > 0))
    out.push(
      tier.tier === "nonbank"
        ? `שווי הנכס לא ידוע, ולכן שיעור המימון (${ctx.lender ? `אצל ${ctx.lender.lender} עד ${pct(ctx.lenderLtv ?? NONBANK_LTV.first)}` : `אצל המלווה החוץ־בנקאי עד ${pct(ctx.variant === "secondLien" ? NONBANK_LTV.combined : NONBANK_LTV.first)}`}${ctx.variant === "secondLien" ? ", שעבוד ראשון ושני יחד" : ""}) ייבדק בשמאות.`
        : "שווי הנכס לא ידוע, ולכן שיעור המימון (ובכל מטרה עד 50% משווי הנכס) ייבדק בשמאות."
    );
  if (!ctx.input.profile.income && moved.length) out.push("ההכנסה לא ידועה, ולכן שיעור ההחזר מההכנסה (עד 50%) לא נבדק.");
  if (moved.some((d) => d.group === "loan") && !ctx.collateral) out.push("איחוד הלוואות הוא כנגד נכס בבעלות הלקוח, ובדוח אין משכנתא ולא הוזן שווי נכס: יש לאמת את הנכס ולשעבד אותו.");
  void book;
  return out;
}

/* ------------------------------------------------------------ findings */

/** Findings are one line on the sheet: a short title and one sentence, no row lists (the board lists rows). */
/** A finding card's detail: one sentence, at most this many characters (automix-verify's lint). */
const FINDING_DETAIL_MAX = 110;

function findingsOf(ctx: Ctx, analysis: AutoMixInput["analysis"]): Finding[] {
  const out: Finding[] = [];
  const old = reportAge(analysis);
  if (old)
    out.push({
      id: "report-age",
      lead: true,
      severity: old.days > REPORT_OLD_DAYS ? "high" : "medium",
      title: old.days > REPORT_OLD_DAYS ? "דוח ישן: ההצעות לא משקפות את היום" : "הדוח אינו עדכני",
      detail: `הדוח מ-${old.date}, לפני ${old.days >= 730 ? `${Math.floor(old.days / 365)} שנים` : old.days >= 60 ? `${Math.round(old.days / 30.44)} חודשים` : `${old.days} ימים`}, ויש לבקש מהלקוח דוח חדש לפני שמציגים לו תמהיל.`,
      rows: [],
    });
  const avg = (xs: { w: number; v: number }[]) => sum(xs.map((x) => x.w * x.v)) / (sum(xs.map((x) => x.w)) || 1);
  const dear: { d: Debt; annual: number; mkt: number; rate: number; indexed: boolean }[] = [];
  for (const d of ctx.debts) {
    if (d.zak || d.due || !(d.rate > 0)) continue;
    const mkt = marketRateFor(ctx, d);
    if (mkt === null) continue;
    // Like for like: a CPI-linked all-purpose debt against unlinked new money at its
    // forecast all-in rate (audit U3: L03 ₪938k at 5.40% real read as cheaper than 6.30%).
    const own = ownCost(d, effectiveRate(ctx, d));
    const rate = own.rate;
    const annual = (d.balance * (rate - mkt)) / 100;
    if (rate - mkt >= (d.group === "loan" ? 1 : 0.5) && annual >= 500) dear.push({ d, annual, mkt, rate, indexed: own.indexed });
  }
  for (const [id, group] of [["dear-mortgage", "mortgage"], ["dear-consumer", "loan"]] as const) {
    const xs = dear.filter((x) => x.d.group === group);
    if (!xs.length) continue;
    const annual = sum(xs.map((x) => x.annual));
    const bal = sum(xs.map((x) => x.d.balance));
    const r = avg(xs.map((x) => ({ w: x.d.balance, v: x.rate })));
    const k = avg(xs.map((x) => ({ w: x.d.balance, v: x.mkt })));
    out.push({
      id,
      severity: annual >= (group === "mortgage" ? 5000 : 3000) ? "high" : "medium",
      title: group === "mortgage" ? (xs.length === 1 ? "מסלול משכנתא יקר מהשוק" : `${xs.length} מסלולי משכנתא יקרים מהשוק`) : `הלוואות צרכניות יקרות ב-${nis(bal)}`,
      detail:
        group === "mortgage"
          ? `${nis(bal)} בריבית ממוצעת של ${r.toFixed(2)}%${xs.some((x) => x.indexed) ? " עם המדד הצפוי" : ""} מול ${k.toFixed(2)}% לכסף חדש היום, כ-${nis(annual)} בשנה.`
          : `ריבית ממוצעת של ${r.toFixed(2)}% מול ${k.toFixed(2)}% בהלוואה בביטחון הנכס, כ-${nis(annual)} בשנה.`,
      rows: xs.map((x) => x.d.id),
      annualCost: Math.round(annual),
    });
  }
  const prime = primeOf(ctx.input);
  const stale = ctx.debts.filter((d) => {
    if (d.path !== 1) return false;
    const mg = Number(d.row.anchor_margin);
    return d.row.anchor_margin !== null && d.row.anchor_margin !== undefined && Number.isFinite(mg) && Math.abs(d.rate - (prime + mg)) >= 0.1;
  });
  if (stale.length) {
    const mg0 = Number(stale[0].row.anchor_margin);
    out.push({
      id: "stale-prime",
      severity: "info",
      title: stale.length === 1 ? "שורת פריים בפריים של יום הדוח" : `${stale.length} שורות פריים בפריים של יום הדוח`,
      detail: `לדוגמה ${stale[0].rate.toFixed(2)}% בדוח ו-${(prime + mg0).toFixed(2)}% היום, הלוח מחשב לפי המודפס והתחזית לפי היום.`,
      rows: stale.map((d) => d.id),
      annualCost: Math.round(sum(stale.map((d) => (d.balance * (d.rate - (prime! + Number(d.row.anchor_margin)))) / 100))),
    });
  }
  const mort = ctx.debts.filter((d) => d.group === "mortgage");
  const mb = sum(mort.map((d) => d.balance));
  if (mb > 0) {
    const variable = sum(mort.filter((d) => !d.fixed).map((d) => d.balance)) / mb;
    const linked = sum(mort.filter((d) => isLinkedPath(d.path)).map((d) => d.balance)) / mb;
    if (variable > 2 / 3 + 0.005 || linked > 0.5)
      out.push({
        id: "exposure",
        severity: "medium",
        title: variable > 2 / 3 ? `${pct(variable)} מהמשכנתא בריבית משתנה` : `${pct(linked)} מהמשכנתא צמודה למדד`,
        detail: `משתנה ${pct(variable)} (למשכנתא חדשה עד 66.66%) וצמוד מדד ${pct(linked)} (בשוק כ-10% מהאשראי החדש).`,
        rows: mort.filter((d) => (variable > 2 / 3 ? !d.fixed : isLinkedPath(d.path))).map((d) => d.id),
      });
  }
  const io = ctx.debts.filter((d) => d.interestOnly);
  if (io.length) {
    const big = io.reduce((b, d) => (d.balance > b.balance ? d : b), io[0]);
    // What the last payment will actually be under the forecast: the principal, indexed.
    const lump = big.priced.pay[0][big.priced.pay[0].length - 1] ?? big.balance;
    const indexed = isLinkedPath(big.path) && lump > big.balance * 1.01;
    out.push({
      id: "interest-only",
      severity: "medium",
      title: `${nis(sum(io.map((d) => d.balance)))} נפרעים בתשלום אחד בסוף`,
      detail: `${io.length === 1 ? "מסלול ריבית בלבד" : `${io.length} מסלולי ריבית בלבד`}, הגדול ${nis(big.balance)} בעוד ${yrs(big.months)}${indexed ? `, כ-${nis(lump)} עם ההצמדה בתחזית` : ""}.`,
      rows: io.map((d) => d.id),
    });
  }
  const zak = ctx.debts.filter((d) => d.zak);
  if (zak.length)
    out.push({
      id: "eligibility",
      severity: "info",
      title: `${zak.length === 1 ? "הלוואת זכאות נשארת" : `${zak.length} הלוואות זכאות נשארות`} (${nis(sum(zak.map((d) => d.balance)))})`,
      detail: "ריבית מסובסדת בחוק וללא עמלת פירעון, ומחזור מבטל את הזכאות.",
      rows: zak.map((d) => d.id),
    });
  const noMonths = owedOnly(ctx.input.master).filter((l) => !(Number(l.months) > 0) && (Number(l.amount) || 0) > 0);
  const ending = new Set(noMonths.filter((l) => finishing({ id: l.id, label: "", balance: Number(l.amount) || 0, kind: "past-due", rowId: l.id, uid: null }, ctx.input.master, ctx.input.analysis)).map((l) => l.id));
  const pastDue = noMonths.filter((l) => !ending.has(l.id));
  if (ending.size)
    out.push({
      id: "ending",
      severity: "info",
      title: `${nis(sum(noMonths.filter((l) => ending.has(l.id)).map((l) => Number(l.amount) || 0)))} בהלוואות בתשלום האחרון`,
      detail: "הן מסתיימות בימים אלה, ולכן הן לא נחשבות חוב שלא שולם.",
      rows: Array.from(ending),
    });
  if (pastDue.length)
    out.push({
      id: "past-due",
      severity: "high",
      title: `${nis(sum(pastDue.map((l) => Number(l.amount) || 0)))} בחובות שמועד פירעונם חלף`,
      detail: ctx.override ? "הם נפרעים במלואם מהכסף החדש, וכל השוואה להיום כוללת את נשיאתם." : "כל מלווה ידרוש להסדיר אותם לפני אשראי חדש, והם לא נכללים בחישובי התמהיל.",
      rows: pastDue.map((l) => l.id),
    });
  // (The client's own condition, arrears, files, returned payments, is said once and in full: health.ts.)
  const guar = (ctx.input.master || []).filter((l) => l.is_guarantor);
  if (guar.length)
    out.push({
      id: "guarantees",
      severity: "info",
      title: `${guar.length === 1 ? "ערבות" : `${guar.length} ערבויות`} בסך ${nis(sum(guar.map((l) => Number(l.amount) || 0)))}, מחוץ לסכומים`,
      detail: "הלקוח ערב ולא לווה, אבל מלווה חדש יראה את הערבות.",
      rows: guar.map((l) => l.id),
    });
  const noRate = ctx.debts.filter((d) => !d.due && !(d.rate > 0));
  if (noRate.length)
    out.push({ id: "no-rate", severity: "info", title: noRate.length === 1 ? "חוב בלי ריבית מדווחת" : `${noRate.length} חובות בלי ריבית מדווחת`, detail: "נשארים בתמהיל כמות שהם עד שתתקבל הריבית.", rows: noRate.map((d) => d.id) });
  if (ctx.pricing.tier.tier === "bank" && ctx.pricing.tier.smaller)
    out.push({
      id: "tier-small",
      severity: "info",
      title: `הלוואות קטנות נלקחו ${ctx.pricing.tier.smaller.level.toFixed(2)} נק׳ מעל השוק`,
      detail: ctx.pricing.tier.short,
      rows: ctx.pricing.tier.smaller.events.flatMap((e) => e.ids),
    });
  // (By the report, a dearer price has its reason on the client's own key and on the terms': health.ts, tierWhy.)
  if (ctx.pricing.tier.tier !== "bank" && ctx.input.profile.tier !== "auto")
    out.push({
      id: "tier",
      severity: "medium",
      title: ctx.pricing.tier.tier === "nonbank" ? "תמחור של גוף חוץ־בנקאי" : `תוספת סיכון של ${ctx.pricing.tier.premium.toFixed(2)} נק׳`,
      detail: ctx.pricing.tier.short,
      rows: ctx.pricing.tier.evidence.map((e) => e.id),
    });
  const order = { high: 0, medium: 1, info: 2 } as const;
  // (What the whole sheet rests on leads: an old report, before what is in it.)
  return out.sort((a, b) => Number(!!b.lead) - Number(!!a.lead) || order[a.severity] - order[b.severity] || (b.annualCost ?? 0) - (a.annualCost ?? 0));
}

/* ------------------------------------------------------------ blocks */

const dmyOf = (d: string | null) => d ?? "";

/**
 * Every obstacle in the client's condition, overridden or not. Conditions are
 * the real-world steps before a mix built past the obstacle can be filed; the
 * sources are in research-insolvency-enforcement / research-nonbank-distress.
 */
type BlockCtx = Pick<Ctx, "cond" | "override" | "input" | "debts" | "collateral" | "propertyValue"> & { pricing: { tier: TierInfo } };

function blocksOf(ctx: BlockCtx, proposals: Proposal[]): Block[] {
  const out: Block[] = [];
  const c = ctx.cond;
  const o = ctx.override;
  const profile = ctx.input.profile;
  const nonbank = ctx.pricing.tier.tier === "nonbank";
  // (What the client's key says of the report, in its words: health.ts.)
  const rec = recordOf(ctx.input.analysis);
  const said = (kind: (typeof rec.facts)[number]["kind"]) => { const x = rec.facts.find((q) => q.kind === kind); return x ? reasonOf(x, rec) : null; };
  if (c.insolvency)
    out.push({
      id: "insolvency",
      title: c.insolvency.kind === "bankruptcy" ? "הליך פשיטת רגל" : "הליך חדלות פירעון",
      detail: `בדוח ${c.insolvency.order || "הליך פתוח"}${c.insolvency.orderDate ? ` מ-${dmyOf(c.insolvency.orderDate)}` : ""}${c.insolvency.stated ? `, עם חובות של ${nis(c.insolvency.stated)}` : ""}.`,
      rows: [],
      overridden: o,
      condition: INSOLVENCY_CONDITION[c.insolvency.kind],
      effect: "refuses",
      law: false,
    });
  if (c.enforcement)
    out.push({
      id: "enforcement",
      title: said("enforcement")?.title ?? "תיק הוצאה לפועל פתוח",
      detail: said("enforcement") ? `${said("enforcement")!.detail}.` : `${c.enforcement.files === 1 ? "תיק פתוח אחד" : `${c.enforcement.files} תיקים פתוחים`} בסך ${nis(c.enforcement.debt)}${c.enforcement.covered ? ", כלול בחובות בפיגור" : ""}.`,
      rows: [],
      overridden: o,
      condition: ENFORCEMENT_CONDITION,
      effect: "prices",
      law: false,
    });
  if (c.arrearsNow || c.rowArrears.length) {
    const late = [said("overdueHome"), said("overdue")].filter((x): x is NonNullable<typeof x> => !!x);
    const overdue = c.overdueTotal || sum(c.rowArrears.map((a) => a.overdue));
    out.push({
      id: "arrears",
      title: late.length ? late.map((x) => x.title).join(", ") : "פיגור פעיל בתשלומים",
      detail: late.length ? `${late.map((x) => x.detail).join(". ")}.` : `${nis(overdue)} בפיגור בדוח${c.arrearsMonths ? `, ${c.arrearsMonths} חודשי פיגור בהיסטוריה` : ""}.`,
      rows: c.rowArrears.map((a) => a.rowId),
      overridden: o,
      condition: ARREARS_CONDITION,
      effect: "prices",
      law: false,
    });
  }
  const pastDue = c.due.filter((d) => d.kind === "past-due" && !finishing(d, ctx.input.master, ctx.input.analysis));
  if (pastDue.length)
    out.push({
      id: "past-due",
      title: "חובות שמועד פירעונם חלף",
      detail: `${nis(sum(pastDue.map((d) => d.balance)))} ${pastDue.length === 1 ? "בחוב אחד שאין לו תקופה" : `ב-${pastDue.length} חובות שאין להם תקופה`}, לפירעון מיידי.`,
      rows: pastDue.map((d) => d.rowId!).filter(Boolean),
      overridden: o,
      condition: DUE_CONDITION,
      effect: "limits",
      law: false,
    });
  const outside = c.due.filter((d) => d.kind !== "past-due");
  if (outside.length)
    out.push({
      id: "outside",
      title: "חובות בפיגור מחוץ לתמהיל",
      detail: `${nis(sum(outside.map((d) => d.balance)))} בכרטיסים, בחשבון עובר ושב או בתיקים, שאינם שורות בתמהיל.`,
      rows: [],
      overridden: o,
      condition: DUE_CONDITION,
      effect: "limits",
      law: false,
    });
  const mortgageBal = sum(ctx.debts.filter((d) => d.group === "mortgage").map((d) => d.balance));
  const needsCollateral = ctx.debts.some((d) => d.group === "loan" && !d.lock) || c.due.length > 0;
  if (!ctx.collateral && needsCollateral) {
    // The smallest property that carries the largest secured total any proposal needs, at its lender's cap.
    const cap = nonbank ? NONBANK_LTV.combined : AP_LTV;
    const secured = Math.max(0, ...proposals.filter((p) => p.status !== "unavailable").map((p) => sum(owedOnly(p.rows).filter((r) => r.group !== "loan" || r.source_type === AUTOMIX_SOURCE).map((r) => Number(r.amount) || 0))));
    const value = secured > 0 ? Math.ceil(secured / cap / 1000) * 1000 : 0;
    out.push({
      id: "no-collateral",
      title: "אין נכס ידוע בבעלות הלקוח",
      detail: "איחוד הלוואות הוא כנגד נכס בבעלות הלקוח. בדוח אין משכנתא ולא הוזן שווי נכס, ובלי נכס אין הלוואה בביטחון דירה.",
      rows: [],
      overridden: o,
      condition: value
        ? `שמאות לנכס בשווי של ${nis(value)} לפחות (${pct(cap)} מימון), ורישום שעבוד עליו.`
        : "שמאות לנכס ורישום שעבוד עליו.",
      effect: "limits",
      law: false,
    });
  }
  if (profile.age && AGE_AT_END - profile.age < TERM_MAX_YEARS) {
    const left = Math.floor(AGE_AT_END - profile.age);
    const none = left < MIN_YEARS.prime;
    out.push({
      id: "age",
      title: none ? "הגיל לא משאיר תקופה" : "הגיל מקצר את התקופה",
      detail: none
        ? `גיל ${profile.age}, ובבנק ההלוואה מסתיימת עד גיל ${AGE_AT_END}: נשארות פחות מ-${MIN_YEARS.prime} שנים, התקופה הקצרה ביותר.`
        : `גיל ${profile.age}, ובבנק ההלוואה מסתיימת עד גיל ${AGE_AT_END} לפי אישורים שהתקבלו בפועל, כלומר עד ${left} שנים. יש גופים חוץ בנקאיים שמלווים לגיל מבוגר יותר.`,
      rows: [],
      overridden: o,
      condition: `אישור המלווה לתקופה שמסתיימת אחרי גיל ${AGE_AT_END}, או לווה נוסף צעיר יותר.`,
      effect: none ? "refuses" : "limits",
      law: false,
    });
  }
  if (ctx.propertyValue && mortgageBal / ctx.propertyValue > LTV_MAX[profile.propertyType]) {
    // Directive 329 binds a bank: no override lifts it. A non-bank lender has its own policy instead.
    out.push({
      id: "ltv",
      title: "שיעור המימון מעל התקרה",
      detail: `המשכנתא היום ${pct(mortgageBal / ctx.propertyValue)} משווי הנכס, מעל ${pct(LTV_MAX[profile.propertyType])}.`,
      rows: ctx.debts.filter((d) => d.group === "mortgage").map((d) => d.id),
      overridden: o && nonbank,
      condition: nonbank
        ? `המלווה החוץ־בנקאי מממן עד ${pct(NONBANK_LTV.first)} בשעבוד ראשון, ושמאות מעודכנת קובעת את השווי.`
        : "הוראה 329 סעיף 9 אוסרת לבנק להגדיל את שיעור המימון, ולכן עמלות ועלויות משולמות במזומן.",
      effect: "limits",
      law: !nonbank,
    });
  }
  return out;
}

/** The first caveat of every proposal built past a block: what was overridden and what must happen first. */
function overrideCaveat(ctx: BlockCtx, blocks: Block[]): string | null {
  const lifted = blocks.filter((b) => b.overridden);
  const tier = ctx.pricing.tier;
  // A bank tier the advisor FORCED on a client the engine would send to a
  // non-bank. (Grade B from history alone — bureau non-payment, closed files —
  // is a bank client at a premium, priced so automatically: nothing was forced.)
  const bankOnBad = ctx.override && tier.tier !== "nonbank" && ctx.input.profile.tier !== "auto" && tier.grade !== "A";
  if (!lifted.length && !bankOnBad) return null;
  const parts: string[] = [];
  if (lifted.length) parts.push(`נבנה למרות מצב הלקוח: ${lifted.map((b) => `${b.title} (${b.condition.replace(/\.$/, "")})`).join(", ")}.`);
  if (bankOnBad)
    parts.push(
      `תמחור בנקאי נבחר ידנית, אבל בנק מסרב בדרך כלל ללקוח במצב הזה: בספטמבר 2026 רק 4 מתוך 5,464 מחזורים פנימיים היו של חובות בעייתיים (בנק ישראל, n030).`
    );
  return parts.join(" ");
}

/* ------------------------------------------------------------ structures */

type Variant = "bank" | "bankMove" | "firstLien" | "secondLien";
const isBankVariant = (v: Variant) => v === "bank" || v === "bankMove";
type Run = { ctx: Ctx; solvedBy: Map<GoalId, Solved>; unavailableConsolidate: Proposal | null; legacy?: Run; lower?: Run | null };

/**
 * A TYPED BUDGET ABOVE TODAY'S PAYMENT NEVER MAKES A GOAL WORSE (2026-12-03). Everything the goals reach at
 * today's payment still fits under the higher budget, but each goal spends the room on its own measure and a
 * search over the wider space can land somewhere the narrower one would not (headroom study, typical profile:
 * r04 יציבות מרבית ₪566,665 saved and "ok" at today's ₪8,461, "no-gain" at ₪9,307, the room spent on a shorter
 * term that left the worst economy's peak only ₪51 lower; r01+r02 the same, ₪571,559). So these goals are
 * solved at today's payment too, and that answer stands beside the typed budget's as one more option.
 */
const LOWER_GOALS: GoalId[] = ["years", "savings", "stable", "balanced"];
/** The same structure at today's payment (the default budget): the typed budget dropped. */
function lowerCtx(c: Ctx): Ctx {
  const budget = c.ref.due > 0 ? c.ref.monthly + 3 : c.ref.monthly;
  return { ...c, input: { ...c.input, profile: { ...c.input.profile, budget: null } }, budget, base: { ...c.base, budget }, stretchCap: c.budget };
}

/**
 * NEVER WORSE THAN THE OLD RULES (2026-12-01). The whole-mix guardrails and the
 * same-bank reading of 329 §7 (rules.ts) only widen what is legal, but two goals
 * do not simply minimise one number over it: the lowest payment breaks its ties
 * on cost with a bounded search, and מאוזן aims between its two ends, which move
 * when the space grows. Measured against the build before (scripts/automix-
 * regress.mts), the wider rules alone made 6 payment answers ₪51k–82k dearer at
 * the same payment and moved 23 מאוזן answers along the frontier (more relief for
 * less saving, or the reverse). So each structure is first solved for these
 * goals under the old rules (Spec.legacy); those answers seed every solve of the
 * real run, and an answer that still loses to the old one on the goal's own
 * measure (the regress verdict: payment within the read-out's tolerance and the
 * forecast; מאוזן relief and saving) is re-solved at the old answer's level
 * (atIncumbentLevel), which can only match or beat it there.
 */
const LEGACY_GOALS: GoalId[] = ["payment", "balanced", "years"];
const LEGACY_STATS = { checked: 0, repaired: 0, fellBack: 0 };

/** Does `x` lose to `o` on the goal's own measure (the regress verdict, at the neutral residue)? */
function losesTo(goal: GoalId, x: Solved, o: Solved): boolean {
  const cx = x.ctx!;
  const R = cx.ref;
  const rx = rowsOf(cx, x.plan);
  const ro = rowsOf(o.ctx!, o.plan);
  const bx = bookOf(rx.rows, cx.input, cx.f);
  const bo = bookOf(ro.rows, o.ctx!.input, o.ctx!.f);
  const tolM = SLIVER_GIVE.monthly(R.monthly) + 0.5 * Math.max(rx.tranches.length, ro.tranches.length);
  const neutral = MATERIAL.neutral(R.paid);
  const nm = bx.metrics.monthly;
  const om = bo.metrics.monthly;
  // קיצור שנים: not one month later (stricter than the regress's 12; a wider budget may never end later: fuzz Z33).
  // Compared under the same five-year guard tier only: the goal takes the strongest tier it can reach first
  // (solveYears), and an earlier end under a weaker guard is not a better answer (fuzz Z33: 180 months under
  // the absolute guard against 120 under the relative one).
  if (goal === "years") return (x.guard?.kind ?? 0) === (o.guard?.kind ?? 0) && bo.metrics.months < bx.metrics.months;
  if (goal === "payment") {
    // The payment goal's own roof (solvePayment's cost stage): never above the reference, and a material
    // relief stays material. An old answer above it is not one this goal may give.
    const material = R.monthly - MATERIAL.monthly(R.monthly);
    const roof = nm <= material ? material : R.monthly - 1;
    if (om > roof + 0.5) return false;
    // On the goal's own measure (payValue), within the read-out's tolerance.
    return payValue(o.ctx!, bo) < payValue(cx, bx) - tolM;
  }
  // מאוזן: beaten only by a mix no worse on BOTH measures and better on one (the regress verdict's OLD MIX BETTER).
  // A point elsewhere on the frontier, more saving for less relief, does not beat it: under "either" the old rules'
  // structure, re-solved for its cheapest mix, "beat" a new answer better on both than the old answer, and the old
  // answer came back (seed 4242 F38: ₪937 and ₪167,006 shown where ₪1,213 and ₪178,818 held every rule).
  // Across five-year guard tiers the two answers sit on different frontiers (each tier its own anchors), and neither
  // measure alone decides: they are weighed at the owner's price of relief (RELIEF_PRICE_MAX, month one + total /
  // 360), as the payment goal weighs them. "Either" let the old rules' answer at the relative guard, ₪80k more
  // saved, replace ₪1,267 a month more relief under the absolute one (r01+r02 מחזור ואיחוד יחד at balance ×1.01),
  // and the answer flipped with a 1% change.
  if ((x.guard?.kind ?? 0) !== (o.guard?.kind ?? 0)) return balancedWorth(bo) < balancedWorth(bx) - tolM - neutral / RELIEF_PRICE_MAX;
  const noWorse = om <= nm + tolM && bo.paid[0] <= bx.paid[0] + neutral;
  return noWorse && (om < nm - tolM || bo.paid[0] < bx.paid[0] - neutral);
}

/**
 * The old answer's structure (its debts moved, its tracks and terms) with the
 * amounts re-solved under today's rules for the goal, as the regress proof
 * re-solves it (regressOf: the same specs, the new answer's guard caps). The
 * wider rules can make an old structure better than it was (r04 payment: the
 * old structure reaches ₪4,893 under them, ₪51k cheaper than the new ₪4,880).
 */
function structureCandidate(goal: GoalId, best: Solved, old: Solved): Solved | null {
  const cx = best.ctx!;
  const keys = new Set(Object.keys(old.plan.amounts));
  const cols = cx.cols.filter((c) => keys.has(c.key));
  if (cols.length !== keys.size) return null;
  const unlock = eligibilityIds(cx);
  const caps = best.guard?.kind ? capOf(best.guard) : null;
  const B = reliefBudget(cx);
  const finish = Math.max(0, ...cx.debts.filter((d) => !old.plan.refinance.includes(d.id)).map((d) => d.months), ...cols.map((c) => c.years * 12));
  const spec =
    goal === "payment"
      ? specFor(cx, { wMonthly: 1, wCost: paymentWCost(cx), lambda: 0, budget: paymentCeiling(cx), hold: undefined, peakCap: caps, ...(unlock.length ? { unlock } : {}) })
      : goal === "years"
        ? specFor(cx, { wMonthly: 1, wCost: 1e-3, lambda: 0, budget: best.spec?.budget ?? cx.budget, finish, peakCap: caps, ...yearsCaps(cx), ...(unlock.length ? { unlock } : {}) })
        : specFor(cx, { wMonthly: 0, wCost: 1, lambda: lambdaOf(cx, goal), budget: Math.min(cx.base.budget ?? B, B), peakCap: caps, typedPaidCap: cx.ref.typedPaid, ...pvCapOf(cx, "balanced") });
  const one = (s: Spec) => solveOnce(cx.debts, cols, { ...s, fixZ: old.plan.refinance }, false, true);
  const { plan, spec: used } = goal === "payment" ? paymentBoth(cx, spec, one) : { plan: one(spec), spec };
  return plan.ok ? { ...best, plan, spec: used, cols: cx.cols, ctx: cx, meta: { ...(best.meta ?? {}), matched: 1 } } : null;
}

function neverWorse(goal: GoalId, best: Solved, old: Solved | undefined): Solved {
  if (!old?.plan.ok || !best.plan.ok || !best.ctx || !old.ctx) return best;
  LEGACY_STATS.checked++;
  const refs = [old, structureCandidate(goal, best, old)].filter((x): x is Solved => !!x?.plan.ok);
  // A reference that is not itself an offer (it fails the goal's gates or materiality) cannot beat one that is
  // (audit 2026-12-02, L16 מאוזן: a mix ₪10 a month under the relief bar replaced ₪207 of relief that pays back in 54 months).
  // An offer as the sheet will read it: the read-out repairs a mix that breaks its five-year guard between the
  // solver's sample months (proposalOf, holdGuard), and the repair can spend the gain (out-of-sample audit
  // 2026-12-02, seed 2027 F25 מאוזן: the old rules' ₪10,246 broke the guard, was repaired to ₪3,358 and "no-gain",
  // and still replaced ₪11,963 at ₪308 a month less that held every month). The payment goal's guard is not repaired.
  const offered = (x: Solved) => quickJudge(x.ctx!, goal, x).status === "ok" && (goal === "payment" || !x.guard?.kind || rowsHold(x.ctx!, x.plan, x.guard));
  const beaten = (x: Solved) => refs.some((r) => losesTo(goal, x, r) && (offered(r) || !offered(x)));
  if (!beaten(best)) return best;
  // קיצור שנים has no "level" to re-solve at: the earliest-ending reference that its gates still pass.
  if (goal === "years") {
    const pick = refs
      .filter((r) => !beaten(r) && quickJudge(r.ctx!, goal, r).status === "ok")
      .sort((a, b) => shown(a.ctx!, a.plan).months - shown(b.ctx!, b.plan).months || shown(a.ctx!, a.plan).monthly - shown(b.ctx!, b.plan).monthly)[0];
    if (pick) LEGACY_STATS.repaired++;
    return pick ?? best;
  }
  // Re-solve at the level of each reference that beats it (strongest first): the most it can do there matches or
  // beats it. Only those: a re-solve at the level of one that does not beat it is a different point, not a repair
  // (r01+r02 מחזור ואיחוד יחד at balance ×1.01: the old answer won by ₪5.5k of saving at ₪34 a month less relief, and
  // the re-solve at the other reference's level, ₪1,267 a month less relief for ₪80k more saved, was returned).
  for (const ref of refs.slice().reverse().filter((r) => losesTo(goal, best, r) && (offered(r) || !offered(best)))) {
    const m = atIncumbentLevel(goal, best, ref);
    if (m?.plan.ok && !beaten(m)) {
      LEGACY_STATS.repaired++;
      return m;
    }
  }
  // Nothing re-solved beats both: the better reference itself (each obeys today's rules).
  LEGACY_STATS.fellBack++;
  return refs.find((r) => !refs.some((q) => q !== r && losesTo(goal, r, q))) ?? old;
}

/** Which structures this client has: a bank lends as a bank; a non-bank lender behind the mortgage, or in its place. */
function variantsFor(ctx: Ctx): Variant[] {
  if (ctx.pricing.tier.tier !== "nonbank")
    // A bank: the internal refinance at the bank that holds the mortgage, and,
    // when the advisor has not picked a bank, the whole mortgage moved to the
    // market's average price. The internal one is the incumbent.
    // A move can only win where the incumbent prices some track above the
    // average: otherwise the internal refinance can do everything the move does
    // (refinance it all) at no higher a rate, so the move is never better.
    // (A bankPremium client is priced at the system plus the premium either way.)
    // Not while a mortgage row that cannot move (a state-eligibility loan, a row
    // with no rate) would stay at the old bank: its lien contradicts the new
    // bank's first lien.
    //
    // NO MOVE (owner, 2026-11-28): new money stays at the bank the client's
    // documents name. "Why are we offering הפועלים if the report is מזרחי? That
    // should never happen or exist." The move structure (the whole mortgage at
    // the market's average, lender undecided) is no longer offered; the
    // internal refinance at the incumbent is the one bank structure.
    return ["bank"];
  const mortgage = ctx.debts.filter((d) => d.group === "mortgage");
  // A mortgage in serious default is being called: nothing can stand behind it.
  const called = mortgage.some((d) => d.forced);
  // איחוד alone (scope "loans") keeps the bank mortgage: behind it, or first on a home that carries none.
  if (ctx.input.scope === "loans") return mortgage.length && !called ? ["secondLien"] : ["firstLien"];
  return mortgage.length && !called ? ["secondLien", "firstLien"] : ["firstLien"];
}

/** One structure's full pipeline: every goal solved, polished against the others, and the display order enforced. */
function runGoals(ctx: Ctx, consolidateOk: boolean, wanted: Set<GoalId>): Run {
  POOL = SEED_EXTRA.slice();
  const solvedBy = new Map<GoalId, Solved>();
  let unavailableConsolidate: Proposal | null = null;
  const tag = (sv: Solved): Solved => ({ ...sv, ctx });
  // A consumer loan the איחוד would choose to fold in: not a debt due now, which every goal clears anyway (it
  // enters as a forced "loan"; fuzz 2027 Z262: a due mortgage row and no loans made an איחוד line that was
  // the lowest payment re-solved ₪1 dearer).
  const hasLoans = ctx.debts.some((d) => d.group === "loan" && !d.lock && !d.due);
  const solvedPayment = tag(solvePayment(ctx));
  // On a first lien the whole mortgage moves, so "the mortgage untouched" is the second-lien structure's goal.
  // (Nor at a bank, where the mortgage it would stand beside is a non-bank lender's.)
  const consolidateHere = !((ctx.variant === "firstLien" || ctx.variant === "bankMove" || (ctx.variant === "bank" && (ctx.homeNonbank || ctx.elsewhere))) && ctx.debts.some((d) => d.group === "mortgage"));
  const solveGoal = (goal: GoalId, extra: Partial<Spec> = {}, fromGuard?: Guard["kind"]): Solved => {
    if (goal === "consolidate") return solveConsolidate(ctx, extra);
    if (goal === "payment") return solvedPayment;
    if (goal === "years") {
      return soonestOf(ctx, solveYears(ctx), atBankAge(ctx, solveYears));
    }
    if (goal === "balanced") return solveBalanced(ctx, extra, fromGuard);
    // The other goals of this structure are stability's candidates at the margin.
    if (goal === "stable") {
      const others = Array.from(solvedBy.entries()).filter(([g, sv]) => g !== "stable" && sv.plan.ok && !hasBalloon(sv.plan)).map(([, sv]) => sv.plan);
      const own = solveStable(ctx, extra, others);
      const early = atBankAge(ctx, (x) => solveStable(x, extra, others));
      const offers = (sv: Solved) => sv.plan.ok && quickJudge(ctx, "stable", sv).status === "ok";
      return early?.plan.ok && (!own.plan.ok || stableEdgeWins(ctx, early, own)) && (offers(early) || !offers(own)) ? early : own;
    }
    const spec = costSpec(ctx, goal, extra);
    return { plan: solveTerms(ctx.debts, ctx.cols, spec), spec, cols: ctx.cols };
  };
  // Each goal under CHEAP_KEEP, once. מאוזן reads the saving goal's verdict on the cheap debts (solveHolding), so
  // savings is solved ahead of it when the rule holds a debt, and that answer is the one savings itself takes.
  const heldBy = new Map<GoalId, Solved>();
  const holding = (goal: GoalId): Solved => {
    let sv = heldBy.get(goal);
    if (!sv) heldBy.set(goal, (sv = solveHolding(ctx, goal, () => solveGoal(goal), goal === "balanced" && ctx.base.hold?.length ? holding("savings") : undefined)));
    return sv;
  };
  for (const goal of ORDER) {
    if (!wanted.has(goal)) continue;
    if (goal === "consolidate") {
      if (!hasLoans || !consolidateHere) continue;
      if (!consolidateOk) {
        unavailableConsolidate = {
          ...proposalOf(ctx, goal, { plan: { ok: false, status: "x", refinance: [], amounts: {}, objective: NaN, setupHousing: 0, setupAp: 0 } }),
          status: "unavailable",
          note: !ctx.collateral ? "איחוד הלוואות הוא כנגד נכס בבעלות הלקוח: בדוח אין משכנתא, ושווי נכס לא הוזן. יש להזין את שווי הנכס." : "איחוד הלוואות כובה בפרופיל.",
        };
        continue;
      }
    }
    solvedBy.set(goal, tag(holding(goal)));
  }
  for (const sv of Array.from(solvedBy.values())) if (sv.plan.ok && sv.cols) addToPool(sv.plan, sv.cols);
  // POLISH. Every goal's answer is a feasible starting point for the others —
  // re-solve each goal once from its own answer with the whole pool as seeds,
  // so no goal ends up beaten on its own objective by another goal's mix that
  // satisfies its rules. "years" also takes the earliest finish any
  // budget-holding answer reached, when that answer obeys its rules.
  for (const [goal, sv] of Array.from(solvedBy.entries())) {
    if (!sv.spec || !sv.cols || !sv.plan.ok) continue;
    // (The payment goal's cost stage already searched its band with the pool as seeds; under the guard a second pass ran 0.6 s on fuzz Z59.)
    if (goal === "payment" && sv.spec.wMonthly === 0) continue;
    const p2 = solveTermsRaw(ctx.debts, sv.cols, sv.spec, POOL, sv.plan);
    // Stability's spec bounds its peak (the bound, the window rows, or the months a cutting-plane solve listed); a
    // cheaper mix under it can peak higher elsewhere (L11 typical: true worst excess ₪2,833 → ₪4,170): it is taken
    // only where its true worst excess is no higher.
    // (And never an offer turned into no-gain: a cheaper stability mix can stop lowering today's worst peak enough,
    // seed 4242 F31.)
    if (p2.ok && p2.objective < sv.plan.objective - 1e-6 && (goal !== "stable" || stableExcess(ctx, p2) <= stableExcess(ctx, sv.plan) + 0.5) && !(goal === "stable" && quickJudge(ctx, goal, sv).status === "ok" && quickJudge(ctx, goal, { ...sv, plan: p2 }).status !== "ok")) solvedBy.set(goal, { ...sv, plan: p2 });
  }
  // SLIVERS. Each goal's answer without the tranches it can do without, under
  // its own rules (before the display order, which then compares the mixes the
  // sheet will show).
  for (const [goal, sv] of Array.from(solvedBy.entries())) solvedBy.set(goal, settleSlivers(ctx, goal, sv));
  const afterSlivers = new Map(Array.from(solvedBy.entries()).map(([g, sv]) => [g, sv.plan]));
  // "years" also takes the earliest finish any budget-holding answer reached, when
  // that answer obeys its rules — after the polish AND after the display order
  // (savings can reach an earlier end there: corpus Z150, 48 months vs 60).
  const yearsFromOthers = () => {
    const yrs0 = solvedBy.get("years");
    if (yrs0?.plan.ok && typeof yrs0.meta?.finish === "number") {
      const finishOf = (p: Plan) => Math.max(0, ...ctx.debts.filter((d) => !p.refinance.includes(d.id)).map((d) => d.months), ...Object.keys(p.amounts).map((k) => Number(k.split("|")[2]) * 12));
      let T = yrs0.meta.finish;
      for (const [g, sv] of Array.from(solvedBy.entries())) {
        // (The איחוד's mix moves consumer loans, which a מחזור line does not: the separation of 2026-12-02.)
        if (g === "consolidate" && !ctx.base.loansAllowed) continue;
        // A goal solved without the track cap (stable) qualifies when its mix keeps it anyway (the whole-mix
        // ceiling, rules.ts TRACK_SHARE_MAX; the regress's own test, verify shareCapOk).
        if (g === "years" || g === "payment" || !sv.plan.ok || !sv.spec || hasBalloon(sv.plan) || !(sv.spec.shareCap || trackShareOk(ctx, rowsOf(ctx, sv.plan).rows, 1000))) continue;
        const f = finishOf(sv.plan);
        if (f < T) {
          const ceiling = typeof yrs0.meta.budget === "number" ? yrs0.meta.budget : ctx.base.budget ?? ctx.budget;
          const at = yearsAt(ctx, f, sv.plan, ceiling, eligibilityIds(ctx));
          // The re-solve can read infeasible (yalps drops cycled nodes): the other
          // goal's mix itself ends at f within a lower ceiling, so it stands in,
          // when it too costs no more than the reference (yearsCaps).
          // (The re-solve is started from the other goal's mix, and the search keeps
          // a start it cannot improve on without testing it against years' caps:
          // fuzz Z276 took stable's mix at ₪132k more on the typed read-out.)
          // The re-solve first, then the other goal's mix itself, each held to years' own rules: no more paid in total,
          // its guard, and the debts CHEAP_KEEP keeps (fuzz Z344: the re-solve failed the rows' cost test while the mix passed).
          // (The guard at the solver's samples, and on the mix's own rows on every month 1–60: audit 3 R4.)
          const okRest = (c: Solved) => costsNoMore(ctx, c.plan) && !movesHeld(c.plan, yrs0.spec);
          const okForYears = (c: Solved) => okRest(c) && !(yrs0.guard?.kind && !(earlyOk(ctx, c.plan, c.cols ?? ctx.cols, yrs0.guard.caps) && rowsHold(ctx, c.plan, yrs0.guard)));
          let use = [at.plan.ok ? at : null, { ...sv, meta: { finish: f } } as Solved].find((c): c is Solved => !!c && okForYears(c));
          // A re-solve that breaks the guard only on its rows is solved again under it there (holdGuard).
          if (!use && at.plan.ok && yrs0.guard?.kind && okRest(at)) {
            const fixed = holdGuard(ctx, at, yrs0.guard);
            if (fixed && okRest(fixed)) use = fixed;
          }
          if (!use) continue;
          const stretchedNow = !!yrs0.meta.stretched;
          solvedBy.set("years", tag({ ...use, guard: yrs0.guard, meta: { ...yrs0.meta, finish: f, ...(stretchedNow ? { atStretch: f } : typeof yrs0.meta.atStretch === "number" ? { atToday: f } : {}) } }));
          T = f;
        }
      }
    }
  };
  yearsFromOthers();
  // THE SHEET'S OWN ORDERING. The sheet's headline columns are the typed
  // read-out. Optimising on the forecast can leave "חיסכון מקסימלי" showing a
  // higher cost than another goal, which the board would contradict — so on the
  // displayed figures: the payment goal has the lowest payment of all, years
  // the earliest end among budget-holding goals, savings the lowest cost
  // (interest + indexation, metrics.totalCost) among them. Each is repaired with the
  // goal's own objective unchanged, the other goal's mix as the start, and a
  // cap on the displayed figure; if that has no solution the other mix itself
  // is adopted (and the two fold with sameAs).
  enforceDisplayOrder(ctx, solvedBy);
  yearsFromOthers();
  // A goal re-solved by the display order (savings under its cap on the shown
  // cost, years at an earlier end) is read for slivers again, under the spec it
  // now has. A mix ADOPTED from another goal is not: it is that goal's answer,
  // with that goal's reasons, and dropping a track under the adopter's rules
  // could undo the very figure it was adopted for (the payment goal's lowest
  // payment of all).
  for (const [g, sv] of Array.from(solvedBy.entries())) {
    if (sv.plan === afterSlivers.get(g)) continue;
    const shared = Array.from(solvedBy.entries()).some(([h, x]) => h !== g && x.plan === sv.plan);
    if (!shared) solvedBy.set(g, keepCheaper(ctx, unsliver(ctx, g, sv)));
  }
  // THE GATES IN THE SEARCH. A cost goal whose answer has a material gain that a
  // gate refuses (break-even, present value, the costs' share of the new money)
  // is solved again with the gates as rows, and the best mix that passes them all
  // is the answer; only when none does is the goal "no-gain".
  for (const g of GATED_GOALS) {
    const sv = solvedBy.get(g);
    if (!sv?.plan.ok || !wanted.has(g)) continue;
    const v = quickJudge(ctx, g, sv);
    if (v.status !== "no-gain" || !v.gate) continue;
    const tally = (GATE_STATS.by[`${g}/${v.gate}`] ??= { refused: 0, passed: 0 });
    tally.refused++;
    // Every gate at once, so the answer passes them all: the rows, savings' typed
    // read-out at most the reference's, and stability at a price its protection
    // allows, then at no extra cost in the forecast.
    const rows = { ...gateRows(ctx, g), ...(g === "savings" ? { typedPaidCap: ctx.ref.typedPaid } : {}) };
    const levels: Partial<Spec>[] =
      g === "stable" ? [rows, { ...rows, paidCap: ctx.ref.paid + STABLE_PRICE * (v.stable?.protection ?? 0) }, { ...rows, paidCap: ctx.ref.paid }] : [rows];
    for (const extra of levels) {
      const alt = withHold(ctx, sv.spec?.hold, () => solveGoal(g, extra, sv.guard?.kind));
      if (!alt.plan.ok) continue;
      const alt2 = keepCheaper(ctx, unsliver(ctx, g, tag(alt)));
      if (quickJudge(ctx, g, alt2).status === "ok") {
        GATE_STATS.n++;
        tally.passed++;
        // A lifted goal stays lifted, its measured gain with it (the moved cheap debt's reason quotes it).
        solvedBy.set(g, { ...alt2, gated: true, ...(sv.cheapLifted ? { cheapLifted: true, liftGain: sv.liftGain, liftAtLeast: sv.liftAtLeast, liftFromSavings: sv.liftFromSavings } : {}) });
        break;
      }
    }
  }
  // THE PAYMENT GOAL'S GATE. Its answer refused only because the costs are too large a share of the new money
  // (rules.ts REFI_COST_MAX) is solved again with that share as a row: the lowest payment whose costs pass it,
  // often by moving more debt with the small one (Astra review F4A, 2026-12-12: ₪40,000 rolled alone costs 7.2%,
  // both debts together pass with ₪669 a month of relief; r03 under bounds refused at 8.1%). The relief goal
  // answers to the share only, as איחוד does: the break-even rows would refuse the very relief it is built for.
  {
    const sv = solvedBy.get("payment");
    if (sv?.plan.ok && wanted.has("payment") && !ctx.override) {
      const v = quickJudge(ctx, "payment", sv);
      if (v.status === "no-gain" && v.gate === "share") {
        const tally = (GATE_STATS.by["payment/share"] ??= { refused: 0, passed: 0 });
        tally.refused++;
        const alt = solvePayment(ctx, { costShareMax: REFI_COST_MAX });
        if (alt.plan.ok) {
          const alt2 = keepCheaper(ctx, unsliver(ctx, "payment", tag(alt)));
          if (quickJudge(ctx, "payment", alt2).status === "ok") {
            GATE_STATS.n++;
            tally.passed++;
            solvedBy.set("payment", { ...alt2, gated: true });
          }
        }
      }
    }
  }
  // A cost goal the gates re-solved can end sooner than years did: years takes it when it obeys years' rules (fuzz Z344).
  if (GATED_GOALS.some((g) => solvedBy.get(g)?.gated)) {
    const before = solvedBy.get("years")?.plan;
    yearsFromOthers();
    const after = solvedBy.get("years");
    if (after && after.plan !== before && !Array.from(solvedBy.entries()).some(([h, x]) => h !== "years" && x.plan === after.plan)) solvedBy.set("years", keepCheaper(ctx, unsliver(ctx, "years", after)));
  }
  for (const [g, sv] of Array.from(solvedBy.entries())) solvedBy.set(g, tag(sv));

  return { ctx, solvedBy, unavailableConsolidate };
}
/** How often the gates in the search found an answer the first solve's gate had refused, in all and per goal and gate (the corpus prints it). */
const GATE_STATS = { n: 0, by: {} as Record<string, { refused: number; passed: number }> };

/**
 * "Today, honestly" when debt is due now: keep today's mix and clear the due
 * debt (and any arrears cure) at the LOWEST monthly payment this lender's menu
 * allows — solved as a mix, so its setup costs and rules are in it. It is the
 * least any plan must do; its payment is the default budget, and every
 * "versus today" figure is measured from it. Without debt due now it is today.
 */
/** Up to the agora: a sum over rows in the master's order, as a cap, without its order-dependent last bits. */
const agoraUp = (x: number) => Math.ceil(x * 100) / 100;

function referenceOf(ctx: Ctx): Ctx["ref"];
function referenceOf(ctx: Ctx, sized: true): Ctx["ref"] | null;
/**
 * `sized`: at this build's lender, within its own loan size (Spec.lendMin / lendMax), and null where that lender would
 * not write the clearing at all (buildIn takes the cheapest such way among its structures and lenders).
 */
function referenceOf(ctx: Ctx, sized = false): Ctx["ref"] | null {
  const t = ctx.today;
  // The totals are sums over the rows in the master's order: their last bits differ with that order (fuzz seed 31
  // Z567: 3,637,845.8681318522 against …852), and as caps they sent a node-capped search down another branch.
  // Rounded UP to the agora, today's own mix still meets them and the order no longer shows.
  const c = agoraUp;
  const none = { monthly: t.metrics.monthly, paid: c(t.paid[0]), typedPaid: c(t.metrics.totalPaid), typedCost: c(t.metrics.totalCost), months: t.metrics.months, worst: c(Math.max(...t.paid.slice(1))), due: 0, carry: 0, carryYears: 0, book: null };
  if (!(ctx.ref.due > 0)) return none;
  // The reference is a yardstick, not an offer: today's mix as it stands may
  // already break the PTI or LTV guardrail, and the yardstick must still exist.
  // (Nor bounded: the advisor's bounds shape the offers, never the yardstick they are measured against.)
  // A request for more money (סכום גיוס נוסף) is new lending, not a debt today's mix already carries: its way is
  // held to the lender's own limits (LTV, הוראה 329's all-purpose caps, payment to income), or the yardstick is a loan
  // no lender may write (r01 at ₪3.2M: the bank's ₪10,484 beyond its all-purpose cap, under every lawful line).
  const spec = refSpec(ctx, sized);
  const plan = solveTermsRaw(ctx.debts, ctx.cols, spec, []);
  if (!plan.ok) return sized ? null : ctx.ref;
  return refFrom(ctx, plan, t, c);
}
/** The reference's solve: today's mix kept, the debt due now cleared the cheapest monthly way (see referenceOf). */
function refSpec(ctx: Ctx, sized: boolean): Spec {
  const cash = sized && ctx.debts.some((d) => d.due?.kind === "cash");
  return specFor(ctx, { wMonthly: 1, wCost: 1e-3, lambda: 0, budget: null, peakCap: null, finish: null, keepMortgage: true, loansAllowed: false, shareCap: false, ptiCap: cash ? ctx.base.ptiCap ?? null : null, ltv: cash ? ctx.base.ltv ?? null : null, hold: undefined, bounds: null, lendMin: sized ? ctx.base.lendMin ?? null : null, lendMax: sized ? ctx.base.lendMax ?? null : null });
}
/** The reference from its solve. */
function refFrom(ctx: Ctx, plan: Plan, t: Book, c: (x: number) => number): Ctx["ref"] {
  const built = rowsOf(ctx, plan);
  const b = bookOf(built.rows, ctx.input, ctx.f);
  const years = Math.max(0, ...Object.keys(plan.amounts).map((k) => Number(k.split("|")[2])));
  const lent = sum(built.tranches.map((x) => x.amount));
  return {
    monthly: b.metrics.monthly,
    paid: c(b.paid[0]),
    typedPaid: c(b.metrics.totalPaid),
    typedCost: c(b.metrics.totalCost),
    months: b.metrics.months,
    worst: c(Math.max(...b.paid.slice(1))),
    due: ctx.ref.due,
    carry: b.metrics.monthly - t.metrics.monthly,
    carryYears: years,
    ...(lent > 0 ? { carryRate: sum(built.tranches.map((x) => x.amount * x.rate)) / lent } : {}),
    book: b,
  };
}
/** A yardstick read from a mix's own rows: its payment and its totals, against the same debt due now. */
function refOfRows(rows: ImportedLoan[], input: AutoMixInput, f: Forecast, at: Ctx["ref"], years: number): Ctx["ref"] {
  const b = bookOf(rows, input, f);
  const c = agoraUp;
  return { monthly: b.metrics.monthly, paid: c(b.paid[0]), typedPaid: c(b.metrics.totalPaid), typedCost: c(b.metrics.totalCost), months: b.metrics.months, worst: c(Math.max(...b.paid.slice(1))), due: at.due, carry: at.carry, carryYears: years, book: b };
}
/**
 * THE LOWEST DEAL THAT STANDS for a client no lender gives the money by itself beside the mortgage: one loan that gives
 * the money, at a bank, on a non-bank lender's first lien (the mortgage and the loans repaid) or behind the mortgage (the
 * loans repaid), within that lender's own value, payment, age and size rules, and within what the client's income bears.
 * Null: no lender writes one.
 */
function lowestDeal(input: AutoMixInput, f: Forecast, tier: TierInfo): Ctx["ref"] | null {
  const { profile } = input;
  // (The loans too, where the sheet shows such a deal: separate's own conditions.)
  const all = profile.consolidate !== false && !consolidationNeeds(profile).length;
  const ask: AutoMixInput = { ...input, ...(all ? { scope: "all" as const } : {}), lowest: "goal", bounds: undefined, householdRef: undefined };
  let low: Ctx["ref"] | null = null;
  const look = (made: ReturnType<typeof prepare>) => {
    if ("fail" in made || equityGap(made.ctx)) return;
    const c = made.ctx;
    const spec = specFor(c, { wMonthly: 1, wCost: 1e-3, lambda: 0, budget: null, peakCap: null, finish: null, hold: undefined, balloon: null });
    const raw = solveTermsRaw(c.debts, c.cols, spec, []);
    const first = raw.ok ? refFrom(c, raw, c.today, agoraUp) : null;
    if (!first || first.monthly > bearable(c) + 0.5 || (low && first.monthly >= low.monthly - 1e-9)) return;
    // (As it would be offered: its small tracks gone and its own checks passed, the way each cash route is read.)
    const plan = cashSlivers(c, spec, raw).plan;
    const r = refFrom(c, plan, c.today, agoraUp);
    applyReference(c, r);
    if (proposalOf(c, "cashOut", { plan, spec, cols: c.cols, ctx: c }).status === "ok" && r.monthly <= bearable(c) + 0.5 && (!low || r.monthly < low.monthly - 1e-9)) low = r;
  };
  if (tier.tier !== "nonbank" && profile.tier !== "nonbank" && input.liens !== "second") look(prepare(ask, f, [], "bank"));
  if (profile.tier !== "bank" && tier.grade !== "D")
    for (const v of (["firstLien", ...(all && input.master.some((l) => !l.is_guarantor && l.group === "mortgage" && (Number(l.amount) || 0) > 0) ? ["secondLien"] : [])] as Variant[]).filter((v) => !input.liens || v === (input.liens === "first" ? "firstLien" : "secondLien")))
      for (let pick = 0; pick < picksOf(input); pick++) {
        const made = prepare({ ...ask, profile: { ...profile, tier: "nonbank" } }, f, [], v, pick);
        if ("fail" in made || (pick > 0 && made.ctx.lenders <= pick)) break;
        if (made.ctx.lender) look(made);
      }
  return low;
}
/** The goals that ask for the lowest payment: a sheet with these alone has nothing to recommend. */
const RELIEF_LINES: GoalId[] = ["payment", "consolidatePayment", "togetherPayment", "refiNonbank", "consolidateNonbank"];
/**
 * MONEY NO LENDER WRITES BY ITSELF BESIDE THE MORTGAGE (buildIn, `noRoute`): the sheet is measured against a loan with the
 * lender's own refusal lifted, a choice the client does not have. At 64 on ₪18,600 of income it was ₪1M over 19 years,
 * ₪17,027 a month, 92% of the income, and short and at a bank's price its total is low: every deal a lender would really
 * write read as dearer than "today", and מאוזן, קיצור and חיסכון of the one deal that repays everything were dropped
 * (2026-12-22). So where such a sheet offers nothing, or the lowest payment alone, it is built once more against a deal
 * the client can have: the lowest payment on it (else the lowest deal that stands), read for its totals, the payment held to
 * what the income bears. Every line of the first sheet stands on the second too, as it was unless the second's own is no
 * worse (carryOver); the second is taken when it gives more than those. Null: the first sheet stands.
 */
function secondLook(input: AutoMixInput, ctx: Ctx, f: Forecast, tier: TierInfo, first: Proposal[], cash: Proposal | null): AutoMixResult | null {
  const live = first.filter((p) => p.status === "ok" && p.goal !== "cashOut");
  if (live.some((p) => !RELIEF_LINES.includes(p.goal))) return null;
  // (A payment the advisor typed is a ceiling here too: a deal above it is no answer to that question.)
  const typed = input.profile.budget;
  const roof = Math.min(bearable(ctx), typed && typed > 0 ? typed : Infinity);
  const line = live.reduce<Proposal | null>((b, p) => (!b || p.metrics.monthly < b.metrics.monthly ? p : b), null);
  const low = line ? refOfRows(line.rows, ctx.input, f, ctx.ref, Math.max(0, ...line.tranches.map((t) => t.years))) : lowestDeal(input, f, tier);
  if (!low) return null;
  const monthly = Math.min(roof, Math.max(ctx.ref.monthly, low.monthly + 2 * MATERIAL.monthly(low.monthly)));
  // (The lowest deal itself is above what the income bears: nothing more to find under it.)
  if (monthly < low.monthly) return null;
  const yard: Yard = { ref: { ...low, due: ctx.ref.due, monthly, carry: monthly - ctx.today.metrics.monthly, carryRate: undefined, unwritten: { monthly: low.monthly } }, cash, keep: live };
  // (The helpers work out the first sheet's nested builds; this one's are its own.)
  const help = HELP;
  HELP = null;
  let r: AutoMixResult;
  try {
    r = buildIn(input, yard);
  } finally {
    HELP = help;
  }
  if (!r.ok) return null;
  const ok = r.proposals.filter((p) => p.status === "ok" && p.goal !== "cashOut");
  return ok.length > live.length && (!live.length || ok.some((p) => !RELIEF_LINES.includes(p.goal))) ? r : null;
}
/** The deal a second look is measured against: `monthly` is its payment, and Ctx.ref.monthly the ceiling the payment is held to. Null on every other sheet. */
const dealOf = (R: Ctx["ref"]): { monthly: number } | null => (R.unwritten && !R.unwritten.estimate ? R.unwritten : null);
/** The yardstick's own payment. */
const refPay = (R: Ctx["ref"]): number => dealOf(R)?.monthly ?? R.monthly;
/** The first sheet's lines (secondLook): each stands on the second, read against its yardstick, unless the second's own answer to that goal is no worse. */
function carryOver(ctx: Ctx, proposals: Proposal[], keep: Proposal[]): void {
  const total = (p: Proposal) => p.stress[0]?.totalPaid ?? p.metrics.totalPaid;
  const changed = new Set<GoalId>();
  for (const k of keep) {
    const at = proposals.findIndex((p) => p.goal === k.goal);
    const own = at >= 0 && proposals[at].status === "ok" ? proposals[at] : null;
    if (own && (own.metrics.monthly < k.metrics.monthly - 0.5 || (own.metrics.monthly <= k.metrics.monthly + 0.5 && total(own) <= total(k) + 1))) continue;
    const line: Proposal = { ...k, sameAs: undefined, stress: stressOf(ctx.ref.book ?? ctx.today, bookOf(k.rows, ctx.input, ctx.f)), reasons: k.reasons.slice(), caveats: k.caveats.slice(), checks: k.checks.slice() };
    if (at >= 0) proposals[at] = line;
    else proposals.splice(proposals.reduce((last, p, i) => (p.section === k.section ? i + 1 : last), proposals.length && !proposals.some((p) => p.section === k.section) ? proposals.length : 0), 0, line);
    changed.add(k.goal);
  }
  if (changed.size) foldAgain(proposals, changed);
}
/** The sentences of a line that read it against the yardstick or the payment's ceiling: dealLine says them again. */
const AGAINST = /ההחזר|משלמים|ישולמו|תשלומים|בתרחיש|ההשוואה|חיסכון|הקלה|במסגרת|תקרה|(?<!המשכנתא )של היום/;
/**
 * A line of a sheet measured against the lowest deal (secondLook), in that sheet's words. Every sentence of the engine
 * says "today" and "the lowest payment that clears what is due" for the yardstick, and its payment is the ceiling; here
 * the yardstick is another deal and the ceiling a figure of its own, so what a line says against them is written here,
 * once, from its rows, and the sentences built for the other yardstick are dropped.
 */
function dealLine(ctx: Ctx, p: Proposal): Proposal {
  const deal = dealOf(ctx.ref)!;
  if (p.goal === "cashOut") return p;
  if (p.status !== "ok")
    return p.status === "no-gain" && /היום|לפירעון|מהסף|המסגרת היא/.test(p.note ?? "") ? { ...p, note: `מול העסקה בהחזר הנמוך, ${nis(deal.monthly)} בחודש, אין בתמהיל הזה שיפור שמצדיק הצעה נפרדת.` } : p;
  const peak = (at: "peakMonthly" | "todayPeakMonthly") => Math.max(0, ...p.stress.slice(1).map((r) => r[at]));
  const steady = p.goal === "stable" && peak("peakMonthly") < peak("todayPeakMonthly") ? [`בתרחיש הלחץ הקשה ביותר ההחזר מגיע לכל היותר ל-${nis(peak("peakMonthly"))}, מול ${nis(peak("todayPeakMonthly"))} בעסקה בהחזר הנמוך.`] : [];
  const kept = p.reasons.filter((x) => ELIGIBILITY_REASON.test(x) || x.startsWith("לעומת ") || !AGAINST.test(x));
  const risk = p.caveats.some((c) => /^(בתרחיש לחץ|התמהיל של היום עצמו)/.test(c)) ? Math.max(...peak5Of(bookOf(p.rows, ctx.input, ctx.f))) : 0;
  const caveats = p.caveats
    .filter((c) => c.startsWith("לוח התמהיל מחשב") || c.startsWith("אפשר לסיים מוקדם") || !/^(בתרחיש לחץ|התמהיל של היום עצמו)|נשיאת החוב|שמשלמים היום|ההקלה בהחזר|מייקר את סך התשלומים/.test(c))
    .map((c) => (c.startsWith("לוח התמהיל מחשב") ? `מול העסקה בהחזר הנמוך, ${c.replace("סך תשלומים כמו היום", "אותו סך תשלומים")}` : c));
  if (risk > p.metrics.monthly + 1) caveats.push(`בתרחיש הלחץ הקשה ביותר ההחזר עלול להגיע בחמש השנים הקרובות ל-${nis(risk)}.`);
  const { guard: _g, balance: _b, ...line } = p;
  void _g;
  void _b;
  return {
    ...line,
    tagline: p.goal === "stable" ? TAGLINE.stable : p.tagline.replace("בהחזר של היום או עד 10% יותר", "במסגרת ההחזר או עד 10% יותר").replace(/ב?אותו החזר( חודשי)? לכל היותר/, "במסגרת ההחזר"),
    reasons: figureReasons(ctx, p, dueSentence(ctx, p.goal), [...steady, ...kept]),
    caveats,
  };
}
/** The highest payment-to-income share a lender approved (approvals.ts: at least two households each), and no less than the bank's. */
const PTI_LOOSEST = Math.max(PTI_MAX, ...Object.values(APPROVALS.lenders).map((l) => l.pti ?? 0));
/** The highest payment of ALL the client's loans together that an offer may be built up to on the income typed: that share of it, or today's payment where that is higher. */
const bearable = (ctx: Ctx): number => {
  const income = ctx.input.profile.income;
  return income && income > 0 ? Math.max(ctx.today.metrics.monthly, PTI_LOOSEST * income + otherPays(ctx.input, ctx.input.master)) : Infinity;
};
function applyReference(ctx: Ctx, ref: Ctx["ref"]) {
  ctx.ref = ref;
  if (!(ctx.input.profile.budget && ctx.input.profile.budget > 0) && ref.due > 0) {
    // The reference's own payment, plus the read-out's rounding room (½ a shekel
    // per new tranche, solve.ts ROUNDING): the reference itself must fit.
    ctx.budget = ref.monthly + 3;
    ctx.base.budget = ctx.budget;
    // (Nor does קיצור שנים, a tenth above it, pass what the income bears.)
    if (ref.unwritten && !ref.unwritten.estimate) ctx.stretchCap = Math.max(ctx.budget, bearable(ctx));
  }
}

/**
 * מאוזן across structures: the share t of each measure it gets, against the
 * anchors of every structure together (the most free relief and the most
 * saving any of them reaches), so the two structures are measured on one scale.
 */
type Anchors = { R: number; S: number };
function balancedT(sv: Solved, a: Anchors): number {
  const c = sv.ctx!;
  const b = bookOf(rowsOf(c, sv.plan).rows, c.input, c.f);
  const fr = a.R > 0 ? (c.ref.monthly - b.metrics.monthly) / a.R : 0;
  const sh = a.S > 0 ? (c.ref.paid - b.paid[0]) / a.S : 0;
  return a.R > 0 && a.S > 0 ? Math.min(fr, sh) : a.R > 0 ? fr : sh;
}

/** A goal's own measure, lexicographic (lower is better). */
function score(goal: GoalId, sv: Solved, anchors?: Anchors): number[] {
  if (goal === "balanced" && anchors) return [-balancedT(sv, anchors), sv.plan.objective];
  const m = shown(sv.ctx!, sv.plan);
  if (goal === "payment") return [payValue(sv.ctx!, bookOf(rowsOf(sv.ctx!, sv.plan).rows, sv.ctx!.input, sv.ctx!.f)), sv.plan.objective];
  void m;
  if (goal === "years") return [m.months, sv.plan.objective];
  if (goal === "balanced" || goal === "consolidate") return [m.monthly, sv.plan.objective];
  // Savings (and stable) on their own objective. Not the displayed cost: that
  // figure is set by the display repair borrowing other goals' mixes, and it
  // jumped by ₪80–120k between structures for a 0.05-point change (r02), while
  // the objective moved by under 0.5% and always ranked the same way.
  return [sv.plan.objective];
}
function beatsMaterially(goal: GoalId, x: Solved, incumbent: Solved, anchors?: Anchors): boolean {
  const a = score(goal, x, anchors);
  const b = score(goal, incumbent, anchors);
  const ref = incumbent.ctx!.ref;
  const costMargin = MATERIAL.cost(Math.max(0, ref.paid - sum(incumbent.ctx!.debts.filter((d) => !d.due).map((d) => d.balance))));
  // מאוזן in shares: a material gain in at least one of its two measures.
  const margin =
    goal === "balanced" && anchors
      ? Math.min(anchors.R > 0 ? MATERIAL.monthly(ref.monthly) / anchors.R : Infinity, anchors.S > 0 ? costMargin / anchors.S : Infinity)
      : goal === "payment" || goal === "balanced" || goal === "consolidate"
        ? MATERIAL.monthly(ref.monthly)
        : goal === "years"
          ? MATERIAL.months
          : costMargin / U;
  if (a[0] < b[0] - margin) return true;
  // Inside the first measure's materiality the goal's whole score decides (secondaryWins).
  if (secondaryWins(goal, x, incumbent)) return true;
  if (a[0] > b[0] - margin) return false;
  return better(a.slice(1), b.slice(1));
}

/** What a goal's answer gives the client against staying as they are, in the goal's own measure: more is better. */
function gainOf(goal: GoalId, sv: Solved, anchors?: Anchors): number {
  const c = sv.ctx!;
  if (goal === "balanced" && anchors) return balancedT(sv, anchors);
  const b = bookOf(rowsOf(c, sv.plan).rows, c.input, c.f);
  if (goal === "years") return c.ref.months - shown(c, sv.plan).months;
  if (goal === "payment" || goal === "consolidate" || goal === "balanced") return c.ref.monthly - payValue(c, b);
  return c.ref.paid - b.paid[0];
}
/**
 * Does the less likely lender's offer take the goal? Only where it is materially better and what it gives, times the chance
 * it is given, is more than the likelier lender's (acceptance.ts CHANCE): ₪2,000 a month approved three times in four is
 * worth more than ₪2,200 approved a little over half the time, and less than ₪3,000.
 */
function worthTheDoubt(goal: GoalId, x: Solved, sure: Solved, anchors?: Anchors): boolean {
  // (Stability is not a sum to weigh: there the likelier lender keeps the goal.)
  if (goal === "stable" || !beatsMaterially(goal, x, sure, anchors)) return false;
  const [gx, gs] = [gainOf(goal, x, anchors), gainOf(goal, sure, anchors)];
  return gs <= 0 || gx * chanceOf(x.ctx) > gs * chanceOf(sure.ctx);
}

/** The same between structures: materially better at an equal chance; else the less likely one has to be worth the doubt. */
function takesFrom(goal: GoalId, x: Solved, inc: Solved, anchors?: Anchors): boolean {
  if (lessSure(x.ctx, inc.ctx)) return worthTheDoubt(goal, x, inc, anchors);
  if (beatsMaterially(goal, x, inc, anchors)) return true;
  if (!lessSure(inc.ctx, x.ctx) || goal === "stable") return false;
  return gainOf(goal, x, anchors) > 0 && gainOf(goal, x, anchors) * chanceOf(x.ctx) > gainOf(goal, inc, anchors) * chanceOf(inc.ctx);
}

/**
 * Another structure's answer re-solved at the incumbent's own level of the
 * goal's first measure: the cheapest forecast at no higher payment (the payment
 * goal), the most forecast saving at no less relief and then the cheapest
 * risk-weighted mix within half a materiality of that saving (מאוזן, as the box
 * does). Each structure's answer is its best at ITS level, so two structures were
 * never compared where the client would choose between them: the move's own
 * payment answer sat ₪23–60 a month lower, under materiality, and was judged on
 * that alone; at the incumbent's payment it is ₪11k–39k cheaper (audit 3 F7).
 */
/**
 * The sliver pass and then the debts cheaper to keep (keepCheaper). A debt kept because it is cheaper to keep may
 * not turn an offer into no-gain (audit 2026-12-02, L16 מאוזן: ₪207 of relief, ₪8 over the bar, fell to ₪197 under
 * it): then the answer stands with the debt refinanced.
 */
function settleSlivers(ctx: Ctx, goal: GoalId, sv: Solved): Solved {
  const u = unsliver(ctx, goal, sv);
  const k = keepCheaper(ctx, u);
  // Nor may the sliver pass itself turn an offer into no-gain: its tolerance can carry a gain just over the bar
  // under it (Astra review F17, 2026-12-12). Then the answer stands as solved.
  const okAt = (x: Solved) => x.plan.ok && quickJudge(ctx, goal, x).status === "ok";
  if (u !== sv && sv.plan.ok && okAt(sv) && !okAt(u) && !okAt(k)) return sv;
  if (k === u || !k.plan.ok || !u.plan.ok) return k;
  return okAt(u) && !okAt(k) ? u : k;
}

function atIncumbentLevel(goal: GoalId, x: Solved, inc: Solved): Solved | null {
  const cx = x.ctx;
  const ci = inc.ctx;
  if (!cx || !ci || !x.plan.ok || !inc.plan.ok || !x.spec) return null;
  const bi = bookOf(rowsOf(ci, inc.plan).rows, ci.input, ci.f);
  // No higher payment than the incumbent's (the read-out's rounding of a shekel only).
  const cap = bi.metrics.monthly + 0.5;
  // (A seed is re-solved with its decisions held: in the move structure every movable mortgage is forced, so the
  // incumbent's own refinance set cannot keep part of the lender's mortgage there.)
  const seeds = [seedOf(inc.plan, ci.cols)];
  // The sliver pass every goal's answer takes in runGoals (this re-solve comes after it): a tranche under a tenth of
  // its segment is dropped or says why it stays (corpus L42 infl0: a ₪51,000 פריים of ₪663,026 with no reason).
  const finish = (sv: Solved): Solved | null => (sv.plan.ok ? settleSlivers(cx, goal, sv) : null);
  if (goal === "payment") {
    const spec: Spec = { ...x.spec, wMonthly: 0, wCost: 1, lambda: 0, budget: cap };
    const start = restart(cx, x.plan, spec, cx.cols);
    const p = solveGuarded(cx, spec, seeds, 2, start);
    const q = swapRepair(cx, p.ok ? p : start ?? p, spec);
    return finish({ ...x, plan: q, spec, cols: cx.cols, meta: { ...(x.meta ?? {}), matched: 1 } });
  }
  const rules: Partial<Spec> = { peakCap: x.spec.peakCap ?? null, typedPaidCap: cx.ref.typedPaid, ...pvCapOf(cx, "balanced") };
  const s1 = specFor(cx, { wMonthly: 0, wCost: 1, lambda: 0, budget: Math.min(reliefBudget(cx), cap), ...rules });
  const p1 = solveGuarded(cx, s1, [...seeds, ...basketSeeds(cx, x.plan)], undefined, restart(cx, x.plan, s1, cx.cols));
  if (!p1.ok) return null;
  const paid = bookOf(rowsOf(cx, p1).rows, cx.input, cx.f).paid[0];
  const s2 = costSpec(cx, "balanced", { budget: s1.budget, paidCap: Math.min(paid + 0.5 * MATERIAL.cost(todayCostOf(cx)), cx.ref.paid), ...rules });
  const start = restart(cx, p1, s2, cx.cols);
  const p2 = solveGuarded(cx, s2, [], undefined, start);
  const plan = p2.ok ? p2 : start;
  // The structure's own frontier mode stays (its anchors say which sentence and which t apply); `matched` only marks the re-solve.
  return plan ? finish({ ...x, plan, spec: s2, cols: cx.cols, meta: { ...(x.meta ?? {}), matched: 1 } }) : null;
}

/**
 * The goal's whole score inside the primary's materiality: a structure no worse
 * on the goal's first measure (no higher payment than the incumbent's, ₪0.5 of
 * the read-out's rounding) that is materially better on what the goal measures
 * next replaces the incumbent. The payment goal: the forecast total at that
 * payment, by MATERIAL.cost. מאוזן: relief and forecast saving both no worse
 * (the payment, the neutral residue), its own risk-weighted cost no worse, and
 * one of the three materially better (the box itself minimises that cost).
 * Savings: better on its own objective and on the typed cost, each by half its
 * materiality (its first measure is its objective, so there is no "next").
 * Before, only the first measure was compared, so moving the whole mortgage to
 * another bank at the same payment and ₪11k–39k less in total was never taken
 * (audit 3 F7: L36, L12, L42, L45). Both mixes are priced from their own rows,
 * each in its own structure, against the one reference every structure shares.
 */
function secondaryWins(goal: GoalId, x: Solved, inc: Solved): boolean {
  if (goal !== "payment" && goal !== "balanced" && goal !== "savings") return false;
  const cx = x.ctx;
  const ci = inc.ctx;
  if (!cx || !ci || !x.plan.ok || !inc.plan.ok) return false;
  const bx = bookOf(rowsOf(cx, x.plan).rows, cx.input, cx.f);
  const bi = bookOf(rowsOf(ci, inc.plan).rows, ci.input, ci.f);
  const R = ci.ref;
  const band = 0.5;
  const matC = MATERIAL.cost(Math.max(0, R.paid - sum(ci.debts.filter((d) => !d.due).map((d) => d.balance))));
  if (goal === "payment") return bx.metrics.monthly <= bi.metrics.monthly + band && bx.paid[0] < bi.paid[0] - matC;
  const neutral = MATERIAL.neutral(R.paid);
  if (goal === "savings") {
    // Savings' first measure IS its objective: inside its materiality, a structure better by half of it on that
    // objective AND on the cost the sheet shows, within the budget, is better on everything the client sees
    // (r01+r02 typical: the move ₪41,460 lower on the objective and ₪43,012 on the typed cost, against ₪48,016;
    // a move for a few thousand shekels, L13 ₪4,654, stays out).
    const ls = lambdaOf(ci, "savings");
    const Js = (b: Book) => (1 - ls) * b.paid[0] + ls * Math.max(...b.paid);
    return bx.metrics.monthly <= ci.budget + 0.5 && Js(bx) < Js(bi) - 0.5 * matC && bx.metrics.totalCost < bi.metrics.totalCost - 0.5 * matC;
  }
  const lam = lambdaOf(ci, "balanced");
  const J = (b: Book) => (1 - lam) * b.paid[0] + lam * Math.max(...b.paid);
  const noWorse = bx.metrics.monthly <= bi.metrics.monthly + band && bx.paid[0] <= bi.paid[0] + neutral && J(bx) <= J(bi) + neutral;
  return noWorse && (bx.paid[0] < bi.paid[0] - matC || J(bx) < J(bi) - matC || bx.metrics.monthly < bi.metrics.monthly - MATERIAL.monthly(R.monthly));
}
function better(a: number[], b: number[]): boolean {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (Math.abs(x - y) > 1e-6 * Math.max(1, Math.abs(y))) return x < y;
  }
  return false;
}

/** The display ordering across structures (within one, enforceDisplayOrder already holds it). */
/**
 * THE SEPARATION in the cross-goal steps: a מחזור goal never takes an איחוד answer (or the reverse) where the
 * build keeps them apart (loans out of the מחזור goals' scope). Only the joint build (scope "all") lets them meet.
 */
const crosses = (c: Ctx, to: GoalId, from: GoalId) => !c.base.loansAllowed && SECTION[to] !== SECTION[from];
/**
 * The payment goal's own offer test: relief at least the bar (MATERIAL.monthly). A rival better on the value test
 * but under the bar may not replace an answer over it (audit 2026-12-02, L02: חיסכון מקסימלי's ₪1 of relief, worth
 * more on the value test for its huge saving, replaced ₪409 of relief that also saves ₪64,613: "no-gain").
 */
const paysMaterially = (c: Ctx, p: Plan) => c.ref.monthly - shown(c, p).monthly >= MATERIAL.monthly(c.ref.monthly);
const keepsOffer = (c: Ctx, cur: Plan, rival: Plan, rc: Ctx = c) => c.reliefFirst || !paysMaterially(c, cur) || paysMaterially(rc, rival);

function adoptAcross(ctx: Ctx, solvedBy: Map<GoalId, Solved>) {
  const view = (sv: Solved) => shown(sv.ctx ?? ctx, sv.plan);
  // A rival holds savings' and years' rules when it keeps the budget and, at a
  // bank, one track's share cap on what it actually lends (a mix that lends
  // nothing, or the stable goal's all-fixed mix within the cap, qualifies).
  const shareOk = (sv: Solved) => {
    if (!isBankVariant(sv.ctx?.variant ?? "bank") || !sv.spec || sv.spec.shareCap) return true;
    return trackShareOk(sv.ctx ?? ctx, rowsOf(sv.ctx ?? ctx, sv.plan).rows, 1000);
  };
  const holds = (sv: Solved) => sv.plan.ok && view(sv).monthly <= ctx.budget + 0.5 && shareOk(sv);
  // Across structures the same materiality as the structure choice applies: a
  // first lien does not replace the bank mortgage, nor a move to another bank an
  // internal refinance, for a gain below the threshold. Going BACK to the
  // incumbent structure (the bank mortgage kept: an internal refinance, or a
  // second lien behind it) needs no margin: it is the structure preferred anyway.
  const mMonthly = MATERIAL.monthly(ctx.ref.monthly);
  const mCost = MATERIAL.cost(Math.max(0, ctx.ref.paid - sum(ctx.debts.filter((d) => !d.due).map((d) => d.balance))));
  const homeward = (sv: Solved) => (sv.ctx?.variant ?? "bank") === "bank" || sv.ctx?.variant === "secondLien";
  const pay = solvedBy.get("payment");
  if (pay?.plan.ok)
    for (const [g, sv] of Array.from(solvedBy.entries())) {
      const cur = solvedBy.get("payment")!;
      if (g === "payment" || !sv.plan.ok || crosses(ctx, "payment", g) || sv.ctx === cur.ctx || lessSure(sv.ctx, cur.ctx) || lockedIn(sv.ctx ?? ctx, sv.plan, eligibilityIds(sv.ctx ?? ctx))) continue;
      // On the payment goal's own measure (payValue: month one + what it pays above the reference / RELIEF_PRICE_MAX), not month one alone:
      // a rival's lower payment bought above the price of relief is not a better answer (the לוי letter: ₪76 a month
      // more relief for ₪38,790, adopted from מאוזן before 2026-12-02). Its floor stays for the sheet's sentence.
      const valueOf = (x: Solved) => payValue(x.ctx ?? ctx, bookOf(rowsOf(x.ctx ?? ctx, x.plan).rows, (x.ctx ?? ctx).input, (x.ctx ?? ctx).f));
      const ceil = paymentCeiling(sv.ctx ?? ctx);
      if (ceil !== null && view(sv).monthly > ceil + 0.5) continue;
      if (valueOf(sv) < valueOf(cur) - (homeward(sv) ? 0.5 : mMonthly) && keepsOffer(cur.ctx ?? ctx, cur.plan, sv.plan, sv.ctx ?? ctx)) {
        solvedBy.set("payment", { ...sv, meta: { ...(sv.meta ?? {}), guard: 0, adopted: g } });
      }
    }
  const yrs = solvedBy.get("years");
  if (yrs?.plan.ok)
    for (const g of BUDGET_GOALS) {
      const sv = solvedBy.get(g);
      const cur = solvedBy.get("years")!;
      if (g === "years" || crosses(ctx, "years", g) || !sv || !holds(sv) || sv.ctx === cur.ctx || lessSure(sv.ctx, cur.ctx) || hasBalloon(sv.plan) || !costsNoMore(sv.ctx ?? ctx, sv.plan)) continue;
      // Years' own rules: its five-year guard and the debts CHEAP_KEEP keeps.
      if ((cur.guard?.kind && !earlyOk(sv.ctx ?? ctx, sv.plan, sv.cols ?? (sv.ctx ?? ctx).cols, cur.guard.caps)) || movesHeld(sv.plan, cur.spec)) continue;
      if (view(sv).months < view(cur).months - (homeward(sv) ? 0 : MATERIAL.months)) solvedBy.set("years", { ...sv, guard: cur.guard, meta: { ...(sv.meta ?? {}), adopted: g } });
    }
  const sav = solvedBy.get("savings");
  if (sav?.plan.ok)
    for (const g of BUDGET_GOALS) {
      const sv = solvedBy.get(g);
      const cur = solvedBy.get("savings")!;
      // (Another goal's answer in the same structure too, when it holds savings' rules and is no worse on savings' own
      // objective: savings' search can miss it. fuzz G r03 with a ₪140,000 request: years at ₪124,986 of cost under
      // the budget beside savings' ₪136,119.)
      if (g === "savings" || crosses(ctx, "savings", g) || !sv || !holds(sv) || sv.plan === cur.plan || lessSure(sv.ctx, cur.ctx) || lockedIn(sv.ctx ?? ctx, sv.plan) || movesHeld(sv.plan, cur.spec)) continue;
      // Savings' own objective first (rules.ts DISPLAY_GIVE): another structure's mix
      // is adopted for its lower shown cost only when it is no worse on savings' objective.
      if (!(costObjective(sv.ctx ?? ctx, cur.spec, sv.plan, sv.cols ?? (sv.ctx ?? ctx).cols) <= costObjective(cur.ctx ?? ctx, cur.spec, cur.plan, cur.cols ?? (cur.ctx ?? ctx).cols) + DISPLAY_GIVE(ctx.ref.paid) / U)) continue;
      if (view(sv).totalCost < view(cur).totalCost - (homeward(sv) ? 1 : mCost)) solvedBy.set("savings", { ...sv, meta: { ...(sv.meta ?? {}), adopted: g } });
    }
}

/**
 * A plan's value on a cost goal's own objective (spec.lambda: the forecast and
 * the worst economy), k₪, from the plan itself: kept debts and new money as the
 * solver prices them. It compares mixes solved under other specs on one goal's measure.
 */
function costObjective(ctx: Ctx, spec: Spec | undefined, plan: Plan, cols: Column[]): number {
  const lam = Math.min(1, Math.max(0, spec?.lambda ?? 0));
  const byKey = new Map(cols.map((c) => [c.key, c]));
  const refi = new Set(plan.refinance);
  const paid = ECON.map(() => 0);
  for (const d of ctx.debts) if (!refi.has(d.id)) d.paid.forEach((x, k) => (paid[k] += x));
  for (const [key, a] of Object.entries(plan.amounts)) byKey.get(key)?.paid.forEach((x, k) => (paid[k] += x * a));
  return ((1 - lam) * paid[0] + lam * Math.max(...paid)) / U;
}

/* ------------------------------------------------------------ entry */

function sameMix(a: Proposal, b: Proposal): boolean {
  if (a.status === "unavailable" || b.status === "unavailable") return false;
  const ka = a.moves.filter((x) => x.action !== "keep").map((x) => x.id).sort().join(",");
  const kb = b.moves.filter((x) => x.action !== "keep").map((x) => x.id).sort().join(",");
  if (ka !== kb) return false;
  // A tranche is its track, segment, term, schedule and rate; each matched once (Astra review F23, 2026-12-12: an
  // amortising and a balloon tranche of one track and term read as one mix, ₪3,900 a month apart).
  const key = (x: Proposal["tranches"][number]) => `${x.track}|${x.segment}|${x.years}|${x.schedule ?? 1}|${x.rate.toFixed(2)}`;
  const ta = a.tranches.map(key).sort().join(",");
  const tb = b.tranches.map(key).sort().join(",");
  if (ta !== tb) return false;
  const left = b.tranches.slice();
  return a.tranches.every((x) => {
    const i = left.findIndex((y) => key(y) === key(x) && Math.abs(y.amount - x.amount) <= 1000);
    if (i < 0) return false;
    left.splice(i, 1);
    return true;
  });
}

/**
 * The debts CHEAP_KEEP keeps (rules.ts): the forecast all-in rate of the debt
 * (indexation included) at least CHEAP_KEEP points under the cheapest new money
 * of its segment at its own remaining term (each track's column nearest that
 * term, by its own forecast all-in rate). Debts the structure moves (a whole
 * mortgage to another bank, a first lien), debt due now, and locked or
 * state-eligibility loans (their own rules) are not held.
 */
function cheapDebts(debts: Debt[], cols: Column[], moveWhole: boolean): { id: string; by: number }[] {
  const out: { id: string; by: number }[] = [];
  for (const d of debts) {
    if (d.lock || d.forced || d.zak || d.due || (moveWhole && d.group === "mortgage")) continue;
    const own = forecastRate(d);
    if (own === null) continue;
    const want = Math.max(1, Math.round(d.months / 12));
    const nearest = new Map<TrackKey, Column>();
    for (const c of cols) {
      if (c.segment !== d.segment || c.fRate === undefined) continue;
      const b = nearest.get(c.track);
      if (!b || Math.abs(c.years - want) < Math.abs(b.years - want)) nearest.set(c.track, c);
    }
    if (!nearest.size) continue;
    const best = Math.min(...Array.from(nearest.values()).map((c) => c.fRate!));
    if (own <= best - CHEAP_KEEP) out.push({ id: d.id, by: best - own });
  }
  return out;
}

/** Everything a solve needs, from the input — the check script drives the solver through this too. */
/**
 * What a non-bank lender is asked for this structure (tiers.ts LenderAsk): on the lien's own measure (a first lien
 * carries everything moved to it; a second lien's cap is on the first and second together, every debt counted, an
 * upper bound on what the build can put on the home), the money it would lend, the client's age, value and payment-
 * to-income today.
 */
function lenderAskOfPlain(input: AutoMixInput, debts: Debt[], variant: Variant, tier: TierInfo, newMoney: number, override: boolean): import("./tiers").LenderAsk {
  return lenderAskOf({ ...input, cashRouteAsk: false }, debts, variant, tier, newMoney, override);
}
function lenderAskOf(input: AutoMixInput, debts: Debt[], variant: Variant, tier: TierInfo, newMoney: number, override: boolean): import("./tiers").LenderAsk {
  const profile = input.profile;
  const pv = profile.propertyValue && profile.propertyValue > 0 ? profile.propertyValue : input.analysis?.mortgage.collateralValue || 0;
  // What this build can put on the home: consumer loans only where they may move (scope "all" or "loans"); a מחזור build
  // leaves them where they are, and counting them shut lenders of 60% out of a mortgage that fits (r01 at 59% with its loans).
  const loansMove = input.scope === "all" || input.scope === "loans" || variant === "secondLien" || !debts.some((d) => d.group === "mortgage");
  // (The client's request for more money is lent on every structure: on a first lien it is on the home and in the
  // loan beside the mortgage, whatever the scope. Astra review 3, P1.)
  const cashIn = loansMove ? 0 : sum(debts.filter((d) => d.due?.kind === "cash").map((d) => d.balance));
  // A route for the client's request (buildIn's route search) keeps the consumer loans where they are: a second lien
  // is asked for the cash alone, on the mortgage and the cash (Astra review 4, P1: retained loans counted as lent).
  if (input.cashRouteAsk && variant === "secondLien") {
    const cash = sum(debts.filter((d) => d.due?.kind === "cash").map((d) => d.balance));
    const mortgage = sum(debts.filter((d) => d.group === "mortgage").map((d) => d.balance));
    const ask0 = lenderAskOfPlain(input, debts, variant, tier, newMoney, override);
    // (What it lends is the cash and its opening costs: a lender's minimum is met by both. Astra review 5, P1.)
    const setup = SETUP_AP_ALONE - SETUP.file + SECOND_LIEN_CONSENT;
    const amount = cash + setup;
    return { ...ask0, amount, ltv: ask0.value ? (mortgage + amount) / ask0.value : null, costRoom: amount > 0 ? REFI_COST_MAX - setup / amount : null };
  }
  // A home with no mortgage: the route is a first lien for the cash alone (the consumer loans stay where they are, as
  // in its solve), screened on that money and its opening costs (Astra speed review 2, P2: screened on the loans too, a
  // product capped below them was dropped before a solve it would pass).
  if (input.cashRouteAsk && variant === "firstLien" && !debts.some((d) => d.group === "mortgage" && d.balance > 0)) {
    const cash = sum(debts.filter((d) => d.due?.kind === "cash").map((d) => d.balance));
    const ask0 = lenderAskOfPlain(input, debts, variant, tier, newMoney, override);
    const setup = SETUP_HOUSING - SETUP.file;
    const amount = cash + setup;
    return { ...ask0, amount, ltv: ask0.value ? amount / ask0.value : null, costRoom: amount > 0 ? REFI_COST_MAX - setup / amount : null };
  }
  const onHome = sum(debts.filter((d) => d.group === "mortgage" || loansMove).map((d) => d.balance)) + cashIn;
  const amount = variant === "secondLien" ? sum(debts.filter((d) => d.group !== "mortgage" && !d.lock).map((d) => d.balance)) : loansMove ? newMoney : sum(debts.filter((d) => d.group === "mortgage" && !d.lock).map((d) => d.balance)) + cashIn;
  const ageNow = profile.age && profile.age > 0 ? profile.age : null;
  const full = Math.min(TERM_MAX_YEARS, NONBANK.maxYears, ageNow && !override ? Math.floor(AGE_AT_END - ageNow) : TERM_MAX_YEARS);
  const income = profile.income && profile.income > 0 ? profile.income : null;
  const paidToday = sum(owedOnly(input.master).filter((l) => Number(l.amount) > 0).map((l) => typedRow(l, input.inflation).monthly)) - otherPays(input, input.master);
  const prime = primeOf(input);
  // The cost gate's room for the file fee: 5% of the money less the structure's own setup (prepare's setupHousing / setupAp).
  const setup = variant === "secondLien" ? SETUP_AP_ALONE - SETUP.file + SECOND_LIEN_CONSENT : SETUP_HOUSING - SETUP.file;
  // Held with the override too: it only steers which lenders are tried, and the override lifts what blocks a line,
  // not which lenders a clean file is offered (automix-check: a clean file is the same under the override).
  const costRoom = !(amount > 0) ? null : REFI_COST_MAX - setup / amount;
  // (`ahead`: behind the mortgage, a lender whose share of the home does not hold all the loans takes part of them, as the lists
  // beside the mixes say. Asked for all or nothing, a client with marks lost every איחוד over a limit a point lower. 2026-12-24.
  // And in place of the mortgage the same: one deal for the mortgage and the loans holds the mortgage and as many of the loans as
  // the lender's share of the home does. All or nothing, a client whose mortgage is outside the banks had no offer at all.)
  const behindIt = sum(debts.filter((d) => d.group === "mortgage").map((d) => d.balance));
  const takesPart = pv > 0 && (variant === "secondLien" || (variant === "firstLien" && input.scope === "all" && behindIt > 0));
  return { signs: signsOf(input.analysis), grade: tier.grade, lien: variant === "secondLien" ? "second" : "first", ltv: pv > 0 ? onHome / pv : null, amount, age: ageNow, fullYears: full, value: pv > 0 ? pv : null, ...(variant === "firstLien" ? { least: sum(debts.filter((d) => d.group === "mortgage").map((d) => d.balance)) } : {}), ...(takesPart ? { ahead: behindIt } : {}), ptiToday: income ? (paidToday + (input.paidBeside ?? 0)) / income : null, prime, costRoom, year: yearOf(input.analysis), depth: sizeOfMarks(input.analysis), ...(tier.heavyPast ? { heavyPast: true } : {}), ...(tier.like ? { like: tier.like } : {}), ...(variant === "secondLien" && owedOnly(input.master).some((l) => l.group === "mortgage" && (Number(l.amount) || 0) > 0 && isNonbankLender(l.source_bank)) ? { behindNonbank: true } : {}), ...(variant === "secondLien" || input.lowest ? { oneTrack: true } : {}) };
}

/** Where a product's prices come from: the office's approvals where they price a track of it, then the tables that quote it. */
function sourcesOf(l: LenderTrack): string[] {
  const tracks = ["prime", "kz", "klz"] as const;
  const from = (k: (typeof tracks)[number]) => approvedOf(l, k)?.from ?? "table";
  const tables = tracks.filter((k) => from(k) === "table").map((k) => l.quote[k]?.from).filter(Boolean);
  return [
    ...(tracks.some((k) => from(k) === "own") ? [APPROVALS.label] : []),
    ...(tracks.some((k) => from(k) === "others") ? ["החציון באישורים של כלל המלווים שהתקבלו במשרד"] : []),
    ...Array.from(new Set(tables)).map((x) => SOURCES[x!].label),
  ];
}

/** The lender's price for this client in one sentence, for pricing.tierWhy: each track it quotes, and where each figure comes from. */
/** Is every mortgage on the home a non-bank lender's today? */
function homeAtNonbank(master: ImportedLoan[]): boolean {
  const home = owedOnly(master).filter((l) => l.group === "mortgage" && (Number(l.amount) || 0) > 0);
  return home.length > 0 && home.every((l) => isNonbankLender(l.source_bank));
}
/**
 * A row with no months left and at most two of its own payments owed is a loan on its last instalment, not an unpaid
 * debt: the report is dated between the last payment and its end. It is still cleared by the mix, and it no longer
 * marks the client as one a lender refused (2026-12-19: ₪1,050 on a ₪1,051 payment and ₪1,025 on ₪515 shut out the
 * lender that had approved that client). One the report prints no payment for (a discounted cheque, a loan repaid at once) is
 * judged by its end alone.
 */
function finishing(d: DueDebt, master: ImportedLoan[], analysis: AutoMixInput["analysis"]): boolean {
  if (d.kind !== "past-due" || !d.rowId) return false;
  const row = master.find((r) => r.id === d.rowId);
  const pay = Number(row?.source_monthly) || 0;
  if (!row || (pay > 0 && d.balance > 2 * pay)) return false;
  // (And only just over: a balance left from a loan that ended long before the report is a debt that was not paid.)
  const end = row.loan_end_date ?? row.end_date ? parseDate(String(row.loan_end_date ?? row.end_date)) : null;
  // (As of the report the row came from: a household's two reports can be years apart.)
  const own = /\|(\d{2}\/\d{2}\/\d{4})#/.exec(String(row.source_refs?.[0] ?? ""))?.[1];
  const dates = [own, ...(own ? [] : (analysis?.clients ?? []).map((c) => c.reportDate))].map((x) => (x ? parseDate(x) : null)).filter((x): x is Date => !!x);
  const asOf = dates.length ? Math.max(...dates.map(Number)) : startOfToday().getTime();
  return !!end && end.getTime() >= asOf - FINISHING_DAYS * 86_400_000;
}
const FINISHING_DAYS = 45;

function lenderWords(l: LenderTrack, tier: TierInfo, ask: import("./tiers").LenderAsk): string {
  const parts: string[] = [];
  const name: Record<string, string> = { prime: "פריים", kz: "ק\"צ", klz: "קל\"צ" };
  for (const k of ["prime", "kz", "klz"] as const) {
    const qt = quoteOf(l, k);
    if (!qt) continue;
    const r = lenderTrackRate(l, k, tier.grade, ask.prime)!;
    parts.push(k === "prime" ? `פריים ועוד ${(r - ask.prime).toFixed(2)}` : `${name[k]} ${r.toFixed(2)}%`);
  }
  const from = sourcesOf(l);
  const ladder = !l.quote.prime && !quoteOf(l, "prime") ? " פריים לפי הערכת השוק (המלווה לא פרסם מחיר פריים)." : "";
  const senior = isSenior(l) && ask.age ? ` משכנתא לגיל השלישי: בגיל ${ask.age} עד ${ltvAtAge(l, ask.age)}% משווי הנכס.` : "";
  return `המחיר לפי ספר גופי המימון: ${l.lender}, ${l.lien === "second" ? "שעבוד שני" : "שעבוד ראשון"}: ${parts.join(", ")}${tier.grade !== "A" ? ", מחיר ללקוח שיש הערות בדוח שלו" : ""} (מחיר מקובל ללקוח כזה, הערכה; מקור: ${from.join(", ") || "הערכת השוק"}).${ladder}${senior}`;
}

/**
 * What the bank that holds the mortgage adds to the system's prices for this client, track by track: for a mix there, and for
 * its row in the list of who lends (bankRows), one rule. `record`: by what it charged the client, under its own average.
 */
function atOwnBank(input: AutoMixInput, tier: Pick<TierInfo, "tier" | "premium" | "record">, bank: BankId): { extra: Partial<Record<TrackKey, number>>; record: boolean; /** Whose all-purpose approvals correct the price. */ shift: BankId } {
  const extra: Partial<Record<TrackKey, number>> = {};
  const own = (t: TrackKey) => input.market.bankDelta[bank]?.[t] ?? 0;
  if (tier.tier === "bankPremium") {
    // The bank's difference OR the
    // premium, never both (audit U4: L47 savings −₪131,420 automatically, −₪22,613
    // with its own bank picked; r07 −₪99,300 and −₪58,625). A premium read from the
    // client's own record is measured against the system and already holds that
    // bank's level; a premium that is an estimate (no record that strong: r07's
    // 0.50 floor for bureau non-payment) is the larger of the two, track by track.
    const measured = !!tier.record && tier.record.level >= PREMIUM_EVIDENCE;
    for (const t of TRACKS) extra[t] = measured ? 0 : Math.max(0, own(t) - tier.premium);
    return { extra, record: false, shift: "system" };
  }
  // The record is followed only DOWN. Under PREMIUM_EVIDENCE it reads as
  // market pricing (the record is noisy: ±0.3 between a client's loans of one
  // bank is common), and following it up would tie new money to today's rows
  // (r06 savings flipped under a 0.05-point shift). Above the threshold it is
  // bankPremium. It is read for a loan the size of the new money (tiers.ts).
  const rec = tier.record?.strong ? Math.max(0, tier.record.level) : null;
  for (const t of TRACKS) extra[t] = rec !== null && rec < own(t) ? rec : own(t);
  return { extra, record: rec !== null && TRACKS.some((t) => rec < own(t)), shift: bank };
}

const BANK_WORDS: Record<string, RegExp> = {
  "Mizrahi Tefahot": /מזרחי|טפחות/,
  Leumi: /^לאומי/,
  Hapoalim: /פועלים/,
  Discount: /^דיסקונט/,
  Habeinleumi: /בינלאומי/,
  Mercantile: /מרכנתיל/,
  Jerusalem: /ירושלים/,
};
/** The bank a debt's lender is, by its name (lenderOf). null: another lender, or no name. */
const bankIdOf = (name: string): BankId | null => (Object.keys(BANK_WORDS) as BankId[]).find((id) => BANK_WORDS[id].test(name)) ?? null;

function prepare(
  input: AutoMixInput,
  f: Forecast,
  skipped: AutoMixResult["skipped"],
  variant: Variant = "bank",
  pick = 0
): { ctx: Ctx; consolidateOk: boolean } | { fail: string; today: Book; parts: BlockCtx } {
  const profile = input.profile;
  const override = !!profile.override;
  const cond = conditionOf(input.master, input.analysis);
  const debts = debtsOf(input.master, input, f, skipped);
  if (override) {
    // Debt due now joins the picture: past-due rows, arrears outside the mix, uncovered enforcement files.
    for (const d of cond.due) debts.push(dueDebtOf(d, d.rowId ? input.master.find((l) => l.id === d.rowId) ?? null : null));
    // A row in arrears: in serious default it is cleared in full; otherwise, kept, it is brought current.
    for (const a of cond.rowArrears) {
      const d = debts.find((x) => x.id === a.rowId);
      if (!d) continue;
      if (a.serious) {
        d.forced = true;
        d.called = true;
      }
      else d.cure = a.overdue;
    }
  }
  // סכום גיוס נוסף: the client's request for more money is a debt due now that every line must lend (any purpose).
  const cashOut = profile.cashOut && profile.cashOut > 0 ? Math.round(profile.cashOut) : 0;
  if (cashOut > 0) debts.push(dueDebtOf({ id: CASH_ID, label: "סכום גיוס נוסף", balance: cashOut, kind: "cash", rowId: null, uid: null }, null));
  if (variant === "bankMove")
    // Moving banks: the new bank takes the first lien, so the old bank's mortgage
    // is repaid whole: a state-eligibility loan too, and one whose rate was not
    // reported (owner, 2026-12-25: a mix has to be one the bank takes as it is,
    // and it does not stand behind another). A grant alone stays.
    for (const d of debts)
      if (d.group === "mortgage" && !d.grant) {
        d.forced = true;
        d.lock = null;
      }
  if (variant === "firstLien")
    // A first lien for the new lender means the property is clear of the old one:
    // every mortgage-secured row is repaid from its money, state loans included.
    for (const d of debts)
      if (d.group === "mortgage") {
        d.forced = true;
        d.lock = null;
        d.cure = 0;
      }
  const today = bookOf(input.master, input, f);
  // The record is read for a loan the size of the new money: what this
  // structure may refinance (every debt that is not locked in place).
  const newMoney = sum(debts.filter((d) => !d.lock).map((d) => d.balance));
  // (A row a report printed is past due where the record says so (record.ts), so the price step and the health level read one
  // rule: a loan or a cheque about to end is no debt past its term, and no problem of its own. 2026-12-24.
  // The board's own rule is for a row typed by hand, and where no report was read.)
  const record = recordOf(input.analysis);
  const dueSaid = record.facts.some((x) => ["pastTerm", "overdue", "overdueHome", "handled", "enforcement"].includes(x.kind));
  const pastDue = cond.due.some((d) => !finishing(d, input.master, input.analysis) && (dueSaid || !record.asOf || (d.kind === "past-due" && !d.uid)));
  let tier = resolveTier(input.master, input.analysis, profile, { override, pastDue, size: newMoney });
  const homeNonbank = homeAtNonbank(input.master);
  // A bank lends on a home only from the first lien. Where every lien there is a non-bank lender's, its deal repays all
  // of them, whatever the goal: the two-lender mortgage whole, a track with no stated rate, and with a request for more
  // money too. (Held on the debts themselves, as a non-bank first lien's are above, so no goal, route or nested build
  // can leave one behind. Independent review 2, 2026-12-19.) The איחוד alone is refused below, with the reason.
  // (A row on the home past its term is no debt of this build unless the override clears what is due: its lien stands all
  // the same, so a lender that needs the first lien is told of it, not written beside it. Independent review 3.)
  const lienLeft =
    (variant === "firstLien" || (variant === "bank" && homeNonbank && tier.tier !== "nonbank")) && input.scope !== "loans"
      ? owedOnly(input.master).find(
          (l) => l.group === "mortgage" && (Number(l.amount) || 0) > 0 && !debts.some((d) => d.id === l.id) && !finishing({ id: l.id, label: "", balance: Number(l.amount) || 0, kind: "past-due", rowId: l.id, uid: null }, input.master, input.analysis)
        )
      : undefined;
  if (variant === "bank" && homeNonbank && tier.tier !== "nonbank" && input.scope !== "loans")
    for (const d of debts)
      if (d.group === "mortgage") {
        d.forced = true;
        d.lock = null;
        d.cure = 0;
      }
  if (!debts.length)
    return {
      fail: "אין בתמהיל הנוכחי חובות עם סכום ותקופה, ואין ממה לבנות.",
      today,
      parts: { cond, override, input, debts, collateral: owedOnly(input.master).some((l) => l.group === "mortgage") || !!(profile.propertyValue && profile.propertyValue > 0), propertyValue: profile.propertyValue || null, pricing: { tier } },
    };

  const mortgages = debts.filter((d) => d.group === "mortgage");
  const bankNames = new Set(mortgages.map((d) => d.lender));
  const target = profile.bank === "system" ? null : profile.bank;
  const ids = new Set(Array.from(bankNames).map(bankIdOf));
  // (The one bank on the home, a non-bank lender behind it or not: a mix there named the bank and carried the average's prices.)
  const known = Array.from(ids).filter((id): id is BankId => !!id);
  const incumbent = known.length === 1 ? known[0] : null;
  /** Every mortgage row is that bank's: what the law eases for a refinance inside one bank. */
  const allThere = !!incumbent && ids.size === 1;
  // (A row with no lender written on it is nobody's word that the mortgage is at another bank.)
  const elsewhere = !!target && tier.tier !== "nonbank" && mortgages.length > 0 && mortgages.every((d) => !!String(d.row.source_bank ?? "").trim()) && !Array.from(bankNames).some((n) => BANK_WORDS[target]?.test(n));
  const moveWhole = variant === "bankMove" || (variant === "bank" && homeNonbank) || (!!target && Array.from(bankNames).some((n) => !BANK_WORDS[target]?.test(n)));
  // (A bank picked by hand that does not hold the mortgage: as bankMove above, nothing of the old one stays on the home.)
  if (moveWhole && tier.tier !== "nonbank") for (const d of mortgages) if (!d.grant) d.lock = null;
  // Whose prices. A bank the advisor picked: its own. Otherwise, on a bank tier:
  //  - an internal refinance at the bank that holds the mortgage: that bank's
  //    published difference from the system (TamInt010), unless the client's
  //    own record there is strong and LOWER, which is the better evidence of
  //    what it charges this client (never higher than the bank's average: a
  //    record above it is the bankPremium tier's to price);
  //  - a bankPremium client: the system plus the premium, which is measured
  //    against the system and already holds the bank's own level (adding the
  //    bank's difference on top counted it twice);
  //  - a move to another bank: the system average.
  const priceBank: BankId = target ?? (tier.tier !== "nonbank" && variant === "bank" && incumbent ? incumbent : "system");
  const newLender =
    priceBank === "system"
      ? null
      : (mortgages.find((d) => BANK_WORDS[priceBank]?.test(d.lender))?.row.source_bank ??
        BANKS.find((b) => b.id === priceBank)?.label ??
        null);
  const priceExtra: Partial<Record<TrackKey, number>> = {};
  let priceBasis: Ctx["priceBasis"] = target ? "picked" : "system";
  if (!target && variant === "bank" && incumbent && tier.tier === "bank") {
    const at = atOwnBank(input, tier, incumbent);
    priceBasis = at.record ? "record" : "incumbent";
    Object.assign(priceExtra, at.extra);
  } else if (!target && variant === "bank" && incumbent && tier.tier === "bankPremium") priceBasis = "premium";
  // A bankPremium client at the bank that holds the mortgage (refinanced there,
  // or that bank picked in the profile): atOwnBank.
  const atIncumbent = tier.tier === "bankPremium" && variant === "bank" && !!incumbent && (!target || target === incumbent);
  if (atIncumbent) Object.assign(priceExtra, atOwnBank(input, tier, incumbent!).extra);
  // THE BANK (2026-12-24: a move was priced at the average of the banks and named none, so nobody could say whether the
  // bank would take the client). The client's own where the mortgage stays; the one picked; else the one that suits the
  // client best. A client with marks is priced at that bank's own prices, as the list beside the mix prices it: the bank
  // that takes such clients is seldom the average one.
  // (Where the mortgage stands at more than one, the bank that holds the most of it.)
  const held = Array.from(ids).filter((id): id is BankId => !!id).map((id) => ({ id, owes: sum(mortgages.filter((d) => bankIdOf(d.lender) === id).map((d) => d.balance)) })).sort((a, b) => b.owes - a.owes)[0]?.id ?? null;
  const bankTo = tier.tier === "nonbank" ? null : bankToOf(input, f, tier, target, variant === "bank" && !moveWhole ? held : null, held, moveWhole || !mortgages.length, debts);
  const named = bankTo?.priced && !bankTo.own && !target ? bankTo.id : null;
  // THE LENDER (/aa111test, owner 2026-12-12). A non-bank structure is priced at a named lender of the book
  // (lender-book.ts: the office's table and the two Excels, every figure with its cell) when one fits the client
  // (tiers.ts lenderFit: who it takes, what for, from what age, how much, on what value, up to what share, for how
  // long): its own price on each track it quotes, its term and age at the end, its LTV (a senior product's by the
  // youngest borrower's age), its payment-to-income cap and its file fee. `pick` says which product this
  // build is, and buildAutoMix solves each. None fits: the ladder.
  let lender: LenderTrack | null = null;
  let lenders = 0;
  let peers: string[] = [];
  /** The lender's fixed part of its file fee (₪, and a minimum's top-up), charged once when its file opens (setup). */
  let lenderFixed = 0;
  /** The file fee charged per moved shekel (a lender's percent part; else the tier's whole fee). */
  let debtFeeShare: number | null = null;
  const ageNow = profile.age && profile.age > 0 ? profile.age : null;
  if (tier.tier === "nonbank" && (variant === "secondLien" || variant === "firstLien")) {
    const ask = lenderAskOf(input, debts, variant, tier, newMoney, override);
    // (forceLender: a test's brute force puts one product of the book in, if it fits; never set by the app.)
    const forced = input.forceLender ? lenderFit(ask).filter((x) => x.ok && x.product.key === input.forceLender).map((x) => x.product) : undefined;
    // (Where only lenders of one track fit, they alone are solved: the market's estimate beside them took goals no lender
    // of the book gives, and is no offer. 2026-12-24.)
    const fits: (LenderTrack | null)[] = (forced ?? lenderChoices(ask)).filter((t) => !(input.halfIncome && t.dear));
    const choices = fits;
    if (!pick && !forced && choices.length) peers = oneEach(lenderFit(ask)).filter((f) => f.ok).map((f) => f.product.key);
    lenders = choices.length;
    // pick -1: the ladder, no lender of the book (buildAutoMix's reference).
    lender = pick < 0 ? null : choices[Math.min(pick, choices.length - 1)] ?? null;
    if (lender && input.halfIncome && (lender.pti ?? 0) > PTI_MAX) lender = { ...lender, pti: PTI_MAX };
    if (lender) {
      lenderFixed = lenderFixedFee(lender, ask.amount);
      debtFeeShare = lenderPctFee(lender, ask.amount);
      // tier.openingFee stays the whole fee as a share (the display, the Fair Credit all-in cost, money received);
      // the solve charges its percent per moved shekel and its fixed part once (Astra review 2, N02).
      tier = { ...tier, maxYears: lenderYears(lender, ageNow), openingFee: lenderFee(lender, ask.amount), tracks: lenderTracks(lender), why: `${tier.why.replace(gradeWords(tier.grade), `המחיר ל${GRADE_LABEL[tier.grade]}.`)} ${lenderWords(lender, tier, ask)}` };
    }
  }
  // (A bankPremium client at their bank is priced on the system plus the premium, and so is the correction.)
  const apShiftBank: BankId = atIncumbent ? "system" : named ?? priceBank;
  const pricing = pricingFor(input.market, f, input, tier, variant === "secondLien" ? "second" : "first", atIncumbent ? "system" : target ?? named ?? "system", priceExtra, lender, apShiftBank);
  // The age limit at the end of the loan is bank practice, not law: the override lifts it. A non-bank lender of the
  // book states its own (LOANS WISE and קרדיטו 85; a senior product 90 and more).
  const ageEnd = tier.tier === "nonbank" && lender ? lenderAgeEnd(lender) : AGE_AT_END;
  const ageCap = profile.age && !override ? Math.max(1, Math.floor(ageEnd - profile.age)) : TERM_MAX_YEARS;
  // The shortest term on the menu is MIN_YEARS.prime (4): a client whose age
  // leaves less than that gets no new money from a bank's practice at all.
  const ageRefuses = ageCap < MIN_YEARS.prime;
  const maxYears = Math.max(MIN_YEARS.prime, Math.min(TERM_MAX_YEARS, tier.maxYears, ageCap));
  // (By the bank the mix goes to: one that moves there is priced at the average of the banks, and is a mix at that bank all the same.)
  // (A loan of that kind it already lends for longer keeps its own term: it gave it.)
  const atDiscount = (bankTo?.id ?? priceBank) === "Discount";
  const givenAp = Math.max(0, ...mortgages.filter((d) => d.segment === "allPurpose" && bankIdOf(d.lender) === "Discount").map((d) => Math.ceil(d.months / 12)));
  const apYears = Math.min(maxYears, AP_TERM_MAX_YEARS, atDiscount ? Math.max(DISCOUNT_AP_YEARS, givenAp) : Infinity);
  const collateralValue = input.analysis?.mortgage.collateralValue || 0;
  const propertyValue = profile.propertyValue && profile.propertyValue > 0 ? profile.propertyValue : collateralValue > 0 ? collateralValue : null;
  const valueSource = profile.propertyValue && profile.propertyValue > 0 ? "שווי שהוזן" : collateralValue > 0 ? "שווי הבטוחה כפי שדווח בדוח" : null;
  const collateral = mortgages.length > 0 || !!propertyValue;
  // Mortgage rows the solver does not decide on (past their term, no override):
  // still on the property, so still in its limits.
  const decided = new Set(debts.flatMap((d) => [d.id, d.due?.rowId].filter(Boolean) as string[]));
  const stuck = owedOnly(input.master).filter((l) => l.group === "mortgage" && !decided.has(l.id) && Number(l.amount) > 0);
  const secured = {
    balance: sum(stuck.map((l) => Number(l.amount))),
    fixed: sum(stuck.filter((l) => isFixedPath(Number(l.path_id))).map((l) => Number(l.amount))),
    linked: sum(stuck.filter((l) => isLinkedPath(Number(l.path_id))).map((l) => Number(l.amount))),
    // Every track: the advisor's bounds read קל"צ too (bounds.ts); the track ceiling reads SHARE_TRACKS only (Astra
    // review F12, 2026-12-12: a past-term קל"צ row sat in the base and out of the numerator).
    tracks: Object.fromEntries(TRACKS.map((t) => [t, sum(stuck.filter((l) => TRACK_OF[Number(l.path_id)] === t).map((l) => Number(l.amount)))])) as Partial<Record<TrackKey, number>>,
  };
  // Today's shares of the property's credit: every owed mortgage-secured row as
  // the board holds it, a past-due one included (under the override it is paid
  // off as debt due now, but today it is on the property: leaving it out read
  // today's CPI share as 67% instead of 64%, and the guardrail let it rise).
  const onProperty = owedOnly(input.master).filter((l) => l.group === "mortgage" && Number(l.amount) > 0);
  const allBal = sum(onProperty.map((l) => Number(l.amount)));
  const fixedToday = allBal > 0 ? sum(onProperty.filter((l) => isFixedPath(Number(l.path_id))).map((l) => Number(l.amount))) / allBal : 1;
  const linkedToday = allBal > 0 ? sum(onProperty.filter((l) => isLinkedPath(Number(l.path_id))).map((l) => Number(l.amount))) / allBal : 0;
  const nonbankLaw = tier.tier === "nonbank";
  const lenderCap = lender ? lenderLtv(lender, ageNow) : null;
  const ltv = !propertyValue
    ? null
    : !nonbankLaw
      ? { value: propertyValue, housing: LTV_MAX[profile.propertyType], withAp: Math.min(AP_LTV_RELIEF, AP_LTV + AP_RELIEF_CAP / propertyValue) }
      : variant === "secondLien"
        ? // The first lien stays with the bank; the lender's cap is on first + second together.
          { value: propertyValue, housing: 1, withAp: (lenderCap ?? NONBANK_LTV.combined) - (input.homeHold ?? 0) / propertyValue }
        : { value: propertyValue, housing: lenderCap ?? NONBANK_LTV.first, withAp: lenderCap ?? NONBANK_LTV.first };
  // No known collateral refuses all-purpose money — unless the override says a property will be pledged.
  const consolidateOk = profile.consolidate && (collateral || override);
  const dueAll = sum(debts.filter((d) => d.forced && (d.due || d.called)).map((d) => d.balance)) + sum(debts.map((d) => d.cure ?? 0));
  const segments: Segment[] =
    (consolidateOk && debts.some((d) => d.group === "loan" && !d.lock)) || debts.some((d) => d.group === "mortgage" && d.segment === "allPurpose" && !d.lock) || dueAll > 0
      ? ["housing", "allPurpose"]
      : ["housing"];
  // Balloon money (rules.ts BALLOON), at a bank: from 60 any balloon up to half the home's value; otherwise a
  // partial balloon only in place of the balloons the bank already holds.
  // (The age route only if the office's approvals ever show a bank granting one: approvals.ts bankBalloons. They show
  // none, and 4 in 10 lowest payments of a 68-year-old stood on it, some at ₪0 a month: no offer anybody gets.)
  const ageOk = !nonbankLaw && APPROVALS.bankBalloons.granted > 0 && (profile.age ?? 0) >= BALLOON.ageMin;
  const bulletsHere = !nonbankLaw && !moveWhole && allThere && debts.some((d) => d.group === "mortgage" && d.interestOnly && !d.lock);
  const balloon: Spec["balloon"] =
    ageOk || bulletsHere ? { ltvCap: ageOk && propertyValue ? BALLOON.ltvMax * propertyValue : null, likeForLike: !ageOk, endCap: ageOk && propertyValue ? BALLOON.endLtvMax * propertyValue : null } : null;
  const lastToday = Math.max(0, ...debts.filter((d) => !d.lock && d.months > 0).map((d) => d.months));
  const trackTop: Partial<Record<TrackKey, number>> = {};
  if (nonbankLaw && lender?.trackAgeEnd && profile.age && !override)
    for (const [t, end] of Object.entries(lender.trackAgeEnd)) trackTop[t as TrackKey] = Math.max(0, Math.floor(end! - profile.age));
  const cols = columnsFor(pricing, input, f, maxYears, apYears, segments, ageOk ? "all" : bulletsHere ? "partial" : "none", Math.ceil(lastToday / 12), trackTop);
  const cheap = cheapDebts(debts, cols, moveWhole);
  // THE REFERENCE when debt is due now: today's mix kept as it is, and the due
  // debt carried at the lowest monthly payment the lender's menu allows (the
  // cheapest-per-shekel all-purpose column — the longest term). It is the least
  // any honest plan must do; every "versus today" figure is measured from it.
  const apCols = cols.filter((c) => c.segment === "allPurpose");
  const carryCol = dueAll > 0 && apCols.length ? apCols.reduce((b, c) => (c.monthly < b.monthly ? c : b), apCols[0]) : null;
  const carry = carryCol ? Math.ceil(dueAll * carryCol.monthly) : 0;
  const ref = {
    monthly: today.metrics.monthly + carry,
    paid: today.paid[0] + (carryCol ? dueAll * carryCol.paid[0] : 0),
    typedPaid: today.metrics.totalPaid + (carryCol ? dueAll * carryCol.typedPaid : 0),
    typedCost: today.metrics.totalCost + (carryCol ? dueAll * carryCol.typedPaid - dueAll : 0),
    months: Math.max(today.metrics.months, carryCol ? carryCol.years * 12 : 0),
    worst: Math.max(...today.paid.slice(1).map((x, k) => x + (carryCol ? dueAll * carryCol.paid[k + 1] : 0))),
    due: dueAll,
    carry,
    carryYears: carryCol?.years ?? 0,
    ...(carryCol ? { carryRate: carryCol.price.rate } : {}),
    book: null as Book | null,
  };
  const budget = profile.budget && profile.budget > 0 ? profile.budget : ref.monthly;
  const solveBudget = budget;
  const openingFee = (x: number) => Math.round(x * tier.openingFee);
  // The opening fee is the lender's share of the money it lends: each debt carries its own, charged when it moves
  // (solve.ts SolverDebt.openFee), not a setup on every balance of its segment.
  const feeShare = debtFeeShare ?? tier.openingFee;
  for (const d of debts) d.openFee = feeShare > 0 ? Math.round(d.balance * feeShare) : 0;
  // What each debt weighs against the income while it stays, as this lender counts it (affordability).
  if (nonbankLaw) for (const d of debts) d.bankCharge = d.monthly;
  // (The whole mortgage as one part, whatever each part of it was taken for: types.ts oneLoan.)
  if (input.oneLoan) for (const d of debts) if (d.group === "mortgage") d.segment = "housing";
  const base: Spec = {
    wMonthly: 0,
    wCost: 1,
    lambda: 0,
    budget: solveBudget,
    peakCap: null,
    finish: null,
    // Scope "loans" (איחוד הלוואות, index.ts separate): every goal holds the mortgage as it is.
    keepMortgage: variant === "secondLien" || input.scope === "loans",
    // THE SEPARATION (owner, 2026-12-02): the מחזור goals move the mortgage only; consumer loans are איחוד's
    // (solveConsolidate allows them itself), and both together are מחזור ואיחוד יחד (scope "all").
    loansAllowed: consolidateOk && (input.scope === "all" || input.scope === "loans"),
    law: nonbankLaw ? "nonbank" : "bank",
    balloon,
    shareCap: !(input.lowest && nonbankLaw),
    moveWhole,
    // An internal refinance: the bank pricing the new money holds every
    // mortgage row (329 Q&A 5.1, see Spec.sameBank).
    sameBank: !nonbankLaw && !moveWhole && allThere && priceBank === incumbent,
    ptiCap: profile.income && profile.income > 0 ? Math.max(0, (nonbankLaw && lender?.pti ? lender.pti : PTI_MAX) * profile.income - (input.paidBeside ?? 0) + otherPays(input, input.master)) : null,
    ...(profile.income && profile.income > 0 && otherPays(input, input.master) > 0 ? { ptiCo: { share: coOf(input)!.share, cap: Math.max(0, (nonbankLaw && lender?.pti ? lender.pti : PTI_MAX) * profile.income - (input.paidBeside ?? 0)) } } : {}),
    ltv,
    fixedToday,
    linkedToday,
    // The lowest payment goes as far into CPI-linked money as the office's approvals do (approvals.ts linkedShare); a
    // non-bank lender writes such a loan on one track, so the two-thirds a track is held to does not bind it there.
    ...(input.lowest ? { linkedMax: nonbankLaw ? APPROVALS.linkedShare.nonbank : APPROVALS.linkedShare.bank } : {}),
    ...(secured.balance > 0 ? { secured } : {}),
    ...(input.beside ? { beside: input.beside } : {}),
    // A non-bank's opening fee is its file fee (the ₪360 cap binds banks), and a
    // second lien adds the first bank's consent fee.
    // A lender's fixed file fee is charged once, with the file it opens (Astra review F03: spread over every debt's
    // balance it was charged only on the part that moved): on the housing setup for a first lien, on the all-purpose
    // setup behind the mortgage.
    setupHousing: SETUP_HOUSING - (nonbankLaw ? SETUP.file : 0) + (variant === "firstLien" && debts.some((d) => d.segment === "housing") ? lenderFixed : 0),
    setupAp:
      SETUP_AP_ALONE -
      (nonbankLaw ? SETUP.file : 0) +
      (variant === "secondLien" ? SECOND_LIEN_CONSENT + lenderFixed : variant === "firstLien" && !debts.some((d) => d.segment === "housing") ? lenderFixed : 0),
    setupApShared: SETUP.appraisal,
    // The smallest all-purpose loan a bank writes (rules.ts BANK_AP_MIN); for a
    // Mizrahi-Tefahot mortgage client refinanced there, its green track (AP_GREEN).
    apMin: nonbankLaw ? null : variant === "bank" && !moveWhole && incumbent === AP_GREEN.bank && priceBank === AP_GREEN.bank ? AP_GREEN.min : BANK_AP_MIN,
    // The named lender's own loan size, in the solve (Spec.lendMin / lendMax).
    ...(nonbankLaw && lender?.minAmount ? { lendMin: lender.minAmount } : {}),
    ...(nonbankLaw && lender?.maxAmount ? { lendMax: lender.maxAmount } : {}),
    ...(cheap.length ? { hold: cheap.map((x) => x.id) } : {}),
    // The advisor's hard boundaries (bounds.ts): absent, the spec is the spec without them.
    ...(normalBounds(input.bounds) ? { bounds: normalBounds(input.bounds) } : {}),
  };
  const ctx: Ctx = {
    input,
    f,
    market: input.market,
    debts,
    cols,
    pricing,
    today,
    budget,
    base,
    maxYears,
    apYears,
    lender,
    lenders,
    peers,
    lenderLtv: lenderCap,
    accept: lender ? acceptOf(lender, signsOf(input.analysis), { lien: lender.lien, arrears: yearOf(input.analysis)?.arrears, depth: sizeOfMarks(input.analysis) }) : bankTo?.accept ?? null,
    bankTo: bankTo && { id: bankTo.id, own: bankTo.own },
    held,
    ageEnd,
    ptiMax: nonbankLaw && lender?.pti ? lender.pti : PTI_MAX,
    propertyValue,
    valueSource,
    collateral,
    moveWhole,
    priceBank,
    newLender,
    incumbent,
    priceBasis,
    priceExtra,
    homeNonbank,
    elsewhere,
    blocked:
      tier.blocked ??
      (lienLeft
        ? `למשכנתא אצל ${lenderKey(lienLeft)} יש יתרה של ${nis(Number(lienLeft.amount) || 0)} שמועד פירעונה חלף, והיא עדיין רשומה על הנכס. ${variant === "bank" ? "בנק לא ילווה" : "מלווה אחר לא ילווה בשעבוד ראשון"} לפני שהיא נפרעת. "בנייה בכל זאת" כוללת את פירעונה.`
        : null) ??
      (variant === "bank" && homeNonbank && input.scope === "loans"
        ? `המשכנתא היום אצל ${mortgages[0].lender}, גוף חוץ בנקאי, ובנק לא מלווה מאחורי השעבוד שלו. בבנק אפשר לאחד את ההלוואות רק יחד עם מחזור המשכנתא כולה.`
        : null) ??
      (variant === "bank" && elsewhere && input.scope === "loans"
        ? `המשכנתא היום לא אצל ${newLender ?? "הבנק שנבחר"}, ובנק לא מלווה מאחורי שעבוד של בנק אחר. שם אפשר לאחד את ההלוואות רק יחד עם מעבר המשכנתא כולה.`
        : null) ??
      (ageRefuses
        ? `גיל ${profile.age}, ו${nonbankLaw && lender?.ageEnd ? `${lender.lender} מלווה עד גיל ${ageEnd} בסיום` : `לפי נוהג הבנקים ההלוואה מסתיימת עד גיל ${AGE_AT_END}`}: נשארות פחות מ-${MIN_YEARS.prime} שנים, התקופה הקצרה ביותר, ואין לבנות תמהיל בלי אישור המלווה או לווה נוסף צעיר יותר.`
        : null),
    cond,
    override,
    ref,
    variant,
    cheapBy: new Map(cheap.map((x) => [x.id, x.by])),
    reliefFirst: false,
    lowest: !!input.lowest,
  };
  // The override building past the client's blocks: relief comes first there, at any price (rules.ts
  // RELIEF_PRICE_MAX). On a clean file the override changes nothing, the price of relief included.
  ctx.reliefFirst = override && blocksOf({ cond, override, input, debts, collateral, propertyValue, pricing: { tier } }, []).length > 0;

  return { ctx, consolidateOk };
}

/* ------------------------------------------------------ the nested builds */

/**
 * A household's sheet is some twenty-five builds, most of them nested in the first and asked for by it (separate(),
 * nonbankFallback, the lowest-payment pass). Two things are done with that (speed pass, 2026-12-20):
 *   · a nested build asked for twice is answered from memory (BUILT), by everything its input states;
 *   · the two largest groups can be worked out beside the main build, in workers of their own (helperBuild), and are
 *     then taken where the main build asks for them (buildBeside). Asked for before they arrive, the main build stops
 *     (Waiting) and is run again when they do: what it had solved is remembered, so the second run is short.
 * Either way each nested build is the same function of the same input, so the sheet is the same sheet
 * (scripts/aa111-speed-proof.mts). Nothing taken from memory is written to (AUTOMIX_FREEZE=1 holds that).
 */
export type Help = { ready: Map<string, AutoMixResult>; expecting: Set<HelperPart> };
export class Waiting {
  constructor(readonly part: HelperPart) {}
}
let DEPTH = 0;
let HOUSE: { market: unknown; forecast: unknown; analysis: unknown } = { market: null, forecast: null, analysis: null };
let HELP: Help | null = null;
/** The part this worker works out beside the main build: the household's nested builds of it, recorded as they are made. */
let HELPING: { part: HelperPart; made: [string, AutoMixResult][] } | null = null;
const BUILT = new Map<string, AutoMixResult>();
const BUILT_MAX = 160;
/** What a nested build asks, in words: all its input states. The market, the forecast and the report are the household's own, and its reference is read by its figures. */
function askKey(input: AutoMixInput): string {
  const { market, forecast, analysis, householdRef, onPartial: _p, ...rest } = input;
  void _p;
  const own = (x: unknown, house: unknown) => (x === house ? "=" : x ?? null);
  let ref: unknown = null;
  if (householdRef) {
    const { book: _book, ...figures } = householdRef.ref as Ctx["ref"] & { book?: unknown };
    void _book;
    ref = [householdRef.master === input.master, householdRef.override, !!householdRef.clean, figures];
  }
  return JSON.stringify([startOfToday().getTime(), own(market, HOUSE.market), own(forecast, HOUSE.forecast), own(analysis, HOUSE.analysis), ref, rest]);
}
/** A nested build a helper may be working out: taken when it is here, waited for while it is coming, built otherwise. */
function askedOf(part: HelperPart, input: AutoMixInput): AutoMixResult {
  if (DEPTH === 1 && HELP?.expecting.has(part)) {
    const key = askKey(input);
    if (!HELP.ready.has(key) && !BUILT.has(key)) throw new Waiting(part);
  }
  return buildAutoMix(input);
}

/** The main build with helpers beside it: its result, or the part it waits for. */
export function buildBeside(input: AutoMixInput, help: Help): AutoMixResult | Waiting {
  HELP = help;
  try {
    return buildAutoMix(input);
  } catch (e) {
    if (e instanceof Waiting) return e;
    throw e;
  } finally {
    HELP = null;
    DEPTH = 0;
  }
}
/** A helper's share: this household's nested builds of one part, each by what it asks. */
export function helperBuild(input: AutoMixInput, part: HelperPart): [string, AutoMixResult][] {
  HELPING = { part, made: [] };
  try {
    buildAutoMix(input);
    return HELPING.made;
  } finally {
    HELPING = null;
  }
}

/**
 * ONE LIEN ALONE NEVER LOSES A DEAL OF THAT LIEN. The sheet with both finds some of its first-lien deals by way of the second (two
 * lenders are paired, and then the whole of it is placed at the client's own bank), and a build that never looked at the second
 * did not reach them: a client of the first lien alone was offered ₪1,213 a month more than the sheet beside it (2026-12-24). So
 * the sheet with both is made first, every deal of it that is of the lien asked for stays as it is, and only the others are
 * looked for again. It is usually the sheet on the screen, and then it is remembered.
 */
let OPEN: AutoMixResult | null = null;
let LAST: { key: string; r: AutoMixResult } | null = null;
/** What a whole sheet asks, by its content: every question reaches a worker as a new copy, and another market, forecast or report is another sheet. */
const sheetKey = (input: AutoMixInput) => JSON.stringify([startOfToday().getTime(), { ...input, onPartial: undefined }]);
function openOf(input: AutoMixInput): AutoMixResult {
  const { liens: _l, onPartial: _p, ...both } = input;
  void _l;
  void _p;
  if (!NO_MEMO && LAST?.key === sheetKey(both)) return LAST.r;
  return buildAutoMix(both);
}

export function buildAutoMix(input: AutoMixInput): AutoMixResult {
  const t = input.tuning;
  if (!t?.shocks && !t?.baseShift) {
    if (DEPTH === 0 && (HOUSE.market !== input.market || HOUSE.forecast !== input.forecast || HOUSE.analysis !== input.analysis)) {
      HOUSE = { market: input.market, forecast: input.forecast, analysis: input.analysis };
      BUILT.clear();
    }
    // (One lien alone is read beside the sheet with both: see openOf.)
    if (DEPTH === 0 && !HELPING) OPEN = input.liens ? openOf(input) : null;
    const key = DEPTH > 0 && !NO_MEMO ? askKey(input) : null;
    const had = key ? HELP?.ready.get(key) ?? BUILT.get(key) : undefined;
    if (had) return had;
    DEPTH++;
    try {
      const r = buildIn(input);
      if (DEPTH === 1) r.health = healthIn(input);
      if (DEPTH === 1 && !input.liens && !input.bounds && !HELPING && !NO_MEMO) LAST = { key: sheetKey(input), r };
      if (key) {
        if (BUILT.size >= BUILT_MAX) BUILT.clear();
        BUILT.set(key, frozen(r));
        if (DEPTH === 2 && HELPING) HELPING.made.push([key, r]);
      }
      return r;
    } finally {
      DEPTH--;
    }
  }
  // A back-test's economies (types.ts Tuning), for this build only.
  ECON = economiesOf(t.shocks, t.baseShift);
  try {
    return buildIn(input);
  } finally {
    ECON = ECONOMIES;
  }
}

/** What stands open today, in words, for a lender nobody knows to take it. */
const OPEN_WORD: Record<OpenSign, string> = { ins: "הליך חדלות פירעון", res: "חשבון מוגבל", enf: "תיק הוצאה לפועל פתוח", morta: "פיגור במשכנתא" };
/** How every balloon lender takes this client: its own word on what is open today (tolerance.ts BALLOON), else its record with such marks. */
function balloonTones(input: AutoMixInput, h: Health): BalloonFacts["tones"] {
  const signs = signsOf(input.analysis);
  const known = !!recordOf(input.analysis).asOf;
  const out: BalloonFacts["tones"] = {};
  for (const t of BALLOON_TERMS) {
    const key = toneKey(t.lender, t.lien);
    if (out[key]) continue;
    const accepts = NONBANK_LENDERS.bridges.find((p) => p.key === t.key)?.accepts ?? "green";
    const says = BALLOON_TAKES[t.lender];
    if (h.open.length) {
      const said = h.open.map((s) => ({ s, x: says?.[s] }));
      const mute = said.find((q) => !q.x);
      if (mute) {
        // (Of one of two problems it said nothing: the other's word is half an answer.)
        out[key] = said.some((q) => q.x) ? { tone: "maybe", why: null } : { tone: "no", why: `לא ידוע שנותן עם ${OPEN_WORD[mute.s]}` };
        continue;
      }
      // (Taken on the home alone: behind the mortgage its word is a refusal.)
      const alone = t.lien === "second" ? said.find(({ x }) => x!.first)?.x : undefined;
      const late = h.depth.owedHome?.days ?? 0;
      const past = alone ?? said.find(({ x }) => x!.most?.days !== undefined && late >= x!.most.days)?.x;
      const tones = said.map(({ x }): BalloonTone => (x!.as === "yes" ? (x!.firm ? "high" : "mid") : x!.firm ? "mid" : "maybe"));
      const order: BalloonTone[] = ["high", "mid", "maybe", "low", "no"];
      out[key] = past ? { tone: "no", why: past.say } : { tone: tones.reduce((a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a)), why: said.map(({ x }) => x!.say)[0] ?? null };
      continue;
    }
    if (!known) out[key] = { tone: "maybe", why: null };
    else if (!signs.length) out[key] = { tone: "high", why: null };
    else {
      const tone = toneOfAccept(viewOf(acceptOf({ lender: t.lender, use: "long", kind: "nonbank", accepts }, signs, { lien: t.lien, depth: h.depth })));
      // (One that takes clients with worse than this open today is no lower than בינונית.)
      out[key] = { tone: (says || accepts === "red") && tone !== "high" ? "mid" : tone, why: null };
    }
  }
  return out;
}
/** The client as the balloon deals read it (balloon.ts). */
function balloonFactsOf(input: AutoMixInput, ctx: Ctx, h: Health): BalloonFacts | null {
  // (On the value and the income the advisor typed: a value read off a document can be years old, and with no income nobody can say
  // whether the client carries the interest.)
  const [value, income] = [Number(input.profile.propertyValue) || 0, Number(input.profile.income) || 0];
  if (!(value > 0) || !(income > 0)) return null;
  const owed = owedOnly(input.master).filter((l) => Number(l.amount) > 0);
  const amount = (l: ImportedLoan) => Number(l.amount) || 0;
  const feeOf = new Map(ctx.debts.map((d) => [String(d.id), d.fee]));
  // (Every row that is owed, one with no term left too: it stands on the home, and it is repaid or it stays, as any other.)
  const part = (g: "mortgage" | "loan") => {
    const rows = owed.filter((l) => (l.group === "mortgage") === (g === "mortgage"));
    return { balance: Math.round(sum(rows.map(amount))), fee: Math.round(sum(rows.map((l) => feeOf.get(String(l.id)) ?? 0))), monthly: sum(rows.map((l) => typedRow(l, input.inflation).monthly)), ids: rows.map((l) => String(l.id)) };
  };
  const econ = { inflation: input.inflation, forecast: input.forecastOn ? input.forecast ?? null : null };
  const home = owed.filter((l) => l.group === "mortgage").map((l) => ({ l, live: Number(l.months) > 0, r: priceLoan(keptRow(l, "stays"), econ).schedule }));
  const staying: BalloonFacts["staying"] = {};
  for (const m of BALLOON_MONTHS) {
    const left = (h: (typeof home)[number]) => (!h.live ? amount(h.l) : m <= h.r.length ? h.r[m - 1].closingBalance : 0);
    // (A מענק מותנה stands until its date and then is gone: that is no interest saved. And a row past its term is priced by nobody.)
    const priced = home.filter((h) => h.live && !isGrant(h.l));
    staying[m] = { balance: Math.round(sum(home.map(left))), interest: Math.round(sum(priced.map((h) => sum(h.r.slice(0, m).map((x) => x.payment)) + left(h) - amount(h.l)))) };
  }
  const loans = part("loan");
  const cond = conditionOf(input.master, input.analysis);
  const onHome = new Set(home.map((h) => String(h.l.id)));
  return {
    value,
    income,
    other: otherPays(input, input.master),
    prime: primeOf(input),
    inflation: input.inflation,
    econ,
    mortgage: { ...part("mortgage"), grant: Math.round(sum(home.filter((h) => isGrant(h.l)).map((h) => amount(h.l)))) },
    staying,
    loans: { ...loans, count: loans.ids.length },
    due: cond.due.filter((d) => !d.rowId && d.balance >= 1).map((d) => ({ label: d.label, balance: Math.round(d.balance) })),
    arrears: Math.round(sum(cond.rowArrears.filter((a) => onHome.has(String(a.rowId))).map((a) => a.overdue))),
    cash: Math.max(0, Number(input.profile.cashOut) || 0),
    tones: balloonTones(input, h),
  };
}

/** The client's financial health (health.ts), with what the facts typed on the sheet add: the repayments against the income, the debts against the home. */
function healthIn(input: AutoMixInput): Health {
  const rows = owedOnly(input.master ?? []).filter((l) => Number(l.amount) > 0);
  const { income, propertyValue, age } = input.profile;
  const his = otherPays(input, input.master ?? []);
  const all = sum(rows.map((l) => typedRow(l, input.inflation).monthly)) - his;
  const owed = (rs: ImportedLoan[]) => sum(rs.map((l) => Number(l.amount) || 0));
  return healthOf({
    analysis: input.analysis,
    load: income && rows.length ? { all: all / income, bank: affordability(input.master, input.inflation, income, true, his).ratio } : null,
    home: propertyValue ? { mortgage: owed(rows.filter((l) => l.group === "mortgage")) / propertyValue, all: owed(rows) / propertyValue } : null,
    age: age ? { age, years: Math.min(TERM_MAX_YEARS, Math.max(0, Math.floor(AGE_AT_END - age))) } : null,
    today: startOfToday(),
  });
}

/** What a sheet is built against in place of its own yardstick (secondLook), with the first sheet's line on the money asked for and its offers. */
type Yard = { ref: Ctx["ref"]; cash: Proposal | null; keep: Proposal[] };
function buildIn(input0: AutoMixInput, yard?: Yard): AutoMixResult {
  // (The provisional result goes to this build's caller only: taken off the input, it reaches no nested build.)
  const { onPartial, ...given } = input0;
  // (What another borrower pays of the mortgage is read here once, on the household's own rows: every nested build is handed it.)
  const input: Omit<AutoMixInput, "onPartial"> = given.co === undefined && Number(given.profile.coPays) > 0 ? { ...given, co: coOf(given) } : given;
  const t0 = now();
  const skipped: AutoMixResult["skipped"] = [];
  const f = input.forecast;
  const emptyMetrics: MixMetrics = { balance: 0, monthly: 0, peakMonthly: 0, months: 0, totalPaid: 0, totalCost: 0, totalInterest: 0, pv: 0, avgRate: 0, shares: [], fixedShare: 0, linkedShare: 0, outlook: null };
  const fail = (reason: string, today: MixMetrics = emptyMetrics, blocks: Block[] = []): AutoMixResult => ({
    ok: false,
    reason,
    blocks,
    dueNow: null,
    today,
    findings: [],
    proposals: [],
    recommended: null,
    pricing: { asOf: input.market?.levelPeriod ?? "", bank: input.profile.bank, tier: "bank", tierWhy: "", rows: [], notes: [] },
    skipped,
    ms: now() - t0,
  });
  if (!f) return fail("תחזית הריבית והמדד של בנק ישראל עדיין לא נטענה, ואי אפשר לתמחר כסף חדש.");
  setCpiMonthly((history.sources.cpi as { yoy: number | null }).yoy);
  mergeFeeRows(input.market?.feeRows);

  const prep0 = prepare(input, f, skipped, "bank");
  if ("fail" in prep0) return fail(prep0.fail, prep0.today.metrics, blocksOf(prep0.parts, []));
  const ctx = prep0.ctx;
  const { today, pricing, maxYears } = ctx;
  const profile = input.profile;
  const tier = pricing.tier;
  // The advisor's bounds shape the mortgage's mix: a bounded build solves the מחזור goals only (איחוד leaves the
  // mortgage as it is, so there is no mix of it to bound).
  const bounds = ctx.base.bounds ?? null;
  const wanted = new Set<GoalId>(input.goals ?? (bounds ? ORDER.filter((g) => SECTION[g] === "refi") : ORDER));

  // STRUCTURES. A bank tier lends as a bank does. A non-bank lender either
  // lends behind the existing mortgage on a second lien (the mortgage stays), or
  // takes the first lien (the whole mortgage is repaid from its money) — the
  // engine solves both and keeps, per goal, the one that does better on that
  // goal's own measure, and says what the other would have been.
  const runs: Run[] = [];
  const withReference = (): AutoMixInput => (shared ? { ...input, householdRef: { master: input.master, override: !!profile.override, clean: !ctx.reliefFirst, ref: shared } } : input);
  const prepared: { v: Variant; p: Extract<ReturnType<typeof prepare>, { ctx: Ctx }> }[] = [];
  const variants = variantsFor(ctx);
  for (const v of input.onlyVariant && (variants as string[]).includes(input.onlyVariant) ? [input.onlyVariant as Variant] : variants)
    for (let pick = 0; pick < Math.min(picksOf(input), input.mostLenders ?? Infinity); pick++) {
      const p = v === "bank" ? prep0 : prepare(input, f, [], v, pick);
      if ("fail" in p) break;
      if (pick > 0 && p.ctx.lenders <= pick) break;
      prepared.push({ v, p });
      if (v === "bank") break;
    }
  // ONE REFERENCE for every structure, every pick and every nested build of the household: today's mix, plus the
  // cheapest monthly way to clear the debt due now (solved, with its costs), mortgage kept, at a lender this build
  // offers and within that lender's own loan size, so the lines can always meet it. Two ways it failed before:
  // at the first pick's lender without its size (פמה's price for ₪171,548 below its ₪200,000 minimum: fuzz seed 7
  // Z26, ₪16 a month under every line), and on the ladder (cheaper than the lenders that write: seed 7 Z23, ₪11),
  // each nested build measuring its own lines against a yardstick of its own (seed 23 Z29: an איחוד ₪6,147 a month
  // above the household's). None of the lenders writes it: the ladder's, as before the book.
  const handed = input.householdRef;
  let shared: Ctx["ref"] | null = yard ? yard.ref : handed && handed.master === input.master && (handed.override === !!profile.override || handed.clean) ? (handed.ref as Ctx["ref"]) : null;
  // סכום גיוס נוסף: every way a lender would write the money the client asks for, the mortgage kept: the bank on the
  // first lien (הוראה 329's all-purpose caps), and for a client the advisor left to the report, each non-bank lender
  // behind the mortgage or on the first lien, each within its own LTV, payment-to-income and size. The cheapest is
  // the household's reference and its own line (גיוס הסכום); the others are said in it.
  const routes: CashRoute[] = [];
  const cashAsked = prepared.some(({ p }) => p.ctx.debts.some((d) => d.due?.kind === "cash"));
  // (Every top-level build, bounded ones too, finds the same routes: Astra review 3, P1. A route is the bank or a
  // NAMED lender of the book: the ladder's estimate is no lender's offer, P0.)
  if (!shared && cashAsked) {
    // גיוס הסכום keeps the mortgage as it is: the bank beside it, or a non-bank lender behind it (a first lien at a
    // non-bank lender repays the mortgage: a refinance, which the goal lines offer with the request in them; r03 at
    // ₪590,000: a first lien at פמה, ₪9,198, called "the cheapest way" beside the bank's ₪4,648 refinance).
    const pool = prepared.filter(({ p }) => p.ctx.pricing.tier.tier !== "nonbank" && !p.ctx.homeNonbank && !p.ctx.elsewhere).map(({ v, p }) => ({ v, ctx: p.ctx }));
    // (No mortgage on the home: the request is a first lien at a non-bank lender, nothing to stand behind. Astra 6.)
    const mortgaged = prepared[0].p.ctx.debts.some((d) => d.group === "mortgage" && d.balance > 0);
    // Every product of the book that writes this lien, not the four picks a mix is solved at (Astra speed review, B1:
    // a fifth lender can be the cheapest; a route is a prepare and one small solve, ~50 ms).
    if (profile.tier !== "bank" && tier.grade !== "D") {
      const nb = { ...input, cashRouteAsk: true, profile: { ...profile, tier: "nonbank" as const } };
      const v: Variant = mortgaged ? "secondLien" : "firstLien";
      for (const prod of NONBANK_LENDERS.tracks.filter((x) => x.lien === (mortgaged ? "second" : "first"))) {
        const p = prepare({ ...nb, forceLender: prod.key }, f, [], v, 0);
        if ("fail" in p || !p.ctx.lender) continue;
        pool.push({ v, ctx: p.ctx });
      }
    }
    // (The route's reference solve IS its plan: kept, not solved again. Astra speed review, A5.)
    for (const { v, ctx: c } of pool) {
      const gap = equityGap(c);
      const spec = gap ? null : refSpec(c, true);
      const plan = spec ? solveTermsRaw(c.debts, c.cols, spec, []) : null;
      const r = plan?.ok ? refFrom(c, plan, c.today, agoraUp) : null;
      routes.push({ v, ctx: c, ref: r, gap, ...(plan?.ok && spec ? { plan, spec } : {}) });
    }
    // The cheapest route that stands as an offer (its own checks: age at the end, PTI, LTV on its rows), not only as a
    // solve (Astra review 3, P1: a 77-year-old's bank route solved and then failed its age check).
    // (Every route is validated, so the line names only offers that stand; the advisor's bounds shape the mixes, not
    // the request's own routes, as they never shape the reference: Astra review 4, P1.)
    for (const x of routes.filter((r) => r.ref)) {
      x.ctx = { ...x.ctx, base: { ...x.ctx.base, bounds: null } };
      applyReference(x.ctx, x.ref!);
      const spec = x.spec ?? refSpec(x.ctx, true);
      const raw = x.plan ?? solveTermsRaw(x.ctx.debts, x.ctx.cols, spec, []);
      if (!raw.ok) {
        x.refused = "אין דרך לכתוב את הסכום בכללי המלווה";
        continue;
      }
      // The goals' small-track pass (unsliver): a track under a tenth of its segment goes, or says why it stays; the
      // route's reference is read on what remains (flow G r04: a ₪50,000 קל"צ beside ₪490,000, no reason).
      const cs = cashSlivers(x.ctx, spec, raw);
      if (cs.plan !== raw) {
        x.ref = refFrom(x.ctx, cs.plan, x.ctx.today, agoraUp);
        applyReference(x.ctx, x.ref);
      }
      const p = withCashSlivers(proposalOf(x.ctx, "cashOut", { plan: cs.plan, spec, cols: x.ctx.cols, ctx: x.ctx }), cs.why);
      if (p.status !== "ok") {
        x.refused = p.note ?? "ההצעה לא עומדת בכללי המלווה";
        x.costly = p.status === "no-gain" && p.checks.every((c) => c.ok);
        continue;
      }
      x.valid = p;
    }
    // The cheapest route as it stands, after its small tracks and its own checks (Astra speed review, B3: ranked on the
    // first solve, a route that lost ₪5 to a dropped track still won).
    // (A lender less likely to take the client raises the money only where its payment is materially lower: a refusal there
    // costs weeks the client asked for money in. One that hardly takes such clients comes after every other: acceptance.ts.)
    const valid = routes.filter((r) => r.valid).sort((a, b) => a.valid!.metrics.monthly - b.valid!.metrics.monthly);
    const most = Math.max(0, ...valid.map((r) => r.valid!.metrics.monthly));
    const won = valid.reduce<CashRoute | undefined>((b, r) => {
      if (!b) return r;
      const [x, y] = [sureAt(r.ctx), sureAt(b.ctx)];
      return x < y && (y === 2 || r.valid!.metrics.monthly - b.valid!.metrics.monthly < MATERIAL.monthly(most)) ? r : b;
    }, undefined);
    if (won) {
      shared = won.ref;
      applyReference(won.ctx, won.ref!);
      won.line = won.valid;
    }
    // THE SPLIT (Astra review 3, P2): where the bank's all-purpose cap stops it short of the whole request, the bank
    // lends up to its cap on the first lien and a non-bank lender the rest behind it. Bank all-purpose money is far
    // cheaper than a second lien, so on a large request the two can beat every single route. Offered when it does,
    // by the payment goal's own material margin (two lenders, two files).
    const bankR = routes.find((r) => r.ctx.pricing.tier.tier !== "nonbank" && r.gap);
    const ask = sum(prepared[0].p.ctx.debts.filter((d) => d.due?.kind === "cash").map((d) => d.balance));
    const room = bankR ? cashRoom(bankR.ctx) : null;
    const Hmax = room !== null ? Math.floor((room - 2000) / 1_000) * 1_000 : 0;
    // (Only a request alone: with arrears or other debt due now, each part would clear them again. Astra review 4, P0.)
    const otherDue = prepared[0].p.ctx.debts.some((d) => (d.due && d.due.kind !== "cash") || d.called || (d.cure ?? 0) > 0);
    // Bank shares: its cap (at the lenders a second lien would pick), and for each second-lien lender whose minimum
    // the cap's remainder misses, the share that leaves exactly that minimum with its opening costs, at that lender
    // alone (Astra speed review, B2: a remainder just under a lender's minimum found no lender there).
    const lift = SETUP_AP_ALONE - SETUP.file + SECOND_LIEN_CONSENT;
    const sized = new Map<number, string[]>();
    for (const x of NONBANK_LENDERS.tracks)
      if (x.lien === "second" && x.minAmount && x.minAmount > ask - Hmax) {
        const h = Math.floor((ask - (x.minAmount - lift)) / 1_000) * 1_000;
        sized.set(h, [...(sized.get(h) ?? []), x.key]);
      }
    const shares: { H: number; only: string[] | null }[] = [{ H: Hmax, only: null }, ...Array.from(sized, ([H, only]) => ({ H, only }))]
      .filter((x) => x.H >= BANK_AP_MIN && x.H <= Hmax && ask - x.H >= MIN_TRANCHE && (x.only === null || x.H < Hmax))
      .sort((a, b) => b.H - a.H);
    let bestSplit: { bank: Proposal; nb: { ctx: Ctx; p: Proposal; ref: Ctx["ref"] }; bankRows: ImportedLoan[]; H: number } | null = null;
    if (bankR && !otherDue && profile.tier === "auto" && tier.grade !== "D")
      for (const { H, only } of shares) {
        const pb = prepare({ ...input, profile: { ...profile, cashOut: H } }, f, [], "bank");
        if ("fail" in pb) continue;
        pb.ctx.base = { ...pb.ctx.base, bounds: null };
        if (equityGap(pb.ctx)) continue;
        // (Its reference solve is its plan, and its reference is read again after the small tracks go, as each single
        // route's is: Astra speed review 2, P2, a ₪4 rise left the bank leg over its own budget.)
        const specB = refSpec(pb.ctx, true);
        const planB = solveTermsRaw(pb.ctx.debts, pb.ctx.cols, specB, []);
        if (!planB.ok) continue;
        applyReference(pb.ctx, refFrom(pb.ctx, planB, pb.ctx.today, agoraUp));
        const csB = cashSlivers(pb.ctx, specB, planB);
        applyReference(pb.ctx, refFrom(pb.ctx, csB.plan, pb.ctx.today, agoraUp));
        const bankP = csB ? withCashSlivers(proposalOf(pb.ctx, "cashOut", { plan: csB.plan, spec: specB, cols: pb.ctx.cols, ctx: pb.ctx }), csB.why) : null;
        if (!bankP || bankP.status !== "ok") continue;
        const bankRows = bankP.rows.filter((r) => r.source_type === AUTOMIX_SOURCE);
        // Held as the bank's loan beside the mortgage, not as new money of this build (its lender's size, its fee and
        // its new-money checks are on its own part only).
        const held = bankRows.map((r) => ({ ...r, group: "mortgage" as const, source_type: "held", [PART]: "bank" as const }) as ImportedLoan);
        // (The bank's part is held to half the income on everything the household pays, whatever the lender behind it takes:
        // the split of a lender that goes to 60% stood as the household's yardstick and as nobody's offer, and every line
        // was measured against it. L45, 2026-12-23.)
        const nbIn = { ...input, cashRouteAsk: true, halfIncome: true as const, master: [...input.master, ...held], profile: { ...profile, tier: "nonbank" as const, cashOut: ask - H } };
        const tries: [AutoMixInput, number][] = only ? only.map((k) => [{ ...nbIn, forceLender: k }, 0]) : Array.from({ length: picksOf(input) }, (_, i) => [nbIn, i]);
        for (const [inN, pick] of tries) {
          const pn = prepare(inN, f, [], "secondLien", pick);
          if ("fail" in pn || !pn.ctx.lender) {
            if (only) continue;
            break;
          }
          if (!only && pick > 0 && pn.ctx.lenders <= pick) break;
          pn.ctx.base = { ...pn.ctx.base, bounds: null };
          if (equityGap(pn.ctx)) continue;
          const specN = refSpec(pn.ctx, true);
          const planN0 = solveTermsRaw(pn.ctx.debts, pn.ctx.cols, specN, []);
          if (!planN0.ok) continue;
          applyReference(pn.ctx, refFrom(pn.ctx, planN0, ctx.today, agoraUp));
          const csN = cashSlivers(pn.ctx, specN, planN0);
          const refN = refFrom(pn.ctx, csN.plan, ctx.today, agoraUp);
          applyReference(pn.ctx, refN);
          const np = withCashSlivers(proposalOf(pn.ctx, "cashOut", { plan: csN.plan, spec: specN, cols: pn.ctx.cols, ctx: pn.ctx }), csN.why);
          if (np.status === "ok" && (!bestSplit || (sureAt(pn.ctx) === 2 ? 1 : 0) < (sureAt(bestSplit.nb.ctx) === 2 ? 1 : 0) || ((sureAt(pn.ctx) === 2) === (sureAt(bestSplit.nb.ctx) === 2) && np.metrics.monthly < bestSplit.nb.p.metrics.monthly))) bestSplit = { bank: bankP, nb: { ctx: pn.ctx, p: np, ref: refN }, bankRows, H };
        }
      }
    if (bestSplit) {
      const single = routes.find((r) => r.line)?.line?.metrics.monthly ?? Infinity;
      const nb = bestSplit.nb;
      if (nb.p.metrics.monthly < single - MATERIAL.monthly(single === Infinity ? nb.p.metrics.monthly : single)) {
        shared = { ...nb.ref, due: ask, carry: nb.ref.monthly - ctx.today.metrics.monthly, carryRate: undefined, carryYears: Math.max(0, ...[...bestSplit.bank.tranches, ...nb.p.tranches].map((t) => t.years)) };
        for (const r of routes) r.line = undefined;
        routes.push({ v: "secondLien", ctx: nb.ctx, ref: shared, gap: null, split: { bank: bestSplit.bank, nb: nb.p, bankRows: bestSplit.bankRows, bankAmount: bestSplit.H } });
      }
    }
  }
  /** The sheet itself, not a build another one asked for. */
  const outer = !input.goals && !input.scope && !input.lowest;
  /** No lender gives the money asked for by itself beside the mortgage: known on the sheet's own build, and handed with the reference. */
  const noRoute = !!yard || (outer && !shared && cashAsked && !routes.some((x) => x.line || x.split));
  // (A non-bank home no lender would lend more beside: measured against today and the money behind the mortgage that
  // stands, at the market's estimate, never against a bank that would repay it.)
  if (!shared && ctx.homeNonbank && tier.tier !== "nonbank" && prepared[0]?.p.ctx.ref.due > 0) {
    const at = prepare({ ...input, profile: { ...profile, tier: "nonbank" } }, f, [], "secondLien", -1);
    if (!("fail" in at)) shared = referenceOf(at.ctx);
  }
  // (Only the structures with something due compete: a first lien that repays the whole mortgage owes no separate
  // cure for its arrears, and its "nothing due" is no clearing of the household's arrears: mortgage-30-days.)
  if (!shared) {
    // (At a lender that would lend: one that hardly takes such clients is measured against only where no other is.)
    let from = 3;
    for (const { p } of prepared) {
      if (!(p.ctx.ref.due > 0)) continue;
      const r = referenceOf(p.ctx, true);
      const at = sureAt(p.ctx) === 2 ? 2 : 0;
      if (r && (!shared || at < from || (at === from && r.monthly < shared.monthly - 1e-9))) {
        shared = r;
        from = at;
      }
    }
    if (!shared && prepared.length) {
      const { v, p } = prepared.find((x) => x.p.ctx.ref.due > 0) ?? prepared[0];
      const at = v === "bank" ? p : prepare(input, f, [], v, -1);
      shared = referenceOf("fail" in at ? p.ctx : at.ctx);
    }
  }
  // (The yardstick is then a loan with the lender's own refusal lifted, and is said to be an estimate: secondLook.)
  // (Or a loan a lender does write, that the sheet's own cost gate alone refuses: ₪3,438 of costs on ₪60,000. The client
  // can have it, so nothing else stands in for the yardstick.)
  const costly = noRoute && routes.some((x) => x.costly);
  if (noRoute && !yard && shared) shared = { ...shared, unwritten: { monthly: shared.monthly, estimate: true, ...(costly ? { costly: true as const } : {}) } };
  // (A helper's build stops here: its part of the nested builds, at this household's reference, is all it is for.)
  if (HELPING && DEPTH === 1) {
    askPart(HELPING.part, withReference(), ctx);
    return fail("helper");
  }
  // On a sheet read against a deal a lender really writes (secondLook), only the bank and named lenders stand: the
  // ladder's own price behind the mortgage is the very loan no one gives, and beside a real deal it reads as the
  // cheapest of all (independent review 2, 2026-12-22: at 76 a loan of no lender was recommended).
  if (shared && dealOf(shared)) {
    const real = prepared.filter(({ v, p }) => v === "bank" || p.ctx.lender);
    if (!real.length) return fail("אין מלווה שנותן את הסכום בתנאים האלה");
    prepared.splice(0, prepared.length, ...real);
  }
  for (const { v, p } of prepared) {
    applyReference(p.ctx, shared!);
    // The old rules first, on a copy of this structure, every goal (its polish seeds each goal with the others, as
    // the build before did): their answers seed the real run, and bound it on LEGACY_GOALS.
    const legacy = runGoals({ ...p.ctx, base: { ...p.ctx.base, legacy: true } }, p.consolidateOk, wanted);
    SEED_EXTRA = legacy ? Array.from(legacy.solvedBy.values()).filter((sv) => sv.plan.ok && sv.cols).map((sv) => seedOf(sv.plan, sv.cols!)) : [];
    const run = runGoals(p.ctx, p.consolidateOk, wanted);
    const typedAbove = !!(profile.budget && profile.budget > 0) && p.ctx.budget > (p.ctx.ref.due > 0 ? p.ctx.ref.monthly + 3 : p.ctx.ref.monthly) + 0.5;
    const lowerWanted = new Set(LOWER_GOALS.filter((g) => wanted.has(g)));
    const lower = typedAbove && lowerWanted.size ? runGoals(lowerCtx(p.ctx), p.consolidateOk, lowerWanted) : null;
    SEED_EXTRA = [];
    runs.push({ ...run, legacy, lower });
    void v;
  }
  if (shared) applyReference(ctx, shared);
  // גיוס הסכום: the cheapest route that stands as an offer, a line of its own (the request itself). No lender of the
  // book writes it: the line says so, and why, instead of measuring against a loan no one may lend (Astra review 3, P1).
  const cashRoute = routes.find((x) => x.line);
  const splitRoute = routes.find((x) => x.split);
  let cashLine: Proposal | null = null;
  if (!input.goals && splitRoute && shared) {
    applyReference(ctx, shared);
    cashLine = cashSplitOf(ctx, splitRoute, routes);
  } else if (!input.goals && cashRoute) cashLine = cashLineOf(cashRoute, routes, cashRoute.line!);
  else if (yard) cashLine = yard.cash && { ...yard.cash, caveats: yard.cash.caveats.slice(), reasons: yard.cash.reasons.slice() };
  else if (!input.goals && cashAsked) cashLine = cashNoneOf(ctx, routes);
  // The nested builds of this household (same master, same override) measure against the same reference.
  const inputH = withReference();
  const solvedBy = new Map<GoalId, Solved>();
  const altsBy = new Map<GoalId, Solved[]>();
  const marked = signsOf(input.analysis).length > 0;
  let unavailableConsolidate: Proposal | null = null;
  for (const goal of ORDER) {
    // Each structure's answer at today's payment (LOWER_GOALS, when a higher budget was typed), then its answer.
    const options = runs
      .flatMap((r) => {
        const low = LOWER_GOALS.includes(goal) ? r.lower?.solvedBy.get(goal) : undefined;
        // Under the typed budget as the board reads it (קיצור שנים at today's payment may take its 10% stretch, never past
        // the typed budget: lowerCtx's stretchCap; corpus L23 at a typed ₪500 over today's ₪469 stretched to ₪516).
        const fits = !!low?.plan.ok && !!low.ctx && shown(low.ctx, low.plan).monthly <= r.ctx.budget + 0.5;
        // Today's payment's answer first: it is the incumbent, and the typed budget's must beat it MATERIALLY on the
        // goal's own measure to replace it (r02 קיצור שנים at ₪13,000: 28 months sooner against 31 at today's ₪12,842).
        // (It is offered under the typed budget, and states that budget as its ceiling: typedCeiling, read in proposalOf's caller.)
        return [fits ? { ...low, meta: { ...(low.meta ?? {}), typedCeiling: r.ctx.budget } } : undefined, r.solvedBy.get(goal)];
      })
      .filter((x): x is Solved => !!x);
    // (A lender's dearer price for going past half the income is for a payment that goes past it: under it the same lender's
    // own price writes the same loan for less. A dearer price finds no free relief, takes the way to the lowest payment
    // instead, and could win מאוזן with it: ₪186 a month over another lender's, at 42% of the income. Review, 2026-12-23.)
    const solvedAll = realFirst(goal, options.filter((x) => x.plan.ok && !(x.ctx?.lender?.dear && withinHalf(x))));
    // Recheck each lender's own loan size on the final rounded amounts. Of
    // the structures and lenders solved, those that lend within it come first (a pick under a lender's minimum is
    // refused at the read-out, checksOf, and another lender's answer stands).
    const sized = solvedAll.filter((x) => lenderSizeOk(x));
    const solvedOk = sized.length ? sized : solvedAll;
    // A cost goal's structure that passes its gates is preferred over one whose
    // better objective a gate refuses (the gates are part of the answer: W1).
    // (Its guard held on every month too, as the read-out holds it: neverWorse's offer test.)
    // (And the lowest-payment lines: the lender with the lowest payment of all can be refused for its file fees while
    // the next one passes. 2026-12-18, r03 at ₪300,000: BTB's fees were 6.8% of the loan, and the line read "no gain"
    // beside a balanced איחוד that halved the payment.)
    const gated = GATED_GOALS.includes(goal) || (goal === "payment" && ctx.lowest);
    const passing = gated && solvedOk.length > 1 ? solvedOk.filter((x) => quickJudge(x.ctx!, goal, x).status === "ok" && (goal === "payment" || !x.guard?.kind || rowsHold(x.ctx!, x.plan, x.guard))) : [];
    const okAll = passing.length ? passing : solvedOk;
    // WHO WOULD REALLY TAKE THE CLIENT (acceptance.ts): a lender that hardly ever took such a client does not win a goal
    // that another can write.
    // (Among those whose answer is an offer: a likely lender with nothing to offer does not take the goal from one that has.)
    const offers = marked && okAll.length > 1 ? okAll.filter((x) => quickJudge(x.ctx!, goal, x).status === "ok") : [];
    const canOffer = offers.length ? offers : okAll;
    const open = canOffer.filter((x) => sureOf(x) < 2);
    // (And where only such lenders have an offer, a surer one's answer stands, even that there is no gain: a dearer mix at a
    // lender that hardly takes the client is no answer.)
    const surer = marked && !open.length ? solvedOk.filter((x) => sureOf(x) < 2) : [];
    const ok = open.length ? open : surer.length ? surer : canOffer;
    if (!options.length) {
      unavailableConsolidate = goal === "consolidate" ? runs.map((r) => r.unavailableConsolidate).find(Boolean) ?? null : unavailableConsolidate;
      continue;
    }
    if (!ok.length) {
      solvedBy.set(goal, options[0]);
      continue;
    }
    // The second lien keeps the bank mortgage: it is the incumbent, and a first lien
    // must beat it MATERIALLY on the goal's own measure to replace it.
    const anchors = goal === "balanced" ? { R: Math.max(0, ...ok.map((x) => Number(x.meta?.reliefMax ?? 0))), S: Math.max(0, ...ok.map((x) => Number(x.meta?.savingMax ?? 0))) } : undefined;
    // THE LENDER within a structure is chosen on the goal's own score, plainly; materiality applies only BETWEEN
    // structures (second vs first lien) and between today's payment and the typed budget. With every lender an
    // "incumbent" in pick order, the first pick had a head start and the winner changed with the order (r01+r02
    // מחזור ואיחוד יחד: פמה kept over now on, ₪96 a month worse on the value test; the rule the owner took on
    // 2026-12-02, aa111-lender-book memory).
    // (Between a lender that takes such clients and one that takes them case by case, the second has to be materially
    // better, and by enough to make up for the refusals: worthTheDoubt. Each set is ranked plainly first, so the order they
    // were solved in changes nothing.)
    const groups = new Map<string, [Solved | null, Solved | null]>();
    for (const x of ok) {
      const key = `${x.ctx?.variant ?? "bank"}|${x.meta?.typedCeiling !== undefined ? "low" : "own"}`;
      const pair = groups.get(key) ?? [null, null];
      const at = sureOf(x) === 0 ? 0 : 1;
      const cur = pair[at];
      if (!cur || better(score(goal, x, anchors), score(goal, cur, anchors))) pair[at] = x;
      groups.set(key, pair);
    }
    const reps = Array.from(groups.values(), ([sure, other]) => (!sure ? other! : !other ? sure : worthTheDoubt(goal, other, sure, anchors) ? other : sure));
    let best = reps.reduce((b, x) => (takesFrom(goal, x, b, anchors) ? x : b), reps[0]);
    // Within the first measure's materiality, the other structure re-solved at
    // the incumbent's own level of it: the cheapest it can do at that payment
    // (the payment goal), the most it saves at that relief (מאוזן). Each answer
    // is its structure's best at ITS level, so the two were never compared where
    // the client would choose between them (audit 3 F7).
    if (goal === "payment" || goal === "balanced")
      for (const x of ok) {
        if (x.ctx === best.ctx) continue;
        const m = atIncumbentLevel(goal, x, best);
        if (m && secondaryWins(goal, m, best) && (!lessSure(m.ctx, best.ctx) || worthTheDoubt(goal, m, best, anchors)) && quickJudge(m.ctx!, goal, m).status === "ok") {
          best = m;
          break;
        }
      }
    if (LEGACY_GOALS.includes(goal)) best = neverWorse(goal, best, runs.find((r) => r.ctx === best.ctx)?.legacy?.solvedBy.get(goal));
    // The other STRUCTURE (a second lender on the same lien is not one: the offer names its lender).
    const other = solvedOk.filter((x) => x !== best && x.ctx!.variant !== best.ctx!.variant).reduce<Solved | null>((b, x) => (!b || better(score(goal, x, anchors), score(goal, b, anchors)) ? x : b), null);
    const missing = new Set(runs.map((r) => r.ctx.variant)).size > 1 && !other ? runs.find((r) => r.ctx.variant !== best.ctx!.variant && r.solvedBy.has(goal)) : undefined;
    const floorPlan = missing?.solvedBy.get("payment");
    solvedBy.set(goal, {
      ...best,
      alt: other ?? undefined,
      altMissing: missing?.ctx.variant,
      altFloor: floorPlan?.plan.ok ? shown(missing!.ctx, floorPlan.plan).monthly : undefined,
    });
    // Every other lender's best answer to this goal, on its structure (AutoMixInput.lenderAlts).
    if (input.lenderAlts) {
      const byLender = new Map<string, Solved>();
      for (const x of solvedOk) {
        const k = offerKey(x.ctx?.lender);
        if (!k || k === offerKey(best.ctx?.lender) || !lenderSizeOk(x) || (sureOf(x) === 2 && sureOf(best) < 2)) continue;
        const cur = byLender.get(k);
        if (!cur || better(score(goal, x, anchors), score(goal, cur, anchors))) byLender.set(k, x);
      }
      if (byLender.size) altsBy.set(goal, Array.from(byLender.values()));
    }
  }
  // BOUNDED, AND NOTHING THERE BEATS TODAY. A cost goal that found no offer inside the advisor's bounds still
  // shows the best mix the bounds allow at its budget, as no-gain with its figures, so what the bounds cost can be
  // read against the unbounded answer (boundedBest).
  const fellBack = new Set<GoalId>();
  if (bounds)
    for (const goal of BOUNDED_BEST) {
      if (!wanted.has(goal) || solvedBy.get(goal)?.plan.ok) continue;
      const best = boundedBest(ctx, goal);
      if (best) {
        solvedBy.set(goal, best);
        fellBack.add(goal);
      }
    }
  // THE SHEET'S OWN ORDERING, across structures: adopt another goal's mix when it
  // shows a better figure on this goal's displayed measure and obeys its rules.
  adoptAcross(ctx, solvedBy);
  // The payment goal last of all, on its own measure, against every goal's final mix (the never-worse step can
  // replace answers after each structure's own ordering: corpus L02 infl0 and L46 tight, ₪5-6 better elsewhere).
  {
    const pay = solvedBy.get("payment");
    if (pay?.plan.ok) {
      const valueOf = (x: Solved) => payValue(x.ctx ?? ctx, bookOf(rowsOf(x.ctx ?? ctx, x.plan).rows, (x.ctx ?? ctx).input, (x.ctx ?? ctx).f));
      for (const [g, sv] of Array.from(solvedBy.entries())) {
        const cur = solvedBy.get("payment")!;
        if (g === "payment" || !sv.plan.ok || crosses(ctx, "payment", g) || lessSure(sv.ctx, cur.ctx) || lockedIn(sv.ctx ?? ctx, sv.plan, eligibilityIds(sv.ctx ?? ctx))) continue;
        if (shown(sv.ctx ?? ctx, sv.plan).monthly > ctx.ref.monthly + 0.5 && !ctx.reliefFirst) continue;
        // And a refused answer gives way to an offer of material relief, the best measured of those (Astra review
        // verification 2026-12-12: payment refused for its costs while stability's mix relieved ₪5,993 a month
        // within every rule; the measure alone always kept the refused one).
        const refused = quickJudge(cur.ctx ?? ctx, "payment", cur).status !== "ok";
        const offers = refused && paysMaterially(sv.ctx ?? ctx, sv.plan) && quickJudge(sv.ctx ?? ctx, "payment", sv).status === "ok";
        const curOffers = !refused;
        if ((offers && (!curOffers || valueOf(sv) < valueOf(cur) - 0.5)) || (!refused && valueOf(sv) < valueOf(cur) - 0.5 && keepsOffer(cur.ctx ?? ctx, cur.plan, sv.plan, sv.ctx ?? ctx)))
          solvedBy.set("payment", { ...sv, meta: { ...(sv.meta ?? {}), guard: 0, adopted: g } });
      }
    }
  }
  // THE LENDER'S OWN LOAN SIZE, after every adoption and repair (Astra review F07: the size preference at selection
  // could be undone by the polish, neverWorse or adoptAcross): an answer outside it gives way to the best answer of
  // the goal that is within it, on the goal's own measure.
  for (const [goal, sv] of Array.from(solvedBy.entries())) {
    if (!sv.plan.ok || lenderSizeOk(sv)) continue;
    const within = runs
      .flatMap((r) => {
        const low = r.lower?.solvedBy.get(goal);
        const lowFits = !!low?.plan.ok && !!low.ctx && shown(low.ctx, low.plan).monthly <= r.ctx.budget + 0.5;
        return [r.solvedBy.get(goal), lowFits ? low : undefined];
      })
      .filter((x): x is Solved => !!x?.plan.ok && lenderSizeOk(x));
    // The goal's own gates first, as the selection reads them (Astra review 2, N07).
    const gated = within.filter((x) => quickJudge(x.ctx!, goal, x).status === "ok" && (goal === "payment" || !x.guard?.kind || rowsHold(x.ctx!, x.plan, x.guard)));
    const sized = gated.length ? gated : within;
    const surer = sized.filter((x) => sureOf(x) < 2);
    const pool = surer.length ? surer : sized;
    if (pool.length) solvedBy.set(goal, pool.reduce((b, x) => (better(score(goal, x), score(goal, b)) ? x : b), pool[0]));
  }
  // Price the additional products just once per household and lien. This
  // cache never crosses a build, including nested builds of another scope.
  const peerCache = new Map<string, Ctx[]>();
  function peersFor(c: Ctx, whole = false): Ctx[] {
    const cached = peerCache.get(`${c.variant}|${whole}`);
    if (cached) return cached;
    const had = prepared.filter(({ v }) => v === c.variant).map(({ p }) => p.ctx);
    const group = whole ? [c] : had;
    for (const forceLender of new Set([...(whole ? had.map((x) => x.lender?.key ?? "") : []), ...(had[0]?.peers ?? [])])) {
      if (!forceLender || group.some((peer) => peer.lender?.key === forceLender)) continue;
      const p = prepare({ ...input, forceLender, ...(whole ? { oneLoan: true as const } : {}) }, c.f, [], c.variant);
      if ("ctx" in p && p.ctx.lender) group.push(p.ctx);
    }
    peerCache.set(`${c.variant}|${whole}`, group);
    return group;
  }
  // קיצור שנים at a lender outside the banks, which prices housing and any-purpose money alike: solved once more at the
  // winner's lender with the mortgage as one part, and taken only where it is no worse on the payment, the term and the
  // total. In two parts the search missed a mix ₪379,000 cheaper and a year shorter; in one part alone other mixes lose,
  // since the most one track may take then binds the whole loan. (2026-12-24)
  const inOnePart = (sv: Solved, was: Proposal): Proposal => {
    const c = sv.ctx;
    if (was.status !== "ok" || !c?.lender || c.variant !== "firstLien" || new Set(c.debts.filter((d) => d.group === "mortgage").map((d) => d.segment)).size < 2) return was;
    const p = prepare({ ...input, oneLoan: true, forceLender: c.lender.key }, c.f, [], "firstLien");
    if ("fail" in p || !p.ctx.lender) return was;
    applyReference(p.ctx, c.ref);
    const at = runGoals(p.ctx, p.consolidateOk, wanted).solvedBy.get("years");
    if (!at?.plan.ok) return was;
    const now = refineOffer(p.ctx, "years", at, proposalOf(p.ctx, "years", at), () => peersFor(p.ctx, true));
    const paid = (x: Proposal) => x.stress[0]?.totalPaid ?? x.metrics.totalPaid;
    return now.status === "ok" && doubtOf(now, marked) <= doubtOf(was, marked) && now.metrics.monthly <= was.metrics.monthly + 0.5 && now.metrics.months <= was.metrics.months && paid(now) < paid(was) - 1 ? now : was;
  };
  const proposals: Proposal[] = [];
  for (const goal of ORDER) {
    const sv = solvedBy.get(goal);
    if (sv) {
      const original = proposalOf(sv.ctx ?? ctx, goal, sv);
      const offered = refineOffer(sv.ctx ?? ctx, goal, sv, original, () => peersFor(sv.ctx ?? ctx));
      const refined = goal === "years" ? inOnePart(sv, offered) : offered;
      // (The answer that is cheapest at an equal payment goes along with the saving, for steadyLines.)
      const fair = goal === "savings" && (input.fair || (DEPTH <= 1 && !input.goals && !bounds)) ? fairSaving(ctx, sv, refined, solvedBy) : null;
      const p = fair ? { ...refined, twin: fair } : refined;
      // An answer solved at today's payment under a higher typed budget: the ceiling the client set is the one it stands under.
      const typed = sv.meta?.typedCeiling;
      // (Its guard stays the one it was solved under, at today's payment: stricter than the typed ceiling needs, and kept.)
      const alts = (altsBy.get(goal) ?? []).map((x) => proposalOf(x.ctx ?? ctx, goal, x)).filter((x) => x.status === "ok" && offerKey(x.lender) !== offerKey(p.lender));
      // The former winner may still pair better with a separate bank loan.
      if (input.lenderAlts && original.status === "ok" && original.lender && offerKey(original.lender) !== offerKey(p.lender)) alts.push(original);
      proposals.push({ ...(typeof typed === "number" && p.budget !== undefined ? { ...p, budget: Math.round(typed) } : p), ...(alts.length ? { alts } : {}) });
    }
    else if (goal === "consolidate" && unavailableConsolidate) proposals.push(unavailableConsolidate);
  }
  // Fold identical answers onto the first goal that reached them.
  // The primary of a pair is the one with the better status (ok before no-gain),
  // then the earlier goal; the other points at it.
  const rank = (p: Proposal) => (p.status === "ok" ? 0 : p.status === "no-gain" ? 1 : 2);
  for (let i = 0; i < proposals.length; i++) {
    if (proposals[i].sameAs) continue;
    for (let j = 0; j < proposals.length; j++) {
      if (i === j || proposals[j].sameAs || !sameMix(proposals[i], proposals[j])) continue;
      const [a, b] = rank(proposals[i]) < rank(proposals[j]) || (rank(proposals[i]) === rank(proposals[j]) && i < j) ? [i, j] : [j, i];
      proposals[b].sameAs = proposals[a].goal;
      if (b === i) break;
    }
  }
  // Savings' own objective comes first (rules.ts DISPLAY_GIVE): where another
  // offered goal within savings' budget shows a lower typed cost, the savings
  // line says so and why, with the figures of both views.
  const sav = proposals.find((p) => p.goal === "savings" && p.status === "ok");
  if (sav)
    for (const p of proposals) {
      if (p === sav || p.status !== "ok" || p.sameAs === "savings" || !BUDGET_GOALS.includes(p.goal) || p.metrics.monthly > ctx.budget + 0.5) continue;
      if (!(sav.metrics.totalCost > p.metrics.totalCost + 1)) continue;
      const dF = (sav.stress[0]?.totalPaid ?? 0) - (p.stress[0]?.totalPaid ?? 0);
      const worstOf = (x: Proposal) => Math.max(...x.stress.map((s) => s.totalPaid));
      const dW = worstOf(sav) - worstOf(p);
      const word = (x: number) => (x <= 0 ? `${nis(x)} פחות` : `${nis(x)} יותר`);
      sav.caveats.push(
        `בלוח, לפי הריבית המוקלדת, יעד "${p.label}" מראה ריבית והצמדה נמוכות יותר, ${nis(p.metrics.totalCost)} מול ${nis(sav.metrics.totalCost)}. בתחזית בנק ישראל התמהיל הזה משלם ${word(dF)} בסך הכול ובתרחיש הגרוע ${word(dW)}, והחיסכון נמדד כך: הלוח מחזיק את הריבית והמדד קבועים.`
      );
    }
  // Blocks — always — and, on every proposal built past one, the first caveat names it with its condition.
  const blocks = blocksOf(ctx, proposals);
  const lead = overrideCaveat(ctx, blocks);
  const both = [...proposals, ...proposals.flatMap((p) => (p.twin ? [p.twin] : []))];
  if (lead) for (const p of both) p.caveats.unshift(lead);
  for (const p of both) p.section = SECTION[p.goal];
  if (bounds) boundedLines(ctx, bounds, proposals, fellBack);
  const rate = (t: TrackKey, y: number) => round2(pricing.rate(t, Math.min(y, maxYears), "housing").rate);
  const asOf = input.market.levelPeriod;
  const sgn = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2)}`;
  const dmy = (d: string) => d.split("-").reverse().join("/");
  const shiftWords = (k: TrackKey) => {
    const x = allPurposeShift(pricing.shiftBank, k);
    return `${Math.abs(x).toFixed(2)} נק׳ ${x < 0 ? "פחות" : "יותר"}`;
  };
  const primeSince = primeOf(input) === input.market.boi.prime ? ` מ-${dmy(input.market.boi.since)}` : "";
  const notes = [
    `רמת הריבית לפי מסלול ולפי בנק לקוחה מהשוואת הריביות של בנק ישראל (TamInt010) לחודש ${input.market.bankPeriod.split("-").reverse().join("/")}, והומרה מריבית מתואמת לריבית נקובה.`,
    input.market.housing?.avg
      ? `ריבית קבועה לפי תקופה: ההפרשים בין טווחי התקופה לפי טבלאות הריבית הממוצעת של בנק ישראל (דוח ${dmy(newFixedRate(false, 120).report ?? "")}), ברמה של ממוצע הלוואות הדיור באותו מסלול (TamInt010), כי הטבלאות כוללות גם הלוואות לכל מטרה בביטחון דירה. הפריים ${primeOf(input).toFixed(2)}% (ריבית בנק ישראל ${policyRate(input).toFixed(2)}%${primeSince}).`
      : `ריבית קבועה לפי תקופה: הממוצע של בנק ישראל להלוואות חדשות בכל טווח תקופה (טבלאות הריבית הממוצעת, דוח ${dmy(newFixedRate(false, 120).report ?? "")}), בהמרה לריבית נקובה. הפריים ${primeOf(input).toFixed(2)}% (ריבית בנק ישראל ${policyRate(input).toFixed(2)}%${primeSince}).`,
    `תוספת כל מטרה של ${Math.min(input.market.allPurposePremium.klz, input.market.allPurposePremium.prime).toFixed(2)} עד ${Math.max(input.market.allPurposePremium.klz, input.market.allPurposePremium.prime).toFixed(2)} נק׳ לפי BIR_MRTG_99, ונבדקה מול לוח n12b לאוקטובר 2026. התוספת תוקנה לפי ${APPROVALS.label} (${APPROVALS.households} משקי בית): קל"צ ${shiftWords("klz")}, פריים ${shiftWords("prime")}.`,
    "הלוואה לכל מטרה עד 30 שנה לפי הוראה 329, והתקופה הממוצעת שניתנה בפועל באוקטובר 2026 הייתה 23.7 שנים (בנק ישראל, n12b).",
    `עמלות הפירעון לפי טבלאות הריבית הממוצעת של בנק ישראל שבתוקף מ-${dmy(feeTableAsOf().unlinked)}.`,
    `תרחישי הלחץ הם טעות התחזית של השוק בשנים 2008 עד 2021 (אחוזונים 10 ו-90): ריבית ${sgn(history.shocks.rateDown)} ו-${sgn(history.shocks.rateUp)} נק׳, מדד ${sgn(history.shocks.cpiDown)} ו-${sgn(history.shocks.cpiUp)} נק׳.`,
  ];
  if (runs.some((r) => r.ctx.variant === "bankMove") && ctx.incumbent)
    notes.unshift(
      `מחזור פנימי תומחר ${ctx.priceBasis === "record" ? `לפי מה ש${BANKS.find((b) => b.id === ctx.incumbent)?.label} גבה מהלקוח עצמו` : `בריביות של ${BANKS.find((b) => b.id === ctx.incumbent)?.label}`}, שבו המשכנתא היום, ומעבר של כל המשכנתא לבנק אחר תומחר בממוצע הבנקים. בכל יעד נבחר המבנה הטוב יותר.`
    );
  const named = Array.from(new Set(runs.map((r) => r.ctx.lender).filter((l): l is LenderTrack => !!l).map((l) => `${l.lender} (${l.lien === "second" ? "שעבוד שני" : "שעבוד ראשון"})`)));
  if (named.length)
    notes.unshift(`מלווים חוץ־בנקאיים מספר גופי המימון (${NONBANK_LENDERS.asOf}) שתומחרו: ${named.join(", ")}. בכל יעד נבחר המלווה שעושה טוב יותר; מחירו הוא המחיר שפרסם לכל מסלול ועוד הפער למחיר מקובל (טבלת המשרד ${SOURCES.office.step.fixed.toFixed(1)} נק׳, השוואת הגופים ${SOURCES.nonbank.step.fixed.toFixed(1)} נק׳ בריבית קבועה ו-${SOURCES.nonbank.step.prime.toFixed(1)} בפריים; הערכה).`);
  if ((input.market.version ?? 1) < 2) notes.unshift("נתוני השוק שהתקבלו בנויים בגרסה הישנה (פער של כ-0.1 נק׳ בפריים). יש לרענן את נתוני השוק.");
  const pricingOut = {
    asOf,
    bank: ctx.priceBank,
    sameBank: !!ctx.base.sameBank,
    tier: tier.tier,
    tierWhy: tier.why,
    rows: tier.tracks.map((t) => ({ track: t, label: TRACK_SHORT[t], rate10: rate(t, 10), rate20: rate(t, 20), rate30: rate(t, 30) })),
    notes,
  };
  const dueOut = () => (noRoute && dueNowOf(ctx) ? { ...dueNowOf(ctx)!, cashUnwritten: true, yardstick: yard ? ("deal" as const) : costly ? ("costly" as const) : ("estimate" as const), reference: { ...dueNowOf(ctx)!.reference, monthly: refPay(ctx.ref) } } : dueNowOf(ctx));
  // THE MAIN LINES FIRST (Astra speed review, A1): the מחזור lines (and גיוס הסכום) are posted as they stand, before
  // the איחוד section, the non-bank lines and the senior block (most of a large file's time); the final result
  // follows and replaces them. Provisional: fallback may replace a line, and the איחוד lines may take the
  // recommendation, so none is named until the whole build has weighed them all. Nothing offered yet: no
  // provisional (a non-bank line may still come, and "nothing" must not flash first).
  // (Only the מחזור lines and גיוס הסכום: separate() replaces the bank's own איחוד lines. Astra speed review 2, P2.)
  const ownLowest = !input.goals && input.scope !== "all" && !input.lowest && wanted.has("payment");
  const partial = !!onPartial && !input.goals && input.scope !== "all" && !bounds;
  // (On a copy: the lines themselves keep the priced payment goal until the sections are built from them.)
  const early = partial && ownLowest ? adoptLowest(ctx, proposals.map((p) => ({ ...p })), lowestOf(inputH, "goal")) : proposals;
  const firstLines = (cashLine ? [cashLine, ...early] : [...early]).filter((p) => (p.section === "refi" || p.section === "cash") && (p.status !== "ok" || p.goal === "cashOut" || someoneGives(p))).filter((p) => lienFits(input, p));
  if (partial && firstLines.some((p) => p.status === "ok")) {
    onPartial!({
      ok: true,
      provisional: true,
      health: healthIn(input),
      today: today.metrics,
      findings: findingsOf(ctx, input.analysis),
      proposals: firstLines.map(({ twin: _t, ...p }) => p),
      recommended: null,
      mostSaving: null,
      pricing: pricingOut,
      skipped,
      blocks,
      dueNow: dueOut(),
      ms: now() - t0,
    });
  }
  const sections = (!input.goals || input.lowest === "section") && input.scope !== "all" && !bounds;
  // (A build behind the lowest-payment lines hands its own nested builds the goal alone, never the section again.)
  const inputN: AutoMixInput = input.lowest ? { ...inputH, lowest: "goal" } : inputH;
  // (While helpers work, what does not wait for them is built first, so the time is used: each is asked for again below
  // and answered from memory.)
  if (sections && DEPTH === 1 && HELP?.expecting.size) {
    const copy = proposals.map((p) => ({ ...p }));
    refiNonbankOf(inputH, ctx, copy, nonbankFallback(inputN, ctx, copy));
    if (ownLowest) lowestOf({ ...inputH, pairWith: copy.filter((p) => p.section === "refi" && p.status === "ok" && !p.sameAs) }, "section");
  }
  if (sections) separate(inputN, ctx, proposals);
  // WHO LENDS (/aa111test, owner 2026-12-12: "whether he will be accepted on בנקאי or it should be offered on חוץ
  // בנקאי"): a מחזור goal the bank refuses is solved at the lenders of the book that take this client.
  const fallback = sections ? nonbankFallback(inputN, ctx, proposals) : [];
  if (!input.goals && input.scope !== "all" && !bounds && input.liens !== "second") refiNonbankOf(inputH, ctx, proposals, fallback);
  if (ownLowest) adoptLowest(ctx, proposals, lowestOf({ ...inputH, pairWith: proposals.filter((p) => p.section === "refi" && p.status === "ok" && !p.sameAs) }, bounds ? "goal" : "section"));
  if (ownLowest && !bounds && lowestAnywhere(inputH, ctx, proposals)) {
    // (The line changed: the combined line is the lowest only if it still is, and identical answers fold again.)
    honestTogether(ctx, proposals);
    foldAgain(proposals, new Set<GoalId>(["payment"]));
  }
  if (!input.goals && input.scope !== "all") bothOrOne(proposals);
  // The saving line's own figure on the board is the lowest of the מחזור lines, or the line that shows a lower one is
  // named on it: a line that came from another lender after the sheet's ordering was set (enforceDisplayOrder) is not yet.
  if (fallback.length || ctx.homeNonbank) {
    const k = proposals.findIndex((p) => p.goal === "savings" && p.status === "ok");
    const sav = proposals[k];
    const under = sav ? proposals.find((p) => p.status === "ok" && !p.sameAs && ["years", "balanced", "stable"].includes(p.goal) && p.metrics.monthly <= ctx.budget + 0.5 && p.metrics.totalCost < sav.metrics.totalCost - 1) : undefined;
    if (sav && under && !sav.caveats.some((x) => x.includes(under.label)))
      proposals[k] = { ...sav, caveats: [...sav.caveats, `בלוח התמהיל, ${under.label}${under.lender ? ` אצל ${under.lender.name}` : ""} מראה עלות נמוכה ב-${nis(sav.metrics.totalCost - under.metrics.totalCost)} מהתמהיל הזה${(sav.stress[0]?.totalPaid ?? 0) < (under.stress[0]?.totalPaid ?? 0) ? ", ובתחזית בנק ישראל התמהיל הזה זול יותר" : ""}.`] };
  }
  // (What is said on the lines from here on is said on this build's own copies: a line can be a nested build's, and that
  // build is remembered and answers again. AUTOMIX_FREEZE, made-up household 101/19: the pace note was written into it.)
  proposals.forEach((p, i) => (proposals[i] = { ...p, reasons: p.reasons.slice(), caveats: p.caveats.slice(), checks: p.checks.slice() }));
  // The lowest payment is no offer above the plain way to raise the money asked for, which stands on the sheet beside it
  // (made-up household 307/14: ₪675 a month over it, as "the lowest").
  if (cashLine?.status === "ok")
    for (const p of proposals)
      if (p.goal === "payment" && p.status === "ok" && p.metrics.monthly > cashLine.metrics.monthly + 1) {
        p.status = "no-gain";
        p.note = `ההחזר ${nis(p.metrics.monthly)} גבוה מ-${nis(cashLine.metrics.monthly)}, ${wayWord(ctx)} לגייס את הסכום.`;
      }
  if (ownLowest) for (const p of proposals) sayLowest(ctx, p);
  if (!input.goals && input.scope !== "all" && !bounds) steadyLines(ctx, proposals);
  if (cashLine) proposals.unshift(cashLine);
  if (!input.goals && input.scope !== "all") for (const p of proposals) paceOn(ctx, p);
  // (The sheet's own build only: a nested build's lines are named by the build that asked for them.)
  if (noRoute && !costly && !yard && !input.confirming && !ctx.reliefFirst) {
    const again = secondLook(input, ctx, f, tier, proposals, cashLine);
    if (again) return { ...again, skipped: [...skipped, ...again.skipped.filter((x) => !skipped.some((y) => JSON.stringify(y) === JSON.stringify(x)))], ms: now() - t0 };
  }
  if (yard) {
    // (The combined lines too: a second lender with no name is an estimate.)
    proposals.forEach((p, i) => {
      if (p.status === "ok" && p.goal !== "cashOut" && p.structure && p.structure !== "bank" && !p.lender?.name) proposals[i] = { ...p, status: "unavailable", sameAs: undefined, note: "אין תמהיל שעומד בכל הכללים יחד." };
    });
    carryOver(ctx, proposals, yard.keep);
    proposals.forEach((p, i) => (proposals[i] = dealLine(ctx, p)));
  }
  if (DEPTH <= 1) namedOnly(proposals);
  // Whatever way a line came by, none of the other lien passes (AutoMixInput.liens).
  if (input.liens && DEPTH <= 1) {
    const open = OPEN?.ok ? OPEN.proposals : [];
    for (const p of open) {
      if (p.status !== "ok" || !lienFits(input, p)) continue;
      const i = proposals.findIndex((x) => x.goal === p.goal);
      // (Who takes it is asked again below, of this lien's lenders.)
      proposals.splice(i < 0 ? proposals.length : i, i < 0 ? 0 : 1, { ...p, who: undefined });
    }
    const at = (p: Proposal) => (open.findIndex((x) => x.goal === p.goal) + 1 || Infinity);
    proposals.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
    proposals.forEach((p, i) => {
      if (p.status === "ok" && !lienFits(input, p)) proposals[i] = { ...p, status: "unavailable", sameAs: undefined, note: NOT_THIS_LIEN(input, p) };
    });
    foldAgain(proposals, new Set(proposals.map((p) => p.goal)));
  }
  const recommended = recommendationOf(ctx, proposals);
  const mostSaving = mostSavingOf(ctx, proposals, recommended);
  const tops = outer ? topsOf(ctx, proposals, recommended) : null;
  // (What opens a saving, and the reverse mortgage, answer the build without bounds; a bounded build is compared with it.)
  // (At the household's reference: each budget's build measured against a yardstick of its own, and with a cash
  // request ran the whole route search again, income blanked: five times on r04, 6.5 s of an 18 s build.)
  // (The joint build, scope "all", is read for its lines and recommendation only: no ladder of its own. Astra speed
  // review 2.)
  const joint = input.scope === "all";
  // (With one lien alone neither is said: the saving it opens, and the loan with no payment, may stand on the other.)
  const unlock = bounds || joint || input.liens ? null : unlockOf(inputH, ctx, proposals);
  const reverse = bounds || joint || input.liens === "second" ? null : reverseOf(input, ctx, proposals);
  const bankFit = input.goals || joint ? null : bankFitOf(input, ctx, proposals, fallback);
  const senior = input.goals || joint ? null : seniorOf(input, ctx);

  const none = input.goals || joint || bounds || input.confirming || yard ? null : whyNone(inputH, ctx, proposals);
  if (none) for (const p of proposals) if (p.status !== "ok" && (p.goal === "payment" || p.goal === "consolidatePayment") && NO_CAUSE.test(p.note ?? "")) p.note = none.note;
  // (After whyNone: what is missing for an offer, where it was found, is said first.)
  if (noRoute) sayUnwritten(ctx, proposals);
  // A nested build at a lender kind the engine chose is not one the advisor typed.
  if (profile.tier === "auto") for (const p of proposals) p.caveats = p.caveats.map((c) => c.replace("נקבע ידנית בפרופיל הלקוח. ", ""));

  // Other lenders' answers serve the combined lines of the build that asked for them, and leave no other build.
  if (!input.lenderAlts) for (const p of proposals) delete p.alts;
  // (The savings goal's other answer serves the build that asked for this one.)
  if (DEPTH <= 1)
    for (const p of proposals) {
      delete p.twin;
      delete p.spare;
      delete p.valued;
    }
  // (Of the sheet's own lines: a nested build's are read by the build that asked for them.)
  // (A build inside bounds has no lists of its own, and its mixes are asked about like any other.)
  const asked = bounds && DEPTH === 1 ? bankFit ?? bankFitOf(input, ctx, proposals, fallback) : outer ? bankFit : null;
  if (asked) for (const p of proposals) if (p.status === "ok" && !p.sameAs) p.who = whoTakes(input, ctx, p, asked.refused ?? null) ?? undefined;
  // (What a balloon in a mix leaves to pay at once, and when: a fact of the loan, on its own line of the table.)
  if (outer) for (const p of proposals) if (p.tranches.some((t) => t.schedule)) p.tranches = p.tranches.map((t) => (t.schedule ? { ...t, end: balloonEndOf(p, t, input.inflation) } : t));
  if (outer && bankFit) heldToMixes(bankFit, proposals);
  const alone = outer && !bounds ? aloneOf(input, ctx, proposals) : null;
  return {
    ok: true,
    today: today.metrics,
    ...(outer && DEPTH <= 1 && !bounds ? { balloon: balloonFactsOf(input, ctx, healthOf({ analysis: input.analysis })) } : {}),
    ...(alone ? { alone } : {}),
    findings: [...(none ? [{ id: "no-offer", lead: true, severity: "high" as const, title: "אין הצעה שמורידה את ההחזר", detail: none.detail, rows: [] }] : []), ...findingsOf(ctx, input.analysis)],
    proposals,
    recommended,
    mostSaving,
    ...(tops ?? {}),
    ...(proposals.some((p) => p.goal === "consolidate" && p.status === "unavailable") && sections && consolidationNeeds(profile).length ? { consolidationNeeds: consolidationNeeds(profile) } : {}),
    ...(unlock ? { unlock } : {}),
    ...(reverse ? { reverse } : {}),
    ...(bankFit ? { bankFit } : {}),
    ...(senior ? { senior } : {}),
    pricing: pricingOut,
    skipped,
    blocks,
    dueNow: dueOut(),
    ms: now() - t0,
  };
}

/**
 * The goals a bounded build shows even when nothing inside the bounds passes
 * their tests (buildIn, boundedBest). Not קיצור שנים: its answer is an end date,
 * and the cheapest mix is not one.
 */
const BOUNDED_BEST: GoalId[] = ["balanced", "payment", "savings", "stable"];
/**
 * The best mix inside the advisor's bounds for a goal that has no offer there:
 * the goal's own objective (a cost goal's λ at its budget; the lowest payment's
 * month one + forecast total / 360, no budget), under every law and the bounds,
 * without the tests that make a mix an offer (no more paid than today in the
 * forecast, in present value or on the read-out, the break-even rows, the costs'
 * share, the five-year guard, stability's band). Judged after as no-gain.
 */
function boundedBest(ctx: Ctx, goal: GoalId): Solved | null {
  const spec = goal === "payment" ? specFor(ctx, { wMonthly: 1, wCost: paymentWCost(ctx), lambda: 0, budget: null, ...looseOf(goal) }) : costSpec(ctx, goal, looseOf(goal));
  const plan = solveTerms(ctx.debts, ctx.cols, spec);
  if (typeof process !== "undefined" && process.env?.AUTOMIX_BOUNDS_LOG) console.log(`boundedBest ${goal} ${ctx.variant}: ${plan.status}`);
  return plan.ok ? { plan, spec, cols: ctx.cols, ctx } : null;
}
/** A goal's problem without the tests that make a mix an offer (boundedBest, boundsWhy): every law and the bounds stay. */
function looseOf(goal: GoalId): Partial<Spec> {
  return {
    pvCap: null,
    paidCap: null,
    typedPaidCap: null,
    typedCostCap: null,
    typedInterestCap: null,
    ahead: null,
    costShareMax: null,
    peakCap: null,
    guardAt: null,
    floor: null,
    finish: null,
    lifeAt: null,
    riseCap: null,
    riseShare: null,
    peakTop: null,
    wRise: 0,
    hold: undefined,
    ...(goal === "stable" ? { shareCap: false } : {}),
  };
}

/**
 * WHY NO MIX FITS THE BOUNDS, for a goal that has none (boundedLines), in the
 * order an advisor can act on: a bounded track the new money is not offered on
 * here (a mortgage that is all כל מטרה money is lent on prime and קל"צ only); a
 * bound the part of the mortgage that cannot move rules out (each bound dropped
 * in turn, the one whose absence opens a mix is named); the budget (the lowest
 * month one the bounds allow, against it). Null when none of these is it.
 */
function boundsWhy(ctx: Ctx, bounds: NonNullable<Spec["bounds"]>, goal: GoalId): string | null {
  const free = (d: Debt) => !d.lock || (ctx.base.unlock ?? []).includes(d.id);
  const segs = new Set(ctx.debts.filter((d) => d.group === "mortgage" && free(d)).map((d) => d.segment));
  const offered = new Set(ctx.cols.filter((c) => segs.has(c.segment) && !c.sched).map((c) => c.track));
  const missing = boundTracks(bounds).filter((t) => boundMin(bounds, t) > 0 && !offered.has(t));
  if (missing.length) {
    const apOnly = segs.size === 1 && segs.has("allPurpose");
    return `${missing.map((t) => TRACK_SHORT[t]).join(" ו")} לא ${missing.length > 1 ? "מוצעים" : "מוצע"} בכסף החדש של המשכנתא הזו${apOnly ? `: היא כולה כסף לכל מטרה, שניתן כאן ב${TRACKS.filter((t) => offered.has(t)).map((t) => TRACK_SHORT[t]).join(" וב")} בלבד` : ""}. יש להוריד את הגבול על ${missing.map((t) => TRACK_SHORT[t]).join(" ועל ")}.`;
  }
  // On the integer model: the ₪50,000 tranche floor and the one-file binaries exist only there (L08: the LP
  // relaxation found room the whole tranches do not have).
  const lowest = (b: NonNullable<Spec["bounds"]> | null, budget: number | null) =>
    solveOnce(ctx.debts, ctx.cols, specFor(ctx, { wMonthly: 1, wCost: 1e-3, lambda: 0, ...looseOf(goal), budget, bounds: b, hold: undefined }), false).ok;
  if (!lowest(bounds, null)) {
    const blocking = boundTracks(bounds).filter((t) => {
      const rest = { ...bounds };
      delete rest[t];
      return lowest(Object.keys(rest).length ? rest : null, null);
    });
    if (blocking.length === 1) return `אין תמהיל שעומד בגבול "${boundWords(blocking[0], bounds[blocking[0]]!)}" יחד עם חלק המשכנתא שלא זז ועם כללי בנק ישראל. בלעדיו יש.`;
    // A small mortgage: every new track is at least MIN_TRANCHE unless it is the segment's only one (L08: ₪62,534,
    // prime 20% and מ"צ 30% leave room for one new tranche, which cannot also keep 329's fixed share).
    const mortgage = sum(ctx.debts.filter((d) => d.group === "mortgage").map((d) => d.balance)) + (ctx.base.secured?.balance ?? 0);
    const asked = boundTracks(bounds).filter((t) => boundMin(bounds, t) > 0).length;
    if (asked >= 1 && mortgage < MIN_TRANCHE * (asked + 1))
      return `במשכנתא של ${nis(mortgage)} כל מסלול חדש הוא לפחות ${nis(MIN_TRANCHE)} (חוץ ממסלול יחיד), ואין בה מקום לכל הגבולות יחד עם כללי בנק ישראל.`;
    return "אין תמהיל שעומד בכל הגבולות יחד עם חלק המשכנתא שלא זז ועם כללי בנק ישראל, וגם לא בלי אחד מהם לבדו.";
  }
  if (goal === "payment") return null;
  // (קיצור שנים and יציבות מרבית take no balloon, rules.ts BALLOON: their lowest payment is without one.)
  const spec = specFor(ctx, { wMonthly: 1, wCost: 1e-3, lambda: 0, ...looseOf(goal), budget: null, hold: undefined, ...(goal === "years" || goal === "stable" ? { balloon: null } : {}) });
  const plan = solveTerms(ctx.debts, ctx.cols, spec);
  if (!plan.ok) return null;
  const low = bookOf(rowsOf(ctx, plan).rows, ctx.input, ctx.f).metrics.monthly;
  const noBalloon = (goal === "years" || goal === "stable") && !!ctx.base.balloon ? " בלי הלוואת בלון" : "";
  return low > ctx.budget + 0.5 ? `בגבולות האלה ההחזר החודשי הנמוך ביותר${noBalloon} הוא ${nis(low)}, מעל המסגרת של ${nis(ctx.budget)}.` : null;
}

/**
 * THE ADVISOR'S BOUNDS on every finished line (AutoMixInput.bounds). Each solve
 * held them as rows and the rounding re-tested them, so a line breaks one only
 * when no mix inside them was found and the goal fell back to what it had (today
 * kept as it is, say, under a minimum today does not meet): that is no answer
 * under the bounds, and it says so with the shares. A line held inside them that
 * the bounds took past the engine's own practice (a track over ⅔ of the
 * mortgage, CPI-linked money over a third) says that too, once, as a caveat.
 */
function boundedLines(ctx: Ctx, bounds: NonNullable<Spec["bounds"]>, proposals: Proposal[], fellBack: Set<GoalId>) {
  const sec = ctx.base.secured;
  const todayBal = sum(ctx.debts.filter((d) => d.group === "mortgage").map((d) => d.balance)) + (sec?.balance ?? 0);
  const todayOn = (t: TrackKey) => sum(ctx.debts.filter((d) => d.group === "mortgage" && d.track === t).map((d) => d.balance)) + (sec?.tracks?.[t] ?? 0);
  for (const p of proposals) {
    // No mix at all inside the bounds: say which bound, or the budget, stands in the way (boundsWhy).
    if (p.status === "unavailable" && !p.rows.length && !ctx.blocked) {
      const why = boundsWhy(ctx, bounds, p.goal);
      if (why) p.note = why;
      continue;
    }
    if (p.status === "unavailable" || !p.rows.length) continue;
    // The best the bounds allow, solved without the goal's own tests (boundedBest): never an offer.
    if (fellBack.has(p.goal)) {
      p.status = "no-gain";
      p.note = "בגבולות שנקבעו אין תמהיל שעומד במבחני המטרה מול היום. מוצג הטוב ביותר בגבולות, במסגרת ההחזר.";
    }
    const broken = boundsBroken(p.rows, bounds);
    if (broken.length) {
      p.status = "unavailable";
      p.note = `אין תמהיל בגבולות שנקבעו שעומד בכל הכללים יחד. הקרוב ביותר: ${broken
        .map((b) => `${TRACK_SHORT[b.track]} ${pct(b.share)} מול ${b.side === "min" ? "לפחות" : "עד"} ${pct(b.bound)}`)
        .join(", ")}.`;
      continue;
    }
    const { total, on } = propertyShares(p.rows);
    if (!(total > 0)) continue;
    const past: string[] = [];
    for (const t of SHARE_TRACKS) {
      const share = on[t] / total;
      if (boundMin(bounds, t) > 0 && share > trackCap(todayBal > 0 ? todayOn(t) / todayBal : 0) + 0.005) past.push(`${TRACK_SHORT[t]} ${pct(share)}, מעל שני שלישים`);
    }
    const linked = (on.kz + on.mz) / total;
    if (linkedMin(bounds) > 0 && linked > Math.max(LINKED_MAX, ctx.base.linkedToday) + 0.005) past.push(`צמוד מדד ${pct(linked)}, מעל שליש`);
    if (past.length)
      p.caveats.push(`הגבולות שנקבעו מעבירים את התמהיל מעבר למה שהמנוע מציע בעצמו (${past.join("; ")}). בתרחישי הלחץ ההחזר זז יותר, כפי שמראה "אם הכלכלה תשתנה".`);
  }
}

/**
 * The recommendation: a first pick, and then the best value beside it (betterValue). The first pick is the first
 * offered goal that does not cost more than the
 * reference in the forecast (beyond the neutral residue), in the order מאוזן →
 * savings → stability → years → consolidation. A goal that buys something at a
 * price (the lowest payment, a consolidation or a stability that costs) is
 * recommended only when the advisor's inputs ask for it: a budget typed below
 * today's payment asks for relief (מאוזן, else the lowest payment). Otherwise
 * nothing is recommended and the sheet shows no badge. Audit S3: in 37 corpus
 * builds the recommendation was the lowest payment at +₪24k…+₪365k while
 * another offered goal saved money (L14: +₪248,298 while years saved ₪67,658);
 * in the back-test all 23 payment fallbacks cost more than keeping (mean +₪249,347).
 */
function recommendationOf(ctx: Ctx, all: Proposal[]): GoalId | null {
  // (מומלץ is never said of a mix whose lender or bank hardly takes such clients. Such a mix is still on the sheet.)
  // (The badge alone. Inside, the joint build's own pick is the balanced combined line, and that is a mix, not a badge.)
  const marked = ctx.input.scope !== "all" && markedOf(ctx);
  const proposals0 = marked ? all.filter((p) => p.status !== "ok" || doubtOf(p, marked) < 2) : all;
  const first = firstPick(ctx, proposals0);
  // (The joint build's recommendation is מחזור ואיחוד מאוזן, which is that first pick by name.)
  return first && ctx.input.scope !== "all" ? betterValue(ctx, proposals0, first) : first;
}

/**
 * THE BEST OF EACH PRODUCT (owner, 2026-12-22: three products on the sheet, מחזור, איחוד and both, each opening on its best
 * solution): the recommendation where it is one of the product's lines, else the product's own first pick by the same
 * rules, else the best value of what it offers (the payment, and what it pays above the reference at RELIEF_PRICE_MAX a
 * shekel). `lead` is the line the sheet opens on: the recommendation, else the best value of the three.
 */
function topsOf(ctx: Ctx, proposals: Proposal[], recommended: GoalId | null): Pick<AutoMixResult, "best" | "lead"> {
  const worth = (p: Proposal) => p.metrics.monthly + (p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0) / RELIEF_PRICE_MAX;
  const top = (ps: Proposal[]) => ps.reduce<Proposal | null>((b, p) => (!b || worth(p) < worth(b) ? p : b), null);
  const live = proposals.filter((p) => p.status === "ok" && !p.sameAs);
  const best: NonNullable<AutoMixResult["best"]> = {};
  for (const tab of ["refi", "consolidate", "together"] as const) {
    const mine = live.filter((p) => tabOf(p, proposals) === tab);
    if (!mine.length) continue;
    best[tab] = mine.some((p) => p.goal === recommended) ? recommended! : firstPick(ctx, mine) ?? top(mine)!.goal;
  }
  const bests = live.filter((p) => Object.values(best).includes(p.goal));
  return { best, lead: recommended ?? top(bests)?.goal ?? null };
}

/**
 * Where no lender gives the money beside the mortgage (Ctx.ref.unwritten), a line with no mix says so in those words, and
 * not that "no mix meets all the rules": what stops it is the money, and where a deal that gives it is on the sheet.
 */
function sayUnwritten(ctx: Ctx, proposals: Proposal[]): void {
  const both = proposals.some((p) => p.section === "together" && p.status === "ok");
  // (A deal that does give it beside the mortgage, the loans repaid: then that is not what stopped this line.)
  const beside = proposals.some((p) => p.section === "consolidate" && p.status === "ok");
  const alone = proposals.some((p) => p.section === "refi" && p.status === "ok");
  const loans = ctx.debts.some((d) => d.group === "loan" && !d.due);
  const typed = ctx.input.profile.budget;
  const cap = typed && typed > 0 ? typed : ctx.ref.monthly;
  const at = both ? ' בעסקה אחת שפורעת גם את המשכנתא וגם את ההלוואות יש הצעה, תחת "מחזור ואיחוד".' : "";
  for (const p of proposals) {
    if (p.status !== "unavailable" || !/^אין תמהיל שעומד בכל הכללים/.test(p.note ?? "")) continue;
    if (p.section === "refi" && !alone) p.note = `אין מחזור של המשכנתא לבדה שנותן את הסכום הנוסף בהחזר כולל של עד ${nis(cap)} בחודש${loans ? ", לצד ההלוואות הקיימות" : ""}.${at}`;
    if (p.section === "consolidate" && !beside) p.note = `באיחוד המשכנתא נשארת כמות שהיא, ${ctx.ref.unwritten?.costly ? "והלוואה על הסכום הנוסף לצידה יקרה ביחס לסכום, בגלל העלויות החד־פעמיות" : "ואף מלווה לא ייתן לצידה את הסכום הנוסף"}.${at}`;
  }
}

/**
 * חיסכון בהחזר יציב, set out beside each saving line that carries it (fairSaving, separate): only where it still beats
 * the saving as that line stands, and is no other line's mix (that line says it already). Its first words are what it
 * gives and what it costs against the saving.
 */
function steadyLines(ctx: Ctx, proposals: Proposal[]): void {
  for (const [from, goal] of [["savings", "steady"], ["togetherSavings", "togetherSteady"]] as [GoalId, GoalId][]) {
    const at = proposals.findIndex((p) => p.goal === from && p.status === "ok");
    const own = proposals[at];
    const t = own?.twin;
    if (!t || t.status !== "ok" || proposals.some((p) => p.status === "ok" && sameMix(p, t))) continue;
    const f = fairOf(ctx, [own, t]);
    if (!fairlyBeats(ctx, f.offers[1], f.offers[0], lambdaOf(ctx, "savings"))) continue;
    // (What its name promises: its payment rises less than the saving's, in the forecast and in the worst economy.)
    const climb = (x: Fair, p: Proposal) => x.rise - p.metrics.monthly;
    if (climb(f.offers[1], t) > climb(f.offers[0], own) - 1 || f.offers[1].rise > f.offers[0].rise || f.offers[1].peak > f.offers[0].peak) continue;
    const early = (rows: ImportedLoan[]) => sum(legsOf(rows, ctx.f, ECON[0], lumpMonth).flatMap((l) => l.pay.slice(0, 120)));
    const first = early(own.rows) - early(t.rows);
    const more = (t.stress[0]?.totalPaid ?? 0) - (own.stress[0]?.totalPaid ?? 0);
    const all = Math.abs(more) <= MATERIAL.neutral(ctx.ref.paid) ? "כמעט אותו סכום" : `${nis(Math.abs(more))} ${more > 0 ? "יותר" : "פחות"}`;
    const why = `לעומת "${LABEL[from]}": ${Math.abs(first) >= 1000 ? `בעשר השנים הראשונות משלמים כאן ${nis(Math.abs(first))} ${first > 0 ? "פחות" : "יותר"}, ובסך הכול ${all}` : `בסך הכול משלמים כאן ${all}`}. כשמשלמים בשניהם אותו סכום (${sumWords(f.floor, f.top(0, 1))}) ומפנים את ההפרש לפירעון מוקדם, משלמים כאן ${nis(f.offers[0].race[0] - f.offers[1].race[0])} פחות מאשר שם, לפי התחזית (לפני עמלות פירעון מוקדם).`;
    proposals.splice(at + 1, 0, { ...t, goal, label: LABEL[goal], tagline: TAGLINE[goal], section: SECTION[goal], basis: "savings", sameAs: undefined, twin: undefined, reasons: withLead(t.reasons, why), caveats: t.caveats.slice(), checks: t.checks.slice() });
  }
}

/**
 * RECOMMENDED BY VALUE, NOT BY ORDER (owner, 2026-12-21). מאוזן came first whatever stood beside it: in 29 of 62 real
 * files another line was cheaper at an equal payment, in present value, for a client who leaves after ten years and in
 * the worst economy, all within today's payment. Such a line takes the recommendation. What it gives up is relief, so
 * it may pay at most RELIEF_NOW of today's payment more than the first pick (a larger relief is what the client came
 * for, and is not traded for a saving here), and must be cheaper at an equal payment by at least RELIEF_MONTHS of the
 * relief it gives up. (Present value and the ten-year position only guard: paying more each month improves both by
 * itself where new money costs more than the discount rate.) The first pick keeps its place unless all of it holds.
 */
const RELIEF_MONTHS = 24;
const VALUE_GOALS: GoalId[] = ["balanced", "savings", "stable", "years", "consolidate", "consolidateSavings", "together", "togetherSavings", "steady", "togetherSteady"];
function betterValue(ctx: Ctx, proposals: Proposal[], first: GoalId): GoalId {
  const inc = proposals.find((p) => p.goal === first)!;
  if (!ctx.input.forecastOn || ctx.ref.due > 0 || !VALUE_GOALS.includes(first)) return first;
  const typed = ctx.input.profile.budget;
  const roof = Math.min(typed && typed > 0 ? typed : Infinity, Math.max(ctx.ref.monthly, inc.metrics.monthly), inc.metrics.monthly + RELIEF_NOW * ctx.ref.monthly) + 0.5;
  const neutral = MATERIAL.neutral(ctx.ref.paid);
  const rivals = proposals.filter(
    (p) =>
      // (Nor one that keeps a balloon the other repays: at an equal payment the two do not owe the same.)
      p !== inc && p.status === "ok" && !p.sameAs && VALUE_GOALS.includes(p.goal) && !p.rows.some((r) => lumpMonth(r) && !inc.rows.some((q) => q.id === r.id)) && p.basis !== "payment" && (!p.pace || p.pace.sound) && p.metrics.monthly <= roof &&
      (p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0) <= neutral
  );
  if (!rivals.length) return first;
  const f = fairOf(ctx, [inc, ...rivals]);
  const worst = (x: Fair) => Math.max(...x.race);
  const at = f.offers.reduce((b, x, i) => {
    const from = f.offers[0];
    const gain = from.race[0] - x.race[0];
    const price = Math.max(MATERIAL.cost(todayCostOf(ctx)), i ? RELIEF_MONTHS * (rivals[i - 1].metrics.monthly - inc.metrics.monthly) : 0);
    const wins = i > 0 && gain >= price && fairlyHolds(ctx, x, from) && worst(x) <= worst(from) + neutral;
    return wins && (!b || fairCost(x, LAMBDA.balanced) < fairCost(f.offers[b], LAMBDA.balanced)) ? i : b;
  }, 0);
  if (!at) return first;
  const p = rivals[at - 1];
  const [x, from] = [f.offers[at], f.offers[0]];
  const more = p.metrics.monthly - inc.metrics.monthly;
  // (What is said is what holds: a reading that is only no worse is not named.)
  const also = [worst(x) < worst(from) - 1 && "בתרחיש הגרוע", x.ten < from.ten - 1 && "למי שיפרע הכול בעוד עשר שנים"].filter(Boolean).map((w) => `גם ${w}`);
  const dearer = (p.stress[0]?.totalPaid ?? 0) - (inc.stress[0]?.totalPaid ?? 0);
  p.reasons = withLead(
    p.reasons,
    `מומלץ על פני "${inc.label}"${more > 0.5 ? `, שבו ההחזר נמוך ב-${nis(more)} בחודש` : ""}: כשמשלמים בשניהם אותו סכום (${sumWords(f.floor, f.top(0, at))}), התמהיל הזה עולה ${nis(from.race[0] - x.race[0])} פחות בתחזית${also.length ? `, והוא עדיף ${also.join(" ו")}` : ""}.${dearer > neutral ? ` בסך הכול הוא משלם ${nis(dearer)} יותר.` : ""}`
  );
  return p.goal;
}

function firstPick(ctx: Ctx, proposals0: Proposal[]): GoalId | null {
  const proposals = proposals0.filter((p) => !p.pace || p.pace.sound);
  const neutral = MATERIAL.neutral(ctx.ref.paid);
  const offered = (g: GoalId) => proposals.find((p) => p.goal === g && p.status === "ok" && !p.sameAs);
  const costsNoMoreThanRef = (p: Proposal) => (p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0) <= neutral;
  let pick: GoalId | null = null;
  for (const g of ["balanced", "savings", "stable", "years", "consolidate", "consolidateSavings", "consolidateNonbank", "togetherSavings"] as GoalId[]) {
    const p = offered(g);
    if (p && costsNoMoreThanRef(p)) {
      pick = g;
      break;
    }
  }
  // מחזור ואיחוד יחד is recommended when it does no worse in the forecast than the reference and is worth more
  // than the מחזור alone: its relief and saving priced together (RELIEF_PRICE_MAX per shekel a month).
  const both = offered("together");
  if (both && costsNoMoreThanRef(both)) {
    const worth = (p: Proposal) => p.metrics.monthly + (p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0) / RELIEF_PRICE_MAX;
    const alone = pick ? offered(pick) : undefined;
    if (!alone || worth(both) < worth(alone) - 1) return "together";
  }
  if (pick) return pick;
  const typed = ctx.input.profile.budget;
  if (typed && typed > 0 && typed < ctx.ref.monthly - 0.5) for (const g of ["balanced", "payment"] as GoalId[]) if (offered(g)) return g;
  return null;
}

/**
 * THE SAME PAYMENT ON TODAY'S LOANS (Proposal.pace). An offer's total is read against today's loans paid as they are
 * scheduled, and there the payment falls each time a loan ends: an offer that holds it high for years pays less in
 * total even at dearer money, and read as a saving (2026-12-18, a new file: ₪11,465 a month, half of it a loan with 9
 * months left; the recommended refinance took 1.55–4.15% loans to 7.7–9.7%, "saved" ₪585k and cost ₪277k more than the
 * same money paid on today's loans). So the two are raced: every month both households pay the same sum, the highest
 * of the two schedules and of month one today, whatever is left after the instalments prepays the dearest loan, until
 * each is free. `diff` = what the offer pays more (+) or less (−) in all; the fees of prepaying today's loans are left
 * out, so a small difference is no verdict (MATERIAL.cost).
 *   worse — the offer pays materially more than that: never "הכי חוסך", and the line says so.
 *   sound — fit to be recommended: not worse, or bought for a relief that is real: a tenth of today's payment at once
 *   (RELIEF_NOW), or on average over the next five years what the payment goal calls material.
 * The lowest-payment lines are left out: they buy relief now and say its price (owner, 2026-12-18).
 */
const RELIEF_NOW = 0.1;
function paceOn(ctx: Ctx, p: Proposal): void {
  if (p.status !== "ok" || ctx.ref.due > 0 || p.section === "cash" || (LOWEST_LINES as string[]).includes(p.goal) || p.basis === "payment") return;
  const today = legsOf(ctx.input.master, ctx.f, ECON[0], lumpMonth);
  const offer = legsOf(p.rows, ctx.f, ECON[0], lumpMonth);
  const H = Math.max(lengthOf(today), lengthOf(offer));
  const a = regularOf(today, H);
  const b = regularOf(offer, H);
  const floor = Math.max(ctx.today.metrics.monthly, p.metrics.monthly);
  const stream = streamOf(floor, [a, b]);
  const keep = raceOf(today, stream);
  const move = raceOf(offer, stream);
  const diff = Math.round(move.total) - Math.round(keep.total);
  const five = Math.min(60, H);
  const lasting = five ? sum(a.slice(0, five).map((x, m) => x - b[m])) / five : 0;
  const worse = diff > MATERIAL.cost(todayCostOf(ctx));
  const now = ctx.ref.monthly - p.metrics.monthly;
  p.pace = { payment: Math.round(floor), keep: Math.round(keep.total), offer: Math.round(move.total), diff, months: keep.months, lasting: Math.round(lasting), worse, sound: !worse || now >= RELIEF_NOW * ctx.ref.monthly || lasting >= MATERIAL.monthly(ctx.ref.monthly) };
  if (worse && (p.stress[0]?.totalPaid ?? 0) < (p.stress[0]?.todayTotalPaid ?? 0))
    // (First, but after what the line is built past: the override's own caveat leads every line.)
    p.caveats.splice(
      p.caveats.filter((c) => c.startsWith("נבנה למרות")).length,
      0,
      `החיסכון כאן בא מהחזר שנשאר גבוה לאורך זמן, ולא מכסף זול יותר. מי שימשיך לשלם ${nis(floor)} בחודש על ההלוואות של היום, ויפנה כל סכום שמתפנה לפירעון ההלוואה היקרה ביותר, ישלם כ-${nis(diff)} פחות מאשר בתמהיל הזה ויסיים בעוד ${yrs(keep.months)} (לפני עמלות פירעון מוקדם על ההלוואות של היום).`
    );
}

/**
 * The offer that saves the most, when it is not the recommendation and saves
 * materially more than it: a second badge on the sheet ("הכי חוסך"), so a
 * mix that pays for a much larger saving with a higher payment is shown as the
 * good option it is beside the recommended one (owner, 2026-11-28: מאוזן is
 * recommended at ₪23,206 of saving while קיצור שנים saves ₪215,438 and ends
 * 1.5 years sooner for ₪621 a month more; "מאוזן is also okay but קיצור שנים
 * is also good"). Same bar as the recommendation: offered, no dearer than the
 * reference in the forecast, within a budget the advisor typed.
 */
function mostSavingOf(ctx: Ctx, proposals: Proposal[], recommended: GoalId | null): GoalId | null {
  const neutral = MATERIAL.neutral(ctx.ref.paid);
  const typed = ctx.input.profile.budget;
  const cap = typed && typed > 0 ? typed + 0.5 : Infinity;
  const extra = (p: Proposal) => (p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0);
  // (The lowest-payment lines of every product buy relief, not saving.)
  const ok = proposals.filter((p) => p.status === "ok" && !p.sameAs && p.goal !== "payment" && p.goal !== "consolidatePayment" && p.goal !== "togetherPayment" && p.goal !== "refiNonbank" && extra(p) <= neutral && p.metrics.monthly <= cap && !p.pace?.worse);
  const best = ok.reduce<Proposal | null>((b, p) => (!b || extra(p) < extra(b) ? p : b), null);
  if (!best || best.goal === recommended) return null;
  const rec = ok.find((p) => p.goal === recommended);
  const margin = MATERIAL.cost(todayCostOf(ctx));
  return !rec || extra(best) < extra(rec) - margin ? best.goal : null;
}

/**
 * WHAT WOULD OPEN IT, for a mortgage nothing can improve inside today's payment
 * because some of it is a bullet or a balloon: the client pays interest only,
 * so ANY refinance into regular payments raises the payment, and every goal
 * held to it reads "no-gain". The sheet then said only that "a change in the
 * client's data could change the picture" (owner, 2026-11-28, Gonen, four
 * Leumi bullets: "is this correct? can't we optimize anything at all?"). The
 * savings goal is solved at a few budgets above today's, and the lowest that
 * gives an offer is returned with what it saves; the advisor decides whether
 * the client can carry it. Only when no budget was typed and nothing is
 * offered: a probe at most four savings-only solves.
 */
/*
 * 2026-12-02 (owner: "the absolute best offers based on the customer's situation"): not only bullets, and
 * not only with no budget typed. Whenever the savings goal has no offer, the probe asks what opens one: a
 * few budgets above today's payment (or above the typed budget), the payment-to-income cap set aside, and
 * says the income the saving needs when the typed income is what holds it (גונן: housing already 54% of
 * ₪12,000; rolling the 5.4% CPI-linked bullets into an unlinked balloon saves ~₪242k at about ₪15,400).
 */
const UNLOCK_STEPS = [1.1, 1.25, 1.5, 1.75, 2];
/**
 * THE SEPARATION OF מחזור AND איחוד הלוואות (owner, 2026-12-02: "significant separation between איחוד הלוואות
 * and מחזור"; "איחוד הלוואות … usually חוץ בנקאי"). They are two products: מחזור refinances the mortgage at
 * its bank, under 329; איחוד folds consumer loans into home-secured money, at the bank (כל מטרה, under 329)
 * or behind the bank mortgage at a non-bank lender (329 does not bind it: the payment-to-income ratio and
 * LTV that stop the bank are the lender's own policy). So the מחזור goals move the mortgage only (prepare,
 * loansAllowed), איחוד is solved as each product, and the two together are a third answer:
 *   איחוד חוץ בנקאי  the consolidation goal at the client's non-bank grade, priced at a named lender of the
 *                     office's table (tiers.ts NONBANK_LENDERS);
 *   מחזור ואיחוד יחד the better, by the payment value test (RELIEF_PRICE_MAX), of one bank deal (the
 *                     recommended מחזור goal solved with the loans in it: the build before the separation, so
 *                     nothing it found is lost) and two lenders (that מחזור at the bank, the non-bank
 *                     איחוד behind it). Shown when it moves both a mortgage row and a loan.
 */
/** The nested builds separate() asks for that a helper can work out beside it: built in one place, so both ask the same. */
/** The least share of the income any lender of the book holds a client's payments to (סיקסט, קרדיטו). */
const LEAST_PTI = 0.4;
const NONBANK_CONS = (input: AutoMixInput, override: boolean): AutoMixInput => ({ ...input, goals: ["consolidate"], profile: { ...input.profile, tier: "nonbank", override }, lenderAlts: true });
const NONBANK_LOANS = (input: AutoMixInput, override: boolean, goals: GoalId[]): AutoMixInput => ({ ...input, goals, scope: "loans", profile: { ...input.profile, tier: "nonbank", override }, lenderAlts: true });
const JOINT = (input: AutoMixInput, low: boolean): AutoMixInput => ({ ...input, goals: low ? ["payment"] : undefined, scope: "all", ...(low ? {} : { fair: true }) });
/** A helper's nested builds, under the same conditions separate() asks for them. */
function askPart(part: HelperPart, input: AutoMixInput, ctx: Ctx): void {
  if (input.goals || input.bounds || input.profile.consolidate === false || !ctx.debts.some((d) => d.group === "loan" && !d.lock && !d.due) || consolidationNeeds(input.profile).length) return;
  if (!(input.profile.propertyValue && input.profile.propertyValue > 0) || ctx.pricing.tier.tier === "nonbank") return;
  const override = !!input.profile.override && ctx.reliefFirst;
  if (part === "joint") {
    if (ctx.debts.some((d) => d.group === "mortgage" && !d.lock)) buildAutoMix(JOINT(input, false));
  } else if (input.profile.tier === "auto") {
    buildAutoMix(NONBANK_LOANS(input, override, ["payment", "savings"]));
    buildAutoMix(NONBANK_CONS(input, override));
  }
}

/** Is this deal of the lien the advisor asked for (AutoMixInput.liens)? One of two lenders stands on both. */
const lienFits = (input: AutoMixInput, p: Pick<Proposal, "structure" | "twoLenders" | "onFreeProperty">): boolean => {
  if (!input.liens) return true;
  const second = p.structure === "secondLien";
  return input.liens === "first" ? !second : second && !p.twoLenders;
};
/** A line of the other lien, taken off with the reason. */
const NOT_THIS_LIEN = (input: AutoMixInput, p: Proposal): string =>
  input.liens === "second" ? (p.section === "refi" ? "מחזור משכנתא הוא תמיד בדרגה ראשונה." : "אין הצעה כזו בדרגה שנייה בלבד.") : "אין הצעה כזו בדרגה ראשונה בלבד.";

function separate(input: AutoMixInput, ctx: Ctx, proposals: Proposal[]): void {
  const marked = signsOf(input.analysis).length > 0;
  const loansHere = ctx.debts.some((d) => d.group === "loan" && !d.lock && !d.due);
  // A request for more money is raised here too: at the bank beside the mortgage, or behind it at a non-bank lender.
  const cashHere = ctx.debts.some((d) => d.due?.kind === "cash");
  // (A client with no consumer loans: גיוס הסכום is the request's own line, every route in it; this section has
  // nothing to consolidate.)
  if (!loansHere || input.profile.consolidate === false) return;
  // THE CLIENT'S OWN THREE FACTS FIRST (consolidationNeeds): without them there is no איחוד to show, and the section is
  // one line that says which are missing.
  const needs = consolidationNeeds(input.profile);
  if (needs.length) {
    const at = proposals.findIndex((p) => p.goal === "consolidate");
    if (at >= 0) proposals.splice(at, 1);
    if (ctx.lowest) return;
    const words = needs.map((x) => NEED_WORDS[x]);
    proposals.push({
      ...proposalOf(ctx, "consolidate", { plan: { ok: false, status: "needs", refinance: [], amounts: {}, objective: NaN, setupHousing: 0, setupAp: 0 } }),
      status: "unavailable",
      label: "איחוד הלוואות",
      section: "consolidate",
      sameAs: undefined,
      // (Under the override every line leads with what it would be built past, this one too.)
      caveats: (proposals.find((x) => x.caveats.some((c) => c.startsWith("נבנה למרות")))?.caveats ?? []).filter((c) => c.startsWith("נבנה למרות")),
      note: `איחוד הלוואות מחושב לפי שווי הנכס, ההכנסה נטו וגיל הלווה. ${needs.length === 1 ? "חסר" : "חסרים"}: ${words.length > 1 ? `${words.slice(0, -1).join(", ")} ו${words[words.length - 1]}` : words[0]}.`,
    });
    return;
  }
  // (A value typed only for the client's other, mortgage-free property: the איחוד is built against that one alone.)
  const homeOk = !!input.profile.propertyValue && input.profile.propertyValue > 0;
  // The line's own explanation leads its reasons (the caveats lead with what the override and the blocks say).
  // The override builds past the CLIENT'S blocks; on a clean file it changes nothing, so the nested builds of
  // other lender kinds carry it only where this file has blocks (Ctx.reliefFirst).
  const override = !!input.profile.override && ctx.reliefFirst;
  const loans = ctx.debts.filter((d) => d.group === "loan" && !d.lock && !d.due);
  const loansText = `${loans.length === 1 ? "הלוואה צרכנית אחת" : `${loans.length} הלוואות צרכניות`} בסך ${nis(sum(loans.map((d) => d.balance)))}`;
  const relabel = (p: Proposal, goal: GoalId, lead?: string): Proposal => ({ ...p, goal, label: LABEL[goal], tagline: TAGLINE[goal], section: SECTION[goal], sameAs: undefined, ...(lead ? { reasons: withLead(p.reasons, lead) } : {}) });
  // Every line is measured against the one reference (today, or today and the debt due now cleared).
  const fP = (p: Proposal) => (p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0);
  const neutral = MATERIAL.neutral(ctx.ref.paid);
  const relief = (p: Proposal) => ctx.ref.monthly - p.metrics.monthly;
  /** The payment goal's measure (payValue): month one, and what it pays above the reference at ₪360 per ₪1 of relief. */
  const payWorth = (p: Proposal) => p.metrics.monthly + Math.max(0, fP(p)) / payPrice(ctx);
  // The pass behind the lowest-payment lines (AutoMixInput.lowest) builds those lines only.
  const low = ctx.lowest;
  const GOALS: Cand["goal"][] = low ? ["payment"] : ["consolidate", "payment", "savings"];
  const SOLVED: Cand["goal"][] = low ? ["payment"] : ["payment", "savings"];
  /** The savings goal's measure (its λ): the forecast's total paid and the worst economy's, 3 to 1. */
  const savJ = (p: Proposal) => (p.stress.length ? (1 - LAMBDA.savings) * p.stress[0].totalPaid + LAMBDA.savings * Math.max(...p.stress.map((x) => x.totalPaid)) : Infinity);
  const monthlyMargin = MATERIAL.monthly(ctx.ref.monthly);
  // The household's cost bar for the combined lines; the איחוד lines' own is the loans' (todayCostOf, scope "loans").
  const costMargin = MATERIAL.cost(todayCostOf(ctx));
  const loansMargin = MATERIAL.cost(todayCostOf({ ...ctx, input: { ...ctx.input, scope: "loans" } }));
  const free = input.profile.freeProperty;
  const bankTier = ctx.pricing.tier.tier !== "nonbank";
  const auto = input.profile.tier === "auto";

  /*
   * THE איחוד LINES (owner, 2026-12-10: "the absolute best possible path against a client with a property …
   * the best options to reduce the החזר חודשי and other best-in-class options … against banks and חוץ בנקאי as
   * well"). Three goals, each solved at every lender that would write it against a property the client owns,
   * and each line at the lender that does best on that goal:
   *   איחוד מאוזן            the most relief that costs nothing more (solveConsolidate, as before);
   *   איחוד, החזר חודשי נמוך  the payment goal with the mortgage held (scope "loans"): the lowest payment
   *                          worth its price, ₪360 per ₪1 of relief at most;
   *   איחוד, חיסכון מקסימלי  the savings goal with the mortgage held: no higher a payment, the least paid,
   *                          the dear loans folded on the terms the payment allows, the cheap ones kept.
   * The lenders: the bank that holds the mortgage (כל מטרה, 329 binds: 50% of the home, 70% when the part above
   * is at most ₪200,000), a non-bank lender of the office's table behind the bank mortgage (its own LTV and
   * price), and on the client's other, mortgage-free property a first lien at the bank or a non-bank lender.
   * The home's bank is the incumbent: another lender replaces it on a goal only when it is materially better
   * on that goal's own measure (the structures' rule in buildIn, beatsMaterially).
   */
  type Kind = "bank" | "nonbank";
  type Cand = { goal: "consolidate" | "payment" | "savings"; p: Proposal; kind: Kind; onFree: boolean; split?: boolean };
  const cands: Cand[] = [];
  // (An answer no lender of the book gives never stands against one that somebody does: chosen, it was taken off the sheet at
  // the end, and the real offer it had beaten with it.)
  // At every depth: the lowest-payment lines are built one level in.
  const real = (p: Proposal): Proposal => (p.status === "ok" && !someoneGives(p) ? { ...p, status: "unavailable", note: NOBODY } : p);
  const take = (r: AutoMixResult | null, kind: Kind, goals: Cand["goal"][], lift?: (p: Proposal) => Proposal) => {
    if (!r?.ok) return;
    for (const g of goals) {
      const p = r.proposals.find((x) => x.goal === g);
      if (p) cands.push({ goal: g, p: real(lift && p.status === "ok" ? lift(p) : p), kind, onFree: !!lift });
    }
  };
  const ownKind: Kind = bankTier ? "bank" : "nonbank";
  const mainCons = homeOk ? proposals.find((p) => p.goal === "consolidate") : undefined;
  if (mainCons) cands.push({ goal: "consolidate", p: real(mainCons), kind: ownKind, onFree: false });
  // The client's own lender kind: the payment and savings goals with the mortgage held.
  if (homeOk) take(buildAutoMix({ ...input, goals: SOLVED, scope: "loans" }), ownKind, SOLVED);
  // A non-bank lender behind the bank mortgage, beside a bank client (a lender kind the advisor fixed is respected).
  // מאוזן is solved on its own, as the build before solved it: solved beside the payment and savings goals, the
  // polish across them moved it (r01+r02 at 65% LTV: ₪1,724 a month for ₪100,232 became ₪3,444 for ₪771,025).
  if (homeOk && bankTier && auto) {
    if (!low) take(askedOf("nonbank", NONBANK_CONS(input, override)), "nonbank", ["consolidate"]);
    take(askedOf("nonbank", NONBANK_LOANS(input, override, SOLVED)), "nonbank", SOLVED);
  }
  // AGAINST THE CLIENT'S OTHER, MORTGAGE-FREE PROPERTY (ClientProfile.freeProperty): the same goals on a first
  // lien there, solved on the loans alone with that property's value; the mortgage rows stand as they are.
  // The share of the income still counts the mortgage: M + C ≤ p × I, at the lender's own p and never past half (halfIncome:
  // the line is held to that below), so the loans-only solve is told what is paid beside it (AutoMixInput.paidBeside). A typed
  // budget is the household's, so the loans get what the mortgage leaves.
  if (free && free > 0) {
    const mortRows = input.master.filter((l) => l.group === "mortgage");
    const loansOnly = input.master.filter((l) => l.group !== "mortgage");
    const mortMonthly = mortRows.length ? bookOf(owedOnly(mortRows), ctx.input, ctx.f).metrics.monthly : 0;
    // (Where money is asked for, the loans-only build prices it on its own property, so its reference is not the household's
    // less the mortgage: it gets the household's payment, or its saving came out ₪52 over it and was lost. Review, 2026-12-20.)
    const budget = input.profile.budget && input.profile.budget > 0 ? Math.max(1, input.profile.budget - mortMonthly) : null;
    const held = budget ?? ((input.profile.cashOut ?? 0) > 0 ? Math.max(1, ctx.budget - mortMonthly) : null);
    const kinds: { kind: Kind; tier: ClientProfile["tier"] }[] = [
      ...(bankTier ? [{ kind: "bank" as Kind, tier: ctx.pricing.tier.tier as ClientProfile["tier"] }] : []),
      ...(auto || input.profile.tier === "nonbank" ? [{ kind: "nonbank" as Kind, tier: "nonbank" as ClientProfile["tier"] }] : []),
    ];
    for (const k of kinds) {
      const profile = { ...input.profile, propertyValue: free, freeProperty: null, budget, tier: k.tier, override };
      const alone = { ...input, master: loansOnly, paidBeside: mortMonthly - otherPays(input, mortRows), ...(input.co ? { co: null } : {}), halfIncome: true as const };
      const lift = (p: Proposal): Proposal => ({ ...liftOf(ctx, p, mortRows, proposals), onFreeProperty: true, structure: k.kind === "nonbank" ? "firstLien" : "bank" });
      // (מאוזן on its own, as above.)
      if (!low) take(buildAutoMix({ ...alone, goals: ["consolidate"], profile }), k.kind, ["consolidate"], lift);
      take(buildAutoMix({ ...alone, goals: SOLVED, scope: "loans", profile: { ...profile, budget: held } }), k.kind, SOLVED, lift);
    }
  }
  /*
   * THE SPLIT: the bank takes what its rules allow, a non-bank lender behind it the dear loans that are left.
   * The bank's כל מטרה money stops at 329's line (half the home, 70% when the part above is at most ₪200,000,
   * the payment-to-income cap, the ₪40,000 floor); a household with more consumer debt than that room keeps
   * paying 8–15% on the rest. Each goal's bank answer that leaves a loan dearer than the cheapest second-lien
   * price in the office's table is solved on: the same goal at a non-bank lender, on the loans the bank left,
   * with the bank's new money standing beside the mortgage on the first lien (its own solve holds it), and the
   * two read as one line. A saving is held to the household's budget; relief and מאוזן to the bank part's payment.
   */
  // (One lien alone: the answers of the other never stand against these. AutoMixInput.liens.)
  if (input.liens) {
    const mortgaged = ctx.debts.some((d) => d.group === "mortgage" && d.balance > 0);
    const lienOf = (c: Cand) => (c.onFree || c.kind === "bank" || c.p.structure === "firstLien" || (!c.p.structure && !mortgaged) ? "first" : "second");
    cands.splice(0, cands.length, ...cands.filter((c) => lienOf(c) === input.liens));
  }
  const secondFloor = Math.min(...NONBANK_LENDERS.tracks.filter((t) => t.lien === "second").map((t) => lenderRate(t, "A")));
  // (A loan cheaper than any second lien is left out of a split, except on the lowest-payment lines: a short cheap loan
  // spread over a long second lien relieves the payment most of all, and the solve decides.)
  const leftWorth = (d: Debt) => low || d.rate > secondFloor;
  if (!input.liens && homeOk && bankTier && auto && ctx.debts.some((d) => d.group === "mortgage" && !d.forced))
    for (const goal of GOALS) {
      const b = cands.find((c) => c.goal === goal && c.kind === "bank" && !c.onFree && c.p.status === "ok");
      if (!b) continue;
      const moved = new Set(b.p.moves.filter((m) => m.action !== "keep").map((m) => m.id));
      if (!loans.some((d) => !moved.has(d.id) && leftWorth(d))) continue;
      const sp = splitOf(ctx, input, b.p, goal, override);
      if (sp) cands.push({ goal, p: real(sp), kind: "nonbank", onFree: false, split: true });
    }
  // An איחוד folds a loan by choice: a line that only clears debt due now is the reference, not a consolidation
  // (fuzz 2027 Z220, under the override: the lowest payment was the reference itself, ₪0 of relief).
  // (The client's request for more money is no debt due now: raising it behind the mortgage is this section's offer.)
  for (const c of cands) if (c.p.status === "ok" && !c.p.moves.some((m) => m.action !== "keep" && m.group === "loan" && (!m.due || m.id === CASH_ID))) c.p = { ...c.p, status: "no-gain", note: "אין הלוואה צרכנית שכדאי לאחד, מעבר לחוב שעומד לפירעון." };
  // With debt due now, the household's yardstick is the cheapest way to clear it (buildIn's one reference): an איחוד
  // that leaves a higher payment than that is no offer, and the lowest-payment one must lower it (fuzz seed 23 Z29:
  // at 71 a senior product clears ₪1.88M for ₪39,063 a month, and an איחוד that held the mortgage stood at ₪53,284).
  if (ctx.ref.due > 0)
    for (const c of cands)
      if (c.p.status === "ok" && (c.goal === "payment" && !cashHere ? relief(c.p) <= 0.5 : c.goal === "consolidate" || c.goal === "payment" ? relief(c.p) < -0.5 : false))
        c.p = { ...c.p, status: "no-gain", note: `ההחזר ${nis(c.p.metrics.monthly)} ${relief(c.p) < -0.5 ? "גבוה מ" : "אינו נמוך מ"}-${nis(ctx.ref.monthly)}, ${wayWord(ctx)} לסלק את החוב שעומד לפירעון.` };
  const costsNoMore = (p: Proposal) => fP(p) <= neutral;
  /** On the lowest-payment lines: the lower month one, and between payments within the tie (SLIVER_GIVE) the cheaper. */
  const lowerPay = (x: Proposal, inc: Proposal, margin: number): boolean => {
    const d = inc.metrics.monthly - x.metrics.monthly;
    return margin === 0 && Math.abs(d) <= SLIVER_GIVE.monthly(ctx.ref.monthly) ? fP(x) < fP(inc) - 1 : d > margin;
  };
  /** Does x beat the incumbent on the goal's own measure, materially (against the bank) or plainly (`plain`, between the others)? */
  const beats = (goal: Cand["goal"], x: Proposal, inc: Proposal, plain = false): boolean => {
    const [mm, lm] = plain ? [0, 0] : [monthlyMargin, loansMargin];
    if (goal === "payment") return low ? lowerPay(x, inc, mm) : payWorth(x) < payWorth(inc) - mm;
    if (goal === "savings") return savJ(x) < savJ(inc) - lm;
    // מאוזן: a relief that costs nothing more beats one that costs, then the deeper relief, then the value test.
    if (costsNoMore(x) !== costsNoMore(inc)) return costsNoMore(x) && relief(x) >= monthlyMargin;
    if (costsNoMore(x)) return relief(x) > relief(inc) + mm;
    return payWorth(x) < payWorth(inc) - mm;
  };
  const where = (c: Cand): string => {
    const lender = c.p.lender?.name;
    if (c.onFree) return c.kind === "nonbank" ? `כנגד הנכס הנוסף, שעבוד ראשון אצל ${lender ?? "מלווה חוץ בנקאי"}` : "כנגד הנכס הנוסף, שעבוד ראשון בבנק";
    if (c.split) return `בבנק עד גבול הכללים, והיתרה אצל ${lender ?? "מלווה חוץ בנקאי"} בשעבוד שני`;
    if (c.kind === "nonbank") return c.p.structure === "secondLien" ? `אצל ${lender ?? "מלווה חוץ בנקאי"}, שעבוד שני מאחורי המשכנתא` : `אצל ${lender ?? "מלווה חוץ בנקאי"}, שעבוד ראשון על הנכס`;
    const bank = ctx.priceBank !== "system" ? BANKS.find((b) => b.id === ctx.priceBank)?.label : null;
    return `${bank ? `בבנק ${bank}` : "בבנק"}, כל מטרה כנגד הדירה`;
  };
  const leadOf = (c: Cand): string | undefined => {
    if (c.split) return undefined;
    if (c.onFree) return `איחוד כנגד הנכס הנוסף של הלקוח, שאין עליו משכנתא (שווי ${nis(free!)}), בשעבוד ראשון${c.kind === "nonbank" ? " אצל מלווה חוץ בנקאי" : " בבנק"}. המשכנתא נשארת כמות שהיא.`;
    if (c.kind !== "nonbank" || !bankTier) return undefined;
    const bankSame = cands.find((x) => x.goal === c.goal && x.kind === "bank" && !x.onFree);
    const bankWhy = bankSame && bankSame.p.status !== "ok" && bankSame.p.note ? ` בבנק: ${bankSame.p.note.replace(/\.$/, "")}.` : "";
    const lien = c.p.structure === "secondLien" ? "בשעבוד שני על הנכס, מאחורי המשכנתא של היום" : "בשעבוד ראשון על הנכס, שאין עליו משכנתא";
    return `איחוד של עד ${loansText} אצל מלווה חוץ בנקאי, כנגד נכס בבעלות הלקוח, ${lien}. הוראה 329 אינה חלה עליו (יחס ההחזר ושיעור המימון הם מדיניות המלווה), ולכן הוא אפשרי גם כשהבנק אינו יכול.${bankWhy} המחיר הערכה, ויש לקבל הצעה בפועל לפני ההגשה.`;
  };
  /** The best other lender's figures, in one sentence (the line's structureWhy). */
  const otherWords = (c: Cand, others: Cand[]): string | null => {
    const o = others.filter((x) => x !== c && x.p.status === "ok" && (x.kind !== c.kind || x.onFree !== c.onFree || !!x.split !== !!c.split));
    if (!o.length) return null;
    const goal = c.goal;
    const best = o.reduce((b, x) => (goal === "payment" ? payWorth(x.p) < payWorth(b.p) : goal === "savings" ? savJ(x.p) < savJ(b.p) : x.p.metrics.monthly < b.p.metrics.monthly) ? x : b);
    const paid = (p: Proposal) => p.stress[0]?.totalPaid ?? p.metrics.totalPaid;
    return `${where(c)}. ${where(best)}: ההחזר היה ${nis(best.p.metrics.monthly)} בחודש וסך התשלומים ${nis(paid(best.p))}, מול ${nis(c.p.metrics.monthly)} ו-${nis(paid(c.p))} כאן.`;
  };
  // Built past the client's blocks, every line leads with THIS file's blocks (what it is built past).
  const built = (x: string) => x.startsWith("נבנה למרות");
  const mine = (proposals.find((x) => x.caveats.some(built))?.caveats ?? []).filter(built);
  // (A nested build states its own lender's version of a block; the line leads with this file's, fuzz 2027 Z11.)
  const withMine = (p: Proposal): Proposal => (mine.length ? { ...p, caveats: [...mine, ...p.caveats.filter((c) => !built(c))] } : p);
  /**
   * THE SAME PAYMENT AT THE BANK (2026-12-23, from a signed deal: the client's own bank took the mortgage and the loans, and
   * the sheet sent the loans to a non-bank lender behind it). Each lender's answer is its best at ITS payment, so the bank
   * was weighed at another payment and never asked for this one (atIncumbentLevel's point, between lenders). It is asked
   * here: its מאוזן and its most saving at no higher a month. It takes the line only where the month, the end of the debt, and
   * the total by the forecast and in the worst economy are all no worse, and the highest payment in any economy is under the
   * other's or under what today's mix would reach.
   * Also where the goal alone would call it no gain (its costs back too late, a relief that costs): the line it replaces
   * costs more and was held to `gives` alone, and is not the better offer for a test it was never put to. What that test
   * found is said on the line.
   */
  const paidOn = (p: Proposal) => p.stress[0]?.totalPaid ?? Infinity;
  const worstOn = (p: Proposal) => (p.stress.length ? Math.max(...p.stress.map((x) => x.totalPaid)) : Infinity);
  const peakOn = (p: Proposal) => (p.stress.length ? Math.max(...p.stress.map((x) => x.peakMonthly)) : Infinity);
  const costsOn = (p: Proposal) => p.costs.prepaymentFees + p.costs.setup;
  const atTheBank = (p: Proposal, holds: (x: Proposal) => boolean): Proposal | null => {
    if (low || !homeOk || !bankTier || !p.lender || p.onFreeProperty || input.liens === "second") return null;
    const j = buildAutoMix({ ...input, goals: ["balanced", "savings"], scope: "all", profile: { ...input.profile, budget: p.metrics.monthly } });
    const peakToday = Math.max(0, ...p.stress.map((x) => x.todayPeakMonthly));
    const as = (j.ok ? j.proposals : [])
      .filter((x) => x.status !== "unavailable" && x.structure === "bank" && !x.lender && x.rows.length > 0 && x.tranches.length > 0 && x.checks.every((k) => k.ok))
      .map((x) => ({ x: { ...x, status: "ok" as const, note: undefined }, refused: x.status !== "ok" }))
      .filter(
        ({ x, refused }) =>
          holds(x) &&
          // (Nor at a bank less likely to take the client than the lender it would replace.)
          doubtOf(x, marked) <= doubtOf(p, marked) &&
          x.metrics.monthly <= p.metrics.monthly + 0.5 &&
          x.metrics.months <= p.metrics.months &&
          paidOn(x) <= paidOn(p) &&
          worstOn(x) <= worstOn(p) &&
          peakOn(x) <= Math.max(peakOn(p), peakToday) &&
          (!refused || costsOn(x) <= costsOn(p) + 1)
      );
    if (!as.length) return null;
    const worthOf = (x: Proposal) => x.metrics.monthly + paidOn(x) / RELIEF_PRICE_MAX;
    const { x, refused } = as.reduce((b, y) => (worthOf(y.x) < worthOf(b.x) ? y : b));
    // It was solved under the other lender's payment as its ceiling, which nobody typed: no sentence may name it as one.
    const plain = (t: string) =>
      t
        .replace(/יישאר במסגרת של ₪[\d,]+/g, `יהיה ${nis(x.metrics.monthly)}`)
        .replace(/, מעל המסגרת של ₪[\d,]+/g, "")
        .replace(/ובמסגרת שלו/g, "")
        .trim();
    const lead = `מחזור ואיחוד בעסקה אחת בבנק: המשכנתא, ועד ${loansText} בתוכה.`;
    const facts = x.reasons.filter((r) => !/מסגרת/.test(r) && (!refused || ELIGIBILITY_REASON.test(r) || !/ההחזר|בתחזית|סך התשלומים|משלמים/.test(r)));
    const back = x.costs.breakEvenMonths;
    const eats = fP(x) / Math.max(1, relief(x));
    const said = [
      fP(x) > neutral && !x.caveats.some((t) => t.includes("ההקלה בהחזר עולה")) ? `ההקלה בהחזר עולה ${nis(fP(x))} בסך הכול, ${eats < 12 ? (eats < 1.5 ? "כחודש אחד" : `כ-${Math.round(eats)} חודשים`) : `כ-${(eats / 12).toFixed(1)} שנים`} של ההקלה עצמה. יש לומר זאת ללקוח במפורש.` : null,
      refused && costsOn(x) >= 1
        ? back === null
          ? `העמלות והעלויות, ${nis(costsOn(x))}, אינן חוזרות מחיסכון. הרווח בתמהיל הזה הוא ההחזר הנמוך.`
          : back > 120
            ? `העמלות והעלויות, ${nis(costsOn(x))}, חוזרות מחיסכון רק אחרי ${yrs(back)}. הרווח המיידי הוא ההחזר הנמוך.`
            : null
        : null,
    ].filter((t): t is string => !!t);
    const bank = x.priceBank && x.priceBank !== "system" ? BANKS.find((b) => b.id === x.priceBank)?.label : null;
    // (The household's own ceiling on the checks; past it, as the line it replaces may be, there is none to show.)
    const checks = x.checks.flatMap((k) => (k.label !== "החזר חודשי במסגרת" ? [k] : x.metrics.monthly > ctx.budget + 0.5 ? [] : [{ ...k, value: `${nis(x.metrics.monthly)} מתוך ${nis(ctx.budget)}` }]));
    return {
      ...relabel(x, "together", lead),
      basis: "balanced",
      reasons: refused ? figureReasons(ctx, x, lead, facts) : [lead, ...facts],
      caveats: [...said, ...x.caveats.filter((t) => !/מסגרת/.test(t))],
      moves: x.moves.map((m) => ({ ...m, why: plain(m.why) })),
      ...(x.moveGroups ? { moveGroups: x.moveGroups.map((g) => ({ ...g, why: plain(g.why) })) } : {}),
      checks,
      ...(x.budget !== undefined ? { budget: Math.round(ctx.budget) } : {}),
      structureWhy: `${bank ? `בבנק ${bank}` : "בבנק"}, עסקה אחת. כשההלוואות אצל ${p.lender.name}${p.structure === "secondLien" ? " בשעבוד שני" : ""}, ההחזר היה ${nis(p.metrics.monthly)} בחודש וסך התשלומים ${nis(paidOn(p))}, מול ${nis(x.metrics.monthly)} ו-${nis(paidOn(x))} כאן.`,
      // (The next surest lender's answer stays with the line, as `surest` leaves it.)
      ...(p.spare ? { spare: p.spare } : {}),
    };
  };
  const LINE: Record<Cand["goal"], GoalId> = { consolidate: "consolidate", payment: "consolidatePayment", savings: "consolidateSavings" };
  const lines: Proposal[] = [];
  const chosen: Cand[] = [];
  for (const goal of GOALS) {
    const ok = cands.filter((c) => c.goal === goal && c.p.status === "ok");
    if (!ok.length) {
      // מאוזן keeps its own line when nothing is offered, with the bank's reason (no-gain or unavailable, and why).
      if (goal === "consolidate" && mainCons) lines.push(bankTier ? mainCons : relabel(mainCons, "consolidate"));
      // The lowest payment and the saving keep their line too, with the reason, as מאוזן and every מחזור goal do (a line
      // silently gone read as no lender was asked): a refusal by the cost share first (the book's file fees on a small
      // איחוד: BTB 5%, קרדיטו 3.5% and ₪3,000), else the client's own lender kind's. Its figures and delta are read on
      // this household (a candidate may come from a build on another master).
      else if (goal !== "consolidate") {
        const mineKind = bankTier ? "bank" : "nonbank";
        const why =
          cands.find((c) => c.goal === goal && (c.p.note ?? "").startsWith("הכסף החדש")) ??
          cands.find((c) => c.goal === goal && c.kind === mineKind && !c.onFree) ??
          cands.find((c) => c.goal === goal);
        if (why) {
          const t = ctx.today.metrics;
          // (Refused against the other property alone: that build read the loans without the mortgage or the guarantees.
          // Nothing moves on this line, so it stands on the household as it is. Fuzz 31 Z13.)
          let n = 0;
          const said: Proposal = why.onFree
            ? { ...why.p, rows: input.master.filter((l) => l.is_guarantor || (Number(l.amount) || 0) > 0).map((l) => keptRow(l, `keep-r${++n}`)), metrics: t, target: Math.round(t.balance), moves: [], moveGroups: undefined, tranches: [], stress: stressOf(ctx.ref.book ?? ctx.today, ctx.today), reasons: [], caveats: [] }
            : why.p;
          const m = said.metrics;
          lines.push({
            ...relabel(withMine(said), LINE[goal]),
            delta: { monthly: m.monthly - t.monthly, months: m.months - t.months, totalPaid: m.totalPaid - t.totalPaid, totalCost: m.totalCost - t.totalCost, totalInterest: m.totalInterest - t.totalInterest, pv: m.pv - t.pv },
          });
        }
      }
      continue;
    }
    // (Between lenders not equally likely to take the client: the less likely one only where it beats the other and what it
    // gives, times its chance, is more; the likelier one unless that holds against it. worthTheDoubt's rule.)
    const gives0 = (p: Proposal) => (goal === "savings" ? -fP(p) : low ? relief(p) : ctx.ref.monthly - payWorth(p));
    const wins = (x: Proposal, inc: Proposal, plain = false): boolean => {
      const [dx, di] = [doubtOf(x, marked), doubtOf(inc, marked)];
      if (dx === di) return beats(goal, x, inc, plain);
      const worthIt = (a: Proposal, b: Proposal) => beats(goal, a, b) && (gives0(b) <= 0 || gives0(a) * lineChance(a, marked) > gives0(b) * lineChance(b, marked));
      return dx > di ? worthIt(x, inc) : !worthIt(inc, x);
    };
    const bankOwn = ok.find((c) => c.kind === "bank" && !c.onFree);
    let best = bankOwn ?? ok[0];
    if (!low) {
      for (const c of ok) if (c !== best && wins(c.p, best.p)) best = c;
    } else {
      // THE LOWEST PAYMENT: the home's bank is the incumbent, and the best of the other ways, chosen among themselves
      // with no head start, must beat it materially. (Weighed in turn against the leader by the bank's margin, the
      // first non-bank way kept its place: 2026-12-18, a new file stood at ₪12,612 at one lender beside the split's
      // ₪12,123, which also cost ₪342,441 less.)
      const others = ok.filter((c) => c !== bankOwn);
      const rival = others.length ? others.reduce((b, c) => (c !== b && wins(c.p, b.p, true) ? c : b)) : undefined;
      best = !bankOwn ? rival! : rival && wins(rival.p, bankOwn.p) ? rival : bankOwn;
    }
    chosen.push(best);
    const id = LINE[goal];
    const line = relabel(withMine(best.p), id, best.p.status === "ok" ? leadOf(best) : undefined);
    lines.push({ ...line, tagline: `${where(best)}. ${TAGLINE[id]}`, structureWhy: otherWords(best, ok) ?? best.p.structureWhy, ...(best.onFree ? { onFreeProperty: true } : {}) });
  }
  // מאוזן that has no free relief takes half the way to its lowest payment and says the price. Where that lands
  // past the lowest-payment line (more relief, and the extra costs more than ₪360 per ₪1: the value test,
  // RELIEF_PRICE_MAX), or where the lowest-payment line gives as much relief for no more, it balances nothing:
  // r01+r02 at 65% LTV, a non-bank מאוזן ₪3,444 a month lower for ₪771,025 more, beside the lowest payment's ₪2,714
  // for ₪473,121. Then the lowest-payment line stands alone. (A smaller relief at a lower price stays: r02 at the
  // bank, ₪725 a month for ₪21,574 beside ₪1,280 for ₪94,026.)
  const outdone = (bal: Proposal, pay: Proposal) =>
    !costsNoMore(bal) && ((relief(bal) >= relief(pay) - 0.5 && payWorth(bal) >= payWorth(pay) - 0.5) || (relief(bal) <= relief(pay) + 0.5 && fP(bal) >= fP(pay) - neutral));
  {
    const bal = lines.find((p) => p.goal === "consolidate" && p.status === "ok");
    const pay = lines.find((p) => p.goal === "consolidatePayment" && p.status === "ok");
    if (bal && pay && outdone(bal, pay)) {
      const k = chosen.findIndex((c) => c.goal === "consolidate");
      // (For a client with marks the likelier lender came first; where its balance is no balance, the next surest lender's
      // stands if it is one. The line goes only where no lender has it.)
      const next = marked
        ? (chosen[k].p.alts ?? [])
            .filter((p) => p.status === "ok" && p.structure === bal.structure && !outdone(p, pay))
            .sort((x, y) => doubtOf(x, marked) - doubtOf(y, marked) || payWorth(x) - payWorth(y))[0]
        : undefined;
      if (next) {
        const c: Cand = { ...chosen[k], p: next };
        chosen[k] = c;
        lines[lines.indexOf(bal)] = { ...relabel(withMine(next), "consolidate", leadOf(c)), tagline: `${where(c)}. ${TAGLINE.consolidate}`, ...(c.onFree ? { onFreeProperty: true } : {}) };
      } else {
        lines.splice(lines.indexOf(bal), 1);
        chosen.splice(k, 1);
      }
    }
  }
  // THE NON-BANK LINE beside a bank client whose lines are all at a bank: what a non-bank lender behind the
  // mortgage does (its מאוזן, else its lowest payment), as the line the advisor files when the bank refuses.
  if (bankTier && !chosen.some((c) => c.kind === "nonbank")) {
    const nb = (g: Cand["goal"]) => cands.find((c) => c.goal === g && c.kind === "nonbank" && !c.onFree);
    const c = [nb("consolidate"), nb("payment")].find((x) => x?.p.status === "ok") ?? nb("consolidate");
    if (c) lines.push({ ...relabel(withMine(c.p), "consolidateNonbank", c.p.status === "ok" ? leadOf(c) : undefined), ...(c.goal === "payment" ? { basis: "payment" as const } : {}), ...(c.p.status === "ok" ? { tagline: `${where(c)}. החלופה כשהבנק אינו מאשר: יחס ההחזר ושיעור המימון הם מדיניות המלווה` } : {}) });
  }
  // The section's lines replace the main build's own איחוד line, in the section's order.
  const at = proposals.findIndex((p) => p.goal === "consolidate");
  if (at >= 0) proposals.splice(at, 1);
  // A request for more money names the section's lines for what they do: raise it (גיוס), and consolidate too where
  // there are consumer loans (איחוד וגיוס).
  if (cashHere)
    for (let i = 0; i < lines.length; i++) {
      const word = loansHere ? "איחוד וגיוס" : "גיוס";
      const label = /^איחוד הלוואות חוץ בנקאי/.test(lines[i].label) ? lines[i].label.replace(/^איחוד הלוואות חוץ בנקאי/, `${word} חוץ בנקאי`) : lines[i].label.replace(/^איחוד/, word);
      lines[i] = { ...lines[i], label };
    }
  proposals.push(...lines);
  foldSame(proposals, lines);
  // (Behind the mortgage alone there is no deal for both: the mortgage's part of it stands first.)
  if (input.liens === "second") return;

  /*
   * מחזור ואיחוד: the mortgage and the loans together, three goals as above. Candidates: one bank deal (every
   * מחזור goal solved with the loans in it, scope "all": the build before the separation, so nothing it found is
   * lost), and two loans (a מחזור line at the bank with an איחוד at a non-bank lender behind it, or on the other,
   * free property). מאוזן keeps its rule (the joint build's recommendation, else the best by the value test);
   * the lowest payment is the best by the payment goal's measure, the saving the best by savings' within the
   * budget, each held to "gives the client something" below.
   */
  const consOk = lines.filter((p) => p.status === "ok");
  // One bank deal needs no איחוד that stands on its own: an איחוד refused alone (its costs a large share of the
  // small loan it moves) can be worth its costs inside the mortgage's refinance, one file, one appraisal (Astra
  // review F5, 2026-12-12: ₪187k saved in one deal where the bank's איחוד alone failed at 5.75%).
  // (A non-bank client's one deal is tried below: the office signs it where no איחוד stands on its own.)
  if (!consOk.length && !bankTier && !(homeOk && ctx.debts.some((d) => d.group === "mortgage" && !d.lock))) return;
  const movesBoth = (p: Proposal) => {
    const moved = new Set(p.moves.filter((m) => m.action !== "keep").map((m) => m.id));
    return ctx.debts.some((d) => d.group === "mortgage" && moved.has(d.id)) && ctx.debts.some((d) => d.group === "loan" && moved.has(d.id));
  };
  // The value test on the line's relief and saving together (the old line's measure, kept for מאוזן).
  const worth = (p: Proposal) => p.metrics.monthly + fP(p) / RELIEF_PRICE_MAX;
  const joint: Proposal[] = [];
  const fairJoint: Proposal[] = [];
  const jointSplits: Proposal[] = [];
  let jointRec: Proposal | undefined;
  // A separate lender offering consolidation says nothing about the feasibility
  // of one bank file sharing setup costs and payment room across both debts.
  if (homeOk && bankTier && ctx.debts.some((d) => d.group === "mortgage" && !d.lock)) {
    const j = askedOf("joint", JOINT(input, low));
    const both = j.ok ? j.proposals.filter((x) => x.status === "ok" && x.section === "refi" && movesBoth(x)) : [];
    jointRec = both.find((x) => x.goal === j.recommended) ?? both.reduce<Proposal | undefined>((b, x) => (!b || worth(x) < worth(b) ? x : b), undefined);
    joint.push(...both);
    // (Its savings at an equal payment too, for that line below.)
    fairJoint.push(...both.flatMap((x) => (x.twin && movesBoth(x.twin) ? [x.twin] : [])));
    // THE SPLIT, for both together (the lowest-payment line): the bank's one deal takes the mortgage and the loans its
    // rules allow, and the dear loans it leaves go to a non-bank lender behind it, as the איחוד's own split does.
    if (low && auto && !input.liens && !(ctx.ref.due > 0))
      for (const b of both) {
        const moved = new Set(b.moves.filter((m) => m.action !== "keep").map((m) => m.id));
        if (!loans.some((d) => !moved.has(d.id) && leftWorth(d))) continue;
        const sp = splitOf(ctx, input, b, "payment", override);
        if (sp) jointSplits.push({ ...sp, goal: "together", basis: b.goal, label: LABEL.together, tagline: TAGLINE.together, section: "together" });
      }
  }
  // ONE DEAL AT A NON-BANK LENDER (owner, 2026-12-19: "significantly better and realistic"): one first-lien loan that
  // repays the mortgage, the loans and the money asked for. Three of the eight signed deals compared that day were this
  // shape (a mortgage already at a non-bank lender; a client of 64 whose bank term was too short; money beyond the
  // bank's all-purpose share), and it was tried at a bank only: the מחזור goals at a non-bank lender move the mortgage
  // alone, and the איחוד stands behind it. Tried for every client on the lowest-payment lines, which are the lowest
  // over every kind of lender or they are not the lowest; on the other lines where the bank's one deal gives nothing,
  // or where the client's mortgage is at a non-bank lender today (a dearer lender has nothing to add to a saving).
  // (Each lender's answer is read, not only the winner's: the surest of those worth offering is chosen below. For a client
  // with no marks only the winner's was, and when a cheaper אלבר took the goal with a deal that gave nothing here, פמה's,
  // ₪253,668 under today, went with it. r04, 2026-12-23.)
  const nbJoint: Proposal[] = [];
  if (homeOk && ctx.pricing.tier.grade !== "D" && (auto || input.profile.tier === "nonbank") && ctx.debts.some((d) => d.group === "mortgage" && !d.lock) && (ctx.homeNonbank || !joint.length || (low && nonbankFloor({ ...input, scope: "all" }, ctx, ctx.debts) < Math.min(...joint.map((p) => p.metrics.monthly)) - monthlyMargin))) {
    const j = buildAutoMix({ ...input, goals: low ? ["payment"] : ["payment", "savings", "balanced"], scope: "all", onlyVariant: "firstLien", profile: { ...input.profile, tier: "nonbank", override }, lenderAlts: true, ...(low ? {} : { mostLenders: JOINT_LENDERS }) });
    if (j.ok) nbJoint.push(...j.proposals.flatMap((x) => [x, ...(x.alts ?? []).map((a) => ({ ...a, goal: x.goal }))]).filter((x) => x.status === "ok" && x.structure === "firstLien" && !!x.lender && movesBoth(x)));
  }
  const closedText = (p: Proposal) => {
    const closed = p.moves.filter((m) => m.group === "loan" && m.action !== "keep" && m.id !== "cash-out");
    return `${closed.length === 1 ? "הלוואה צרכנית אחת" : `-${closed.length} הלוואות צרכניות`} בסך ${nis(sum(closed.map((m) => m.balance)))}`;
  };
  const nbLine = (p: Proposal): Proposal => {
    const bankSays = bankTier ? (bankLimits(ctx)[0] ?? null) : null;
    return {
      ...relabel(
        p,
        "together",
        `עסקה אחת אצל ${p.lender!.name}, בשעבוד ראשון: הלוואה אחת פורעת את המשכנתא ו${closedText(p)}${cashHere ? ", ונותנת את הסכום המבוקש" : ""}.${bankSays ? ` בבנק: ${bankSays}.` : ""} המחיר הערכה, ויש לקבל הצעה מהמלווה.`
      ),
      basis: p.goal,
    };
  };
  const jointLine = (p: Proposal): Proposal => ({ ...relabel(p, "together", `מחזור ואיחוד בעסקה אחת בבנק: ${fairJoint.includes(p) ? LABEL.steady : LABEL[p.goal]} של המשכנתא, ועד ${loansText} בתוכו.`), basis: p.goal });
  // Two loans, read as one line, only where each stays a deal of its own: no debt due now (the reference clears
  // it inside one deal), and a מחזור that lends housing money only (its own כל מטרה money beside the איחוד's
  // would be two all-purpose loans on one property). And within the CPI-linked guardrail on all the property's
  // credit (rules.ts LINKED_MAX), which each part holds only on its own. Every איחוד answer at a separate lender
  // is paired with every מחזור line (the union is read, not solved).
  const linkedShare = (rows: ImportedLoan[]) => {
    const on = owedOnly(rows).filter((l) => l.group === "mortgage" || l.source_type === AUTOMIX_SOURCE);
    const all = sum(on.map((l) => Number(l.amount) || 0));
    return all ? sum(on.filter((l) => isLinkedPath(Number(l.path_id))).map((l) => Number(l.amount) || 0)) / all : 0;
  };
  const linkedToday = linkedShare(input.master);
  // (The lowest-payment pass: each loan holds its own lender's share, approvals.ts linkedShare.)
  const linkedHolds = (p: Proposal) => low || linkedShare(p.rows) <= Math.max(LINKED_MAX, linkedToday) + 0.005;
  // (Within the home: both liens together under the second lender's cap, its own or the table's where no lender of the
  // book is named. Two deals solved side by side each held it alone, and the מחזור's financed costs took the pair to 80.8%
  // of the value against 80%: the independent check of 2026-12-18, a new file.)
  const onHome = (p: Proposal) => sum(owedOnly(p.rows).filter((r) => r.group !== "loan" || r.source_type === AUTOMIX_SOURCE).map((r) => Number(r.amount) || 0));
  const withinHome = (p: Proposal) => !ctx.propertyValue || !!p.onFreeProperty || p.structure !== "secondLien" || onHome(p) <= (p.lender?.ltv ?? NONBANK_LTV.combined) * ctx.propertyValue + 1;
  // What the first lien grew by in the pairs that ran past it: the second loan is asked for again with that much less
  // room, below. (Dropped for ₪879 of costs, a pair took ₪140,000 of saving with it: live against new, 2026-12-20.)
  const grew: number[] = [];
  const unions: Proposal[] = jointSplits.filter((p) => p.status === "ok" && linkedHolds(p));
  // (Pairs of the מחזור that is cheapest at an equal payment: read by that line alone.)
  const fairUnions: Proposal[] = [];
  // (Beside new money at a bank the household is held to half its income: an offer past it gives its place to the same
  // goal's other offers.)
  const besideBank = (cs: Cand[]): Cand[] => (bankTier ? cs.flatMap((c) => (c.p.lender?.dear ? (c.p.alts ?? []).filter((a) => !a.lender?.dear).map((p) => ({ ...c, p })) : [c])) : cs);
  const pairUp = (cands: Cand[]) => {
  if (!(ctx.ref.due > 0))
    for (const c of cands.filter((x) => x.p.status === "ok" && (x.onFree || (!input.liens && x.kind === "nonbank" && x.p.structure === "secondLien"))))
      // (The מחזור at a bank: behind a non-bank first lien that just took the whole mortgage, a second non-bank
      // lender makes no sense, the first would lend it all: fuzz 2027 Z320.)
      // Each lender's איחוד, not only the one that won the איחוד goal (Proposal.alts): the combined line is chosen on
      // its own value test (r01+r02: now on's lowest payment pairs better with the bank's מחזור than פמה's).
      for (const cp of [c.p, ...(c.onFree ? [] : (c.p.alts ?? []).filter((a) => a.structure === "secondLien"))])
        // (On the lowest-payment lines a מחזור of כל מטרה mortgage rows, like for like, pairs with a non-bank second lien
        // too: that lien already stands behind those rows when they are kept. 2026-12-18: ₪1,600 a month on a new file.)
        for (const r of [...proposals, ...(input.pairWith ?? []), ...proposals.flatMap((p) => (p.twin && !low ? [p.twin] : []))].filter((p) => p.section === "refi" && p.status === "ok" && !p.sameAs && p.structure === "bank" && ((low && c.kind === "nonbank" && !c.split) || p.tranches.every((t) => t.segment === "housing")))) {
          const u = unionOf(ctx, r, c.onFree ? { ...cp, onFreeProperty: true } : cp);
          const steady = proposals.some((p) => p.twin === r);
          if (movesBoth(u) && (c.onFree || linkedHolds(u))) {
            (steady ? fairUnions : unions).push(u);
            if (steady) continue;
            if (!withinHome(u)) grew.push(onHome(u) - onHome(cp));
          }
        }
  // THE RELIEF FUNDS THE MORTGAGE. A union is read, not solved: the מחזור in it was solved with the loans as they
  // are, so it never spends the relief the איחוד frees. The איחוד at a separate lender with the most relief that
  // is worth its price is set in place, and the savings goal is solved again on the mortgage at the household's
  // budget: the freed payment goes into shorter, cheaper mortgage money (one bank deal does this in its own solve).
  if (!(ctx.ref.due > 0) && bankTier && !low) {
    const sep = besideBank(cands).filter((c) => c.p.status === "ok" && (c.onFree || c.split || (c.kind === "nonbank" && c.p.structure === "secondLien")) && relief(c.p) >= monthlyMargin && fP(c.p) <= relief(c.p) * RELIEF_PRICE_MAX);
    const most = (xs: Cand[]) => xs.reduce<Cand | null>((b, x) => (!b || relief(x.p) > relief(b.p) ? x : b), null);
    // The override lifts the cost share, so lifting it must never take a line away: the איחוד with the most relief
    // within the share is tried as well as the one with the most relief (which may have been built past it), and the
    // mortgage's solve is read both ways, past the share and within it (r06 under the override lost אופל בלאנס's
    // line, ₪7,475, for the bank's ₪7,759: its savings solve went past the share to ₪8,044). Without the override,
    // one candidate and one solve, as before.
    const within = most(sep.filter((c) => !c.p.caveats.some((x) => x.includes("גבוהות מדי ביחס לחוב"))));
    const ways = input.profile.override ? [input, { ...input, profile: { ...input.profile, override: false } }] : [input];
    // (And the most relief of each of the first three lenders, the others' answers too: the most relief of all can be at a lender
    // whose own limits leave the mortgage no room to be paid sooner, and the saving went with it. 2026-12-24.)
    const each = new Map<string, Cand>();
    for (const c of sep.flatMap((c) => [c, ...(c.onFree ? [] : (c.p.alts ?? []).filter((a) => a.status === "ok" && a.structure === "secondLien").map((p): Cand => ({ ...c, p })))])) {
      if (!(relief(c.p) >= monthlyMargin && fP(c.p) <= relief(c.p) * RELIEF_PRICE_MAX)) continue;
      const key = offerKey(c.p.lender) ?? "";
      const had = each.get(key);
      if (!had || relief(c.p) > relief(had.p)) each.set(key, c);
    }
    const tops = Array.from(each.values()).sort((a, b) => relief(b.p) - relief(a.p)).slice(0, 3);
    const chosen = [most(sep), within, ...tops].filter((x): x is Cand => !!x);
    for (const c of chosen.filter((x, i) => chosen.findIndex((y) => y.p === x.p) === i))
      for (const way of ways) {
        const syn = fundedOf(ctx, way, c.p, !!c.onFree);
        if (syn && (c.onFree || linkedHolds(syn))) {
          unions.push(syn);
          if (!withinHome(syn)) grew.push(onHome(syn) - onHome(c.p));
        }
      }
  }
  // THE LOWEST OF BOTH: the two deepest איחוד answers at a separate lender, each set in place, and the mortgage solved
  // for its own lowest payment beside it (fundedOf).
  if (low && !(ctx.ref.due > 0) && bankTier) {
    const sep = besideBank(cands).filter((c) => c.p.status === "ok" && (c.onFree || c.split || (c.kind === "nonbank" && c.p.structure === "secondLien")) && relief(c.p) >= monthlyMargin);
    for (const c of sep.sort((a, b) => a.p.metrics.monthly - b.p.metrics.monthly).slice(0, 2)) {
      const syn = fundedOf(ctx, input, c.p, !!c.onFree, "payment");
      if (syn && (c.onFree || linkedHolds(syn))) {
        unions.push(syn);
        if (!withinHome(syn)) grew.push(onHome(syn) - onHome(c.p));
      }
    }
  }
  };
  pairUp(cands);
  // THE INCOME OF THE PAIR. A lender holds all the client's payments to its share of the income, and the איחוד was solved
  // beside the mortgage as it is today: over that share alone, it never came to be paired with the מחזור that brings the
  // two under it (say half of the income today, 45% with the loans alone and 35% with both, at a lender that takes 40%). It is asked for again with what the מחזור frees; each pair is then held to the limit on its own rows
  // (withHousehold), so none passes that does not meet it.
  const income = Number(input.profile.income) || 0;
  const ours = (monthly: number, rows: ImportedLoan[]) => monthly - otherPays(input, rows);
  const paysNow = ours(ctx.today.metrics.monthly, input.master);
  const frees = Math.max(0, ...proposals.filter((p) => p.section === "refi" && p.status === "ok" && p.structure === "bank").map((p) => paysNow - ours(p.metrics.monthly, p.rows)));
  const tight = homeOk && bankTier && auto && income > 0 && frees >= monthlyMargin && paysNow > LEAST_PTI * income;
  const beside = tight ? { paidBeside: (input.paidBeside ?? 0) - frees } : {};
  if (tight && !(ctx.ref.due > 0)) {
    const j = buildAutoMix({ ...NONBANK_LOANS(input, override, SOLVED), ...beside });
    if (j.ok) pairUp(SOLVED.flatMap((g) => j.proposals.filter((x) => x.goal === g && x.status === "ok").map((p): Cand => ({ goal: g, p, kind: "nonbank", onFree: false }))));
  }
  if (grew.length && homeOk && bankTier && auto) {
    // (A hair of room for the rounding of the amounts; a pair that still runs past the home is dropped below. The pair that
    // grew least is asked for on its own too: one large refinance does not shrink the room of every other.)
    const holds = Array.from(new Set([Math.min(...grew), Math.max(...grew)].map((x) => Math.ceil(x) + 100))).filter((x, i, xs) => !i || x > 1.2 * xs[0]);
    const asks: [AutoMixInput, Cand["goal"][]][] = [...(low ? [] : [[NONBANK_CONS(input, override), ["consolidate"]] as [AutoMixInput, Cand["goal"][]]]), [NONBANK_LOANS(input, override, SOLVED), SOLVED]];
    const again: Cand[] = [];
    for (const homeHold of holds)
      for (const [ask, gs] of asks) {
        const j = buildAutoMix({ ...ask, homeHold, ...beside });
        if (j.ok) for (const g of gs) for (const p of j.proposals.filter((x) => x.goal === g && x.status === "ok")) again.push({ goal: g, p, kind: "nonbank", onFree: false });
      }
    if (again.length) pairUp(again);
  }
  // Only a combined line that gives the client something: relief at no higher cost than the price of relief,
  // or a saving at no higher a payment (a two-lender pair can be worse than today: ltv-binds).
  const gives = (p: Proposal) => someoneGives(p) && withinHome(p) && ((relief(p) > 0.5 && fP(p) <= relief(p) * payPrice(ctx)) || (fP(p) < 0 && relief(p) >= -0.5));
  const oneDeals = nbJoint.map(nbLine).filter(linkedHolds);
  // WHO WOULD REALLY TAKE THE CLIENT, for the combined lines as for every goal (acceptance.ts).
  const doubt = (p: Proposal) => doubtOf(p, marked);
  const surest = (ps: Proposal[], pick: (xs: Proposal[]) => Proposal, gains: (x: Proposal, inc: Proposal) => boolean, gain: (x: Proposal) => number): Proposal => {
    if (!marked || ps.length < 2) return pick(ps);
    const least = Math.min(...ps.map(doubt));
    const sure = ps.filter((p) => doubt(p) === least);
    const rest = ps.filter((p) => doubt(p) > least && doubt(p) < 2);
    const top = pick(sure);
    const other = rest.length ? pick(rest) : null;
    // (Materially better, and by enough to make up for the refusals: worthTheDoubt's rule.)
    const best = other && gains(other, top) && (gain(top) <= 0 || gain(other) * lineChance(other, marked) > gain(top) * lineChance(top, marked)) ? other : top;
    // (The next surest lender's answer stays with the line: a check further on that takes the line off tries it first, so a
    // client never loses a line because a likelier lender came before one whose offer stands.)
    const next = ps.filter((p) => doubt(p) > doubt(best));
    const spare = next.length ? pick(next.filter((p) => doubt(p) === Math.min(...next.map(doubt)))) : undefined;
    return spare ? { ...best, spare } : best;
  };
  const all = [...joint.map(jointLine), ...unions, ...oneDeals].filter(gives);
  const out: Proposal[] = [];
  // מאוזן, as before: the joint build's recommendation and every union, the best by the value test.
  // (A line with no material relief is the saving's, not a balance: it is offered there, below.)
  const balancedAll = [...(jointRec ? [jointLine(jointRec)] : []), ...unions, ...oneDeals.filter((p) => p.basis !== "payment" || !joint.length)].filter(gives);
  const balancedCands = balancedAll.some((p) => relief(p) >= monthlyMargin) ? balancedAll.filter((p) => relief(p) >= monthlyMargin) : balancedAll;
  // The lowest payment: the payment goal's measure; one bank deal is the incumbent a pair must beat materially.
  const pickBy = (ps: Proposal[], better: (x: Proposal, inc: Proposal, plain: boolean) => boolean) => {
    if (!low) {
      const first = ps.find((p) => p.structure === "bank" && !p.onFreeProperty) ?? ps[0];
      return ps.reduce((b, x) => (x !== b && better(x, b, false) ? x : b), first);
    }
    // (The two-lender ways among themselves first, with no head start, then the best of them against the bank's deal.)
    const bankDeal = (p: Proposal) => p.structure === "bank" && !p.onFreeProperty;
    const best = (xs: Proposal[]) => (xs.length ? xs.reduce((b, x) => (x !== b && better(x, b, true) ? x : b)) : undefined);
    const inc = ps.find(bankDeal);
    const own = inc && ps.filter(bankDeal).reduce((b, x) => (x !== b && better(x, b, false) ? x : b), inc);
    const rival = best(ps.filter((p) => !bankDeal(p)));
    return !own ? rival! : rival && better(rival, own, false) ? rival : own;
  };
  let paying: Proposal | null = null;
  const payC = all.filter((p) => relief(p) >= monthlyMargin);
  if (payC.length) {
    const jp = payC.filter((p) => p.basis === "payment" && p.structure === "bank" && !p.onFreeProperty);
    const lower = (x: Proposal, inc: Proposal, plain: boolean) => (low ? lowerPay(x, inc, plain ? 0 : monthlyMargin) : payWorth(x) < payWorth(inc) - (plain ? 0 : monthlyMargin));
    const best = surest(jp.length ? [...jp, ...payC.filter((p) => !jp.includes(p))] : payC, (ps) => pickBy(ps, lower), (x, inc) => lower(x, inc, false), (x) => (low ? relief(x) : ctx.ref.monthly - payWorth(x)));
    paying = { ...best, goal: "togetherPayment", label: LABEL.togetherPayment, tagline: TAGLINE.togetherPayment, section: "together" };
  }
  // מאוזן, chosen among those that very line does not outdo (the last test below): the best by value could be one that is
  // dropped for it, and the line went with it while another balanced deal stood. (Against the line shown, not the best
  // by value: that one could be the balanced deal itself, left out for being no better than itself. N14, 2026-12-19:
  // ₪6,918 of relief for ₪183,000 went, and nothing stood in its place.)
  // (And that line's own mix stands here where nothing better does. Where it costs more than today and a deal that lowers the
  // payment costs no more, that deal is the balance: the other took the line by its lower payment, and the recommendation
  // went with the saving it pushed out. Independent review, 2026-12-24.)
  const clear = paying ? balancedCands.filter((p) => !outdone(p, paying!)) : balancedCands;
  const bestOf = (xs: Proposal[]) => (xs.length ? surest(xs, (ps) => ps.reduce((b, p) => (worth(p) < worth(b) ? p : b)), (x, inc) => worth(x) < worth(inc) - monthlyMargin, (x) => ctx.ref.monthly - worth(x)) : null);
  // (The pair worth the most in the lowest-payment pass goes with its line: it can be found there and nowhere else.)
  if (low && paying) {
    const valued = bestOf(payC);
    if (valued && valued.rows !== paying.rows) paying = { ...paying, valued };
  }
  if (!low) {
    const first = bestOf(paying ? balancedCands.filter((p) => p.rows === paying!.rows || !outdone(p, paying!)) : balancedCands);
    // (Where the best by value costs more than today it takes no badge, and the badge goes to one product alone. A deal for both
    // that is better than that one on the payment and on the total is then the balance: it stood nowhere on the sheet, and the
    // client was recommended a refinance dearer by the month and in all. Independent review, 2026-12-24.)
    // (A line hardly anyone takes wears no badge: it takes no deeper deal's place for one.)
    const single = [...proposals, ...lines].filter((p) => p.section !== "together" && p.section !== "cash" && (p.status !== "ok" || doubt(p) < 2));
    // (Read as it will stand: placed at the client's own bank, a deal that cost more than today can cost less.)
    // (And clearly more: what is a little over today is polished under it by the steps after this one, and keeps its lower payment.)
    const settled = (x: Proposal) => atTheBank(x, (y) => movesBoth(y) && linkedHolds(y) && gives(y)) ?? x;
    const placed = first ? settled(first) : null;
    const badge = placed && fP(placed) > 3 * costMargin ? single.find((p) => p.goal === firstPick(ctx, single) && p.status === "ok") : undefined;
    const better = badge
      ? all.filter(
          (p) =>
            costsNoMore(p) && relief(p) >= monthlyMargin && doubt(p) <= doubt(badge) && !p.rows.some((r) => lumpMonth(r)) &&
            p.metrics.monthly <= badge.metrics.monthly + 0.5 && fP(p) <= fP(badge) + 0.5 &&
            (p.metrics.monthly < badge.metrics.monthly - monthlyMargin || fP(p) < fP(badge) - costMargin)
        )
      : [];
    const instead = better.length ? bestOf(better) : first && paying && first.rows === paying.rows && !costsNoMore(first) ? bestOf(clear) : null;
    const top = instead && costsNoMore(instead) ? settled(instead) : placed;
    if (top) out.push(top);
  }
  if (paying) out.push(paying);
  // The saving: no higher a payment than the budget, the least paid on savings' measure; a material saving only.
  // (And the board's typed read-out no dearer than today's, as the savings goal holds it.)
  const saves = (p: Proposal) => p.metrics.monthly <= ctx.budget + 0.5 && fP(p) < -costMargin && p.metrics.totalPaid - ctx.ref.typedPaid <= neutral;
  // (Beside it, as beside חיסכון מקסימלי: the one that is cheapest at an equal payment, where it beats the saving on every
  // reading of fairlyBeats. steadyLines sets it out.)
  const steadyOf = (inc: Proposal, ps: Proposal[]): Proposal | undefined => {
    if (!ctx.input.forecastOn || ctx.ref.due > 0 || inc.rows.some((r) => lumpMonth(r))) return undefined;
    const xs = ps.filter((p) => p.rows !== inc.rows && doubtOf(p, marked) <= doubtOf(inc, marked) && !p.rows.some((r) => lumpMonth(r)));
    if (!xs.length) return undefined;
    const f = fairOf(ctx, [inc, ...xs]);
    const l = LAMBDA.savings;
    const at = f.offers.reduce((b, x, i) => (i && fairlyBeats(ctx, x, f.offers[0], l) && (!b || fairCost(x, l) < fairCost(f.offers[b], l)) ? i : b), 0);
    return at ? { ...xs[at - 1], twin: undefined } : undefined;
  };
  const savC = (low ? [] : all).filter(saves);
  if (savC.length) {
    const js = savC.filter((p) => p.basis === "savings" && p.structure === "bank" && !p.onFreeProperty);
    const cheaper = (x: Proposal, inc: Proposal, plain: boolean) => savJ(x) < savJ(inc) - (plain ? 0 : costMargin);
    const best = surest(js.length ? [...js, ...savC.filter((p) => !js.includes(p))] : savC, (ps) => pickBy(ps, cheaper), (x, inc) => cheaper(x, inc, false), (x) => -fP(x));
    const twin = steadyOf(best, [...savC, ...[...fairJoint.map(jointLine), ...fairUnions].filter((p) => gives(p) && saves(p))]);
    out.push({ ...best, goal: "togetherSavings", label: LABEL.togetherSavings, tagline: TAGLINE.togetherSavings, section: "together", twin });
  }
  // The same test between the combined lines (r03: a two-lender מאוזן ₪6,708 lower for ₪207,883 beside one bank
  // deal ₪7,198 lower for ₪175,410).
  const tBal = out.find((p) => p.goal === "together");
  const tPay = out.find((p) => p.goal === "togetherPayment");
  if (tBal && tPay && tBal.rows !== tPay.rows && outdone(tBal, tPay)) out.splice(out.indexOf(tBal), 1);
  proposals.push(...out);
  foldSame(proposals, out);
}

/** Lenders ask for a report of the last weeks; past four months its balances are another file's. */
const REPORT_STALE_DAYS = 45;
const REPORT_OLD_DAYS = 120;
/** The oldest credit report behind the board, when it is past REPORT_STALE_DAYS. */
function reportAge(analysis: AutoMixInput["analysis"]): { date: string; days: number } | null {
  let worst: { date: string; days: number } | null = null;
  for (const c of analysis?.clients ?? []) {
    const at = c.reportDate ? parseDate(c.reportDate) : null;
    if (!at) continue;
    const days = Math.floor((startOfToday().getTime() - at.getTime()) / 86_400_000);
    if (days > REPORT_STALE_DAYS && (!worst || days > worst.days)) worst = { date: c.reportDate, days };
  }
  return worst;
}

const LOWER_LINES: GoalId[] = ["payment", "consolidatePayment", "togetherPayment", "refiNonbank", "balanced", "consolidate", "together", "consolidateNonbank"];
/**
 * WHY NOTHING LOWERS THE PAYMENT, and what would (owner, 2026-12-19: "why we offer nothing on these two"). The sheet
 * said "no mix passes all the rules together", or that no move helps, and the rule that stopped it was the client's
 * income or age. The cheapest deal there is (the mortgage, the loans and the money asked for in one) is solved at the
 * lender kinds THIS client has, with one fact lifted at a time, then two, then all; the first that opens an offer is
 * named, and only what was lifted and is really short of what that offer needs is said. None: that is said too, with
 * no guess at a cause. The payment it promises is read off the sheet built with those facts (Independent review 2:
 * a quick solve named a deal the sheet did not show). Only where no line lowers the payment.
 */
function whyNone(given: AutoMixInput, ctx: Ctx, proposals: Proposal[]): { detail: string; note: string } | null {
  // (Its builds change the household's facts, so each finds its own reference: this one's is not handed to them.)
  const input: AutoMixInput = { ...given, householdRef: undefined };
  if (proposals.some((p) => LOWER_LINES.includes(p.goal) && p.status === "ok" && p.metrics.monthly < ctx.ref.monthly - 0.5)) return null;
  const pf = input.profile;
  const own = ctx.pricing.tier;
  if (!pf.income || !pf.age || !pf.propertyValue || own.grade === "D" || ctx.blocked) return null;
  // (A client the report puts outside a bank is not told what income a bank would want, nor one with a premium what a
  // clean client pays.)
  const tiers: ClientProfile["tier"][] = pf.tier !== "auto" ? [pf.tier] : own.tier === "nonbank" ? ["nonbank"] : [own.tier, "nonbank"];
  type Lift = { income?: boolean; age?: boolean; value?: boolean };
  const lifted = (l: Lift): Partial<ClientProfile> => ({ ...(l.income ? { income: pf.income! * 5 } : {}), ...(l.age ? { age: Math.min(pf.age!, 45) } : {}), ...(l.value ? { propertyValue: pf.propertyValue! * 1.5 } : {}) });
  const fall = (p: Proposal) => someoneGives(p) && p.metrics.monthly < ctx.ref.monthly - 0.5;
  const least = (ps: Proposal[]) => ps.reduce<Proposal | null>((b, p) => (!b || p.metrics.monthly < b.metrics.monthly ? p : b), null);
  // A quick look for what could open an offer: the mortgage, the loans and the money in one solve, the mortgage moved or kept.
  const look = (l: Lift): Proposal | null =>
    least(
      tiers.flatMap((tier) => {
        const r = buildAutoMix({ ...input, goals: ["payment"], scope: "all", lowest: "goal", profile: { ...pf, ...lifted(l), tier } });
        return r.ok ? r.proposals.filter((x) => x.goal === "payment" && fall(x) && (x.structure === "bank" || !!x.lender)) : [];
      })
    );
  // And the sheet itself with those facts in: what is promised is a line it shows.
  const sheet = (facts: Partial<ClientProfile>): Proposal | null => {
    const r = buildAutoMix({ ...input, confirming: true, profile: { ...pf, ...facts } });
    return r.ok ? least(r.proposals.filter((p) => LOWER_LINES.includes(p.goal) && fall(p))) : null;
  };
  const needs = (p: Proposal) => {
    const { housing, expenses } = affordability(p.rows, input.inflation, pf.income!, p.structure === "bank", otherPays(input, p.rows));
    return Math.ceil((expenses + housing / (p.lender?.pti ?? PTI_MAX)) / 100) * 100;
  };
  const say = (l: Lift, income: number | null, p: Proposal) => {
    const where = p.lender ? `אצל ${p.lender.name}` : "בבנק";
    const parts = [
      ...(income ? [`הכנסה נטו של כ-${nis(income)} (הוזנה ${nis(pf.income!)})`] : []),
      ...(l.age ? [`לווה נוסף צעיר יותר (בגיל ${pf.age} התקופה קצרה)`] : []),
      ...(l.value ? [`שווי נכס גבוה יותר (הוזן ${nis(pf.propertyValue!)})`] : []),
    ];
    const brief = [...(income ? [`הכנסה נטו של כ-${nis(income)}`] : []), ...(l.age ? ["לווה נוסף צעיר יותר"] : []), ...(l.value ? ["שווי נכס גבוה יותר"] : [])];
    const hint = income ? " כדאי לבדוק הכנסות שלא הוזנו: שכר דירה, קצבה, בן או בת זוג." : "";
    return {
      // (The card's one short sentence; the line's note carries what was entered and where to look.)
      detail: `חסר: ${brief.join(" ו")}, ואז ההחזר יורד לכ-${nis(p.metrics.monthly)} ${where}.`,
      note: `כדי להוריד את ההחזר חסר: ${parts.join(", וגם ")}. אז ההחזר הנמוך ביותר הוא כ-${nis(p.metrics.monthly)} בחודש ${where}, במקום ${nis(ctx.ref.monthly)}.${hint}`,
    };
  };
  const old = pf.age > 45;
  const steps: Lift[] = [{ income: true }, ...(old ? [{ age: true }] : []), { value: true }, ...(old ? [{ income: true, age: true }] : []), { income: true, value: true }, ...(old ? [{ age: true, value: true }] : []), { income: true, age: old, value: true }];
  let confirms = 0;
  for (const l of steps) {
    const p = look(l);
    if (!p || confirms >= 4) continue;
    const want = needs(p);
    const income = l.income && want > pf.income ? want : null;
    if (!income && !l.age && !l.value) continue;
    confirms++;
    // (The income the quick look found, and a little over it: the sheet's own mix may stand a shade higher.)
    for (const at of income ? [income, Math.ceil((income * 1.05) / 100) * 100] : [null]) {
      const shown = sheet({ ...lifted({ age: l.age, value: l.value }), ...(at ? { income: at } : {}) });
      if (shown) return say(l, at, shown);
    }
  }
  // Nothing found a step at a time: said only if the sheet with all of it changed shows nothing either.
  const all: Lift = { income: true, age: old, value: true };
  const last = sheet(lifted(all));
  if (last) {
    // (The smallest income that shows it, of a few steps, and always above the one entered: what it says is missing is.)
    const from = Math.max(needs(last), pf.income * 1.1);
    for (const f of [1, 1.25, 1.6, 2.2, 3]) {
      const at = Math.ceil((from * f) / 100) * 100;
      const shown = at < pf.income * 5 ? sheet({ ...lifted({ age: old, value: true }), income: at }) : null;
      if (shown) return say(all, at, shown);
    }
    return say(all, pf.income * 5, last);
  }
  const nothing = "גם הכנסה גבוהה יותר, לווה צעיר יותר ונכס יקר יותר, יחד, לא פותחים עסקה שמורידה את ההחזר.";
  return { detail: nothing, note: nothing };
}
/** The notes that name no cause: whyNone's answer replaces them, and never a note that says why. */
const NO_CAUSE = /^(אין תמהיל שעומד בכל הכללים יחד\.|שום מהלך לא משפר את התמהיל הנוכחי ביעד הזה, ועדיף להשאיר אותו כמות שהוא\.)$/;

/** What a repaid state-eligibility loan gives up (reasonsOf): said on every line that repays one. */
const ELIGIBILITY_REASON = /^(\d+ )?הלוואו?ת הזכאות, /;
/** A line's reasons with a lead sentence second, at most five, the eligibility sentence never cut (fuzz 2027 Z320). */
function withLead(reasons: string[], lead: string): string[] {
  const out = [...reasons.slice(0, 1), lead, ...reasons.slice(1)].slice(0, 5);
  for (const e of reasons.filter((x) => ELIGIBILITY_REASON.test(x))) if (!out.includes(e)) out[out.length - 1] = e;
  return out;
}
/**
 * The figures sentences of a line read again on its own rows (two deals, or a deal on the other property): its
 * payment and total against the reference, and first, when the board's typed read-out and the forecast disagree
 * on the cost, both (the rule every proposal keeps: reasonsOf, verify's "disagree in sign").
 */
function figureReasons(ctx: Ctx, line: Proposal, lead: string, rest: string[]): string[] {
  const R = ctx.ref.book ?? ctx.today;
  const dPaid = line.stress[0] ? line.stress[0].totalPaid - line.stress[0].todayTotalPaid : 0;
  const typedCost = line.metrics.totalCost - (ctx.ref.typedCost ?? ctx.today.metrics.totalCost);
  const deal = dealOf(ctx.ref);
  const gap = deal ? line.metrics.monthly - deal.monthly : 0;
  const ends = line.metrics.months === ctx.ref.months ? "" : ` במקום ${yrs(ctx.ref.months)}`;
  const pay = deal
    ? `ההחזר החודשי ${nis(line.metrics.monthly)}, ${Math.abs(gap) < 1 ? "כמו בעסקה בהחזר הנמוך" : `${nis(Math.abs(gap))} ${gap > 0 ? "יותר" : "פחות"} מהעסקה בהחזר הנמוך`}, והחוב כולו נגמר בעוד ${yrs(line.metrics.months)}${ends}.`
    : `ההחזר החודשי ${nis(line.metrics.monthly)} במקום ${nis(ctx.ref.monthly)} ${ctx.ref.due > 0 ? "בקו ההשוואה" : "היום"} (${line.metrics.monthly <= ctx.ref.monthly ? "הקלה של" : "תוספת של"} ${nis(Math.abs(ctx.ref.monthly - line.metrics.monthly))}), והחוב כולו נגמר בעוד ${yrs(line.metrics.months)}.`;
  const total = deal
    ? `בתחזית בנק ישראל ישולמו ${nis(R.paid[0] + dPaid)} בסך הכול, ${Math.abs(dPaid) <= MATERIAL.neutral(ctx.ref.paid) ? "כמו בעסקה בהחזר הנמוך" : `${dPaid < 0 ? "חיסכון של" : "תוספת של"} ${nis(Math.abs(dPaid))} מול העסקה בהחזר הנמוך`}.`
    : `בתחזית בנק ישראל ישולמו ${nis(R.paid[0] + dPaid)} בסך הכול, ${dPaid <= 0 ? "חיסכון של" : "תוספת של"} ${nis(Math.abs(dPaid))} מול ${ctx.ref.due > 0 ? "קו ההשוואה" : "היום"}.`;
  const disagree = Math.abs(typedCost) >= 1000 && Math.abs(dPaid) > Math.max(1000, MATERIAL.neutral(ctx.ref.paid)) && Math.sign(typedCost) !== Math.sign(dPaid);
  const both = `${deal ? "מול העסקה בהחזר הנמוך, " : ""}בלוח התמהיל, לפי הריבית המוקלדת, הריבית וההצמדה ${typedCost > 0 ? "עולות" : "יורדות"} ב-${nis(Math.abs(typedCost))}, ובתחזית בנק ישראל סך התשלומים ${dPaid > 0 ? "עולה" : "יורד"} ב-${nis(Math.abs(dPaid))}.`;
  const elig = rest.filter((x) => ELIGIBILITY_REASON.test(x));
  const out = [...(disagree ? [both] : []), lead, pay, ...(disagree ? [] : [total]), ...rest.filter((x) => !ELIGIBILITY_REASON.test(x) && /\d/.test(x))].slice(0, 5 - elig.length);
  return [...out, ...elig];
}

/**
 * The tranches of a line made of two deals: each deal's as its own. A loan of the second deal that is small beside
 * the first's money is no sliver of one mix (the sliver pass, rules.ts SLIVER_SHARE): it is a loan of its own at
 * another lender or on another property, and says so (verification 2026-12-12, r06 under the override: the
 * non-bank איחוד's ₪90,067 beside ₪1.1M of the bank's מחזור).
 */
/**
 * A part's tranches, each naming the book's lender that lends it (NewTranche.lender), so a line of two lenders says
 * who lends what. A part lent by one lender of the book: all of its tranches; a part that is itself a line of two
 * lenders already names its own (its bank share none); a bank's part: none.
 */
function lenderTranches(p: Proposal): NewTranche[] {
  if (p.twoLenders || !p.lender?.key) return p.tranches;
  const key = p.lender.key;
  return p.tranches.map((t) => (t.lender ? t : { ...t, lender: key }));
}

function partTranches(parts: Proposal[], names: string[]): NewTranche[] {
  const all = parts.flatMap((p) => p.tranches);
  const segTotal = (seg: string) => sum(all.filter((t) => t.segment === seg).map((t) => t.amount));
  // (The first part's tracks too: small against the line's two loans together, not against its own, they are part
  // of a separate loan. flow G r04: the bank's ₪50,000 קל"צ, 15% of its loan, 9% of the line.)
  return parts.flatMap((p, i) =>
    i === 0
      ? lenderTranches(p).map((t) =>
          t.keptSmall || parts.length < 2 || t.amount >= SLIVER_SHARE * segTotal(t.segment)
            ? t
            : { ...t, keptSmall: names[0] === "הבנק" ? "חלק מההלוואה הנפרדת בבנק" : `חלק מההלוואה הנפרדת אצל ${names[0] ?? "המלווה הראשון"}` }
        )
      : lenderTranches(p).map((t) =>
          t.keptSmall || t.amount >= SLIVER_SHARE * segTotal(t.segment)
            ? t
            : { ...t, keptSmall: names[i] === "הנכס הנוסף" ? "הלוואה נפרדת, כנגד הנכס הנוסף" : `הלוואה נפרדת, אצל ${names[i] ?? "המלווה השני"}` }
        )
  );
}

/**
 * A line made of two deals, or of one deal lifted onto the household, answers to the household's payment-to-income
 * ratio on its OWN rows (checksOf's definition: every mortgage row and all the new money). Its parts read each deal
 * apart: the mortgage solve saw the consolidation as consumer debt, and the loans-only build never saw the mortgage,
 * so the shown ratio understated the line's (Astra review F10, 2026-12-12: r01's מחזור ואיחוד at 51.4% and 55.8%
 * of income on its own rows, shown ✓ at 40–45%). Read again here; over the law, the line is not offered.
 */
function withHousehold(ctx: Ctx, line: Proposal): Proposal {
  const income = ctx.input.profile.income;
  const at = line.checks.findIndex((c) => c.label.startsWith("שיעור החזר מהכנסה"));
  // The collateral test is independent of whether income was entered.
  const checked = income && income > 0 && at >= 0 ? householdIncome(ctx, line, income, at) : line;
  if (!line.lender?.ltv || line.lender.lien !== "second" || !ctx.propertyValue || line.onFreeProperty) return checked;
  const total = sum(owedOnly(line.rows).filter((r) => r.group !== "loan" || r.source_type === AUTOMIX_SOURCE).map((r) => Number(r.amount) || 0));
  const ratio = total / ctx.propertyValue;
  const both: Check = { label: `שיעור מימון, שעבוד ראשון ושני, ${line.lender.name}`, ok: total <= line.lender.ltv * ctx.propertyValue + 1, value: pct(ratio), rule: `מדיניות ${line.lender.name}: עד ${pct(line.lender.ltv)}, על הנכס אחרי שני החלקים` };
  const checks = [...checked.checks.filter((c) => c.label !== both.label), both];
  if (!both.ok && checked.status === "ok") return { ...checked, checks, status: "unavailable", note: `נכשלה בדיקה: שיעור מימון, ${line.lender.name}` };
  return { ...checked, checks };
}

function householdIncome(ctx: Ctx, line: Proposal, income: number, at: number): Proposal {
  const nonbankLaw = ctx.pricing.tier.tier === "nonbank";
  const his = otherPays(ctx.input, line.rows);
  const { ratio, value } = affordability(line.rows, ctx.input.inflation, income, !nonbankLaw, his);
  // A part lent by a lender of the book with its own payment-to-income cap holds the household to it (Astra review
  // F01, 2026-12-12: קרדיטו's 40% was checked at 50% once the two parts were read as one line).
  // (One that states none is held to the half every other is.)
  const lenderCap = line.lender ? Math.min(PTI_MAX, line.lender.pti ?? PTI_MAX) : null;
  const lenderOk = !lenderCap || affordability(line.rows, ctx.input.inflation, income, false, his).housing <= income * (lenderCap + 0.0005);
  const own: Check = {
    label: "שיעור החזר מהכנסה",
    ok: lenderOk && ratio !== null && ratio <= PTI_MAX + (nonbankLaw ? 0.0005 : 0),
    // (Beside the bank's own reckoning, the lender's: everything that is paid.)
    value: lenderCap && !nonbankLaw ? `${value}. כל ההחזרים יחד ${pct(affordability(line.rows, ctx.input.inflation, income, false, his).housing / income, 1)}` : value,
    rule: lenderCap ? `${nonbankLaw ? "" : RULE.pti + ". "}מדיניות ${line.lender!.name}: כל ההחזרים יחד עד ${pct(lenderCap)} מההכנסה נטו` : nonbankLaw ? NONBANK_PTI_RULE : RULE.pti,
  };
  const rest = line.checks.filter((c) => !c.label.startsWith("שיעור החזר מהכנסה"));
  const checks = [...rest.slice(0, at), own, ...rest.slice(at)];
  if (own.ok || line.status !== "ok") return { ...line, checks };
  return { ...line, checks, status: "unavailable", note: `נכשלה בדיקה: ${own.label}` };
}

/**
 * Two deals' rule checks on one line: a check the first part also states is named for the part it belongs to (each
 * deal keeps its own row, even where both read the same), and a row that would repeat under the same name with the
 * same reading is said once. A second part that is itself a line of two lenders (a split
 * איחוד: the bank's share first, then the lender's, which its own composition named ", <lender>" where they met) names
 * a check of its own that meets the first part's for its bank share (`bankShare`): the lender's own checks are named
 * already or are the lender's alone (Fair Credit, its loan size, its LTV), which a bank's part never states.
 */
function partChecks(first: Check[], other: Check[], part: string, bankShare: string | null = null): Check[] {
  const out = [...first];
  for (const c of other) {
    const same = out.find((x) => x.label === c.label);
    if (!same) {
      out.push(c);
      continue;
    }
    const label = `${c.label}, ${bankShare ?? part}`;
    const again = out.find((x) => x.label === label);
    if (again && again.value === c.value && again.rule === c.rule && again.ok === c.ok) continue;
    out.push({ ...c, label });
  }
  return out;
}

/** The name for a split איחוד's bank share among a combined line's checks. */
const BANK_SHARE = "האיחוד בבנק";

/** A marker on rows carried through a nested build, to find them again among its kept rows. */
const PART = "automix_part";
type Marked = ImportedLoan & { [PART]?: "bank" | "cons" };
const unmark = (r: ImportedLoan, restore: Partial<ImportedLoan>): ImportedLoan => {
  const { [PART]: _m, ...rest } = r as Marked;
  void _m;
  return { ...rest, ...restore } as ImportedLoan;
};

/**
 * One line from two deals solved apart (the split איחוד, the מחזור that spends the איחוד's relief): its rows, and
 * every figure read again on those rows against this build's reference, as the board will read the tab.
 */
function composeLine(ctx: Ctx, rows: ImportedLoan[], parts: Proposal[], over: Partial<Proposal> & Pick<Proposal, "reasons">, names: string[]): Proposal {
  const book = bookOf(rows, ctx.input, ctx.f);
  const m = book.metrics;
  const t = ctx.today.metrics;
  const ref = ctx.ref.book ?? ctx.today;
  const movedBy = new Map<string, DebtMove>();
  for (const p of parts) for (const x of p.moves) if (x.action !== "keep" && !movedBy.has(x.id)) movedBy.set(x.id, x);
  const base = parts[0];
  const ids = new Set(base.moves.map((x) => x.id));
  // The master's debts only: a nested build lists the other deal's new money among the debts it kept.
  const own = new Set(ctx.input.master.map((l) => String(l.id)));
  const moves = [...base.moves.map((x) => movedBy.get(x.id) ?? x), ...Array.from(movedBy.values()).filter((x) => !ids.has(x.id))].filter((x) => x.action !== "keep" || own.has(x.id));
  const fees = sum(parts.map((p) => p.costs.prepaymentFees));
  const setup = sum(parts.map((p) => p.costs.setup));
  const line: Proposal = {
    ...base,
    status: "ok",
    note: undefined,
    sameAs: undefined,
    rows,
    target: Math.round(sum(owedOnly(rows).map((r) => Number(r.amount) || 0))),
    metrics: m,
    delta: { monthly: m.monthly - t.monthly, months: m.months - t.months, totalPaid: m.totalPaid - t.totalPaid, totalCost: m.totalCost - t.totalCost, totalInterest: m.totalInterest - t.totalInterest, pv: m.pv - t.pv },
    balance: undefined,
    guard: undefined,
    costs: { prepaymentFees: fees, feesEstimated: parts.some((p) => p.costs.feesEstimated), setup, financed: true, breakEvenMonths: breakEven(ref, book, fees + setup) },
    moves,
    moveGroups: moveGroupsOf(moves),
    tranches: partTranches(parts, names),
    caveats: Array.from(new Set(parts.flatMap((p) => p.caveats))).filter((c) => !/סך התשלומים|₪[\d,]+ בחודש/.test(c)),
    checks: parts.slice(1).reduce((cs, p, i) => partChecks(cs, p.checks, names[i + 1] ?? "החלק השני", p.twoLenders ? BANK_SHARE : null), base.checks),
    stress: stressOf(ref, book),
    // The part lent by a lender of the book: its own caps hold the household (withHousehold; Astra review 2, F01).
    ...(parts.find((p) => p.lender)?.lender ? { lender: parts.find((p) => p.lender)!.lender } : {}),
    ...over,
  };
  return withHousehold(ctx, line);
}

/**
 * THE SPLIT איחוד (separate): the bank's answer to a goal stands, its new money held on the first lien beside the
 * mortgage, and the same goal is solved at a non-bank lender on the loans the bank left. null when the non-bank
 * part moves nothing or is not an offer on its own.
 */
function splitOf(ctx: Ctx, input: AutoMixInput, bank: Proposal, goal: "consolidate" | "payment" | "savings", override: boolean): Proposal | null {
  const moved = new Set(bank.moves.filter((m) => m.action !== "keep").map((m) => m.id));
  const bankRows = bank.rows.filter((r) => r.source_type === AUTOMIX_SOURCE);
  const held = bankRows.map((r) => ({ ...r, group: "mortgage" as const, [PART]: "bank" as const }));
  const master = [...input.master.filter((l) => !moved.has(String(l.id))), ...held];
  const sub = buildAutoMix({
    ...input,
    master,
    goals: [goal],
    scope: "loans",
    halfIncome: true,
    // (The bank's part already lends the client's request for more money: the residual solve does not lend it again.
    // Astra review 3, P0.)
    profile: { ...input.profile, tier: "nonbank", override, budget: goal === "savings" ? ctx.budget : input.profile.budget, cashOut: null },
  });
  const np = sub.ok ? sub.proposals.find((x) => x.goal === goal && x.status === "ok") : undefined;
  if (!np || !np.moves.some((m) => m.action !== "keep" && m.group === "loan")) return null;
  const byGroup = new Map(bankRows.map((r) => [`${r.path_id}|${r.months}|${Math.round(Number(r.amount))}`, r]));
  const rows = np.rows.map((r) => ((r as Marked)[PART] === "bank" ? unmark(r, { group: byGroup.get(`${r.path_id}|${r.months}|${Math.round(Number(r.amount))}`)?.group ?? "loan" }) : r));
  const nbNew = sum(np.tranches.map((x) => x.amount));
  const bankNew = sum(bank.tranches.map((x) => x.amount));
  const nbMoved = np.moves.filter((m) => m.action !== "keep" && m.group === "loan");
  const lender = np.lender?.name ?? "מלווה חוץ בנקאי";
  const withMortgage = bank.moves.some((m) => m.action !== "keep" && m.group === "mortgage");
  const why = `שתי הלוואות כנגד הנכס: ${withMortgage ? `בבנק ${nis(bankNew)}, המשכנתא והלוואות בתוכה` : `בבנק לכל מטרה ${nis(bankNew)}`}, עד גבול הכללים של הבנק, ואצל ${lender} בשעבוד שני ${nis(nbNew)} ${nbMoved.length === 1 ? "להלוואה שנשארה" : `ל-${nbMoved.length} ההלוואות שנשארו`}, היקרות מהמחיר שלו.`;
  const line = composeLine(ctx, rows, [bank, np], { reasons: [] }, ["הבנק", lender]);
  return {
    ...line,
    twoLenders: true,
    structure: "secondLien",
    lender: np.lender,
    structureWhy: why,
    reasons: figureReasons(ctx, line, why, [
      `בבנק לבדו ההחזר ${nis(bank.metrics.monthly)} בחודש${bank.stress[0] ? `, ו${bank.stress[0].totalPaid <= bank.stress[0].todayTotalPaid ? "חיסכון של" : "תוספת של"} ${nis(Math.abs(bank.stress[0].totalPaid - bank.stress[0].todayTotalPaid))} בתחזית` : ""}.`,
      // (A part's own forecast sentence states that part's change, not the line's: left out. Astra/flow G r03.)
      ...bank.reasons.slice(0, 1).filter((x) => !/בתחזית|סך התשלומים/.test(x)),
      ...np.reasons.slice(0, 1).filter((x) => !/בתחזית|סך התשלומים/.test(x)),
      // (A subsidised loan either part repays stays said, as on every composed line.)
      ...new Set([...bank.reasons, ...np.reasons].filter((x) => ELIGIBILITY_REASON.test(x))),
    ]),
  };
}

/**
 * THE MORTGAGE THAT SPENDS THE איחוד'S RELIEF (separate, מחזור ואיחוד): the איחוד at its separate lender is set in
 * place (its loans stand as ordinary consumer debt to the bank: another lender's lien, or another home), and the
 * savings goal is solved on the mortgage at the household's budget. null when that is no saving of its own.
 * With `goal` "payment" (the lowest-payment lines) the mortgage is solved for its own lowest payment beside that איחוד,
 * inside the CPI-linked share the two make together: solved apart, each filled the share, and the pair broke it
 * (2026-12-18, a new file: ₪13,056 where the two solved in turn reach ₪11,472).
 */
function fundedOf(ctx: Ctx, input: AutoMixInput, cons: Proposal, onFree: boolean, goal: "savings" | "payment" = "savings"): Proposal | null {
  const moved = new Set(cons.moves.filter((m) => m.action !== "keep").map((m) => m.id));
  const consRows = cons.rows.filter((r) => r.source_type === AUTOMIX_SOURCE);
  // As the bank's solve should read them: consumer debt it does not hold, not new money on its property.
  const set = consRows.map((r) => ({ ...r, group: "loan" as const, source_type: "report", purpose: "any", [PART]: "cons" as const }) as Marked);
  const master = [...input.master.filter((l) => !moved.has(String(l.id))), ...set];
  const fresh = sum(consRows.map((r) => Number(r.amount) || 0));
  const beside = goal === "payment" && !onFree && !ctx.lowest ? { balance: fresh, linked: sum(consRows.filter((r) => isLinkedPath(Number(r.path_id))).map((r) => Number(r.amount) || 0)) } : undefined;
  const sub = buildAutoMix({ ...input, master, goals: [goal], scope: "refi", ...(beside ? { beside } : {}), profile: { ...input.profile, ...(goal === "savings" ? { budget: ctx.budget } : {}) } });
  const sp = sub.ok ? sub.proposals.find((x) => x.goal === goal && x.status === "ok") : undefined;
  if (!sp || !sp.moves.some((m) => m.action !== "keep" && m.group === "mortgage")) return null;
  const rows = sp.rows.map((r) => {
    if ((r as Marked)[PART] !== "cons") return r;
    const o = consRows.find((x) => Number(x.path_id) === Number(r.path_id) && Number(x.months) === Number(r.months) && Math.abs(Number(x.amount) - Number(r.amount)) <= 1);
    return unmark(r, o ? { group: o.group, source_type: o.source_type, purpose: o.purpose } : { source_type: AUTOMIX_SOURCE });
  });
  const lender = cons.lender?.name ?? "מלווה חוץ בנקאי";
  const consNew = nis(sum(cons.tranches.map((x) => x.amount)));
  const refiNew = nis(sum(sp.tranches.map((x) => x.amount)));
  const why = goal === "payment"
    ? `${onFree ? `שתי הלוואות: ההלוואות הצרכניות מאוחדות כנגד הנכס הנוסף של הלקוח (${consNew}), בשעבוד ראשון${cons.structure === "bank" ? " בבנק" : ` אצל ${lender}`}` : `שני מלווים: ההלוואות הצרכניות מאוחדות ${cons.twoLenders ? `בבנק ואצל ${lender}` : `אצל ${lender}`} בשעבוד שני (${consNew})`}, והמשכנתא ממוחזרת בבנק (${refiNew}) להחזר הנמוך ביותר לצדן.`
    : onFree
    ? `שתי הלוואות: ההלוואות הצרכניות מאוחדות כנגד הנכס הנוסף של הלקוח (${consNew}), בשעבוד ראשון${cons.structure === "bank" ? " בבנק" : ` אצל ${lender}`}, וההקלה שהאיחוד נותן מקצרת את המשכנתא בבנק (${refiNew}) באותו החזר.`
    : `שני מלווים: ההלוואות הצרכניות מאוחדות אצל ${lender} בשעבוד שני (${consNew}), וההקלה שהאיחוד נותן מקצרת את המשכנתא בבנק (${refiNew}) באותו החזר.`;
  const line = composeLine(ctx, rows, [sp, cons], { reasons: [] }, ["המחזור", onFree ? "הנכס הנוסף" : lender]);
  return {
    ...line,
    twoLenders: true,
    goal: "together",
    basis: goal,
    label: LABEL.together,
    tagline: TAGLINE.together,
    section: "together",
    structure: onFree ? cons.structure : "secondLien",
    ...(onFree ? { onFreeProperty: true, ...(cons.structure === "bank" && cons.bankTo ? { bankThere: cons.bankTo } : {}) } : {}),
    ...(cons.lender ? { lender: cons.lender } : {}),
    structureWhy: why,
    // (On the lowest payment the part's own sentence states the part's relief and its price, not the pair's: left out, as
    // splitOf leaves it. fuzz 2026 F4: ₪554,588 quoted on a line that costs ₪807,260.)
    reasons: figureReasons(ctx, line, why, [...sp.reasons.slice(0, 1).filter((x) => goal === "savings" || !/ההחזר|בתחזית|סך התשלומים/.test(x)), ...sp.reasons.filter((x) => ELIGIBILITY_REASON.test(x))]),
  };
}

/** Fold identical lines among `added` onto the first that reached them (the same mix at the same lender). */
function foldSame(proposals: Proposal[], added: Proposal[]) {
  const same = (a: Proposal, b: Proposal) => sameMix(a, b) && a.structure === b.structure && a.lender?.name === b.lender?.name && !!a.onFreeProperty === !!b.onFreeProperty;
  for (let j = 0; j < added.length; j++) {
    const b = added[j];
    if (b.sameAs || b.status !== "ok") continue;
    const a = added.slice(0, j).find((x) => !x.sameAs && x.status === "ok" && same(x, b));
    if (a) b.sameAs = a.goal;
  }
  void proposals;
}

/**
 * An איחוד solved on the loans alone (the other, free property) as a proposal on the whole master: the
 * mortgage rows as they are, beside the consolidation's rows; the figures are the whole mix's own.
 */
function liftOf(ctx: Ctx, p: Proposal, mortRows: ImportedLoan[], proposals: Proposal[]): Proposal {
  // The mortgage as the board's own copy of its rows (keptRow), as every kept row is (fuzz 2027: Z43, Z229, Z343).
  let n = 0;
  const rows = [...mortRows.filter((l) => l.is_guarantor || (Number(l.amount) || 0) > 0).map((l) => keptRow(l, `keep-m${++n}`)), ...p.rows];
  const book = bookOf(rows, ctx.input, ctx.f);
  const m = book.metrics;
  const t = ctx.today.metrics;
  const ids = new Set(p.moves.map((x) => x.id));
  // (No line of the sheet need have moves, where every bank goal is unavailable: the debts that stay are the household's own.)
  const all: DebtMove[] =
    proposals.find((x) => x.moves.length)?.moves ??
    ctx.debts.map((d) => ({ id: d.id, label: d.label, group: d.group, segment: d.segment, balance: Math.round(d.balance), rate: d.rate, months: d.months, action: "keep" as const, why: "", fee: 0, feeEstimated: false, ...(d.due || d.called ? { due: true } : {}), ...((d.cure ?? 0) > 0 ? { cure: Math.round(d.cure!) } : {}) }));
  const kept = all.filter((x) => !ids.has(x.id)).map((x) => ({ ...x, action: "keep" as const, why: "המשכנתא נשארת כמות שהיא", fee: 0, feeEstimated: false }));
  const lifted: Proposal = {
    ...p,
    rows,
    target: Math.round(sum(owedOnly(rows).map((r) => Number(r.amount) || 0))),
    metrics: m,
    delta: { monthly: m.monthly - t.monthly, months: m.months - t.months, totalPaid: m.totalPaid - t.totalPaid, totalCost: m.totalCost - t.totalCost, totalInterest: m.totalInterest - t.totalInterest, pv: m.pv - t.pv },
    moves: [...kept, ...p.moves],
    moveGroups: undefined,
    stress: stressOf(ctx.ref.book ?? ctx.today, book),
    // The loans-only build's payments and its five-year guard were the loans' alone: the household's are read here
    // (fuzz 2027 Z43: "no payment above ₪8,852 in five years" quoted the loans' cap on a household's line).
    guard: undefined,
    reasons: [],
    // (Nor its totals, as on every composed line: measured on the loans alone, against their own reference where money
    // is asked for. The reasons read the household's: made-up households 212/7, 213/15.)
    caveats: p.caveats.filter((c) => !/סך התשלומים|בסך הכול|₪[\d,]+ בחודש|שמשלמים היום/.test(c)),
  };
  // (Its first sentence too, where it states the loans' own payment and price: made-up household 703/13.)
  const own = p.reasons.filter((x) => !/ההחזר|משלמים|סך התשלומים|בתרחיש/.test(x));
  const line = withHousehold(ctx, { ...lifted, reasons: figureReasons(ctx, lifted, own[0] ?? "ההלוואות מאוחדות כנגד הנכס הנוסף, והמשכנתא נשארת כמות שהיא.", own.slice(1)) });
  // Solved on the loans alone, it is an offer only where it is one for the household: within its payment, the saving;
  // under its payment, the relief (703/24: ₪35,140 a month as a saving line of a household that pays ₪14,709).
  const R = ctx.ref.monthly;
  const over = p.goal === "savings" ? m.monthly > Math.max(ctx.budget, R) + 0.5 : m.monthly > R + 0.5;
  return over && line.status === "ok" ? { ...line, status: "no-gain", note: `ההחזר של משק הבית כולו היה ${nis(m.monthly)}, מעל ${nis(p.goal === "savings" ? Math.max(ctx.budget, R) : R)}.` } : line;
}

/**
 * מחזור at the bank and איחוד behind it at a non-bank lender, as one proposal: the מחזור's rows, its kept
 * consumer loans replaced by the consolidation's new loan. The two move disjoint debts, so the figures are the
 * union's own (bookOf), and the costs, moves and tranches are the two proposals' together.
 */
function unionOf(ctx: Ctx, refi: Proposal, cons: Proposal): Proposal {
  const moved = new Set(cons.moves.filter((m) => m.action !== "keep").map((m) => m.id));
  const added = cons.rows.filter((r) => r.source_type === AUTOMIX_SOURCE).map((r) => ({ ...r, id: `${r.id}-nb` }) as ImportedLoan);
  // The union's rows are read again from the master: every row neither deal moves, as it stands (rowsOf's kept
  // rows), then each deal's new money. A proposal's kept rows carry new ids (keptRow), so filtering the מחזור's
  // rows by the moved loans' ids left them in: every pair counted the consolidated loans twice, beside the new
  // money that repays them (r01 at 65% LTV: the lowest-payment pair read ₪836 a month DEARER than today).
  const either = new Set([...Array.from(moved), ...refi.moves.filter((m) => m.action !== "keep").map((m) => m.id)]);
  let n = 0;
  const kept = [
    ...owedOnly(ctx.input.master).filter((l) => !either.has(String(l.id)) && (Number(l.amount) || 0) > 0),
    ...ctx.input.master.filter((l) => l.is_guarantor),
  ].map((l) => keptRow(l, `keep-u${++n}`));
  const rows = [...kept, ...refi.rows.filter((r) => r.source_type === AUTOMIX_SOURCE), ...added];
  const book = bookOf(rows, ctx.input, ctx.f);
  const m = book.metrics;
  const t = ctx.today.metrics;
  const own = new Map(cons.moves.map((x) => [x.id, x]));
  const nNew = (p: Proposal) => nis(sum(p.tranches.map((x) => x.amount)));
  const why = cons.onFreeProperty
    ? `שתי הלוואות: ${refi.label} של המשכנתא בבנק (${nNew(refi)}), וההלוואות הצרכניות מאוחדות כנגד הנכס הנוסף של הלקוח, שאין עליו משכנתא, בשעבוד ראשון${cons.structure === "bank" ? " בבנק" : " אצל מלווה חוץ בנקאי"}.`
    : `שני מלווים: ${refi.label} של המשכנתא בבנק (${nNew(refi)}), וההלוואות הצרכניות מאוחדות אצל מלווה חוץ בנקאי כנגד אותו נכס (${nNew(cons)}), בשעבוד שני מאחורי המשכנתא.`;
  const u: Proposal = {
    ...refi,
    twoLenders: true,
    goal: "together",
    basis: refi.goal,
    label: LABEL.together,
    tagline: TAGLINE.together,
    section: "together",
    status: "ok",
    note: undefined,
    sameAs: undefined,
    structure: cons.onFreeProperty ? cons.structure : "secondLien",
    ...(cons.onFreeProperty ? { onFreeProperty: true, ...(cons.structure === "bank" && cons.bankTo ? { bankThere: cons.bankTo } : {}) } : {}),
    structureWhy: why,
    ...(cons.lender ? { lender: cons.lender } : {}),
    rows,
    target: Math.round(sum(owedOnly(rows).map((r) => Number(r.amount) || 0))),
    metrics: m,
    delta: { monthly: m.monthly - t.monthly, months: m.months - t.months, totalPaid: m.totalPaid - t.totalPaid, totalCost: m.totalCost - t.totalCost, totalInterest: m.totalInterest - t.totalInterest, pv: m.pv - t.pv },
    balance: undefined,
    guard: undefined,
    costs: {
      prepaymentFees: refi.costs.prepaymentFees + cons.costs.prepaymentFees,
      feesEstimated: refi.costs.feesEstimated || cons.costs.feesEstimated,
      setup: refi.costs.setup + cons.costs.setup,
      financed: true,
      breakEvenMonths: null,
    },
    moves: refi.moves.map((x) => (moved.has(x.id) ? own.get(x.id) ?? x : x)),
    moveGroups: undefined,
    tranches: partTranches([refi, cons], [refi.lender?.name ?? "הבנק", cons.lender?.name ?? "הבנק"]),
    // The union's own figures only: each part's reasons and caveats quote that part's payment and totals.
    // (What the מחזור gives up stays said: a subsidised eligibility loan it repays, fuzz 2027 Z96.)
    reasons: [],
    caveats: Array.from(new Set([...cons.caveats, ...refi.caveats])).filter((c) => !/סך התשלומים|₪[\d,]+ בחודש/.test(c)),
    checks: partChecks(refi.checks, cons.checks, cons.lender?.name ?? "האיחוד", cons.twoLenders ? BANK_SHARE : null),
    stress: stressOf(ctx.ref.book ?? ctx.today, book),
  };
  return withHousehold(ctx, { ...u, reasons: figureReasons(ctx, u, why, refi.reasons.filter((x) => ELIGIBILITY_REASON.test(x))) });
}

/**
 * משכנתא הפוכה (owner, 2026-12-02: the best offer for the client's situation, age included). From 60 a
 * client can clear the debts with a loan on the home that has no monthly payment: the interest accrues and
 * the loan is repaid when the home is sold. The bank structures cannot see it (it is a different product),
 * so where no goal relieves the payment of a client of 58 or more, the reverse and pension lenders of the
 * office's table are named, with the age each starts at and the largest share of the home it lends, and
 * today's debt is set against the largest share. The share a lender gives grows with age; the reverse tool
 * prices it.
 */
function reverseOf(input: AutoMixInput, ctx: Ctx, proposals: Proposal[]): AutoMixResult["reverse"] {
  const age = input.profile.age;
  if (!age || age < REVERSE_MIN_AGE - 2) return null;
  const pay = proposals.find((p) => p.goal === "payment");
  if (pay && pay.status === "ok") return null;
  // (Nor where the money asked for comes inside a deal on the sheet: what is set against the home here is today's debt alone.)
  if (ctx.ref.unwritten && proposals.some((p) => p.status === "ok")) return null;
  // The senior block's own verdicts (seniorOf: end age, value, amounts, grade), so the line and the table agree
  // (Astra review F14); a product with no price on the book is not named with one.
  const block = seniorOf(input, ctx);
  const rows = (block?.rows ?? []).filter((r) => r.ok || r.minAge > age);
  const lenders = rows
    .map((r) => ({ lender: r.name, kind: r.kind === "bank" ? "בנק, גיל שלישי" : "גיל שלישי", floor: r.rates.kz ?? r.rates.klz ?? NaN, ltv: r.ltv === null ? null : Math.round(r.ltv * 1000) / 10, minAge: r.minAge }))
    .filter((r) => Number.isFinite(r.floor))
    .filter((r, i, all) => all.findIndex((x) => x.lender === r.lender) === i);
  if (!lenders.length) return null;
  const owed = Math.round(sum(owedOnly(input.master).map((l) => Math.max(0, Number(l.amount) || 0))));
  const share = ctx.propertyValue ? owed / ctx.propertyValue : null;
  const named = new Set(lenders.map((l) => l.lender));
  const fitsNow = rows.filter((r) => r.ok && r.minAge <= age && named.has(r.name));
  const fits = share === null || !fitsNow.length ? null : fitsNow.some((r) => r.fits === true);
  return { lenders, owed, share, fits, age };
}

/** The lender of the book a non-bank line is priced at, as the sheet shows it. */
function lenderLineOf(ctx: Ctx): LenderLine {
  const l = ctx.lender!;
  const prime = primeOf(ctx.input);
  const rates: LenderLine["rates"] = {};
  const ladder: ("prime" | "kz")[] = [];
  for (const k of lenderTracks(l)) {
    if (k !== "prime" && k !== "kz" && k !== "klz") continue;
    const r = lenderTrackRate(l, k, ctx.pricing.tier.grade, prime);
    if (r === null) {
      if (k === "prime" || k === "kz") ladder.push(k);
    } else rates[k] = round2(r);
  }
  const sources = sourcesOf(l);
  return {
    name: l.lender,
    ltv: ctx.lenderLtv,
    fee: ctx.pricing.tier.openingFee,
    key: l.key,
    lien: l.lien,
    kind: l.kind,
    ...(l.dear ? { dear: true as const } : {}),
    senior: isSenior(l),
    rates,
    ...(ladder.length ? { ladder } : {}),
    pti: l.pti,
    minAmount: l.minAmount,
    maxAmount: l.maxAmount,
    ageEnd: ctx.ageEnd,
    ageStated: l.ageEnd !== null,
    feeEstimated: l.fee.pct === null && l.fee.nis === null,
    accepts: l.accepts,
    ...(ctx.accept && ctx.accept.signs.length ? { accept: viewOf(ctx.accept) } : {}),
    exit: l.exit,
    notes: l.notes,
    sources,
  };
}

/** One of a lender's offers: its own price, or its dearer one past half the income (policies.ts beyond). */
const offerKey = (l: { key?: string; dear?: true } | null | undefined): string | undefined => (l?.key ? `${l.key}${l.dear ? "+" : ""}` : undefined);
/** The finished rows of an answer keep the household's payments within half the income. */
function withinHalf(x: Solved): boolean {
  const income = Number(x.ctx!.input.profile.income);
  if (!(income > 0)) return true;
  const { rows } = rowsOf(x.ctx!, x.plan);
  const { ratio } = affordability(rows, x.ctx!.input.inflation, income, false, otherPays(x.ctx!.input, rows));
  return ratio === null || ratio - freedOf(x.ctx!.input) / income <= PTI_MAX + 0.0005;
}
/**
 * The market's estimate stands for a deal no named lender fits. Where it was solved beside lenders that do (prepare: they
 * write one track alone), it is left out of every goal one of them answers on the same lien: at a price nobody sells it
 * took the goal from a real offer ₪85 a month over it (review, 2026-12-23).
 */
function realFirst(goal: GoalId, xs: Solved[]): Solved[] {
  const est = (x: Solved) => x.ctx?.pricing.tier.tier === "nonbank" && !x.ctx.lender && x.ctx.lenders > 0;
  if (!xs.some(est)) return xs;
  const real = xs.filter((x) => x.ctx?.lender && quickJudge(x.ctx, goal, x).status === "ok");
  return xs.filter((x) => !est(x) || !real.some((r) => r.ctx!.variant === x.ctx!.variant));
}
/** The month what a lender says of a product is from, as the sheet writes it. */
const saidOn = (key: string): string => { const at = SAID[key]?.asOf; return at ? `${at.slice(5, 7)}/${at.slice(0, 4)}` : "12/2026"; };

/** 0: the lender or the bank takes clients like this one; 1: case by case; 2: hardly ever. */
function sureOf(x: Solved): 0 | 1 | 2 {
  return sureAt(x.ctx);
}
function sureAt(c: Ctx | undefined): 0 | 1 | 2 {
  // (A bank's record counts as a lender's does: the banks of each level said yes about as often. acceptance.ts CHANCE.)
  if (c?.pricing.tier.tier !== "nonbank") return c?.accept?.doubt ?? 0;
  // (A non-bank deal with no lender to name is no one's word: for a client with marks, after every named lender.)
  if (!c.accept) return signsOf(c.input.analysis).length ? 2 : 0;
  return c.accept.doubt;
}
const chanceOf = (c: Ctx | undefined): number => (["likely", "case", "unlikely"] as const).map((l) => CHANCE[l])[sureAt(c)];
/** The way money is raised or a debt due is cleared: the cheapest there is, or for a client with marks the one offered (a likelier lender can be a little dearer). */
const wayWord = (ctx: Ctx): string => (signsOf(ctx.input.analysis).length ? "הדרך המוצעת" : "הדרך הזולה ביותר");
/** Lenders solved per structure: one more for a client with marks (tiers.ts lenderChoices). */
/** Lenders solved for the one deal that repays the mortgage and the loans on the lines that weigh cost too: the largest build of a sheet. */
const JOINT_LENDERS = 4;
const picksOf = (input: AutoMixInput): number => MAX_PICKS + (signsOf(input.analysis).length ? 1 : 0) + ONE_TRACK_PICKS + ALSO_PICKS + PART_ALONE; // (tiers.ts lenderChoices; the loops stop at the choices there are)
/** Is this answer's lender less likely to take the client than the one it would replace? (No later step undoes the choice.) */
const lessSure = (c: Ctx | undefined, than: Ctx | undefined) => sureAt(c) > sureAt(than);

/** Does a solved answer lend within its lender's own loan size (lender-book.ts)? Bank answers and unnamed lenders always do. */
function lenderSizeOk(x: Solved): boolean {
  const c = x.ctx;
  if (!c?.lender || c.pricing.tier.tier !== "nonbank" || (!c.lender.minAmount && !c.lender.maxAmount)) return true;
  const lent = sum(rowsOf(c, x.plan).tranches.map((t) => t.amount));
  // Nothing lent is no loan of this lender's at all.
  return lent < 0.5 || (lent >= (c.lender.minAmount ?? 0) - 0.5 && lent <= (c.lender.maxAmount ?? Infinity) + 0.5);
}

const REFI_GOALS: GoalId[] = ["payment", "savings", "balanced", "years", "stable"];

/**
 * The limits that bind this file at a bank and not at every lender of the book: the bank's age practice when it
 * leaves less than the mortgage's own remaining term (relief needs at least that term), directive 329's LTV over its
 * ceiling, its payment-to-income cap, and an age the bank refuses outright. Empty: whatever the bank cannot do here,
 * no non-bank lender's rules would do either.
 */
function bankLimits(ctx: Ctx): string[] {
  const out: string[] = [];
  const profile = ctx.input.profile;
  if (ctx.blocked) out.push(ctx.blocked.replace(/\.$/, ""));
  const mortgage = ctx.debts.filter((d) => d.group === "mortgage");
  const longest = Math.max(0, ...mortgage.map((d) => d.months));
  if (!ctx.blocked && profile.age && !ctx.override && longest > 0 && Math.floor(AGE_AT_END - profile.age) * 12 < longest)
    out.push(`גיל ${profile.age}: בבנק ההלוואה מסתיימת עד גיל ${AGE_AT_END}, ${Math.floor(AGE_AT_END - profile.age)} שנים, קצר מ-${Math.round(longest / 12)} השנים שנשארו למשכנתא היום`);
  const mortgageBal = sum(mortgage.map((d) => d.balance));
  if (ctx.propertyValue && mortgageBal / ctx.propertyValue > LTV_MAX[profile.propertyType]) out.push(`שיעור המימון ${pct(mortgageBal / ctx.propertyValue)}, מעל ${pct(LTV_MAX[profile.propertyType])} של הוראה 329`);
  const income = profile.income && profile.income > 0 ? profile.income : null;
  const pti = income ? affordability(ctx.input.master, ctx.input.inflation, income, true, otherPays(ctx.input, ctx.input.master)) : null;
  if (pti && (pti.ratio === null || pti.ratio > PTI_MAX)) out.push(`יחס ההחזר היום חורג ממגבלת ${pct(PTI_MAX)} של הוראה 329 (${pti.value})`);
  return out;
}

/** Why the bank refused a goal, in one sentence: the line's own note, and what of directive 329 or the bank's practice binds this file. */
function bankWhy(ctx: Ctx, p: Proposal): string {
  if (ctx.blocked) return ctx.blocked;
  const profile = ctx.input.profile;
  const parts: string[] = [];
  const income = profile.income && profile.income > 0 ? profile.income : null;
  const pti = income ? affordability(ctx.input.master, ctx.input.inflation, income, true, otherPays(ctx.input, ctx.input.master)) : null;
  if (pti && (pti.ratio === null || pti.ratio > PTI_MAX)) parts.push(`יחס ההחזר היום חורג ממגבלת ${pct(PTI_MAX)} של הוראה 329 (${pti.value})`);
  const mortgageBal = sum(ctx.debts.filter((d) => d.group === "mortgage").map((d) => d.balance));
  if (ctx.propertyValue && mortgageBal / ctx.propertyValue > LTV_MAX[profile.propertyType]) parts.push(`שיעור המימון ${pct(mortgageBal / ctx.propertyValue)}, מעל ${pct(LTV_MAX[profile.propertyType])} של הוראה 329`);
  const note = p.note ? p.note.replace(/\.$/, "") : "אין תמהיל בבנק שעומד בכללים";
  return parts.length ? `${parts.join("; ")}. ${note}.` : `${note}.`;
}

/**
 * These goals at the NAMED lenders of the book. Where no lender fits behind the mortgage the book's market estimate is
 * solved there instead, and it could win the goal (a structure keeps it within a material step) and then be left out as
 * nobody's offer, with a lender that takes the first lien never asked (a made-up household, 2026-12-19: freesbe's
 * ₪25,874 under the request's ₪26,452). So a goal answered by the estimate is asked again on the first lien alone.
 */
function namedOffers(input: AutoMixInput, goals: GoalId[]): Proposal[] {
  const at = { ...input, goals, ...(goals.includes("savings") ? { fair: true } : {}), profile: { ...input.profile, tier: "nonbank" as const } };
  const good = (p: Proposal) => p.status === "ok" && !!p.lender;
  const r = buildAutoMix(at);
  const first = r.ok ? r.proposals : [];
  const unnamed = first.filter((p) => p.status === "ok" && !p.lender && p.structure === "secondLien").map((p) => p.goal);
  if (!unnamed.length) return first;
  const again = buildAutoMix({ ...at, goals: unnamed, onlyVariant: "firstLien" });
  const swap = again.ok ? again.proposals.filter(good) : [];
  return first.map((p) => (unnamed.includes(p.goal) ? swap.find((x) => x.goal === p.goal) ?? p : p));
}

/**
 * A מחזור GOAL THE BANK REFUSES, AT A LENDER THAT WOULD WRITE IT (/aa111test, owner 2026-12-12). A client of a bank
 * tier keeps every line the bank can write: the bank is the incumbent and stays where it answers. Where a מחזור goal
 * is unavailable at the bank (329's payment-to-income or LTV, the bank's age practice, no mix within its rules), the
 * same goal is solved at the non-bank lenders of the book that take this client (their own LTV, PTI cap, age, loan
 * size and price, each structure, first lien in place of the bank mortgage or second behind it), and an offer there
 * stands in the line with the bank's reason. Never where the advisor fixed the lender kind, never for a client in
 * insolvency (no lender of the book writes it), never under bounds.
 */
function nonbankFallback(input: AutoMixInput, ctx: Ctx, proposals: Proposal[]): GoalId[] {
  const tier = ctx.pricing.tier;
  if (input.profile.tier !== "auto" || tier.tier === "nonbank" || tier.grade === "D") return [];
  // A goal the bank does not offer: unavailable at the bank, or no gain there while a limit only a bank is held to
  // binds this file (bankLimits): a non-bank lender's own limits (age at the end, LTV) may leave room the bank's do not.
  // And where the mortgage is at a non-bank lender today, the bank is no incumbent whose "no gain" ends the question (a
  // made-up household, 2026-12-20: "no saving" at the bank on a sheet whose balanced line at הראל saved ₪236,000; the
  // saving there is ₪576,000).
  const limited = bankLimits(ctx).length > 0 || ctx.homeNonbank;
  // (A goal folded onto another, sameAs, is solved too: its primary may be replaced.)
  const refused = proposals.filter((p) => REFI_GOALS.includes(p.goal) && (p.status === "unavailable" || (limited && p.status === "no-gain")) && p.section === "refi");
  // A client whose mortgage is at a non-bank lender today: each goal the bank does answer is asked there too, and the bank
  // keeps the line unless the other is materially better on that goal's own measure (made-up household 701/16: ₪3,015,000
  // at the bank as "the most saved", ₪2,745,000 at הראל, and only the stability line hinted at it).
  const both = ctx.homeNonbank ? proposals.filter((p) => p.status === "ok" && p.structure === "bank" && p.section === "refi" && (["savings", "balanced", "years", "stable"] as GoalId[]).includes(p.goal)) : [];
  if (!refused.length && !both.length) return [];
  const named = namedOffers(input, [...refused, ...both].map((p) => p.goal));
  const out: GoalId[] = [];
  for (const p of refused) {
    const np = named.find((x) => x.goal === p.goal);
    // Only an offer at a NAMED lender of the book stands in a bank line (Astra review F05: the ladder's estimate,
    // when no product fits, is no lender's offer).
    if (!np || np.status !== "ok" || !np.lender) continue;
    // What the bank line says, and where the lender's own limits differ from the bank's: the line does not claim the
    // difference is the cause (Astra review F04), it shows both.
    const why = bankWhy(ctx, p);
    const where = `אצל ${np.lender.name}, ${np.structure === "secondLien" ? "בשעבוד שני מאחורי המשכנתא" : "בשעבוד ראשון במקום המשכנתא הקיימת"}`;
    const own = [
      np.lender.ageEnd && np.lender.ageEnd !== AGE_AT_END ? `עד גיל ${np.lender.ageEnd} בסיום (בבנק ${AGE_AT_END})` : null,
      np.lender.ltv ? `מימון עד ${pct(np.lender.ltv)}` : null,
      np.lender.pti ? `יחס החזר עד ${pct(np.lender.pti)}` : null,
    ].filter(Boolean);
    const lead = `${p.status === "no-gain" ? "בבנק אין כאן שיפור" : "בבנק אין כאן הצעה"}: ${why} ${where} נבנתה הצעה לפי כללי המלווה בספר גופי המימון${own.length ? ` (${own.join(", ")})` : ""}. המחיר הערכה, ויש לקבל הצעה בפועל לפני ההגשה.`;
    const i = proposals.indexOf(p);
    proposals[i] = { ...np, section: "refi", sameAs: undefined, bankRefused: why, reasons: withLead(np.reasons, lead), twin: np.twin && np.twin.lender?.key === np.lender.key && np.twin.structure === np.structure ? { ...np.twin, section: "refi", bankRefused: why, reasons: withLead(np.twin.reasons, lead) } : undefined };
    out.push(p.goal);
  }
  // קיצור שנים promises the soonest end, and חיסכון מקסימלי the least paid. Where a line that took a refused goal's place
  // beats the bank's own line at its own promise by a material step, the goal is solved at those lenders too, and the
  // bank's answer is said (made-up households, 2026-12-19: 11 years at the bank beside a stability line of 8; ₪37,000
  // more on the saving line than on the stability one).
  const total = (p: Proposal) => p.stress[0]?.totalPaid ?? p.metrics.totalPaid;
  const step = MATERIAL.cost(todayCostOf(ctx));
  const big = MATERIAL.monthly(ctx.ref.monthly);
  const worth = (p: Proposal) => p.metrics.monthly + total(p) / RELIEF_PRICE_MAX;
  const peak = (p: Proposal) => Math.max(...p.stress.map((x) => x.peakMonthly));
  const worst = (p: Proposal) => (p.stress.length ? Math.max(...p.stress.map((x) => x.totalPaid)) : total(p));
  // NO LINE GETS DEARER BY CHANGING LENDER (owner, 2026-12-20: "no regressions as well"; review of the same day: מאוזן
  // moved for ₪382 a month at ₪40,356 more in all). Another lender takes the bank's line only where it is better at the
  // goal's own promise and the total, in the forecast and in the worst case, is the bank's or within a material step of it.
  const near = (x: Proposal, own: Proposal) => total(x) <= total(own) + step && worst(x) <= worst(own) + step;
  const sooner = (x: Proposal, own: Proposal) => x.metrics.months <= own.metrics.months - MATERIAL.months && total(x) <= ctx.ref.paid;
  const beats: Partial<Record<GoalId, (x: Proposal, own: Proposal) => boolean>> = {
    years: (x, own) => sooner(x, own) && near(x, own),
    savings: (x, own) => total(x) <= total(own) - step && 0.75 * total(x) + 0.25 * worst(x) <= 0.75 * total(own) + 0.25 * worst(own) - step && x.metrics.monthly <= ctx.budget + 0.5,
    balanced: (x, own) => worth(x) <= worth(own) - big && total(x) <= total(own) + 1 && x.metrics.monthly <= own.metrics.monthly + 0.5 && worst(x) <= worst(own) + step,
    stable: (x, own) => peak(x) <= peak(own) - big && near(x, own),
  };
  // (The saving first: the line it finds can end sooner than the years line, and is held against it.)
  for (const goal of ["savings", "balanced", "years", "stable"] as const) {
    const at = proposals.findIndex((p) => p.goal === goal && (p.status === "ok" || (goal === "savings" && p.status === "no-gain")) && p.structure === "bank");
    const own = proposals[at];
    if (!own) continue;
    const asked = both.some((p) => p.goal === goal);
    if (!asked && ((goal !== "years" && goal !== "savings") || !proposals.some((p) => out.includes(p.goal) && p.status === "ok" && beats[goal]!(p, own)))) continue;
    const y = (asked ? named : namedOffers(input, [goal])).find((p) => p.goal === goal && p.status === "ok" && !!p.lender);
    if (!y || !beats[goal]!(y, own)) {
      // (A sooner end that costs more stays a note on the bank's line.)
      if (y && goal === "years" && sooner(y, own))
        proposals[at] = { ...own, caveats: [...own.caveats, `אצל ${y.lender!.name} החוב היה נגמר מוקדם יותר, בעוד ${yrs(y.metrics.months)}, בהחזר של ${nis(y.metrics.monthly)}, אבל ${total(y) > total(own) + 1 ? `סך התשלומים גבוה ב-${nis(total(y) - total(own))}${worst(y) > worst(own) + step ? ` (ובתרחיש הגרוע ב-${nis(worst(y) - worst(own))})` : ""}` : `בתרחיש הגרוע סך התשלומים גבוה ב-${nis(worst(y) - worst(own))}`} מאשר כאן.`] };
      continue;
    }
    const where = `אצל ${y.lender!.name}, ${y.structure === "secondLien" ? "בשעבוד שני מאחורי המשכנתא" : "בשעבוד ראשון במקום המשכנתא הקיימת"}`;
    const more = total(y) > total(own) + 1 ? `, וסך התשלומים גבוה ב-${nis(total(y) - total(own))} מאשר בבנק` : "";
    const high = own.stress.length && peak(y) > peak(own) + big ? ` בתרחיש הגרוע ההחזר הגבוה ביותר הוא ${nis(peak(y))}, מול ${nis(peak(own))} בבנק.` : "";
    const later = y.metrics.months >= own.metrics.months + MATERIAL.months ? `, והחוב נגמר בעוד ${yrs(y.metrics.months)} במקום ${yrs(own.metrics.months)}` : "";
    const lead =
      goal === "years"
        ? `בבנק החוב נגמר בעוד ${yrs(own.metrics.months)}, בהחזר של ${nis(own.metrics.monthly)} בחודש. ${where} הוא נגמר בעוד ${yrs(y.metrics.months)}, בהחזר של ${nis(y.metrics.monthly)}${more}.`
        : goal === "savings"
          ? `${own.status === "ok" ? `בבנק משלמים בסך הכול ${nis(total(own))}` : "בבנק אין חיסכון שמצדיק מהלך"}. ${where} משלמים ${nis(total(y))}.`
          : goal === "balanced"
            ? `בבנק ההחזר ${nis(own.metrics.monthly)} בחודש וסך התשלומים ${nis(total(own))}. ${where} ההחזר ${nis(y.metrics.monthly)} וסך התשלומים ${nis(total(y))}${later}.`
            : `בבנק ההחזר הגבוה ביותר בתרחיש הגרוע הוא ${nis(peak(own))}. ${where} הוא ${nis(peak(y))}${more}.`;
    proposals[at] = { ...y, section: "refi", sameAs: undefined, reasons: withLead(y.reasons, `${lead}${goal === "stable" ? "" : high} המחיר הערכה, ויש לקבל הצעה מהמלווה.`), twin: y.twin && y.twin.lender?.key === y.lender!.key && y.twin.structure === y.structure ? { ...y.twin, section: "refi", reasons: withLead(y.twin.reasons, `ההצעה ${where}. המחיר הערכה, ויש לקבל הצעה מהמלווה.`) } : undefined };
    out.push(goal);
  }
  // Another lender's line that ends sooner than קיצור שנים, at more money, is named on it (made-up household 503/8).
  const ya = proposals.findIndex((p) => p.goal === "years" && p.status === "ok");
  if (ya >= 0) {
    const own = proposals[ya];
    const said = proposals
      .filter((p) => p.goal !== "years" && out.includes(p.goal) && p.status === "ok" && !p.sameAs && p.section === "refi" && p.lender && sooner(p, own))
      .map((p) => `${p.label} אצל ${p.lender!.name} מסתיים מוקדם יותר, בעוד ${yrs(p.metrics.months)}${total(p) > total(own) + 1 ? `, אבל סך התשלומים בו גבוה ב-${nis(total(p) - total(own))} מאשר כאן` : ""}.`);
    if (said.length) proposals[ya] = { ...own, caveats: [...own.caveats, ...said] };
  }
  // Fold again among the lines this changed (Astra review F06): identical answers point at the first.
  // (Two lines that pointed at one that moved are freed together, and fold onto each other.)
  const loose = new Set<GoalId>(out);
  for (const p of proposals)
    if (p.sameAs && (out.includes(p.sameAs) || out.includes(p.goal))) {
      p.sameAs = undefined;
      loose.add(p.goal);
    }
  for (let i = 0; i < proposals.length; i++)
    for (let j = i + 1; j < proposals.length; j++)
      if (loose.has(proposals[j].goal) && !proposals[j].sameAs && !proposals[i].sameAs && proposals[i].status === "ok" && proposals[j].status === "ok" && sameMix(proposals[i], proposals[j])) proposals[j].sameAs = proposals[i].goal;
  // (What the bank refused, and that alone: a goal it answered, and another lender answers better, is no refusal.)
  return out.filter((g) => refused.some((p) => p.goal === g));
}

/**
 * WHAT AN איחוד IS BUILT FROM (owner, 2026-12-18: "איחוד הלוואות should always be calculated with the input that will be
 * given from the user regarding value of property, age, income"): the value of a property of the client's (the home, or
 * the other, mortgage-free one), the household's net income and the youngest borrower's age, as typed or read from the
 * client's card. They set what a lender may lend against the property, the payment it may carry and the longest term;
 * with one of them missing its rule went unchecked and the line promised what no lender had agreed to. The value the
 * report states (the bank's, from the day the mortgage was given) is not the client's word on it: the מחזור lines still
 * read it, the איחוד does not stand on it.
 */
export function consolidationNeeds(profile: ClientProfile): NonNullable<AutoMixResult["consolidationNeeds"]> {
  const has = (x: number | null | undefined) => !!x && x > 0;
  return [
    ...(has(profile.propertyValue) || has(profile.freeProperty) ? [] : ["propertyValue" as const]),
    ...(has(profile.income) ? [] : ["income" as const]),
    ...(has(profile.age) ? [] : ["age" as const]),
  ];
}
const NEED_WORDS: Record<ReturnType<typeof consolidationNeeds>[number], string> = { propertyValue: "שווי הנכס", income: "הכנסה נטו", age: "גיל הלווה הצעיר" };

/**
 * THE LOWEST-PAYMENT LINES (owner, 2026-12-18: "drop the החזר חודשי as much as possible … in expense of paying more in
 * general"): החזר חודשי נמוך, איחוד בהחזר נמוך and מחזור ואיחוד בהחזר נמוך, built again with no price on relief
 * (rules.ts LOWEST_PRICE_MAX) under every other rule: 329, the client's value, age and income, the lenders' own
 * limits, the five-year payment guard. A pass of its own beside the main build, not a change in it: the priced payment
 * goal also weighs מאוזן and funds the combined savings, and pricing it at nothing moved those lines (2026-12-18: one
 * savings line lost and one ₪308k worse on 36 new files).
 */
const LOWEST_LINES: GoalId[] = ["payment", "consolidatePayment", "togetherPayment"];
/**
 * מחזור ואיחוד בהחזר נמוך is the lowest payment of the two products TOGETHER: where one of them alone already pays less,
 * the mortgage's part raises the payment (a client of 68 refinances to 12 years at most; 2026-12-18, a new file:
 * ₪20,868 together beside ₪13,749 for the איחוד alone), and the name is not true of it. (Within a material step of the
 * single product and cheaper in total, it stands: as low, for less.) The mix keeps its place as the section's balanced
 * line when that one is missing, which is what it is (its relief at the owner's price, or a saving); else it goes, and
 * the single product's line stands as the lowest.
 */
/**
 * What a lowest payment rests on, said on it: how much of it is CPI-linked and what it pays in ten years, and the best
 * price approved so far for such a loan (approvals.ts low), with the lender that gave it.
 */
function sayLowest(ctx: Ctx, p: Proposal): void {
  if (p.status !== "ok" || !LOWEST_LINES.includes(p.goal)) return;
  const on = owedOnly(p.rows).filter((l) => l.group === "mortgage" || l.source_type === AUTOMIX_SOURCE);
  const linked = linkedShareOf(p.rows);
  const more: string[] = [];
  if (linked > Math.max(LINKED_MAX, ctx.base.linkedToday) + 0.005) {
    // The linked rows' own payment, today and then: the household's whole payment falls as its other loans end, and said
    // beside "it rises" it contradicted it (independent review 3: ₪3,122 in ten years on a line of ₪9,103).
    const rows = on.filter((l) => isLinkedPath(Number(l.path_id)));
    const at = [120, 60].find((m) => rows.every((l) => Number(l.months) >= m));
    const then = at ? sum(rows.map((l) => priceRow(l, ctx.input.inflation, ctx.f).pay[0][at - 1] ?? 0)) : 0;
    const now = sum(rows.map((l) => priceRow(l, ctx.input.inflation, ctx.f).typedMonthly));
    more.push(
      at && then > now
        ? `${pct(linked)} מהאשראי בנכס צמודים למדד: ההחזר על החלק הזה, ${nis(now)} היום, עולה לפי התחזית ל-${nis(then)} בעוד ${at / 12} שנים.`
        : `${pct(linked)} מהאשראי בנכס צמודים למדד, וההחזר על החלק הזה עולה עם המדד.`
    );
  }
  // The middle approval is what the line is priced at. Where a lender that fits this very loan has approved better to
  // two households or more, the price to ask for is named, and who gave it (a clean client's only: the dear end is
  // what a marked one gets).
  if (p.lender?.key && ctx.pricing.tier.grade === "A") {
    const theirs = p.tranches.filter((x) => !x.schedule && (p.tranches.some((y) => y.lender) ? x.lender === p.lender!.key : true));
    const annuity = (a: number, rate: number, years: number) => (a * rate) / 1200 / (1 - (1 + rate / 1200) ** (-12 * years));
    const amount = sum(theirs.map((x) => x.amount));
    const now = sum(theirs.map((x) => annuity(x.amount, x.rate, x.years)));
    const cap = (pti?: number | null) => (ctx.input.profile.income ? (pti ?? PTI_MAX) * ctx.input.profile.income : Infinity);
    // (Asked as this line stands: its own loan, on the property it stands on, with everything that property secures. The
    // sheet's own question screens the mortgage alone, and named a lender capped under the line: independent review 3.)
    const value = p.onFreeProperty ? ctx.input.profile.freeProperty ?? null : ctx.propertyValue || null;
    const secured = p.onFreeProperty ? amount : sum(on.map((l) => Number(l.amount) || 0));
    const ask = { ...lenderAskOf(ctx.input, ctx.debts, p.lender.lien === "first" ? "firstLien" : "secondLien", ctx.pricing.tier, amount, ctx.override), amount, value, ltv: value ? secured / value : null, /* (All of it, and not a part.) */ ahead: undefined };
    const best = (value ? lenderFit(ask) : [])
      .filter((f) => f.ok && f.accept.level === "likely" && APPROVALS.lenders[f.product.key]?.kz?.low !== undefined)
      .map((f) => {
        const low = APPROVALS.lenders[f.product.key]!.kz!.low!;
        const years = Math.min(TERM_MAX_YEARS, f.years);
        return { f, low, years, pay: annuity(amount, low, years) };
      })
      .filter((x) => x.pay <= cap(x.f.product.pti))
      .sort((x, y) => x.pay - y.pay)[0];
    if (best && now - best.pay >= 50)
      more.push(
        `המחיר כאן הוא האמצע של האישורים במשרד. ${best.f.product.lender} כבר אישר ק"צ ${best.low.toFixed(2)}%: במחיר הזה, ל-${best.years} שנים, ההחזר הוא כ-${nis(p.metrics.monthly - now + best.pay)}${best.f.product.key === p.lender.key ? "" : ", וכדאי לבקש הצעה גם שם"}.`
      );
  }
  if (more.length) p.caveats = [...p.caveats, ...more];
}
/** Fold again among the lines a step changed: identical answers of one section point at the first. */
function foldAgain(proposals: Proposal[], changed: Set<GoalId>): void {
  for (const p of proposals) if (p.sameAs && (changed.has(p.sameAs) || changed.has(p.goal))) p.sameAs = undefined;
  for (let i = 0; i < proposals.length; i++)
    for (let j = i + 1; j < proposals.length; j++) {
      const [a, b] = [proposals[i], proposals[j]];
      if (a.sameAs || b.sameAs || a.status !== "ok" || b.status !== "ok" || a.section !== b.section) continue;
      if (sameMix(a, b) && a.structure === b.structure && a.lender?.name === b.lender?.name && !!a.onFreeProperty === !!b.onFreeProperty) {
        // (The lowest-payment line is the one folded: the other goal's line also carries the recommendation and the saving.)
        if (LOWEST_LINES.includes(a.goal)) a.sameAs = b.goal;
        else b.sameAs = a.goal;
      }
    }
}
/** How sure a line's lender or bank is to take the client: 0 likely (or a clean client), 1 case by case, 2 hardly. */
function doubtOf(p: Proposal, marked: boolean): 0 | 1 | 2 {
  // (A non-bank deal with no lender to name is no one's word: sureAt's rule.)
  if (marked && !p.lender && (p.structure === "firstLien" || p.structure === "secondLien")) return 2;
  // (A mix of a bank and a lender is as sure as the less sure of the two.)
  return Math.max(p.lender?.accept?.doubt ?? 0, p.bankTo?.accept?.doubt ?? 0, p.bankThere?.accept?.doubt ?? 0) as 0 | 1 | 2;
}
const lineChance = (p: Proposal, marked: boolean): number => [CHANCE.likely, CHANCE.case, CHANCE.unlikely][doubtOf(p, marked)];
const markedOf = (ctx: Ctx): boolean => signsOf(ctx.input.analysis).length > 0;
/**
 * A mix outside the banks that no lender of the book would write is no mix to offer (owner, 2026-12-24: "the תמהיל needs to
 * fit the גוף מימון we are supposed to reach out to"). It stood at the market's estimate, and the list beside it held nobody
 * who gives it. On the sheet's own build alone: inside, an estimate still says what a lender like that could do.
 */
const NOBODY = "אין מלווה ברשימה שנותן תמהיל כזה ללקוח הזה.";
/** An offered mix that a bank, or a lender of the book, gives. A promise made of a nested build rests on such a one alone. */
const someoneGives = (p: Proposal): boolean => p.status === "ok" && (!p.structure || p.structure === "bank" || !!p.lender?.name);
function namedOnly(proposals: Proposal[]): void {
  proposals.forEach((p, i) => {
    // (The money asked for has its own rule: with nobody to give it, the sheet is built against another yardstick, secondLook.)
    if (p.status !== "ok" || p.goal === "cashOut" || p.structure === "bank" || !p.structure || p.lender?.name || !p.moves.some((m) => m.action !== "keep")) return;
    proposals[i] = p.spare?.lender?.name ? spareOf(p) : { ...p, status: "unavailable", sameAs: undefined, note: NOBODY };
    for (const x of proposals) if (x.sameAs === p.goal) x.sameAs = undefined;
  });
  // (What was folded into it is the same mix with the same nobody behind it.)
  if (proposals.some((p) => p.status === "ok" && p.goal !== "cashOut" && p.structure && p.structure !== "bank" && !p.lender?.name && p.moves.some((m) => m.action !== "keep"))) namedOnly(proposals);
}
/** The next surest lender's answer, in the place of a line that was taken off. */
const spareOf = (p: Proposal): Proposal => ({ ...p.spare!, goal: p.goal, label: p.label, tagline: p.tagline, section: p.section, sameAs: undefined });
/**
 * מחזור ואיחוד stands beside the single products, so it gives what one of them alone does not: a lower payment or a lower
 * total. Where a single line pays no more a month and no more in all, moving both products is a worse answer to the same
 * question, and the line goes (two recorded reports at 68, 2026-12-20: ₪7,621 and ₪964,000 beside an איחוד of ₪7,233
 * and ₪930,000; three of two hundred made-up households). The lowest-payment line is honestTogether's.
 */
function bothOrOne(proposals: Proposal[]): void {
  const total = (p: Proposal) => p.stress[0]?.totalPaid ?? p.metrics.totalPaid;
  const single = proposals.filter((p) => p.status === "ok" && p.section !== "together" && p.section !== "cash");
  for (let i = proposals.length - 1; i >= 0; i--) {
    const p = proposals[i];
    if (p.section !== "together" || p.status !== "ok" || p.goal === "togetherPayment") continue;
    const matched = (q: Proposal) => single.some((x) => x.metrics.monthly <= q.metrics.monthly + 0.5 && total(x) <= total(q));
    if (!matched(p)) continue;
    if (p.spare && !matched(p.spare)) {
      proposals[i] = spareOf(p);
      continue;
    }
    proposals.splice(i, 1);
    for (const x of proposals) if (x.sameAs === p.goal) x.sameAs = undefined;
  }
}
function honestTogether(ctx: Ctx, proposals: Proposal[]): void {
  const i = proposals.findIndex((p) => p.goal === "togetherPayment" && p.status === "ok");
  if (i < 0) return;
  const line = proposals[i];
  const total = (p: Proposal) => p.stress[0]?.totalPaid ?? p.metrics.totalPaid;
  const above = (q: Proposal) => {
    const lower = proposals.filter((p) => p.status === "ok" && (p.goal === "payment" || p.goal === "consolidatePayment") && p.metrics.monthly < q.metrics.monthly - 0.5);
    return lower.some((p) => p.metrics.monthly < q.metrics.monthly - MATERIAL.monthly(ctx.ref.monthly) || total(p) <= total(q));
  };
  if (!above(line)) return;
  if (line.spare && !above(line.spare)) {
    proposals[i] = spareOf(line);
    for (const p of proposals) if (p.sameAs === "togetherPayment") p.sameAs = undefined;
    return;
  }
  // It takes the balanced line's place, when that is missing, only as what that line is: relief at the owner's price or a
  // saving, inside the engine's own third of CPI-linked money, and no worse on both counts than a single product beside it. The mix this pass went as low as it could for is seldom one; the priced line it replaced may be. (Independent
  // review 3, 2026-12-20: a wholly linked mix at ₪773 of total for each ₪1 of relief stood as "מאוזן".)
  const single = proposals.filter((p) => p.status === "ok" && p.section !== "together" && p.section !== "cash");
  const balanced = (p: Proposal) => {
    const relief = ctx.ref.monthly - p.metrics.monthly;
    const cost = p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0;
    return relief > 0.5 && cost <= RELIEF_PRICE_MAX * relief && linkedShareOf(p.rows) <= Math.max(LINKED_MAX, ctx.base.linkedToday) + 0.005 && !single.some((x) => x.metrics.monthly <= p.metrics.monthly + 0.5 && total(x) <= total(p));
  };
  const own = proposals.some((p) => p.goal === "together" && p.status === "ok") ? undefined : [line, PRICED.get(line)].find((p): p is Proposal => !!p && balanced(p));
  if (!own) {
    proposals.splice(i, 1);
    for (const p of proposals) if (p.sameAs === "togetherPayment") p.sameAs = undefined;
    return;
  }
  proposals[i] = { ...own, goal: "together", label: LABEL.together, tagline: TAGLINE.together, sameAs: undefined };
  for (const p of proposals) if (p.sameAs === "togetherPayment") p.sameAs = own === line ? "together" : undefined;
}
/** The priced line a lowest-payment one took the place of (adoptLowest), for honestTogether. */
const PRICED = new WeakMap<Proposal, Proposal>();
/** The CPI-linked share of everything the property secures. */
function linkedShareOf(rows: ImportedLoan[]): number {
  const on = owedOnly(rows).filter((l) => l.group === "mortgage" || l.source_type === AUTOMIX_SOURCE);
  const all = sum(on.map((l) => Number(l.amount) || 0));
  return all ? sum(on.filter((l) => isLinkedPath(Number(l.path_id))).map((l) => Number(l.amount) || 0)) / all : 0;
}
function lowestOf(input: AutoMixInput, lowest: "goal" | "section"): Proposal[] {
  const r = buildAutoMix({ ...input, goals: ["payment"], lowest });
  return r.ok ? r.proposals : [];
}
/**
 * A payment no non-bank deal on these debts can go under: each debt at the lower of what it pays today and its balance
 * at the lowest rate and the longest term any fitting first-lien lender writes, no fee. Where that is not under the
 * bank's answer, the build that could not win is not run; the answer is the same, and an ordinary bank client's time
 * stays what it was. (0, no floor, from the age senior products and balloons start at: a balloon's payment is no
 * regular one.)
 */
function nonbankFloor(input: AutoMixInput, ctx: Ctx, movable: Debt[]): number {
  if ((input.profile.age ?? 99) >= 55) return 0;
  // Every lender that could fit some build on these debts: asked for the movable money and for everything on the home
  // (a first lien repays the locked rows too), and a loan size outside a lender's counts as in, for the sum a build
  // ends up lending is not known here.
  const asks = [sum(movable.map((d) => d.balance)), sum(ctx.debts.map((d) => d.balance))].map((x) => lenderAskOf(input, ctx.debts, "firstLien", ctx.pricing.tier, x, ctx.override));
  const fit = asks.flatMap((o) => lenderFit(o)).filter((f) => f.ok || /^הלוואה (מינימלית|מרבית)/.test(f.why ?? ""));
  if (!fit.length) return Infinity;
  const rate = Math.min(NONBANK.kzRate, ...fit.flatMap((f) => Object.values(f.rates) as number[])) / 1200;
  const months = 12 * Math.max(...fit.map((f) => f.years));
  const per = rate / (1 - (1 + rate) ** -months);
  // (Any row on the home may move with a first lien, a locked one too.)
  const moved = new Set([...movable, ...ctx.debts.filter((d) => d.group === "mortgage")].map((d) => d.id));
  return sum(ctx.debts.map((d) => (moved.has(d.id) ? Math.min(d.due ? Infinity : d.monthly, d.balance * per) : d.monthly)));
}
/**
 * THE LOWEST PAYMENT OVER EVERY KIND OF LENDER. The מחזור line was the lowest at the client's own lender kind, and a
 * non-bank lender was asked only where the bank gave nothing (nonbankFallback). So the day a bank could write some
 * refinance, the line could rise: at 68 a bank's fifteen years against a non-bank lender's thirty, ₪1,020 a month more
 * (2026-12-19, the old build against the new). Asked for every client the advisor left to the report. The bank is the
 * incumbent, and a non-bank lender takes the line only where its payment is materially lower; its bank answer is said.
 */
function lowestAnywhere(input: AutoMixInput, ctx: Ctx, proposals: Proposal[]): boolean {
  const tier = ctx.pricing.tier;
  if (input.profile.tier !== "auto" || tier.tier === "nonbank" || tier.grade === "D" || !ctx.debts.some((d) => d.group === "mortgage" && !d.lock)) return false;
  const i = proposals.findIndex((p) => p.goal === "payment");
  const own = i >= 0 ? proposals[i] : undefined;
  if (!own || (own.status === "ok" && own.lender)) return false;
  const bar = own.status === "ok" ? own.metrics.monthly : ctx.ref.monthly;
  // (Beside a bank's own line: a material step. Where the bank has none and money is due now or asked for, the line is
  // how it is raised, and any payment under the reference is one: judge, "clearing it IS the goal's answer".)
  const step = own.status !== "ok" && ctx.ref.due > 0 ? 0.5 : MATERIAL.monthly(ctx.ref.monthly);
  if (nonbankFloor(input, ctx, ctx.debts.filter((d) => d.group === "mortgage")) >= bar - step) return false;
  const np = namedOffers({ ...input, lowest: "goal" }, ["payment"]).find((p) => p.status === "ok" && !!p.lender);
  if (!np || np.metrics.monthly >= bar - step) return false;
  // (Nor for a payment at a lender that hardly takes such clients, beside a bank's own line.)
  if (own.status === "ok" && doubtOf(np, markedOf(ctx)) === 2) return false;
  const where = `אצל ${np.lender!.name}, ${np.structure === "secondLien" ? "בשעבוד שני מאחורי המשכנתא" : "בשעבוד ראשון במקום המשכנתא הקיימת"}`;
  const limit = bankLimits(ctx)[0];
  const lead = own.status === "ok"
    ? `בבנק ההחזר הנמוך ביותר הוא ${nis(own.metrics.monthly)} בחודש, וסך התשלומים ${nis(own.stress[0]?.totalPaid ?? own.metrics.totalPaid)}. ${where} ההחזר ${nis(np.metrics.monthly)}, וסך התשלומים ${nis(np.stress[0]?.totalPaid ?? np.metrics.totalPaid)}.${limit ? ` ${limit}.` : ""} המחיר הערכה, ויש לקבל הצעה מהמלווה.`
    : `${where} ההחזר ${nis(np.metrics.monthly)} בחודש, והבנק לא נותן הצעה שמורידה אותו.${limit ? ` ${limit}.` : ""} המחיר הערכה, ויש לקבל הצעה מהמלווה.`;
  proposals[i] = { ...np, section: "refi", sameAs: undefined, reasons: withLead(np.reasons, lead) };
  return true;
}
/**
 * The lowest-payment lines take their place where they relieve more than the priced line (never less: the priced one
 * stays where the pass found nothing lower), or as much for less. What the last shekels of relief cost is said on the
 * line, against the priced answer it replaced. Changes `proposals` in place, and returns it.
 */
function adoptLowest(ctx: Ctx, proposals: Proposal[], lines: Proposal[]): Proposal[] {
  const changed = new Set<GoalId>();
  const total = (p: Proposal) => p.stress[0]?.totalPaid ?? p.metrics.totalPaid;
  for (const id of [...LOWEST_LINES, "consolidateNonbank"] as GoalId[]) {
    const i = proposals.findIndex((p) => p.goal === id);
    const old = i >= 0 ? proposals[i] : undefined;
    if (id === "consolidateNonbank" && old?.basis !== "payment") continue;
    const line = lines.find((p) => p.goal === id && p.status === "ok");
    if (!line) continue;
    const gain = old?.status === "ok" ? old.metrics.monthly - line.metrics.monthly : Infinity;
    if (!(gain > 0.5 || (gain >= -0.5 && old && total(line) < total(old) - 1))) continue;
    // (Not at a lender less likely to take the client, unless it takes off enough to make up for the refusals: worthTheDoubt.)
    const offPay = (p: Proposal) => (ctx.ref.monthly - p.metrics.monthly) * lineChance(p, markedOf(ctx));
    if (old?.status === "ok" && doubtOf(line, markedOf(ctx)) > doubtOf(old, markedOf(ctx)) && (gain < MATERIAL.monthly(ctx.ref.monthly) || offPay(line) <= offPay(old))) continue;
    const next: Proposal = { ...line, sameAs: undefined, caveats: line.caveats.slice() };
    if (old?.status === "ok" && total(line) - total(old) >= MATERIAL.cost(todayCostOf(ctx)))
      next.caveats.push(`ההחזר כאן הוא הנמוך ביותר שהכללים מאפשרים. בהחזר של ${nis(old.metrics.monthly)}, ${nis(gain)} יותר בחודש, משלמים ${nis(total(line) - total(old))} פחות בסך הכול.`);
    if (old?.status === "ok") PRICED.set(next, old);
    if (i >= 0) proposals[i] = next;
    else {
      // In the section's order: after its מאוזן, before its saving; a section of its own at the end.
      const at = proposals.findIndex((p) => p.section === next.section && p.goal !== "consolidate" && p.goal !== "together");
      const last = proposals.reduce((b, p, k) => (p.section === next.section ? k : b), -1);
      proposals.splice(at >= 0 ? at : last >= 0 ? last + 1 : proposals.length, 0, next);
    }
    changed.add(id);
  }
  // Never above another mortgage line on the same terms: the cost stage may stop a few shekels over the floor
  // (SLIVER_GIVE) where another goal's mix stands under it, and that mix is then this line's too (fuzz 7 Z59: ₪4).
  {
    const i = proposals.findIndex((p) => p.goal === "payment" && p.status === "ok");
    const pay = proposals[i];
    if (pay) {
      const under = proposals.filter((p) => p !== pay && p.status === "ok" && p.section === "refi" && p.goal !== "refiNonbank" && p.structure === pay.structure && doubtOf(p, markedOf(ctx)) <= doubtOf(pay, markedOf(ctx)) && !!p.bankRefused === !!pay.bankRefused && p.metrics.monthly < pay.metrics.monthly - 0.5);
      if (under.length) {
        const low = under.reduce((b, p) => (p.metrics.monthly < b.metrics.monthly ? p : b));
        proposals[i] = { ...low, goal: "payment", label: LABEL.payment, tagline: TAGLINE.payment, sameAs: undefined, caveats: low.caveats.slice() };
        changed.add("payment");
      }
    }
  }
  // The balanced combined line gives way to a pair of the lowest-payment pass that is as sure and lower by the month and in all.
  {
    const k = proposals.findIndex((p) => p.goal === "together" && p.status === "ok");
    const v = lines.find((p) => p.goal === "togetherPayment" && p.status === "ok")?.valued;
    if (k >= 0 && v && doubtOf(v, markedOf(ctx)) <= doubtOf(proposals[k], markedOf(ctx)) && v.metrics.monthly <= proposals[k].metrics.monthly + 0.5 && total(v) < total(proposals[k]) - 1 && linkedShareOf(v.rows) <= Math.max(LINKED_MAX, ctx.base.linkedToday) + 0.005) {
      proposals[k] = { ...v, goal: "together", label: LABEL.together, tagline: TAGLINE.together, section: "together", sameAs: undefined };
      changed.add("together");
    }
  }
  honestTogether(ctx, proposals);
  if (changed.size) foldAgain(proposals, changed);
  return proposals;
}

/**
 * מחזור חוץ בנקאי BESIDE THE BANK (owner, 2026-12-12, via the "דרגה ראשונה/שניה" session): a client a bank lends to,
 * whose report carries signals a bank may refuse on (TierInfo.signals), keeps every bank line and gets one more: the
 * best מחזור at the lenders of the book that take them (מאוזן; else the lowest payment), so the advisor holds the
 * answer for the day the bank says no. Only an offer at a named lender; never where a goal already went non-bank
 * (nonbankFallback), never where the advisor fixed the lender kind.
 */
function refiNonbankOf(input: AutoMixInput, ctx: Ctx, proposals: Proposal[], fallback: GoalId[]): void {
  const tier = ctx.pricing.tier;
  // (Or marks the bank prices rather than refuses on, a closed enforcement file or a non-payment record: the office's own
  // answers show banks turning such clients down half the time, so they too see where else to go. acceptance.ts.)
  const marks = tier.signals?.length ? tier.signals : signsOf(input.analysis).map((x) => SIGN_WORDS[x]);
  if (input.profile.tier !== "auto" || tier.tier === "nonbank" || tier.grade === "D" || !marks.length) return;
  // (A goal that went non-bank is that answer already, but for a client with marks only if it is one that lowers the payment:
  // a faster payoff at a non-bank lender does not say what to do when the bank refuses. Seed 21, 2026-12-23.)
  if (fallback.length && !(signsOf(input.analysis).length && !fallback.some((g) => g === "balanced" || g === "payment"))) return;
  const r = buildAutoMix({ ...input, goals: ["balanced", "payment"], profile: { ...input.profile, tier: "nonbank" } });
  if (!r.ok) return;
  // (Against the household's own reference: with money asked for, a build outside the banks sets its lines against its own
  // dearer price of that money, and one that raised the payment stood here as a relief. Fuzz 189, 2026-12-24.)
  let pick = (["balanced", "payment"] as GoalId[]).map((g) => r.proposals.find((p) => p.goal === g)).find((p) => p?.status === "ok" && p.lender && p.metrics.monthly <= ctx.ref.monthly + 0.5);
  if (!pick) return;
  // (The lowest payment is shown as every lowest-payment line is: as low as the lender's rules let it go.)
  if (pick.goal === "payment") {
    const deeper = buildAutoMix({ ...input, goals: ["payment"], lowest: "goal", profile: { ...input.profile, tier: "nonbank" } }).proposals.find((p) => p.goal === "payment");
    if (deeper?.status === "ok" && deeper.lender && deeper.metrics.monthly < pick.metrics.monthly) pick = deeper;
  }
  const where = `אצל ${pick.lender!.name}, ${pick.structure === "secondLien" ? "בשעבוד שני מאחורי המשכנתא" : "בשעבוד ראשון במקום המשכנתא הקיימת"}`;
  const lead = `בדוח ${marks.join(", ")}, ${tier.grade === "A" ? "ובנק עשוי לבקש הסבר" : "ובנק עלול להקשיח או לסרב"}. אם יסרב: ${LABEL[pick.goal]} ${where}, בהחזר ${nis(pick.metrics.monthly)} בחודש, לפי כללי המלווה בספר גופי המימון. המחיר הערכה, ויש לקבל הצעה בפועל לפני ההגשה.`;
  const line: Proposal = { ...pick, goal: "refiNonbank", label: LABEL.refiNonbank, tagline: `${where}. ${TAGLINE.refiNonbank}`, section: "refi", sameAs: undefined, basis: pick.goal, reasons: withLead(pick.reasons, lead) };
  // After the bank's מחזור lines, before the איחוד section.
  let at = -1;
  proposals.forEach((p, i) => {
    if ((p.section ?? "refi") === "refi") at = i;
  });
  proposals.splice(at + 1, 0, line);
}

function rowOf(f: LenderFit): LenderRow {
  const t = f.product;
  const sources = sourcesOf(t);
  return { ...markedBy(f.accept), ...(f.why && f.unsure ? { unsure: true as const } : {}), key: t.key, name: t.lender, lien: t.lien, kind: t.kind, senior: isSenior(t), ok: f.ok, why: f.why, conditional: f.conditional, rates: f.rates, guess: f.guess, fee: f.fee, ltvCap: f.ltvCap, pti: t.pti, years: f.years, minAmount: t.minAmount, maxAmount: t.maxAmount, accepts: t.accepts, allIn: f.allIn, feeEstimated: t.fee.pct === null && t.fee.nis === null, notes: t.notes, sources };
}

/** What the screen says of a lender's chance: a level, or that too little is known. */
const viewOf = (a: Accept): NonNullable<LenderRow["accept"]> => ({ level: a.level, why: a.why, doubt: a.doubt, ...(a.over ? { over: a.over } : {}), ...(a.was ? { was: a.was } : {}), ...(!a.own && !a.shut && a.marks.some((m) => m.thin) ? { maybe: true } : {}) });
/** What a client with marks sees of a lender's record. A clean one: nothing to say. */
const markedBy = (a: Accept): Pick<LenderRow, "accept" | "marks"> => (a.signs.length || a.was ? { accept: viewOf(a), ...(a.signs.length ? { marks: a.marks } : {}) } : {});

/** A bank's name on the board, and in the evidence (acceptance.ts). */
const BANK_RECORD: Partial<Record<BankId, string>> = {
  "Mizrahi Tefahot": "מזרחי טפחות",
  Leumi: "בנק לאומי",
  Hapoalim: "בנק הפועלים",
  Discount: "בנק דיסקונט",
  Habeinleumi: "הבנק הבינלאומי",
  Mercantile: "בנק מרכנתיל",
  Jerusalem: "בנק ירושלים",
};
type Asked = import("./tiers").LenderAsk;
/**
 * A bank's record with this client, its own customer a step surer. In one place, so the list, the bank a mix goes to and what is
 * recommended say the same of it. And a mortgage badly late before the last year, which is no mark of the year: banks took such
 * clients, and fewer of them than of clean ones, so there it is a case and no more.
 */
function bankTakes(input: AutoMixInput, id: BankId, own: boolean, signs: Sign[], depth: Depth | undefined): Accept {
  const bare = acceptBank(BANK_RECORD[id]!, signs, depth);
  const a = own ? ownBank(bare, owesToday(input) || lateAt(input, id)) : bare;
  const past = depth?.homePast;
  if (!past || a.level === "unlikely") return a;
  return {
    ...a,
    level: "case",
    p: Math.min(a.p, LIKELY_MIN - 0.01),
    doubt: Math.max(1, a.doubt) as 1 | 2,
    was: "פיגור של 90 יום ומעלה במשכנתא, לפני יותר משנה",
    // (A year and a half of clean payments is its own stated measure. The others stated none: they only took fewer such clients.)
    ...(!a.over && past.since < 18 && id === "Jerusalem" ? { over: "שנה וחצי של תשלום תקין במשכנתא" } : {}),
    ...(a.level === "likely" ? { why: "פיגור במשכנתא לפני יותר משנה" } : {}),
  };
}

/**
 * The bank a bank mix goes to, its record with such clients, and whether the mix stands at that bank's own prices
 * (`priced`: for a client with marks, or where even the best bank is dearer than the average) or at the average. Chosen as the גופי מימון
 * list ranks banks (match.ts): how each takes such clients first, its price after.
 */
function bankToOf(input: AutoMixInput, f: Forecast, tier: TierInfo, target: BankId | null, stays: BankId | null, holds: BankId | null, moves: boolean, debts: readonly Debt[]): { id: BankId; own: boolean; accept: Accept; priced: boolean } | null {
  const signs = signsOf(input.analysis);
  const at = (id: BankId, own: boolean) => ({ id, own, accept: bankTakes(input, id, own, signs, sizeOfMarks(input.analysis)), priced: false });
  if (target && BANK_RECORD[target]) return at(target, target === holds);
  if (stays && BANK_RECORD[stays]) return at(stays, true);
  if (!moves) return null;
  const years = Math.max(5, Math.min(25, input.profile.age ? Math.floor(AGE_AT_END - input.profile.age) : TERM_MAX_YEARS));
  // (The money that would move, and how much of it is all-purpose money: a bank dear on housing can be ordinary on that.)
  const owed = debts.filter((d) => d.balance > 0 && !d.grant);
  const home = owed.filter((d) => d.group === "mortgage" || d.due?.kind === "cash");
  const money = input.scope === "all" || !owed.some((d) => d.group === "mortgage") ? owed : home;
  const all = sum(money.map((d) => d.balance));
  const forLoans = all ? sum(money.filter((d) => d.segment !== "housing").map((d) => d.balance)) / all : 0;
  // (Blended as the list blends it, each bank at its own prices: bankRows.)
  const blend = (id: BankId | null) => {
    const at = pricingFor(input.market, f, input, tier, "first", id ?? "system");
    const mix = (segment: Segment) => {
      const by = (["prime", "kz", "klz"] as const).map((k) => ({ k, r: at.rate(k, years, segment).rate })).sort((x, y) => x.r - y.r);
      return by[0].k === "kz" ? by[0].r / 3 + (2 * by[1].r) / 3 : (2 * by[0].r) / 3 + by[1].r / 3;
    };
    return (forLoans < 1 ? (1 - forLoans) * mix("housing") : 0) + (forLoans > 0 ? forLoans * mix("allPurpose") : 0);
  };
  // (דיסקונט gives money for any purpose to 20 years: one who pays such a loan for longer today is not sent there, where another
  // bank writes the same loan as it is. A saved client's 23 years went to a dearer lender outside the banks. 2026-12-25.)
  const longAny = money.some((d) => d.segment !== "housing" && d.months > 12 * DISCOUNT_AP_YEARS);
  const best = BANKS.filter((b) => BANK_RECORD[b.id] && b.id !== holds && !(longAny && b.id === "Discount"))
    .map((b) => ({ id: b.id, a: at(b.id, false), price: blend(b.id) }))
    .sort((x, y) => sureRank(x.a.accept) - sureRank(y.a.accept) || MATCH_WEIGHT.approve * (y.a.accept.p - x.a.accept.p) + (MATCH_WEIGHT.price * (x.price - y.price)) / PRICE_SPAN)[0];
  if (!best) return null;
  return { ...best.a, priced: signs.length > 0 || best.price > blend(null) + 1e-9 };
}
/** Money is overdue today, on any account: the client's own bank is no surer for knowing them (acceptance.ts ownBank). */
const owesToday = (input: AutoMixInput): boolean => recordOf(input.analysis).facts.some((x) => x.kind === "overdue" || x.kind === "overdueHome" || x.kind === "handled");
/** This very bank is the one that was not paid: late in the last year, a mortgage badly late before it, a debt it gave up on or took to court. */
const lateAt = (input: AutoMixInput, id: BankId): boolean => {
  const d = sizeOfMarks(input.analysis);
  const lost = recordOf(input.analysis).facts.filter((x) => !x.note && (x.kind === "writtenOff" || x.kind === "claim")).flatMap((x) => x.at);
  return [...(d.other?.at ?? []), ...(d.home?.at ?? []), ...(d.homePast?.at ?? []), ...lost].some((n) => bankIdOf(n) === id);
};
/** The order the list says matches in (match.ts toneOfAccept): high, sometimes, אולי, low. A clean client: all alike. */
const sureRank = (a: Accept): number => (!a.signs.length && !a.was ? 0 : ({ high: 0, mid: 1, maybe: 2, low: 3 } as const)[toneOfAccept(viewOf(a))]);

/** What the pane asks a bank for: the mortgage alone; the mortgage and the loans; the loans beside the mortgage it holds. */
type BankDeal = "mortgage" | "whole" | "behind";
type Listed = { row: LenderRow; accept: Accept; easyLtv?: number };
/**
 * The banks beside the book's lenders, for the pane alone: each at its own average prices (the Bank of Israel's
 * comparison, which the terms on the sheet already read), and its record with clients who had the same marks. The
 * file's own verdict stands over all of them: where no bank refinances it, none fits.
 *
 * A bank prices money by its purpose, so a deal with all-purpose money in it (loans, a request for more, a mortgage taken
 * for any purpose) is priced on both parts, and held to the limit on such money. And the client's own bank is not asked for
 * the same thing as the others: a loan it holds that is cheaper than its new money, on that loan's own track and all in,
 * stays as it is, where another bank repays and replaces it (moveWhole). Its price counts those loans at their own rates.
 * And its new money is priced as the mixes there are (atOwnBank: by what it charged this client, where that is lower): one
 * bank stood on one screen at two prices.
 */
function bankRows(input: AutoMixInput, ctx: Ctx, ask: Asked, refused: string | null, deal: BankDeal = "mortgage", /** Asked for all of it, and not for its own part. */ exact = false): Listed[] {
  const cap = LTV_MAX[input.profile.propertyType];
  const years = Math.min(TERM_MAX_YEARS, ask.age ? Math.floor(AGE_AT_END - ask.age) : TERM_MAX_YEARS);
  const owed = ctx.debts.filter((d) => d.balance > 0 && !d.grant);
  const home = owed.filter((d) => d.group === "mortgage");
  // (The client's request for more money is lent with the mortgage, whatever else moves: lenderAskOf.)
  const money = deal === "behind" ? owed.filter((d) => d.group !== "mortgage") : deal === "whole" || !home.length ? owed : owed.filter((d) => d.group === "mortgage" || d.due?.kind === "cash");
  const all = sum(money.map((d) => d.balance));
  const forLoans = all ? sum(money.filter((d) => d.segment !== "housing").map((d) => d.balance)) / all : deal === "behind" ? 1 : 0;
  // (All-purpose money beside a mortgage, or alone: half the home, up to 70% while the part above half is ₪200,000 at most.)
  const looseCap = ask.value ? Math.min(AP_LTV_RELIEF, AP_LTV + AP_RELIEF_CAP / ask.value) : AP_LTV;
  const homeShare = ask.value ? sum(home.filter((d) => d.segment === "housing").map((d) => d.balance)) / ask.value : null;
  const term = Math.max(5, Math.min(25, years));
  const holds = ctx.held;
  return BANKS.filter((b) => BANK_RECORD[b.id] && (deal !== "behind" || b.id === holds)).map((b) => {
    const own = holds === b.id;
    // (Its own all-purpose mortgage is no new money to the bank that holds it. Another lender's, behind it, is.)
    const his = (d: Debt) => own && d.group === "mortgage" && bankIdOf(d.lender) === b.id;
    const loose = !home.length || money.some((d) => d.segment !== "housing" && !his(d));
    const asBank: TierInfo = ctx.pricing.tier.tier === "nonbank" ? { ...ctx.pricing.tier, ...(ctx.pricing.tier.ifBank ? { tier: "bankPremium", premium: ctx.pricing.tier.ifBank } : { tier: "bank" }) } : ctx.pricing.tier;
    const ownPrice = own ? atOwnBank(input, asBank, b.id) : null;
    const at = ownPrice ? pricingFor(input.market, ctx.f, input, asBank, "first", "system", ownPrice.extra, null, ownPrice.shift) : pricingFor(input.market, ctx.f, input, asBank, "first", b.id);
    const priced = (segment: Segment) => {
      const rates: LenderRow["rates"] = {};
      for (const k of ["prime", "kz", "klz"] as const) rates[k] = round2(at.rate(k, term, segment).rate);
      // (Blended as a lender's is, tiers.ts lenderFit: two thirds on the cheaper track and a third on the next, CPI-linked never over a third.)
      const by = (["prime", "kz", "klz"] as const).map((k) => ({ k, r: rates[k]! })).sort((x, y) => x.r - y.r);
      return { rates, mix: by[0].k === "kz" ? by[0].r / 3 + (2 * by[1].r) / 3 : (2 * by[0].r) / 3 + by[1].r / 3 };
    };
    const [housing, loans] = [priced("housing"), priced("allPurpose")];
    const stays = !own || deal === "behind" ? [] : home.filter((d) => {
      if (!d.track || d.called || !(d.rate > 0) || d.rate >= (d.segment === "housing" ? housing.mix : loans.mix)) return false;
      return d.rate < at.rate(d.track, Math.max(5, Math.min(TERM_MAX_YEARS, Math.round(d.months / 12))), d.segment).rate;
    });
    const priceOf = (d: Debt) => (stays.includes(d) ? d.rate : d.segment === "housing" ? housing.mix : loans.mix);
    const price = all ? sum(money.map((d) => d.balance * priceOf(d))) / all : deal === "behind" ? loans.mix : housing.mix;
    const fee = ask.amount > 0 ? SETUP.file / ask.amount : 0;
    const accept = bankTakes(input, b.id, own, ask.signs ?? [], ask.depth);
    const over = loose ? (homeShare !== null && homeShare > cap + 1e-9 ? [homeShare, cap] : ask.ltv !== null && ask.ltv > looseCap + 1e-9 ? [ask.ltv, looseCap] : null) : ask.ltv !== null && ask.ltv > cap + 1e-9 ? [ask.ltv, cap] : null;
    // Over the limit with every loan in, and under it with the mortgage alone: part of the loans, as the mixes themselves do.
    const room = over && ask.ahead !== undefined && ask.value ? over[1] * ask.value - ask.ahead : 0;
    // (A mortgage that is itself all-purpose money, moved with them, is over the least sum by itself.)
    const least = b.id === AP_GREEN.bank && own ? AP_GREEN.min : BANK_AP_MIN;
    const partly = room >= (deal === "whole" && !own && home.some((d) => d.segment !== "housing") ? 1_000 : least);
    // (And the bank that holds part of the home, where another lender's part is over the limit: its own part, as the mixes do.)
    const part = over && !exact && !partly && deal === "mortgage" && home.some((d) => !his(d)) ? sum(home.filter(his).map((d) => d.balance)) : 0;
    const small = deal === "behind" && ask.amount < least;
    const why = refused ?? (over && !partly && !part ? `שיעור מימון ${overWords(over[0], over[1])}` : small ? `הלוואה מינימלית ${nis(least)}` : years < MIN_YEARS.prime ? `גיל ${ask.age}, והבנק מלווה עד גיל ${AGE_AT_END} בסיום` : null);
    const conditional = [ask.value === null ? "שווי הנכס לא הוזן" : null, ask.age === null ? "גיל הלווה לא הוזן" : null, over && partly ? `חלק מההלוואות בלבד, עד ${nis(room)}` : null, part ? `רק החלק שלו במשכנתא, ${nis(part)}` : null].filter((x): x is string => !!x);
    const allIn = round2(price + (100 * fee) / FEE_YEARS);
    return {
      accept,
      ...(loose ? { easyLtv: AP_LTV } : {}),
      row: {
        ...markedBy(accept),
        key: `bank:${b.id}`,
        name: BANK_RECORD[b.id]!,
        lien: deal === "behind" ? "second" : "first",
        kind: "bank",
        senior: false,
        ok: !why,
        why,
        conditional,
        rates: forLoans === 1 ? loans.rates : housing.rates,
        fee,
        ltvCap: loose ? looseCap : cap,
        pti: PTI_MAX,
        years,
        minAmount: null,
        maxAmount: null,
        accepts: "green",
        allIn,
        feeEstimated: false,
        notes: [],
        sources: [],
        ...(own ? { own: true } : {}),
        ...(stays.length ? { kept: Math.round(sum(stays.map((d) => d.balance))) } : {}),
        ...(deal === "whole" && forLoans > 0 && forLoans < 1 ? { loansAt: round2(loans.mix) } : {}),
      },
    };
  });
}

/** The lenders of one lien as the pane lists them: each that fits with its match, best first, and the rest after. */
function ranked(rows: Listed[], ask: MatchAsk): LenderRow[] {
  const best = Math.min(...rows.filter((x) => x.row.ok).map((x) => weighedPrice(x.row)));
  return rows
    .map(({ row, accept, easyLtv }) => (row.ok ? { ...row, match: matchOf({ accept, price: weighedPrice(row), ltvCap: row.ltvCap, easyLtv, pti: row.pti, years: row.years, takesRed: row.accepts !== "green" }, best, ask) } : row))
    .sort((a, b) => Number(b.ok) - Number(a.ok) || byMatch(a, b));
}

/**
 * WHO LENDS THIS CLIENT (/aa111test): the bank's verdict (the tier, tiers.ts resolveTier, and what the build found:
 * the מחזור goals it refused), what a bank's underwriter will weigh against the file though it does not refuse it,
 * and every lender of the book on each lien with its own verdict for this client (tiers.ts lenderFit).
 */
function bankFitOf(input: AutoMixInput, ctx: Ctx, proposals: Proposal[], fallback: GoalId[]): BankFit {
  const tier = ctx.pricing.tier;
  const profile = input.profile;
  const reasons: string[] = [];
  const signals: string[] = [];
  const income = profile.income && profile.income > 0 ? profile.income : null;
  const pti = income ? affordability(input.master, input.inflation, income, true, otherPays(input, input.master)).ratio : null;
  if (income && pti === null) reasons.push("לא נותרה הכנסה פנויה לאחר ניכוי ההתחייבויות הקבועות.");
  const mortgageBal = sum(ctx.debts.filter((d) => d.group === "mortgage").map((d) => d.balance));
  const loansBal = sum(ctx.debts.filter((d) => d.group !== "mortgage" && !d.lock).map((d) => d.balance));
  if (tier.tier === "nonbank") reasons.push(tier.short || tier.why);
  if (tier.tier === "bankPremium") reasons.push(tier.short || tier.why);
  if (ctx.blocked) reasons.push(ctx.blocked);
  if (pti !== null && pti > PTI_MAX) reasons.push(`יחס ההחזר היום ${pct(pti)}, מעל ${pct(PTI_MAX)}: בנק לא יכול להלוות בלי שהמחזור מוריד אותו (הוראה 329).`);
  else if (pti !== null && pti > PTI_RISK) signals.push(`יחס ההחזר היום ${pct(pti)}: מעל 40% הבנק מחזיק הון כפול על ההלוואה (משקל סיכון 100%), ובפועל מקשיח.`);
  if (ctx.propertyValue && mortgageBal / ctx.propertyValue > LTV_MAX[profile.propertyType]) reasons.push(`שיעור המימון ${pct(mortgageBal / ctx.propertyValue)}, מעל ${pct(LTV_MAX[profile.propertyType])}: הבנק לא יכול להגדילו (הוראה 329 סעיף 9).`);
  if (profile.age && AGE_AT_END - profile.age < TERM_MAX_YEARS && !ctx.blocked) signals.push(`גיל ${profile.age}: בבנק ההלוואה מסתיימת עד גיל ${AGE_AT_END}, כלומר עד ${Math.floor(AGE_AT_END - profile.age)} שנים.`);
  for (const x of tier.signals ?? []) signals.push(`בדוח: ${x}. ${tier.grade === "A" ? "בנק עשוי לבקש הסבר" : "בנק עלול לבקש הסבר או לסרב"}${tier.tier === "nonbank" ? "" : "; לכן מוצג גם מחזור חוץ בנקאי"}.`);
  if (fallback.length) reasons.push(`ל${fallback.length === 1 ? "יעד מחזור אחד" : `-${fallback.length} יעדי מחזור`} אין הצעה בבנק, והם נבנו אצל מלווה חוץ בנקאי מספר גופי המימון.`);
  const verdict = tier.tier;
  // Said as strongly as the evidence (Astra review F12): set by hand, a hard refusal (arrears, enforcement, insolvency),
  // or an inference (a non-bank mortgage today, debts past due).
  const title =
    verdict === "nonbank"
      ? profile.tier === "nonbank"
        ? "חוץ בנקאי, כפי שנקבע בפרופיל"
        : tier.grade === "C" || tier.grade === "D"
          ? "חוץ בנקאי: בנק לא ימחזר את התיק"
          : "חוץ בנקאי: סביר שבנק לא ימחזר את התיק"
      : fallback.length
        ? "בנקאי, וחוץ בנקאי ביעדים שאין להם הצעה בבנק"
        : verdict === "bankPremium"
          ? `בנקאי, בתוספת סיכון של ${tier.premium.toFixed(2)} נק׳`
          : "בנקאי: הלקוח בתנאי השוק";
  const allMoney = sum(ctx.debts.map((d) => d.balance));
  const ageListed = (f: LenderFit) => !isSenior(f.product) || (!!profile.age && profile.age >= (f.product.minAge ?? 0));
  const first = lenderAskOf(input, ctx.debts.map((d) => ({ ...d, lock: null })), "firstLien", tier, allMoney, ctx.override);
  // (The two lists that hold the loans say when a lender takes part of them: tiers.ts LenderAsk.ahead.)
  const ahead = ctx.propertyValue ? { ahead: mortgageBal } : {};
  // (On a home with no mortgage the first lien is for the loans, and part of them will do: as on the client's other property.)
  if (!mortgageBal && ctx.propertyValue) first.ahead = 0;
  const second = mortgageBal > 0 && loansBal > 0 ? { ...lenderAskOf(input, ctx.debts, "secondLien", tier, allMoney, ctx.override), ...ahead } : null;
  const matchAsk = (o: Asked, today: number | null = o.ptiToday ?? null): MatchAsk => ({ ltv: o.ltv, pti: today, fullYears: o.fullYears, marked: tier.grade !== "A", ...(recordOf(input.analysis).asOf ? {} : { unknown: true }) });
  // (A lender of prime alone lends on a first lien too, and the sheet writes such a loan for the lowest payment and no other goal.)
  const rowsOf = (o: Asked) =>
    oneEach(lenderFit({ ...o, oneTrack: true }))
      .filter(ageListed)
      .map((f) => ({ row: rowOf(f.ok && isOneTrack(f.product) && o.lien === "first" ? { ...f, conditional: [...f.conditional, "מלווה בפריים בלבד: כאן רק להחזר הנמוך ביותר"] } : f), accept: f.accept }));
  // One list on the first lien, ranked together: a bank and a lender are two answers to one question.
  const refused = verdict === "nonbank" && !(tier.rarely && !ctx.blocked) ? (profile.tier === "nonbank" ? "התיק נקבע כחוץ בנקאי" : ((tier.rarely ? ctx.blocked : tier.short || tier.why) || ctx.blocked || reasons[0] || "בנק לא ימחזר את התיק")) : null;
  const onFirst = ranked([...bankRows(input, ctx, first, refused), ...rowsOf(first)], matchAsk(first));
  // The mortgage and the loans at one lender: other money, another share of the home and another payment than the mortgage
  // alone, and another order (an all-purpose shekel is dearer than a housing one, and not by the same at each bank).
  const both = second ? { ...lenderAskOf({ ...input, scope: "all" }, ctx.debts.map((d) => ({ ...d, lock: null })), "firstLien", tier, allMoney, ctx.override), ...ahead } : null;
  const payAll = income ? (ctx.today.metrics.monthly - otherPays(input, input.master)) / income : null;
  // The loans on the client's other property, with nothing on it: a first lien there, and its own list.
  const free = profile.freeProperty && profile.freeProperty > 0 && loansBal > 0 ? profile.freeProperty : null;
  const loansOnly = ctx.debts.filter((d) => d.group !== "mortgage").map((d) => ({ ...d, lock: null }));
  const onFree = free
    ? lenderAskOf({ ...input, scope: "all", master: input.master.filter((l) => l.group !== "mortgage"), profile: { ...profile, propertyValue: free, freeProperty: null } }, loansOnly, "firstLien", tier, loansBal, ctx.override)
    : null;
  if (onFree) onFree.ahead = 0;
  const freeCtx: Ctx = { ...ctx, debts: loansOnly, incumbent: null, held: null };
  const isBank = (r: LenderRow) => r.key.startsWith("bank:");
  const onSecond = second ? ranked([...bankRows(input, ctx, second, refused, "behind"), ...rowsOf(second)], matchAsk(second, payAll)) : [];
  const priceWords = (p: (typeof NONBANK_LENDERS.bridges)[number]) => {
    const pr = p.quote.prime ? `פריים ועוד ${p.quote.prime.v}` : null;
    const kz = p.quote.kz ? `ק"צ ${p.quote.kz.v}%` : p.quote.klz ? `קל"צ עד ${p.quote.klz.v}%` : null;
    return [pr, kz].filter(Boolean).join(", ") || "לא צוין";
  };
  return {
    verdict,
    title,
    reasons,
    signals,
    fallback,
    grade: tier.grade,
    gradeLabel: GRADE_LABEL[tier.grade],
    ask: { first: { amount: Math.round(first.amount), ltv: first.ltv }, second: second ? { amount: Math.round(second.amount), ltv: second.ltv } : null },
    client: { pti: first.ptiToday ?? null, age: first.age, years: first.fullYears },
    // A senior product is listed with the lenders from its own age (below it, the senior block says when it opens).
    lenders: { first: onFirst.filter((r) => !isBank(r)), second: onSecond.filter((r) => !isBank(r)) },
    banks: onFirst.filter(isBank),
    behind: onSecond.filter(isBank),
    whole: both ? { amount: Math.round(both.amount), ltv: both.ltv, pti: payAll, rows: ranked([...bankRows(input, ctx, both, refused, "whole"), ...rowsOf(both)], matchAsk(both, payAll)) } : null,
    free: onFree ? { amount: Math.round(onFree.amount), ltv: onFree.ltv, pti: payAll, rows: ranked([...bankRows(input, freeCtx, onFree, refused), ...rowsOf(onFree)], matchAsk(onFree, payAll)) } : null,
    refused,
    home: ctx.propertyValue ? { value: ctx.propertyValue, all: sum(ctx.debts.map((d) => d.balance)) / ctx.propertyValue, mortgage: mortgageBal > 0 } : null,
    bridges: NONBANK_LENDERS.bridges.map((p) => ({ name: p.lender, lien: p.lien, minValue: p.minValue, minAmount: p.minAmount, ltv: p.ltv, years: p.years, price: priceWords(p), accepts: p.accepts, note: p.notes[0] ?? null })),
    asOf: { office: SOURCES.office.asOf, nonbank: SOURCES.nonbank.asOf, senior: SOURCES.senior.asOf },
  };
}

/**
 * The lists ask who lends to such a client; the mixes, who takes each of them. A lender that would take the client and takes none
 * of the mixes there are says so on the lists and on the client's panel too, and where the income is why, that: a bank stood first
 * on the list, a high chance, beside a sheet on which no bank takes anything (owner, 2026-12-24: "the lender ranking should be
 * based on which lender will accept the customer based on the situation and תמהיל").
 */
function heldToMixes(fit: BankFit, proposals: Proposal[]): void {
  type Kind = "first" | "second" | "free";
  const lines = proposals.filter((p) => p.who).sort((a, b) => a.metrics.monthly - b.metrics.monthly);
  if (!lines.length) return;
  const kindOf = (p: Proposal): Kind => (p.onFreeProperty ? "free" : p.who!.lien);
  /** Its answers on the mixes of a kind, the lowest payment first. */
  const said = (name: string, kind: Kind): MixTaker[] => lines.filter((p) => kindOf(p) === kind).flatMap((p) => p.who!.list.filter((t) => t.name === name));
  const any = (name: string): MixTaker[] => lines.flatMap((p) => p.who!.list.filter((t) => t.name === name));
  // (The income is the reason only where it stops the lender on the lowest payment of all, and it takes no other mix either.)
  const income = (t: MixTaker) => `ההחזר הנמוך ביותר עדיין מעל ${pct(t.cap)} מההכנסה`;
  const whyNot = (here: MixTaker[], all: MixTaker[]): string | null =>
    here.some((t) => t.tone !== "no") ? null : here[0].stop !== "load" ? here[0].why ?? "לא נותן תמהיל כזה" : all[0].stop === "load" && all.every((t) => t.tone === "no") ? income(all[0]) : `בתמהיל כזה ההחזר מעל ${pct(here[0].cap)} מההכנסה`;
  const has = (kind: Kind) => lines.some((p) => kindOf(p) === kind);
  const held = (rows: LenderRow[], kind: Kind): LenderRow[] =>
    rows
      .map((r) => {
        if (r.senior) return r;
        const here = said(r.name, kind);
        const yes = here.filter((t) => t.tone !== "no");
        // (A mix it writes answers for the list too: with the costs in it, the mix's own sum can meet a least loan that the debts
        // alone fall short of.)
        if (!(r.ok || r.unsure)) {
          if (!yes.length) return r;
          if (yes.every((t) => t.tone === "maybe")) return { ...r, unsure: true as const };
          return { ...r, ok: true, why: null, conditional: [...r.conditional, ...(r.why ? [r.why] : [])], match: r.match ?? { score: 0.5, approve: 0.5, price: 0.5, room: 0, thin: false } };
        }
        // (Its limit is kept only without what another borrower pays of the mortgage, on every mix that it takes.)
        if (yes.length && yes.every((t) => t.leans) && (!r.ok || toneOf(r) !== "low")) return { ...r, ok: false, unsure: true as const, match: undefined, why: "רק אם הוא סופר את החלק של הלקוח במשכנתא לבדו" };
        const all = any(r.name);
        // (Each list is answered by the mixes of its own kind: what a lender says of ₪300,000 behind the mortgage is no answer
        // on the mortgage. Where no mix is of that kind, a lender that takes none of the others for the income takes none here
        // either; and one that lends only behind a mortgage was asked for nothing where no mix leaves one.)
        const why = here.length
          ? whyNot(here, all)
          : has(kind) ? null
          : all.length ? (all.every((t) => t.tone === "no") && all[0].stop === "load" ? income(all[0]) : null)
          : kind === "second" ? "מלווה רק מאחורי משכנתא שנשארת" : null;
        return why ? { ...r, ok: false, unsure: undefined, match: undefined, why } : r;
      })
      .map((r, i) => ({ r, i }))
      .sort((a, b) => Number(b.r.ok) - Number(a.r.ok) || a.i - b.i)
      .map((x) => x.r);
  fit.banks = held(fit.banks, "first");
  fit.behind = held(fit.behind, "second");
  fit.lenders = { first: held(fit.lenders.first, "first"), second: held(fit.lenders.second, "second") };
  if (fit.whole) fit.whole = { ...fit.whole, rows: held(fit.whole.rows, "first") };
  if (fit.free) fit.free = { ...fit.free, rows: held(fit.free.rows, "free") };
}

/** Why a loan stays open where the lender's share of the home is full: with it the credit on the home would pass that share. */
function fullHome(ctx: Ctx, rows: ImportedLoan[], d: Debt): string | null {
  if (d.group !== "loan" || !ctx.propertyValue || ctx.pricing.tier.tier !== "nonbank") return null;
  const cap = ctx.lenderLtv ?? (ctx.variant === "secondLien" ? NONBANK_LTV.combined : NONBANK_LTV.first);
  const on = sum(owedOnly(rows).filter((r) => r.group !== "loan" || r.source_type === AUTOMIX_SOURCE).map((r) => Number(r.amount) || 0));
  const share = (on + d.balance) / ctx.propertyValue;
  return share > cap + 0.0005 ? `לא נכנס: איתו שיעור המימון ${overWords(share, cap)}${ctx.lender ? ` של ${ctx.lender.lender}` : ""}` : null;
}

/** Past a limit, in words: to the tenth where both round to one number ("50%, over 50%" is no reason). */
const overWords = (x: number, cap: number): string => (pct(x) === pct(cap) ? `${(Math.ceil(x * 1000 - 1e-6) / 10).toFixed(1)}%, מעל ${pct(cap)}` : `${pct(x)}, מעל ${pct(cap)}`);
const TRACK_KEY = new Map<number, TrackKey>(TRACKS.map((t) => [TRACK_PATH[t], t]));
/**
 * WHO TAKES THIS MIX. The lists beside the sheet ask who lends to such a client; this asks who writes this very deal: the same new
 * loans at the lender's own prices and no longer than it lends at this age, the share of the home and the sum as they are here, and
 * then all that the household pays against its share of the income, as that lender counts it (a bank: הוראה 329's own way). So a
 * lender that likes the client and stops at half the income is no answer to a mix that leaves 59% of it. The surest first, by
 * acceptance.ts; of two alike, the lower payment.
 *   Where part of the mortgage stays at its bank, only that bank can leave it there: any other in its place repays all of it,
 *   and is asked for all of it at its own prices (`kept`). Where none of the mortgage moves, the others stand behind it.
 */
function whoTakes(input: AutoMixInput, ctx: Ctx, p: Proposal, refused: string | null): Proposal["who"] | null {
  const owed = owedOnly(p.rows).filter((r) => Number(r.amount) > 0);
  const fresh = owed.filter((r) => r.source_type === AUTOMIX_SOURCE);
  if (!fresh.length) return null;
  const second = p.structure === "secondLien";
  const onFree = !!p.onFreeProperty;
  // On a line of two lenders the question is the second one's: the mortgage's part stays at its bank (Proposal.bankTo). Its loans are
  // those that carry its name; at two banks, those of the part that stands on the other property.
  const theirs = p.twoLenders && p.lender?.key ? p.tranches.filter((t) => t.lender === p.lender!.key) : null;
  const near = (r: ImportedLoan, t: NewTranche) => Number(r.path_id) === TRACK_PATH[t.track] && Math.abs(Number(r.rate) - t.rate) < 0.011;
  const mineRows = theirs?.length ? fresh.filter((r) => theirs.some((t) => near(r, t))) : p.twoLenders && onFree && !p.lender ? fresh.filter((r) => r.group === "loan") : fresh;
  const part = new Set((mineRows.length ? mineRows : fresh).map((r) => r.id));
  const amount = sum(fresh.filter((r) => part.has(r.id)).map((r) => Number(r.amount)));
  const { income, freeProperty, age } = input.profile;
  // (The value the whole build reads: typed, or the report's own.)
  const value = onFree ? freeProperty ?? null : ctx.propertyValue || null;
  const stays = owed.filter((r) => r.group === "mortgage" && r.source_type !== AUTOMIX_SOURCE);
  const behind = second || (!onFree && stays.length > 0 && !p.moves.some((m) => m.group === "mortgage" && m.action !== "keep"));
  const kept = behind || onFree || p.twoLenders ? 0 : Math.round(sum(stays.map((r) => Number(r.amount))));
  const secured = onFree ? amount : sum(owed.filter((r) => r.group === "mortgage" || r.source_type === AUTOMIX_SOURCE).map((r) => Number(r.amount)));
  const share = value ? secured / value : null;
  const tier = ctx.pricing.tier;
  const has = income && income > 0 ? income : null;
  const his0 = otherPays(input, p.rows);
  const load0 = has ? (p.metrics.monthly - his0) / has : null;
  // (A limit kept only because another borrower pays part of the mortgage: no lender has said that it leaves his part out, so there
  // the answer is אולי and no better.)
  const leaning = (tone: Exclude<MixTaker["tone"], "no">, full: number | null, cap: number): Pick<MixTaker, "tone" | "leans"> =>
    his0 > 0 && (full === null || full > cap + 0.002) ? { tone: tone === "low" ? "low" : "maybe", leans: true } : { tone };
  // (A lender of prime alone lends for the lowest payment, and behind the mortgage: as the mixes themselves are solved.)
  const oneTrack = behind || LOWEST_LINES.includes(p.goal);
  const base = lenderAskOf(input, ctx.debts, behind ? "secondLien" : "firstLien", tier, amount, ctx.override);
  const ask: Asked = { ...base, lien: behind ? "second" : "first", amount: amount + kept, value, ltv: share, least: amount + kept, ahead: undefined, ptiToday: load0, oneTrack };
  const known = !!recordOf(input.analysis).asOf;
  const built = p.lender ? NONBANK_LENDERS.tracks.find((t) => t.key === p.lender!.key) ?? null : null;
  const builtFee = built ? lenderFee(built, amount) : amount > 0 ? SETUP.file / amount : 0;
  /**
   * The household's rows with the new loans, and the part of the mortgage that would have stayed, as this lender writes them: its
   * rates, its longest term on each track, and its own file fee in the loan. A loan of interest alone is written only by the bank
   * that holds one like it (rules.ts BALLOON): anybody else is asked for it with its principal.
   */
  const at = (o: { rate: (k: TrackKey, years: number, segment: Segment) => number | undefined; years: number; /** Of money for any purpose. */ apYears?: number; ends?: LenderTrack["trackAgeEnd"]; fee: number; holds: boolean }): ImportedLoan[] =>
    p.rows.map((r) => {
      const moved = kept > 0 && stays.includes(r);
      if (!moved && (!part.has(r.id) || r.source_type !== AUTOMIX_SOURCE)) return r;
      const k = TRACK_KEY.get(Number(r.path_id));
      const end = k && age ? o.ends?.[k as keyof NonNullable<LenderTrack["trackAgeEnd"]>] : undefined;
      const any = r.group === "loan" || isAllPurpose(r);
      const most = any && o.apYears ? Math.min(o.years, o.apYears) : o.years;
      const years = end !== undefined && end - age! >= 4 ? Math.min(most, end - age!) : most;
      const months = Math.min(Number(r.months), Math.max(12, years * 12));
      const x = k ? o.rate(k, Math.max(1, Math.round(months / 12)), any ? "allPurpose" : "housing") : undefined;
      const plain = o.holds ? {} : Number(r.amortization_schedule_id) >= 3 ? { amortization_schedule_id: 1 } : {};
      return { ...r, ...plain, amount: Number(r.amount) * (1 + o.fee - (moved ? 0 : builtFee)), rate: x ?? r.rate, months, ...(moved ? { source_monthly: undefined } : {}) } as ImportedLoan;
    });
  const pays = (rows: ImportedLoan[]) => sum(owedOnly(rows).filter((l) => Number(l.amount) > 0).map((l) => typedRow(l, input.inflation).monthly));
  const stopOf = (why: string): MixTaker["stop"] => (/^שיעור מימון|^שווי נכס/.test(why) ? "share" : /^הלוואה /.test(why) ? "sum" : /^גיל |^משכנתא לגיל|^תקופה/.test(why) ? "age" : /^התיק נקבע|^מסלול|^מלווה בפריים/.test(why) ? "other" : "record");
  /**
   * What a lender gives past its own usual line is a matter of a special approval, or of a price nobody has told: such a mix is asked for
   * at a middling chance, and not at a good one. (It was said on the mix, to be checked before it is filed. Owner, 2026-12-25.)
   */
  /** The loans a lender would write: the new ones, and at any but the mix's own the part of the mortgage that would come with them. */
  const written = (rows: ImportedLoan[], mine: boolean) => rows.filter((r) => part.has(r.id) || (!mine && kept > 0 && stays.some((s) => s.id === r.id)));
  const endAt = (rows: ImportedLoan[]) => (age ? age + Math.max(0, ...rows.map((r) => Number(r.months) || 0)) / 12 : 0);
  const pastUsual = (t: LenderTrack, rows: ImportedLoan[], mine: boolean): boolean =>
    !!t.dear || (!!t.ageAsk && endAt(written(rows, mine)) > t.ageAsk + 0.05) || (!!t.valueAsk && !!value && value < t.valueAsk);
  /** A bank: past the age every bank takes (approvals.ts), or a balloon, whose end it asks a source for. */
  const pastBank = (rows: ImportedLoan[], mine: boolean): boolean => {
    const theirs = written(rows, mine);
    return endAt(theirs) > APPROVALS.bankAgeAsk + 0.05 || theirs.some((r) => r.source_type === AUTOMIX_SOURCE && Number(r.amortization_schedule_id) >= 3);
  };
  const usual = (tone: Exclude<MixTaker["tone"], "no">, past: boolean) => (past && tone === "high" ? "mid" : tone);
  const list = new Map<string, MixTaker>();
  const RANKS = { high: 0, mid: 1, maybe: 2, low: 3, no: 4 } as const;
  const keep = (t: MixTaker) => {
    const had = list.get(t.name);
    const better = !had || (t.mine && !had.mine) || (t.mine === had.mine && (RANKS[t.tone] < RANKS[had.tone] || (t.tone === had.tone && (t.tone === "no" && t.stop === "load" && had.stop === "load" ? t.cap > had.cap : (t.monthly ?? Infinity) < (had.monthly ?? Infinity)))));
    if (better) list.set(t.name, t);
  };
  for (const f of lenderFit(ask)) {
    const t = f.product;
    if (isSenior(t) && !(age && age >= (t.minAge ?? 0))) continue;
    const mine = !!p.lender && p.lender.key === t.key && !!p.lender.dear === !!t.dear;
    // (No report: nobody knows how the client pays, here as on the lists.)
    const word = f.accept.signs.length ? toneOfAccept(viewOf(f.accept)) : known ? "high" : "maybe";
    const one = { key: offerKey(t) ?? t.key, name: t.lender, kind: t.kind, own: false, years: f.years, cap: t.pti ?? PTI_MAX };
    if (mine) {
      keep({ ...one, ...leaning(usual(word, pastUsual(t, p.rows, true)), has ? p.metrics.monthly / has : 0, one.cap), mine, monthly: Math.round(p.metrics.monthly), load: load0, why: null });
      continue;
    }
    // (Asked for exactly this loan: a maximum holds behind the mortgage too, and one that states no share of the home is held to what
    // the mixes hold it to.)
    const most = f.ltvCap === null ? (behind ? NONBANK_LTV.combined : NONBANK_LTV.first) : null;
    const no =
      !f.ok && !f.unsure
        ? /^מסלול אחד/.test(f.why ?? "") ? "מלווה בפריים בלבד" : f.why
        : t.maxAmount && ask.amount > t.maxAmount ? `הלוואה מרבית ${nis(t.maxAmount)}`
        : most !== null && share !== null && share > most + 1e-9 ? `שיעור מימון ${overWords(share, most)}`
        : null;
    if (no) {
      keep({ ...one, tone: "no", mine, monthly: null, load: null, why: no, stop: stopOf(no) });
      continue;
    }
    // (A track it does not write goes to the cheapest it does: and one whose own age at the end leaves it under four years, it does
    // not write: rules.ts MIN_YEARS.)
    const quoted: Partial<Record<"prime" | "kz" | "klz", number>> = { ...f.guess, ...f.rates };
    for (const k of ["prime", "kz", "klz"] as const) if (age && (t.trackAgeEnd?.[k] ?? Infinity) - age < 4) delete quoted[k];
    const cheapest = Math.min(...Object.values(quoted).filter((x): x is number => typeof x === "number"));
    const rows = at({ rate: (k) => (k === "prime" || k === "kz" || k === "klz" ? quoted[k] : undefined) ?? (Number.isFinite(cheapest) ? cheapest : undefined), years: f.years, ends: t.trackAgeEnd, fee: lenderFee(t, ask.amount), holds: false });
    const monthly = pays(rows);
    const load = has ? (monthly - otherPays(input, rows)) / has : null;
    const over = load !== null && load > one.cap + 0.002;
    keep({ ...one, ...(over ? { tone: "no" as const } : leaning(f.unsure ? "maybe" : usual(word, pastUsual(t, rows, false)), has ? monthly / has : 0, one.cap)), mine, monthly: Math.round(monthly), load, why: over ? `ההחזר יהיה ${overWords(load!, one.cap).replace(",", " מההכנסה,")}` : null, ...(over ? { stop: "load" as const } : {}) });
  }
  // (The loans behind the mortgage: a bank lends there only on the mortgage it holds.)
  const deal: BankDeal = behind ? "behind" : p.section === "refi" ? "mortgage" : "whole";
  const bankTier: TierInfo = tier.tier === "nonbank" ? { ...tier, ...(tier.ifBank ? { tier: "bankPremium", premium: tier.ifBank } : { tier: "bank" }) } : tier;
  const bankCtx: Ctx = onFree ? { ...ctx, debts: ctx.debts.filter((d) => d.group !== "mortgage").map((d) => ({ ...d, lock: null })), incumbent: null, held: null } : ctx;
  for (const { row } of p.twoLenders && !onFree ? [] : bankRows(input, bankCtx, ask, refused, onFree ? "mortgage" : deal, true)) {
    const mine = p.structure === "bank" && (onFree ? p.bankThere ?? p.bankTo : p.bankTo)?.name === row.name;
    const word = row.accept ? toneOfAccept(row.accept) : known ? "high" : "maybe";
    const one = { key: row.key, name: row.name, kind: "bank" as const, own: !!row.own, years: row.years, cap: PTI_MAX };
    if (mine) {
      const full = has ? affordability(p.rows, input.inflation, has, true).ratio : 0;
      keep({ ...one, ...leaning(usual(word, pastBank(p.rows, true)), full, one.cap), mine, monthly: Math.round(p.metrics.monthly), load: has ? (his0 > 0 ? affordability(p.rows, input.inflation, has, true, his0).ratio : full) : null, why: null });
      continue;
    }
    if (!row.ok) {
      keep({ ...one, tone: "no", mine, monthly: null, load: null, why: row.why, stop: stopOf(row.why ?? "") });
      continue;
    }
    // (By the track, the term and the purpose of each loan, as the mixes themselves are priced.)
    const id = row.key.slice("bank:".length) as BankId;
    const own = row.own ? atOwnBank(input, bankTier, id) : null;
    const prices = own ? pricingFor(input.market, ctx.f, input, bankTier, "first", "system", own.extra, null, own.shift) : pricingFor(input.market, ctx.f, input, bankTier, "first", id);
    const rows = at({ rate: (k, years, segment) => prices.rate(k, years, segment).rate, years: row.years, ...(id === "Discount" ? { apYears: DISCOUNT_AP_YEARS } : {}), fee: ask.amount > 0 ? SETUP.file / ask.amount : 0, holds: !!row.own });
    const full = has ? affordability(rows, input.inflation, has, true).ratio : 0;
    const load = has ? (his0 > 0 ? affordability(rows, input.inflation, has, true, otherPays(input, rows)).ratio : full) : null;
    const over = has !== null && (load === null || load > PTI_MAX + 1e-9);
    keep({ ...one, ...(over ? { tone: "no" as const } : leaning(usual(word, pastBank(rows, false)), full, one.cap)), mine, monthly: Math.round(pays(rows)), load, why: over ? (load === null ? "לא נשארת הכנסה פנויה" : `ההחזר יהיה ${overWords(load, PTI_MAX).replace(",", " מההכנסה,")}`) : null, ...(over ? { stop: "load" as const } : {}) });
  }
  // (Of two banks on the home, the one the mix was built at is not the one the lists know: it stands in this one all the same, at no
  // better than a middling chance.)
  const there = onFree ? p.bankThere ?? p.bankTo : p.bankTo;
  if (p.structure === "bank" && !p.twoLenders && there && !Array.from(list.values()).some((t) => t.mine)) {
    const load = has ? affordability(p.rows, input.inflation, has, true, his0).ratio : null;
    list.delete(there.name);
    keep({ key: `bank:${there.id}`, name: there.name, kind: "bank", own: !!there.own, years: ctx.maxYears, cap: PTI_MAX, tone: usual(there.accept ? toneOfAccept(there.accept) : known ? "high" : "maybe", true), mine: true, monthly: Math.round(p.metrics.monthly), load, why: null });
  }
  // (One lien asked for: behind the mortgage its own bank lends on the lien it has, and any other on the second.)
  const asked = behind && input.liens ? Array.from(list.values()).filter((t) => t.mine || (t.kind === "bank") === (input.liens === "first")) : Array.from(list.values());
  const all = asked.sort((a, b) => RANKS[a.tone] - RANKS[b.tone] || Number(b.mine) - Number(a.mine) || (a.monthly ?? Infinity) - (b.monthly ?? Infinity));
  return { amount: Math.round(amount), lien: behind ? "second" : "first", ...(kept > 0 ? { kept } : {}), ...(his0 > 0 && has ? { co: { pays: Math.round(his0), full: p.structure === "bank" ? affordability(p.rows, input.inflation, has, true).ratio : p.metrics.monthly / has } } : {}), ...(has ? { paid: (p.metrics.monthly - his0) / has } : {}), list: all };
}

/**
 * WHY ONE PRODUCT ALONE IS NO ANSWER, where the two together are ("מחזור אין הצעה, איחוד אין הצעה, but מחזור ואיחוד there is? it's a
 * little confusing", owner, 2026-12-24): a מחזור leaves the loans' payments as they are, and an איחוד leaves the mortgage's. Where
 * what stays is most of what any lender allows, that is the whole reason.
 */
const ALONE_SHARE = 0.2;
function aloneOf(input: AutoMixInput, ctx: Ctx, proposals: Proposal[]): AutoMixResult["alone"] {
  const { income } = input.profile;
  if (!income || income <= 0 || !proposals.some((p) => p.status === "ok" && p.section === "together")) return undefined;
  const mine = (g: "loan" | "mortgage") => owedOnly(input.master).filter((l) => Number(l.amount) > 0 && (l.group === "loan") === (g === "loan"));
  // (What is left of the mortgage for the client to pay, where another borrower pays a share of it.)
  const share = coOf(input)?.share ?? 0;
  const paid = (g: "loan" | "mortgage") => sum(mine(g).map((l) => typedRow(l, input.inflation).monthly)) * (g === "mortgage" ? 1 - share : 1);
  // (What the rest could come to at the least: at the cheapest price there is, to the longest term. With it inside half the income, the
  // income is not why the product has nothing: its costs, the home or a minimum loan is.)
  const years = Math.max(5, Math.min(TERM_MAX_YEARS, input.profile.age ? Math.floor(AGE_AT_END - input.profile.age) : TERM_MAX_YEARS));
  const least = (g: "loan" | "mortgage") => {
    const rate = Math.min(...(["prime", "kz", "klz"] as const).map((k) => ctx.pricing.rate(k, years, g === "loan" ? "allPurpose" : "housing").rate));
    const [balance, m, n] = [sum(mine(g).map((l) => Number(l.amount) || 0)), rate / 1200, 12 * years];
    return balance > 0 && m > 0 ? (balance * m) / (1 - (1 + m) ** -n) : balance / n;
  };
  const out: NonNullable<AutoMixResult["alone"]> = {};
  for (const [tab, stays, rest] of [["refi", "loans", "mortgage"], ["consolidate", "mortgage", "loan"]] as const) {
    if (proposals.some((p) => p.status === "ok" && !p.sameAs && p.section === tab)) continue;
    const monthly = paid(stays === "loans" ? "loan" : "mortgage");
    // (And a part worth the name: a loan of ₪500 a month is not what leaves no room.)
    if (monthly / income >= ALONE_SHARE && (monthly + least(rest) * (rest === "mortgage" ? 1 - share : 1)) / income > PTI_MAX) out[tab] = { stays, monthly: Math.round(monthly), share: monthly / income };
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * משכנתא לגיל השלישי (/aa111test, the owner's second Excel): from 55, every senior product of the book: whether it
 * takes the client at this age, the share of the home it lends at this age (the insurer's own table), the most it
 * lends on this home (less the mortgage left where the bank's rule says so), and whether today's debt fits under it.
 * The products that amortize are also lenders the optimizer can build on (tiers.ts NONBANK_LENDERS.tracks).
 */
function seniorOf(input: AutoMixInput, ctx: Ctx): SeniorBlock | null {
  const age = input.profile.age;
  const products = NONBANK_LENDERS.senior as SeniorProduct[];
  if (!age || !products.length || age < Math.min(...products.map((p) => p.minAge ?? 99))) return null;
  const value = ctx.propertyValue;
  const owed = Math.round(sum(owedOnly(input.master).map((l) => Math.max(0, Number(l.amount) || 0))));
  const mortgageLeft = sum(owedOnly(input.master).filter((l) => l.group === "mortgage").map((l) => Math.max(0, Number(l.amount) || 0)));
  const prime = primeOf(input);
  const grade = ctx.pricing.tier.grade === "D" ? "C" : ctx.pricing.tier.grade;
  const rows: SeniorRow[] = products.map((p) => {
    const share = ltvAtAge(p, age);
    const ltv = share === null ? null : share / 100;
    // Net-of-mortgage products (Poalim, Leumi): the share holds the mortgage left; above it there is no capacity at all.
    const room = value && ltv !== null ? ltv * value - (p.lessMortgage ? mortgageLeft : 0) : null;
    let maxLoan = room === null ? null : Math.max(0, room);
    if (maxLoan !== null && p.maxAmount) maxLoan = Math.min(maxLoan, p.maxAmount);
    const need = p.lessMortgage ? owed - mortgageLeft : owed;
    const why = (() => {
      if (age < (p.minAge ?? 0)) return `מגיל ${p.minAge}`;
      if (p.entryMax && age > p.entryMax) return `עד גיל ${p.entryMax} בכניסה`;
      if (p.ageEnd && age >= p.ageEnd) return `עד גיל ${p.ageEnd}`;
      if (room !== null && room < 0) return `המשכנתא היום מעל ${pct(ltv!)} משווי הנכס`;
      if (ctx.pricing.tier.grade === "D") return "הליך חדלות פירעון";
      // (A bank's senior loan by the bank's own rule: the evidence chooses between lenders, never whether a bank lends.)
      if (p.kind === "bank" ? !acceptsGrade(p, ctx.pricing.tier.grade) : !takesClient(p, ctx.pricing.tier.grade, acceptOf(p, signsOf(input.analysis), { depth: sizeOfMarks(input.analysis) }), ctx.pricing.tier.heavyPast, likeOf(p, ctx.pricing.tier.like, "first"))) return "חיווי תקין בלבד";
      if (p.minValue && value !== null && value < p.minValue) return `שווי נכס מינימלי ${nis(p.minValue)}`;
      if (p.minAmount && maxLoan !== null && maxLoan < p.minAmount) return `הסכום האפשרי ${nis(maxLoan)}, מתחת למינימום ${nis(p.minAmount)}`;
      return null;
    })();
    const rates: SeniorRow["rates"] = {};
    for (const k of ["prime", "kz", "klz"] as const) {
      const r = lenderTrackRate(p, k, grade, prime);
      if (r !== null) rates[k] = round2(r);
    }
    const fee = p.fee.nis ? `${nis(p.fee.nis)}${p.fee.vat ? " ומע\"מ" : ""}` : p.fee.pct ? `${p.fee.pct}%${p.fee.minNis ? `, לפחות ${nis(p.fee.minNis)}` : ""}` : "לא צוין";
    return {
      key: p.key,
      name: p.lender,
      kind: p.kind,
      minAge: p.minAge ?? REVERSE_MIN_AGE,
      ok: !why,
      why,
      ltv,
      maxLoan: maxLoan === null || why ? null : Math.round(maxLoan),
      fits: maxLoan === null || why ? null : need <= maxLoan + 0.5,
      rates,
      amortizes: p.amortizes,
      schedules: p.schedules,
      conditions: p.conditions ?? "",
      fee,
      asOf: p.quote.kz?.from === "said" || p.quote.kz?.from === "site" ? saidOn(p.key) : p.kind === "bank" ? "29.03.2023" : p.quote.kz?.from === "office" ? "טבלת המשרד" : "01.10.2024",
    };
  });
  rows.sort((a, b) => Number(b.ok) - Number(a.ok) || Number(b.fits === true) - Number(a.fits === true) || (a.rates.kz ?? 99) - (b.rates.kz ?? 99));
  return { age, value, owed, rows };
}

function unlockOf(input: AutoMixInput, ctx: Ctx, proposals: Proposal[]): AutoMixResult["unlock"] {
  if (input.goals || ctx.reliefFirst) return null;
  // (Against an estimate no lender would write there is no saving to promise; what is missing for an offer is whyNone's.)
  if (ctx.ref.unwritten && !ctx.ref.unwritten.estimate) return null;
  if (proposals.some((p) => p.goal === "savings" && p.status === "ok")) return null;
  const typed = input.profile.budget && input.profile.budget > 0 ? input.profile.budget : null;
  const base = Math.max(ctx.ref.monthly, typed ?? 0);
  const income = input.profile.income && input.profile.income > 0 ? input.profile.income : null;
  const material = MATERIAL.cost(todayCostOf(ctx));
  for (const k of UNLOCK_STEPS) {
    const budget = Math.ceil((base * k) / 100) * 100;
    const r = buildAutoMix({ ...input, goals: ["savings"], profile: { ...input.profile, budget, income: null } });
    const p = r.ok ? r.proposals.find((x) => x.goal === "savings" && someoneGives(x)) : undefined;
    if (!p || !p.stress[0]) continue;
    const saving = Math.round(p.stress[0].todayTotalPaid - p.stress[0].totalPaid);
    if (saving < material) continue;
    // The income that payment needs under 329 §5: the home-secured payment at most PTI_MAX of it.
    const { housing, expenses } = affordability(p.rows, input.inflation, income ?? 0, p.structure === "bank", otherPays(input, p.rows));
    const minimum = expenses + housing / (p.lender?.pti ?? PTI_MAX);
    const needs = income && minimum > income ? Math.ceil(minimum / 100) * 100 : undefined;
    // (All that is paid, against that income: a bank leaves out loans about to end, and the hint told a client to earn ₪23,000 and pay
    // ₪22,400 of it.)
    if (income && p.metrics.monthly - otherPays(input, p.rows) > PTI_MAX * (needs ?? income) + 1) continue;
    // (With money asked for, the yardstick moves with the income: what is promised is read off the sheet with both typed.)
    if ((input.profile.cashOut ?? 0) > 0 && income) {
      const typedToo = buildAutoMix({ ...input, goals: ["savings"], profile: { ...input.profile, budget, income: needs ?? income } });
      const q = typedToo.ok ? typedToo.proposals.find((x) => x.goal === "savings" && someoneGives(x)) : undefined;
      const real = q?.stress[0] ? Math.round(q.stress[0].todayTotalPaid - q.stress[0].totalPaid) : 0;
      if (!q || real < material) continue;
      return { budget, monthly: Math.round(q.metrics.monthly), saving: real, ...(needs ? { income: needs } : {}) };
    }
    return { budget, monthly: Math.round(p.metrics.monthly), saving, ...(needs ? { income: needs } : {}) };
  }
  return null;
}

/* ------------------------------------------------------------ headroom: what more the client could get */

/** The ladder's steps above the payment the goals were held to (types.ts Headroom). */
export const LADDER_STEPS = [1.05, 1.1, 1.2];
/** A rate cut's worth, per track (points off that track's new money), and on every track at once. */
export const CUT_STEP = 0.1;
export const CUT_ALL = 0.25;

/**
 * types.ts Headroom. The ladder builds the most-saving and years goals at each higher payment (each rung the
 * engine's own answer at that budget, so the sheet's button reproduces it exactly); a rung stands only when it
 * adds materially to the one below it (a forecast saving of MATERIAL's cost, or a year sooner), so the ladder
 * never shows paying more for nothing. The rate cuts re-price each offered mix's own new money, which a bank
 * concession would do to that very mix; the sheet's discount field re-solves the goals at it.
 */
export function headroomOf(input: AutoMixInput, result: AutoMixResult): Headroom | null {
  if (!result.ok || !input.forecast) return null;
  const f = input.forecast;
  const ref = result.dueNow?.reference.monthly ?? result.today.monthly;
  const typed = input.profile.budget && input.profile.budget > 0 ? input.profile.budget : null;
  const base = Math.max(typed ?? 0, ref);
  const income = input.profile.income && input.profile.income > 0 ? input.profile.income : null;
  const ptiCap = income ? Math.floor((PTI_MAX * income + otherPays(input, input.master)) / 100) * 100 : null;
  const pointOf = (r: AutoMixResult): LadderPoint => {
    const p = (g: GoalId) => (r.ok ? r.proposals.find((x) => x.goal === g && someoneGives(x)) : undefined);
    const sv = p("savings");
    const yr = p("years");
    const saved = (x: Proposal) => (x.stress[0] ? Math.round(x.stress[0].todayTotalPaid - x.stress[0].totalPaid) : 0);
    return {
      savings: sv ? { monthly: Math.round(sv.metrics.monthly), saving: saved(sv) } : null,
      years: yr && yr.delta.months < 0 ? { monthly: Math.round(yr.metrics.monthly), months: -yr.delta.months, saving: saved(yr) } : null,
    };
  };
  const at = pointOf(result);
  const material = MATERIAL.cost(Math.max(0, (result.dueNow?.reference.totalPaid ?? result.today.totalPaid) - result.today.balance));
  const rungs: Headroom["rungs"] = [];
  let below = at;
  let best = at;
  for (const k of LADDER_STEPS) {
    const budget = Math.ceil((base * k) / 100) * 100;
    if (ptiCap !== null && budget > ptiCap) break;
    const r = buildAutoMix({ ...input, goals: ["savings", "years"], profile: { ...input.profile, budget } });
    if (!r.ok) continue;
    const raw = pointOf(r);
    // A cell never reads less than the rung below when that answer fits under this budget too (the engine keeps
    // today's payment's answer unless a higher budget's beats it materially; a rung's own may still fall within that).
    const pt: LadderPoint = {
      savings: below.savings && below.savings.monthly <= budget + 0.5 && (!raw.savings || raw.savings.saving < below.savings.saving) ? below.savings : raw.savings,
      years: below.years && below.years.monthly <= budget + 0.5 && (!raw.years || raw.years.months < below.years.months) ? below.years : raw.years,
    };
    const more =
      (pt.savings?.saving ?? 0) - (best.savings?.saving ?? 0) >= material || (pt.years?.months ?? 0) - (best.years?.months ?? 0) >= MATERIAL.months;
    if (!more) continue;
    // A cell that does not beat a row above it reads empty ("—" on the sheet), never a worse figure: קיצור שנים's
    // first row may already take its 10% stretch, above the next rung's budget (2026-12-04 letter N3: 90 months
    // sooner at ₪14,913 on the "today" row, 83 at the ₪14,900 rung).
    const shownPt: LadderPoint = {
      savings: pt.savings && (!best.savings || pt.savings.saving > best.savings.saving) ? pt.savings : null,
      years: pt.years && (!best.years || pt.years.months > best.years.months) ? pt.years : null,
    };
    rungs.push({ ...shownPt, budget, extra: budget - base });
    below = pt;
    best = { savings: shownPt.savings ?? best.savings, years: shownPt.years ?? best.years };
  }
  const cuts: Headroom["cuts"] = {};
  for (const p of result.proposals) {
    if (p.status !== "ok" || p.sameAs || !p.rows.some((r) => r.source_type === AUTOMIX_SOURCE)) continue;
    const book0 = bookOf(p.rows, input, f);
    const worth = (tracks: Set<TrackKey> | null, cut: number) => {
      const rows = p.rows.map((r) => {
        const t = TRACK_OF[Number(r.path_id)];
        if (r.source_type !== AUTOMIX_SOURCE || !t || (tracks && !tracks.has(t))) return r;
        return { ...r, rate: round2(Math.max(0, Number(r.rate) - cut)), anchor_margin: r.anchor_margin === null || r.anchor_margin === undefined ? r.anchor_margin : round2(Number(r.anchor_margin) - cut) };
      });
      const b = bookOf(rows, input, f);
      return { monthly: Math.round(book0.metrics.monthly - b.metrics.monthly), paid: Math.round(book0.paid[0] - b.paid[0]) };
    };
    const amounts = new Map<TrackKey, number>();
    for (const t of p.tranches) amounts.set(t.track, (amounts.get(t.track) ?? 0) + t.amount);
    const tracks = Array.from(amounts.entries())
      .map(([track, amount]) => ({ track, amount: Math.round(amount), ...worth(new Set([track]), CUT_STEP) }))
      .sort((a, b) => b.paid - a.paid);
    cuts[p.goal] = { step: CUT_STEP, tracks, all: { cut: CUT_ALL, ...worth(null, CUT_ALL) } };
  }
  return { base, at, rungs, ptiCap, cuts };
}

/** AutoMixResult.dueNow — the debt due now and the reference measured from it. */
function dueNowOf(ctx: Ctx): AutoMixResult["dueNow"] {
  if ((!ctx.override && !ctx.debts.some((d) => d.due?.kind === "cash")) || !(ctx.ref.due > 0)) return null;
  const items = ctx.debts
    .filter((d) => d.due || d.called)
    .map((d) => ({ id: d.id, label: d.label, balance: Math.round(d.balance), kind: d.due ? d.due.kind : ("called" as const), rowId: d.due ? d.due.rowId : d.id }));
  const cures = ctx.debts.filter((d) => (d.cure ?? 0) > 0).map((d) => ({ rowId: d.id, overdue: Math.round(d.cure!) }));
  const fromProfile = !!(ctx.input.profile.budget && ctx.input.profile.budget > 0);
  const [now0, ref0] = [ctx.today, ctx.ref.book];
  const until = (b: Book, m: number) => ({ paid: sum(b.pay[0].slice(0, m)), left: b.bal[0][m - 1] ?? 0 });
  // (A row called in full is due, and it is in today's book already: it is no new debt.)
  const fresh = ctx.ref.due - sum(ctx.debts.filter((d) => d.called && !d.due).map((d) => d.balance));
  return {
    total: Math.round(ctx.ref.due),
    items,
    cures,
    reference: {
      monthly: ctx.ref.monthly,
      totalPaid: Math.round(ctx.ref.typedPaid),
      months: ctx.ref.months,
      ...(ctx.input.forecastOn && ctx.ref.book?.metrics.outlook
        ? { pv: Math.round(ctx.ref.book.metrics.outlook.pv), outlookPaid: Math.round(ctx.ref.book.metrics.outlook.totalPaid) }
        : {}),
      ...(ref0
        ? {
            over: Object.fromEntries(
              BALLOON_MONTHS.map((m) => {
                const [a, b] = [until(now0, m), until(ref0, m)];
                return [m, { balance: Math.round(b.left - a.left), interest: Math.round(b.paid + b.left - a.paid - a.left - fresh) }];
              })
            ),
          }
        : {}),
    },
    budget: ctx.budget,
    budgetSource: fromProfile ? "profile" : "reference",
  };
}

/** Exposed for the check script. */
/* ------------------------------------------------------------ the regress proof */

/** A goal's mix as another build states it: the debts it moves and its tranches (scripts/automix-regress.mts). */
export type RegressMix = { structure?: Variant; refinance: string[]; tranches: { track: string; segment: string; years: number; amount: number; sched?: number }[] };
/** A mix re-priced by today's engine for one goal: its measures, its status by today's gates, or the rule it breaks. */
export type RegressOutcome = {
  ok: boolean;
  /** The rule of the goal the mix breaks today (null when it obeys every one). */
  rule: string | null;
  /**
   * When the rule is the budget: the budget, and the lowest month one the mix reaches today under every other
   * rule (its debts, tracks and terms, the amounts re-solved for the payment), as the board reads it. The
   * difference is by how much it is over; within the ₪0.5 a budget row allows per opened track it is not over.
   */
  budget?: { cap: number; least: number; tracks: number };
  status?: Proposal["status"];
  gate?: string | null;
  monthly?: number;
  months?: number;
  /** Forecast total paid, and in every economy (ECONOMIES order). */
  paid?: number[];
  /** Highest payment over the life in each economy (balloons out), month one included. */
  peak?: number[];
  /** Highest payment over months 1–60 in each economy. */
  peak5?: number[];
  /** The regular payments month by month in each economy (balloons out). */
  regular?: number[][];
  /** The tranche count (each opened track rounds the read-out by up to ₪0.5). */
  tranches?: number;
  reference?: { monthly: number; paid: number; months: number; todayCost: number; neutral: number; material: { monthly: number; cost: number; months: number } };
};

/**
 * Today's engine on another build's mix for one goal: the same structure, the
 * same debts moved, the same tracks and terms, the amounts re-solved under the
 * goal's rules today (money must still balance at today's fees and costs), then
 * priced as the board prices it and judged by today's gates. When the rules
 * cannot be met the first rule whose removal lets the mix stand is named.
 */
function regressOf(input: AutoMixInput, goal: GoalId, mix: RegressMix, guardCaps?: number[] | null, ceiling?: number, lifted = false): RegressOutcome {
  const f = input.forecast;
  if (!f) return { ok: false, rule: "forecast" };
  setCpiMonthly((history.sources.cpi as { yoy: number | null }).yoy);
  mergeFeeRows(input.market?.feeRows);
  const p0 = prepare(input, f, [], "bank");
  if ("fail" in p0) return { ok: false, rule: "no build" };
  const shared = referenceOf(p0.ctx);
  const variant = mix.structure ?? "bank";
  const p = variant === "bank" ? p0 : prepare(input, f, [], variant);
  if ("fail" in p) return { ok: false, rule: `structure ${variant}` };
  const ctx = p.ctx;
  applyReference(ctx, shared);
  const ids = new Set(ctx.debts.map((d) => d.id));
  const unknown = mix.refinance.filter((id) => !ids.has(id));
  if (unknown.length) return { ok: false, rule: `debts ${unknown.length} not in today's book` };
  const keys = mix.tranches.map((x) => `${famOf(x)}|${x.years}`);
  const cols = ctx.cols.filter((c) => keys.includes(c.key));
  const missing = keys.filter((k) => !cols.some((c) => c.key === k));
  if (missing.length) return { ok: false, rule: `no such term today (${missing.join(", ")})` };
  const unlock = eligibilityIds(ctx);
  const caps = guardCaps && guardCaps.length ? (guardCaps.every((x) => x === guardCaps[0]) ? guardCaps[0] : guardCaps) : null;
  const finish = Math.max(0, ...ctx.debts.filter((d) => !mix.refinance.includes(d.id)).map((d) => d.months), ...mix.tranches.map((x) => x.years * 12));
  const lam = lambdaOf(ctx, goal);
  const B = reliefBudget(ctx);
  // The goal's rules today, and the objective its amounts are re-solved for.
  const spec: Spec =
    goal === "payment"
      ? specFor(ctx, { wMonthly: 1, wCost: paymentWCost(ctx), lambda: 0, budget: paymentCeiling(ctx), hold: undefined, peakCap: caps, ...(unlock.length ? { unlock } : {}) })
      : goal === "years"
        ? specFor(ctx, { wMonthly: 1, wCost: 1e-3, lambda: 0, budget: ceiling ?? ctx.budget, finish, peakCap: caps, ...yearsCaps(ctx), ...(unlock.length ? { unlock } : {}) })
        : goal === "balanced"
          ? specFor(ctx, { wMonthly: 0, wCost: 1, lambda: lam, budget: Math.min(ctx.base.budget ?? B, B), peakCap: caps, typedPaidCap: ctx.ref.typedPaid, ...pvCapOf(ctx, "balanced") })
          : goal === "stable"
            ? stableSpec(ctx, { shareCap: false }, STABLE_SLACK)
            : goal === "consolidate"
              ? specFor(ctx, { keepMortgage: true, loansAllowed: true, shareCap: false, hold: undefined })
              : costSpec(ctx, goal);
  // Today's answer moved the cheap debts (CHEAP_KEEP lifted on its own measure): the old mix may too.
  if (lifted) spec.hold = undefined;
  const fix0: Spec = { ...spec, fixZ: mix.refinance };
  const both = goal === "payment" ? paymentBoth(ctx, fix0, (s) => solveOnce(ctx.debts, cols, s, false, true)) : { plan: solveOnce(ctx.debts, cols, fix0, false, true), spec: fix0 };
  const fix: Spec = both.plan.ok ? both.spec : fix0;
  const plan = both.plan;
  const reference = { monthly: ctx.ref.monthly, paid: ctx.ref.paid, months: ctx.ref.months, todayCost: todayCostOf(ctx), neutral: MATERIAL.neutral(ctx.ref.paid), material: { monthly: MATERIAL.monthly(ctx.ref.monthly), cost: MATERIAL.cost(todayCostOf(ctx)), months: MATERIAL.months } };
  // The figures of a mix, priced and judged under a spec.
  const measure = (p: Plan, s: Spec) => {
    const { rows } = rowsOf(ctx, p);
    const book = bookOf(rows, ctx.input, ctx.f);
    const v = quickJudge(ctx, goal, { plan: p, spec: s, cols });
    return {
      status: v.status,
      gate: v.gate,
      monthly: book.metrics.monthly,
      months: book.metrics.months,
      paid: book.paid,
      peak: ECON.map((_, k) => Math.max(book.metrics.monthly, ...book.regular[k])),
      peak5: ECON.map((_, k) => Math.max(book.metrics.monthly, ...book.regular[k].slice(1, 60))),
      regular: book.regular,
      tranches: Object.keys(p.amounts).length,
      reference,
    };
  };
  if (!plan.ok) {
    // The rule it breaks, and the mix's figures with that rule set aside (the figure the verdict quotes).
    const held = (spec.hold ?? []).filter((id) => mix.refinance.includes(id));
    if (held.length) {
      const free = solveOnce(ctx.debts, cols, { ...fix, hold: undefined }, false, true);
      return { ok: false, rule: `CHEAP_KEEP (${held.length} debt${held.length > 1 ? "s" : ""} ${held.map((id) => (ctx.cheapBy.get(id) ?? 0).toFixed(2)).join("/")} pp under new money)`, ...(free.ok ? measure(free, { ...fix, hold: undefined }) : { reference }) };
    }
    const relax: [string, Partial<Spec>][] = [
      ["the budget", { budget: null }],
      ["the five-year guard", { peakCap: null }],
      ["the track share cap", { shareCap: false }],
      ["the present-value cap", { pvCap: undefined }],
      ["no more paid than the reference", { paidCap: undefined, typedPaidCap: undefined }],
      ["the payment-to-income cap", { ptiCap: null }],
      ["the loan-to-value cap", { ltv: null }],
      ["the fixed and linked shares", { fixedToday: 0, linkedToday: 1 }],
    ];
    for (const [name, over] of relax) {
      const s = { ...fix, ...over };
      const p = solveOnce(ctx.debts, cols, s, false, true);
      if (p.ok && name === "the budget" && spec.budget != null) {
        const low = solveOnce(ctx.debts, cols, { ...s, wMonthly: 1, wCost: 1e-3, lambda: 0 }, false, true);
        const least = low.ok ? bookOf(rowsOf(ctx, low).rows, ctx.input, ctx.f).metrics.monthly : NaN;
        return { ok: false, rule: name, ...measure(p, s), budget: { cap: spec.budget, least, tracks: Object.keys((low.ok ? low : p).amounts).length } };
      }
      if (p.ok) return { ok: false, rule: name, ...measure(p, s) };
    }
    return { ok: false, rule: "the funding or the tranche rules (no single rule)", reference };
  }
  return { ok: true, rule: null, ...measure(plan, fix) };
}

export const __test = { lumpMonth, proposalOf, refSpec, refFrom, equityGap, cashSlivers, cashRoom, MATERIAL_MONTHLY: (x: number) => MATERIAL.monthly(x), paymentWCost, paymentCeiling, shown, SWAP_STATS, LEGACY_STATS, regressOf, STATS, SLIVER_STATS, GATE_STATS, DISPLAY_STATS, PAYMENT_STAGE, ALIGN_STATS, runGoals, sliversOf, sliverTest, SLIVER_REASON, unsliver, solveBalanced, frontierPoint, solveGuarded, variantsFor, referenceOf, applyReference, prepare, solveTermsRaw, specFor, LAMBDA, bookOf, rowsOf, priceRow, debtsOf, columnsFor, pricingFor, trancheRow, SETUP_HOUSING, SETUP_AP_ALONE, isIndexedPath };
