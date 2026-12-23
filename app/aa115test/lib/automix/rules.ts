// The rules every proposal is held to — each with its source. Two kinds:
//
//   LAW       — Bank of Israel Proper Conduct of Banking Business Directive 329
//               ("מגבלות למתן הלוואות לדיור"), version 13 in force since
//               30/06/2026 (https://boi.org.il/media/ez4npagt/329.pdf, circular
//               2852 https://boi.org.il/media/hjrlkrse/h2852.pdf; Q&A file
//               https://www.boi.org.il/media/emunmobp/202601.pdf). A proposal
//               that breaks one is never offered.
//   PRACTICE  — what makes a legal mix one an advisor would file: researched
//               where a source exists, stated as a judgement where it does not.
//               Each binds visibly (a reason or caveat says so).

import type { PropertyType } from "./types";

/* ------------------------------------------------------------------ law */

/**
 * §7: the variable-rate part may not exceed 66.66% of the loan. §1: "variable"
 * is any part whose rate may change during the term — prime AND the 5-year
 * tracks; only a rate fixed for the whole term counts toward the third.
 * The old prime ≤ ⅓ limit was cancelled by circular 2647 (27/12/2020).
 * §7 applies to all-purpose loans too (§12.2 lets a bank exempt ≤ ₪120,000;
 * not assumed here). Q&A 5.1 (updated 08/02/2026, in force from 01/07/2026
 * with circular 2840 §9): when the same bank approves new credit on a property
 * it already secures, the limit applies to ALL the credit it secures there,
 * not to the new part alone. So an internal refinance is held to the third on
 * the bank's whole credit on the property (Spec.sameBank drops the new-money
 * row); a loan from another bank is still held to it on its own. §9 and Q&A
 * 7.2.2: a refinance may not create a breach or enlarge one, and may reduce one.
 * Read 2026-12-01 from https://www.boi.org.il/media/emunmobp/202601.pdf after
 * the engine refused a legal SmartNPV mix (Poalim, all new money in מל"צ, the
 * property's credit 46% fixed after the move).
 */
export const VARIABLE_MAX = 2 / 3;
export const FIXED_MIN = 1 - VARIABLE_MAX;
/** §8 */
export const TERM_MAX_YEARS = 30;
/** §5 (and §6: above 40% the loan carries a 100% risk weight — banks price that). */
export const PTI_MAX = 0.5;
export const PTI_RISK = 0.4;
/**
 * All-purpose money secured by a home (הלוואה לכל מטרה): 30 years, the same §8
 * ceiling (research-329-fees, Q&A 8.x). What banks actually grant: BoI table
 * n12b (https://www.boi.org.il/boi_files/Pikuah/n12b.xls, "הלוואות שניתנו שלא
 * למטרת מגורים בבטחון דירת מגורים"), 10/2026: average final term 23.65 years
 * overall, 24.68 for variable-rate and 21.86 for fixed-rate loans. An average of
 * 24.7 years is impossible under a 20–25-year cap, so terms out to 30 are real
 * and the cap stays at the regulatory 30.
 */
export const AP_TERM_MAX_YEARS = 30;
/** §2 purchase LTV caps; §4 counts earlier loans on the same home. */
export const LTV_MAX: Record<PropertyType, number> = { single: 0.75, replacement: 0.7, investment: 0.5 };
/** All-purpose secured by a home: 50% of the property (Q&A 2.2, 8.2); §10א (permanent since 08/02/2026) allows up to 70% when the part above 50% is at most ₪200,000 across all loans on it. */
export const AP_LTV = 0.5;
export const AP_LTV_RELIEF = 0.7;
export const AP_RELIEF_CAP = 200_000;

export const RULE = {
  fixed: "הוראה 329 סעיף 7: ריבית משתנה עד 66.66% מההלוואה",
  fixedAll: "הוראה 329 ש״ת 5.1 וסעיף 9: באשראי חדש מאותו בנק המגבלה חלה על כל האשראי שהוא מבטיח בנכס, ומחזור לא יגדיל חריגה",
  term: "הוראה 329 סעיף 8: עד 30 שנה",
  pti: "הוראה 329 סעיף 5: שיעור החזר מהכנסה עד 50%",
  ltv: "הוראה 329 סעיף 2: שיעור מימון",
  ap: "הוראה 329 ש״ת 2.2 וסעיף 10א: הלוואה לכל מטרה עד 50% משווי הנכס (עד 70% כשהחלק שמעל 50% אינו עולה על ₪200,000)",
};

/* ------------------------------------------------------------- practice */

/**
 * CPI-linked share of the property's credit after the move: at most max(⅓,
 * today). Not a law. Until 2026-12-01 a second row also held the NEW housing
 * money alone to ⅓; it only bound partial refinances whose kept loans were
 * unlinked, the case the whole-mix row already covers. Bank of Israel new-business
 * data (BIR_MRTG_99, 08/2026) puts CPI-linked tracks at ~10% of new housing
 * credit (₪1.07M of ₪10.9M); a third is three times the market's own appetite
 * and the most an advisor would put a household's money into CPI risk.
 */
/** (The lowest-payment lines on /aa111test go as far as the office's approvals do: approvals.ts linkedShare.) */
export const LINKED_MAX = 1 / 3;
/**
 * One track's share of ALL the credit the property secures after the move,
 * except in the stability goal (which may be all fixed):
 *   track after ≤ max(⅔, its share today)·T + ⅓·2·MIN   (T = the property's credit after the move)
 * The engine's own diversification guardrail, not law: a linear solver left
 * alone puts all the new money on the track the forecast likes best. Until
 * 2026-12-01 it was measured on the NEW money alone, which on a partial
 * refinance forbade a well-spread result (לוי, Poalim: both CPI-linked parts
 * into one מל"צ, leaving 29% prime, 36% קל"צ, 26% מל"צ, 9% grant) while the
 * kept loans already carried the spread. On a full refinance the two readings
 * coincide. max(⅔, today) keeps a move from being refused for a concentration
 * the client already holds (the same form as the CPI row, LINKED_MAX). The
 * ⅓·2·MIN term lets a mortgage too small for two ₪50,000 tranches be one.
 * קל"צ is exempt in every goal (TRACK_SHARE_EXEMPT): the one track with neither
 * a rate nor an index risk needs no diversification, and the Bank of Israel's own
 * uniform basket 1, which every bank must quote, is 100% fixed unlinked
 * (https://boi.org.il/information/bank-paymnts/financial-education/competition-in-mortgages/).
 * Capping it let stable beat savings on payment, forecast, worst case and
 * present value at once (audit S2: L05, L21, r01, r01+r02).
 */
export const TRACK_SHARE_MAX = 2 / 3;
export const TRACK_SHARE_EXEMPT: readonly string[] = ["klz"];
/** The tracks the whole-mix ceiling applies to (every track but the exempt one). */
export const SHARE_TRACKS = ["prime", "kz", "mlz", "mz"] as const;
/** A track's ceiling as a share of the property's credit: ⅔, or more where the client already holds more. */
export const trackCap = (today: number) => Math.max(TRACK_SHARE_MAX, today);
/**
 * The price of relief: the lowest-payment goal buys ₪1 a month of relief only
 * when it costs at most this much more in total payments (the BoI forecast).
 * 360 is the longest a relief can last (30 years × 12 months): relief that
 * costs more never pays for itself, even kept to the last payment. The owner's
 * call, 2026-12-02, on the data: the goal's answers paid a median ₪174 per ₪1
 * against today, while the extra relief the whole-mix rules opened cost a
 * median ₪413 and up to ₪2,367 (L16: ₪68 a month for ₪160,955). The solver
 * reads it as one objective, month one + total paid / 360. Not where the
 * override builds past the client's blocks (Ctx.reliefFirst): a client in
 * trouble needs the lowest payment whatever it costs. On a clean file the
 * override changes nothing, this included.
 */
export const RELIEF_PRICE_MAX = 360;
/**
 * The same price on the lowest-payment LINES (החזר חודשי נמוך, alone, with the איחוד and with both): in effect none.
 * Owner, 2026-12-18: "for החזר חודשי נמוך we want to lower the החזר חודשי in expense of paying more in general, that
 * is ok as long as we drop the החזר חודשי as much as possible to relief at that point in time". At ₪360 the lines
 * stopped short of it on 30 of 36 new files (median ₪580 of total per further ₪1, nearly all of it the term from 23-25
 * years to 30). Cost only breaks ties: ₪1,000,000 is the weight the override's relief-first build always had. The
 * price of ₪360 stays where relief is weighed against saving (מאוזן, the recommendation, the combined lines).
 */
export const LOWEST_PRICE_MAX = 1_000_000;

/**
 * Balloon money: בלון חלקי (interest only, the principal at the end) and בלון מלא (nothing paid until
 * the end). Banks write it in two cases (practice, read 2026-12-02):
 *   · from age 60, against the home, for any purpose including paying debts, up to half the home's value:
 *     Leumi "משכנתא זהב" (https://www.leumi.co.il/he/gold_mortgage) — full balloon, partial balloon or
 *     principal and interest, combinable. On /aa111test only once the office's approvals show one granted
 *     (approvals.ts bankBalloons: none so far);
 *   · in place of a balloon the same bank already holds: a client's bullet rolled at today's price (גונן:
 *     ₪938k of 5.4% CPI-linked bullets at Leumi, worth ₪242k in the forecast as an unlinked bullet).
 * Priced as the bank's money for the purpose it replaces. Not for קיצור שנים (a balloon does not end the
 * debt sooner, it moves it to one payment) nor for יציבות מרבית (that lump is the opposite of a steady
 * payment). Under 329 the interest it pays counts in the payment-to-income ratio like any other.
 */
export const BALLOON = { ageMin: 60, ltvMax: 0.5, endLtvMax: 0.8 } as const;
/*
 * A balloon's limit is also where it ends: everything the balloons leave due then (a full balloon
 * compounds to it) at most endLtvMax of the home's value today (the reverse-mortgage logic: the debt must stay below the home it is
 * secured on). Without a known value no full balloon is offered. Before this cap, גונן at 60 took ₪1.16M
 * growing to ₪3.8M in 2044 on a ₪2.6M home.
 */
/*
 * And a balloon never brings the lump forward: its term reaches at least the household's last payment
 * today (index.ts columnsFor, balloonFrom). Shorter, it scored as "cheaper" only because it cleared the
 * debt years sooner in one payment the client has no source for (גונן at 60: ₪265 a month and ₪1.55M due
 * in 2030 against payments today that run to 2044).
 */

/** Smallest tranche worth opening — practice (banks rarely open a track under ~₪50k). A segment's only tranche is exempt (a small mix is one tranche), except the bank all-purpose minimum below. */
export const MIN_TRANCHE = 50_000;
/** The small-mortgage allowance on every whole-mix track row, ₪. */
export const TRACK_SHARE_SLACK = (1 - TRACK_SHARE_MAX) * 2 * MIN_TRANCHE;
/**
 * The smallest home-secured all-purpose loan a bank writes. Practice, from the
 * one bank that publishes a floor: Mizrahi-Tefahot, "הלוואה החל מ-40,000 ₪
 * לתקופה של 4-30 שנים", against the home
 * (https://www.mizrahi-tefahot.co.il/loans/privateloanslib/all-purpose-loan/,
 * read 23/11/2026). At a bank (bank and bankPremium tiers) the all-purpose money
 * a mix lends is none or at least this, held in the solve (solve.ts, the
 * segment's only tranche; two tranches are each MIN_TRANCHE already). Audit 3
 * R1: r03 savings folded an 8-month loan into an ₪18,001 four-year loan, with
 * nothing saying a bank does not write one that small. Exceptions, each stated
 * on the tranche (NewTranche.keptSmall) and in a caveat:
 *   · AP_GREEN: the same page's "הלוואה לכל מטרה במסלול ירוק", ₪10,000 to
 *     ₪60,000 up to 30 years against the home, for clients with a mortgage and
 *     a current account at Mizrahi-Tefahot: the floor is AP_GREEN.min where the
 *     mortgage is there and the new money is that bank's (an internal refinance);
 *   · money the mix must lend: debt due now and arrears under the override, and a
 *     כל מטרה mortgage row that moves with the whole mortgage to another bank.
 * A non-bank lender is not held to it (its own size caveat, index.ts SMALL_LOAN).
 */
export const BANK_AP_MIN = 40_000;
export const AP_GREEN = { bank: "Mizrahi Tefahot", min: 10_000, max: 60_000 } as const;
export const MAX_HOUSING_TRANCHES = 4;
export const MAX_AP_TRANCHES = 2;
/** Whole years only; a 5-year-reset track needs at least one full reset to be what it says. */
export const MIN_YEARS: Record<"prime" | "klz" | "kz" | "mlz" | "mz", number> = { prime: 4, klz: 4, kz: 5, mlz: 10, mz: 10 };

/**
 * The engine's own practice, not law: a refinance whose fees and costs come back
 * only after ten years is not one an advisor files on a cost goal (savings,
 * balanced, stable). Most mortgages are refinanced or repaid on a sale well
 * before their term; a recovery that long rarely arrives. Audit 2026-11-21:
 * r06 "stable" paid a ₪61,744 fee to recover it in 138 months.
 */
export const BREAK_EVEN_MAX = 120;

/**
 * קיצור שנים may raise the monthly payment up to this share above today's when
 * the advisor has not set a budget (the owner's call, 2026-11-22) — and only
 * when the higher payment ends the debt at least MATERIAL.months sooner than
 * today's payment can. A budget the advisor sets is the ceiling as given.
 */
export const YEARS_STRETCH = 0.1;

/**
 * Materiality — below these a goal is "no-gain": shown, not offered.
 *   monthly   max(₪150, 3% of today's payment)
 *   years     12 months
 *   cost      max(₪10,000, 2% of today's remaining cost)
 *   neutral   max(₪500, 0.02% of everything still to be paid today): a
 *             difference in total paid this small over the life of the loan is
 *             not a cost. It is the residue of rounding every new tranche to
 *             ₪1,000 (each thousand moved between two tracks moves the total by
 *             their difference in cost per shekel, tens to hundreds of shekels).
 *             Within it two mixes cost the same: no proposal is refused for it
 *             and no sentence quotes it as a "תוספת" or a "חיסכון". Audit
 *             2026-11-22: מאוזן refused over ₪116 (L01), ₪91 (L05), ₪131 (L36)
 *             and ₪24 (L45) on reliefs of ₪223 to ₪926 a month, and איחוד הלוואות
 *             said "תוספת של ₪3" (r01).
 */
export const MATERIAL = {
  monthly: (today: number) => Math.max(150, 0.03 * today),
  months: 12,
  cost: (todayCost: number) => Math.max(10_000, 0.02 * todayCost),
  neutral: (todayPaid: number) => Math.max(500, 0.0002 * todayPaid),
};

/**
 * One-off costs out of proportion to the debt: prepayment fees plus the new
 * loan's setup above this share of the new money, and the engine does not
 * offer the refinance (override off; with it the mix is built and the share is
 * a caveat). The engine's own practice, not a law: a bank's housing file costs
 * ₪3,108 to open (index.ts SETUP), 5% of ₪62,000, and the audit of 2026-11-22
 * found payment goals spending a third of the debt on it. L39: a ₪9,830 debt
 * with 45 months left became a ₪13,000 loan over 30 years with ₪3,048 of costs
 * (total paid ₪11.8k → ₪30.4k); L40: ₪8,485 with 25 months left, ₪12,000 new
 * money, costs 37% of the debt.
 */
export const REFI_COST_MAX = 0.05;

/**
 * Costs above REFI_COST_MAX that the refinance clearly pays for: its present
 * value (at the board's discount rate) falls by at least `pvMultiple` times the
 * costs, and they come back within `months`. The share cap was written against
 * refinances whose costs bought nothing (L39, L40 above: the client paid more
 * in total); it also refused, by 0.31%, Gonen's bullets (Leumi, 2026-11-28):
 * ₪44,937 of costs, 5.31% of ₪845,693, on a mix ₪505,828 cheaper in total and
 * ₪126,624 in present value, the costs back in 60 months.
 */
export const COST_EARNED = { pvMultiple: 2, months: 60 } as const;

/**
 * A sliver: a new tranche under this share of its segment's new money. The
 * LP's vertex solutions leave ₪50,000–65,000 tranches (MIN_TRANCHE or just
 * above) beside tranches ten times larger, each with its own term (L18 payment:
 * prime 625k + קל"צ 50k + ק"צ 289k + מ"צ 50k; r01 stable: מל"צ 52k beside קל"צ
 * 968k; L44 stable: מל"צ 51k beside קל"צ 2,746k). No advisor files a ₪50k track on
 * a ₪1M mortgage: it adds a line to the contract and a reset or an index
 * exposure for a gain of a few shekels. One stays only when removing it costs
 * the goal more than SLIVER_GIVE, or a rule needs it.
 */
export const SLIVER_SHARE = 0.1;
/**
 * What a goal may give up on its own objective to drop a sliver. Cost goals:
 * 0.1% of the forecast total paid (₪2,000 on a ₪2M mortgage, a fifth of the
 * materiality of a saving). The payment goal: max(₪10, 0.2% of today's payment)
 * a month, the same order as the read-out's own rounding of several rows.
 */
export const SLIVER_GIVE = {
  cost: (todayPaid: number) => 0.001 * todayPaid,
  monthly: (today: number) => Math.max(10, 0.002 * today),
};

/**
 * A debt clearly cheaper than the money that would replace it stays by default:
 * in every goal but the lowest payment and the consolidation, a debt whose own
 * all-in rate under the forecast (indexation included) is at least this many
 * points below the cheapest new money of its segment at its own remaining term
 * is held. The default gives way when the goal has no answer with it, and in the
 * cost goals and קיצור שנים when the answer without it is materially better on
 * the goal's own measure (index.ts liftGain: MATERIAL.cost of its objective,
 * MATERIAL.months sooner); מאוזן follows the saving goal's verdict and never
 * lifts for its relief share alone. No advisor stretches
 * a track cheaper than its replacement for a share or a sliver of payment, and
 * every advisor folds small cheap loans when the payment they free shortens the
 * big tranches (r02: about ₪27k at 3.7–4.75% freeing about ₪600 a month, worth
 * ₪61k–₪230k of forecast cost to its budget goals).
 * Audit U1 and round 6's open question 1: L44 מאוזן moved a קל"צ at 3.03% with
 * 14.8 years left into 26-year money at 4.74% (+₪208,066 on that debt) to reach
 * its relief share; r02's budget goals folded three consumer loans at 3.73%,
 * 4.41% and 4.75% with 31–33 months left into 16–17-year all-purpose money at
 * 6.73% (+₪16,696 between them), each for about ₪200 of month-one payment.
 */
export const CHEAP_KEEP = 1;

/**
 * Savings' own objective comes first: the display repair (index.ts
 * enforceDisplayOrder), which lets savings show the lowest typed cost of the
 * budget goals, may replace savings' answer only when its objective (forecast
 * and worst economy) worsens by no more than this share of the forecast total
 * paid — the sliver pass's own allowance. Audit S1: on 18 letter builds and 2
 * report builds the repair cost savings more than 0.3% of its own objective
 * (L16/infl5: no-gain while a mix saving ₪98,627 passed every gate; r01
 * budget-low ₪77,444 worse), and typing today's payment as the budget instead of
 * leaving it empty changed savings (L01 ₪233,055 → ₪181,500).
 */
export const DISPLAY_GIVE = (todayPaid: number) => 0.001 * todayPaid;

/**
 * יציבות מרבית is measured in payment: the goal takes the mix whose payment can
 * rise least over its whole life in the worst economy, and among the mixes within
 * this band of that rise (₪ a month) the cheapest risk-weighted one. The band is
 * small next to materiality (MATERIAL.monthly) and absorbs the rounding of the
 * tranches. Back-test 2026-11-23: stability measured in worst-economy COST took
 * 42–62% prime for 2016–2020 originations (prime stayed cheap under the rate
 * shock), and the realised payment peaked at 1.13 times month one on average
 * (1.35 worst); measured in payment, 1.05 and 1.23.
 */
export const STABLE_BAND = (today: number) => Math.max(20, 0.005 * today);
/**
 * Stability's price test: what the stable mix costs more in the forecast may not
 * exceed this share of the payments it removes in the worst economy (month by
 * month, the payment today's mix would make there above the stable mix's). The
 * shocks are 10th/90th percentiles: a household lands in a bad tail about one
 * time in five, so certainty priced above a quarter of what it protects is an
 * expensive policy.
 */
export const STABLE_PRICE = 0.25;

/**
 * A mortgage tranche taken less than this many months ago, refinanced: the
 * proposal names its age. Audit U6: L35 refinanced two tranches given six weeks
 * before the letter, at the same bank, with ₪3,108 of costs.
 */
export const SEASONING_MONTHS = 12;

/**
 * Moved or kept rows below this balance, of one lender, track and decision,
 * are summarised together in Proposal.moveGroups (audit P1: L44 מאוזן listed 14
 * moved rows, some of ₪1,014 to ₪2,542, each with its own sentence).
 */
export const SMALL_MOVE = 20_000;
