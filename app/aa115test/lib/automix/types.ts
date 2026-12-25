// תמהיל אוטומטי — the contract between the engine (./index.ts and friends) and
// the sheet that shows its answers (components/AutoMix.tsx).
//
// THE FEATURE. A credit report (or a bank payoff letter) is on the board as the
// master mix. One button asks: given everything this document says, what is the
// best mix this client can actually get today? The answer is not one mix but
// one per GOAL — the lowest sound monthly payment, the shortest overall term at
// the payment they already carry, the lowest total cost, a balanced middle, the
// most certainty — each a complete, bank-approvable, advisor-credible mix that
// lands on the board as an ordinary proposal tab copied from the master.
//
// Every figure a proposal states must be the figure the BOARD will show once
// the tab exists (same pricing engine, same assumptions) — to the shekel.
//
// The engine is pure: no fetch, no Date.now() beyond what the board's own
// engine already reads, runnable in Node. The sheet fetches the market
// snapshot and hands everything in.

import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import type { Forecast } from "@/app/aa115test/_102/lib/forecast";
import type { BankId, MarketSnapshot, TrackKey } from "@/app/aa107test/lib/market";
import type { Analysis } from "@/app/aa115test/_102/lib/analysis";
import type { MixBounds } from "./bounds";
export type { MixBounds, TrackBound } from "./bounds";

/* ------------------------------------------------------------------ input */

export type GoalId =
  /**
   * גיוס הסכום (/aa111test, ClientProfile.cashOut): the client's mortgage as it is, and the money he asks for raised
   * the cheapest way a lender would write it: at the bank on the first lien within הוראה 329, behind the mortgage at
   * a non-bank lender, or at a non-bank lender on the first lien (index.ts buildIn).
   */
  | "cashOut"
  /** אופטימיזציית החזר חודשי — the lowest monthly payment a sound mix reaches. */
  | "payment"
  /** קיצור שנים כולל — the monthly budget held, the whole debt finished as early as possible. */
  | "years"
  /** חיסכון מקסימלי — the monthly budget held, the least money paid overall. */
  | "savings"
  /**
   * מאוזן — payment relief and total saving in equal measure (the same share of
   * the most free relief and of the most saving the budget allows); the default
   * recommendation.
   */
  | "balanced"
  /** יציבות מרבית — the least exposure to prime and CPI the budget allows. */
  | "stable"
  /**
   * איחוד מאוזן — the mortgage untouched, consumer debt folded into money secured on a property the client owns:
   * the most relief that costs nothing more in total (up to ¾ of the way to the lowest payment), else half the
   * way and the price said. At the lender that does best on it: the bank (כל מטרה, 329 binds), a non-bank lender
   * behind the bank mortgage, or the client's other, mortgage-free property (index.ts separate).
   */
  | "consolidate"
  /**
   * איחוד להחזר נמוך — the same product, the lowest monthly payment that is worth its price (the payment goal's
   * value test: month one + forecast total paid above the reference / 360), at the lender that does best on it.
   */
  | "consolidatePayment"
  /**
   * איחוד לחיסכון מרבי — the same product, at no higher a payment than the budget, the least paid overall: dear
   * loans folded into cheaper home-secured money on terms that keep the payment, cheap loans left as they are.
   */
  | "consolidateSavings"
  /**
   * איחוד הלוואות חוץ בנקאי — the same, at a non-bank lender from the office's table, on a second lien behind
   * the bank mortgage (329 does not bind it; the Fair Credit Law does).
   */
  | "consolidateNonbank"
  /**
   * /aa111test: מחזור חוץ בנקאי — beside the bank's מחזור lines when the report carries signals a bank may refuse on
   * (TierInfo.signals: returned checks or debits, past arrears, many inquiries): the best מחזור at a lender of the book
   * that takes this client, should the bank refuse (index.ts refiNonbankOf).
   */
  | "refiNonbank"
  /**
   * מחזור ואיחוד מאוזן — the recommended מחזור and the better איחוד together: one bank deal (the מחזור goal solved
   * with the loans in it), or the מחזור at the bank and the איחוד behind it at a non-bank lender.
   */
  | "together"
  /** מחזור ואיחוד להחזר נמוך — mortgage and loans together, the lowest payment worth its price (the value test). */
  | "togetherPayment"
  /**
   * מחזור ואיחוד לחיסכון מרבי — mortgage and loans together at no higher a payment than the budget, the least paid
   * overall: the relief the loans free goes into shorter, cheaper mortgage money.
   */
  | "togetherSavings"
  /**
   * חיסכון בהחזר יציב — the mix that is cheapest for a client who pays the same sum every month, where it is another one
   * than חיסכון מקסימלי. Its payment climbs less over the years; what it pays in all is said beside it. Never asked for by name: it is read beside the saving.
   */
  | "steady"
  /** The same beside מחזור ואיחוד, חיסכון מקסימלי. */
  | "togetherSteady";

/** What another borrower pays of the mortgage as it is today: ₪ a month and its share of the payment, and the household's debts it is told apart by. */
export type CoShare = { pays: number; share: number; mortgage: number; allPurpose: number; loans: number };

export type PropertyType = "single" | "replacement" | "investment";

/** What no credit report states. Every field optional; null = unknown. */
export type ClientProfile = {
  /** Net household income, ₪/month, before deducting loans on this board. */
  income: number | null;
  /** Value of the mortgaged property, ₪ — enables LTV and all-purpose headroom. */
  propertyValue: number | null;
  /**
   * Value of ANOTHER property the client owns with no mortgage on it, ₪ (optional). איחוד הלוואות is a loan
   * against a property the client owns (owner, 2026-12-02): on a free one it is a first lien, cheaper than a
   * second lien behind the mortgage, and the engine solves it there too (index.ts separate).
   */
  freeProperty?: number | null;
  /**
   * סכום גיוס נוסף (/aa111test, owner 2026-12-12): money the client asks for on top of what he owes, ₪, for any
   * purpose. Every line lends it (a debt due now of kind "cash", index.ts prepare): at the bank on the first lien
   * within הוראה 329's all-purpose limits, at a non-bank lender behind the mortgage (the איחוד lines), or at a
   * non-bank lender on the first lien where the bank cannot; each line is measured against today plus the cheapest
   * way a lender would write it.
   */
  cashOut?: number | null;
  /**
   * לווה משלם (owner, 2026-12-24): what another borrower on the mortgage pays of it every month, ₪: a former husband, a sister, a
   * son. The client's income is held to what is left for the client to pay. It is a share of the mortgage and of nothing else: it
   * falls with the mortgage's payment, never grows past what is typed, and pays for no loan (index.ts otherPays).
   */
  coPays?: number | null;
  propertyType: PropertyType;
  /** Age of the YOUNGEST borrower — caps the term at the bank's age limit. */
  age: number | null;
  /** The bank the new money is priced at; "system" = the banking-system average. */
  bank: BankId;
  /** Negotiated discount on every new track, percentage points. */
  negotiated: number;
  /**
   * The monthly payment the client can carry, ₪. null = what they pay today.
   * "years", "savings", "stable" hold the payment at or under it; "payment"
   * ignores it; "balanced" lands under it.
   */
  budget: number | null;
  /** May consumer loans be refinanced into housing-collateral (כל מטרה) money? */
  consolidate: boolean;
  /**
   * What kind of lender this client can realistically get new money from.
   * "auto" = read it from the document (who lent to them, at what margins,
   * arrears) — the resolved answer and its reason come back in `pricing`.
   */
  tier: PricingTier | "auto";
  /**
   * "Build it anyway." The advisor's override of everything in the client's
   * condition that would otherwise refuse a mix — insolvency or enforcement
   * proceedings, active arrears, debts past their due date, no known
   * collateral, an age that cuts the term. With it on, nothing in `blocks` is a
   * refusal any more: the engine builds the best case that a lender of the
   * chosen tier would still write, prices it for that reality, and says on
   * every proposal what was overridden and what has to happen for it to be
   * filed. Rules that are LAW for the lender in question are never overridden.
   */
  override: boolean;
};

/**
 * bank        — a bank at market terms (the BoI averages);
 * bankPremium — a bank, with a risk premium on every track;
 * nonbank     — a non-bank mortgage lender (חוץ־בנקאי): dearer, narrower menu.
 */
export type PricingTier = "bank" | "bankPremium" | "nonbank";

export type AutoMixInput = {
  /** The master mix's rows exactly as the board holds them (guarantees included — the engine drops them). */
  master: ImportedLoan[];
  market: MarketSnapshot;
  /**
   * The BoI curves (directive 451) as the board loaded them — needed to price
   * new money along the curve whatever mode the board is in. null only while
   * they are still loading or the fetch failed (then nothing can be priced).
   */
  forecast: Forecast | null;
  /**
   * Is the board's forecast switch on? When off, the over-time views price
   * flat too, so `MixMetrics.outlook` is null and nothing claims a forecast.
   */
  forecastOn: boolean;
  /** The board's typed annual inflation, %. */
  inflation: number;
  /** The board's discount rate, annual %. */
  discountRate: number;
  profile: ClientProfile;
  /** Which goals to solve. Omitted = every goal that applies to this master. */
  goals?: GoalId[];
  /**
   * /aa111test: return, on each goal's answer at a non-bank lender, the best answer of every OTHER lender of the book
   * for that goal (Proposal.alts). separate() asks for it on its nested איחוד builds, so the combined lines pair the
   * bank's מחזור with each lender's איחוד, not only with the one that won the איחוד goal itself.
   */
  lenderAlts?: boolean;
  /** A nested build whose caller reads the savings goal's other answer too (Proposal.twin). */
  fair?: boolean;
  /**
   * Internal: the household's one reference (today + the cheapest clearing of debt due now), handed by a build to the
   * nested builds it makes on the same master and the same override, so every line of the household is measured
   * against one yardstick (index.ts buildIn). A build on another master, or the other override, makes its own.
   */
  householdRef?: { master: ImportedLoan[]; override: boolean; /** The override lifts nothing on this file: both readings are one. */ clean?: boolean; ref: unknown };
  /**
   * Receives a provisional result as soon as the main (מחזור) lines are built, before the איחוד section, the
   * non-bank lines and the senior block: the panel shows it while the rest is solved (index.ts buildIn).
   */
  onPartial?: (r: AutoMixResult) => void;
  /** Internal (the cash route search, tests): prepare() builds at this product of the book (lender-book.ts key) when it fits, else at none. */
  forceLender?: string;
  /**
   * Internal: a bank lends new money on this home beside the loan asked for here, and a bank is held to half the income on
   * all the household pays (הוראה 329): no lender is asked past it, and no dearer price for going past it is tried.
   */
  halfIncome?: true;
  /**
   * דרגה ראשונה or דרגה שנייה alone (owner, 2026-12-24: "add the ability to select דרגה ראשונה only, דרגה שנייה, and both. by default
   * don't filter anything"): the best deals are looked for among those of that lien, and none of the other is shown. Absent: both.
   */
  liens?: "first" | "second";
  /** Inside the engine only: the mortgage solved as one part, though parts of it were taken for any purpose. */
  oneLoan?: true;
  /** Inside the engine only: at most this many lenders solved per structure, in the order they are chosen. */
  mostLenders?: number;
  /** Internal: what the household pays a month outside this build, the mortgage beside a loan on another property. The income is the whole household's. Below 0: what it stops paying there, on the loans' part of a pair. */
  paidBeside?: number;
  /** Internal: what another borrower pays of the household's mortgage (ClientProfile.coPays), read once on the household's own rows and handed to every nested build. null: none of it is on this build's rows. */
  co?: CoShare | null;
  /** Internal: the sheet built to confirm what whyNone promises (it asks no "why" of its own). */
  confirming?: boolean;
  /** Internal: a non-bank build solves this structure alone (the one deal that repays the mortgage and the loans is a first lien: index.ts separate, whyNone). */
  onlyVariant?: "firstLien" | "secondLien";
  /** Internal: a route for סכום גיוס נוסף (index.ts buildIn): a second lien is screened on the cash alone. */
  cashRouteAsk?: boolean;
  /**
   * What the מחזור goals may move. "refi" (default): the mortgage only, consumer loans are איחוד's. "all": the
   * mortgage and the loans in one bank deal (the build before the separation; מחזור ואיחוד יחד uses it).
   * "loans": the consumer loans only, the mortgage as it is: the goals solved as איחוד הלוואות (index.ts separate
   * builds its goal lines from it).
   */
  scope?: "refi" | "all" | "loans";
  /**
   * Internal: the build behind the sheet's lowest-payment lines (index.ts lowestOf). The payment goal alone, with no
   * price on relief (rules.ts LOWEST_PRICE_MAX). "goal": that goal only; "section": the איחוד and מחזור ואיחוד
   * lowest-payment lines too.
   */
  lowest?: "goal" | "section";
  /** Internal (with `lowest` "section"): the household's own מחזור lines, which the lowest איחוד is paired with beside the lowest מחזור. */
  pairWith?: Proposal[];
  /** Internal (index.ts fundedOf): another lender's new loan on the property, for the CPI-linked share both deals stand in (Spec.beside). */
  beside?: { balance: number; linked: number };
  /** Internal (index.ts separate): ₪ of the home's value the first lien will also take, its refinance's own costs, when a second lien is sized beside it. */
  homeHold?: number;
  /**
   * The board's analysis of the credit report(s) behind the master
   * (analyseReports, the same object the analysis modal reads). Optional — a
   * bank letter has none. It is the only place arrears, enforcement,
   * insolvency and the reported collateral value live; without it the engine
   * cannot see them and says so.
   */
  analysis?: Analysis | null;
  /**
   * Today's published anchors (/api/simulator/anchors, the source עדכון עוגנים
   * reads), for the variable tracks new money is written on: prime, and the
   * 5-year unlinked (מל"צ) and linked (מ"צ) bond anchors. When given, every new
   * tranche sits on today's anchor with the engine's own spread over it, so the
   * mix is priced as of today and the tab needs no refresh after it is made.
   * Absent (scripts, or the request failed), the engine's own market anchors.
   */
  anchorsToday?: { prime?: number; mlz?: number; mz?: number };
  /**
   * גבולות תמהיל: the advisor's hard boundaries on each track's share of the
   * mortgage after the move (bounds.ts). Every goal finds its best mix inside them;
   * a goal that cannot is "unavailable" and says which bound or rule stood in the
   * way. Absent, null or empty: the build is exactly the build without the field.
   */
  bounds?: MixBounds | null;
  /**
   * Back-test and calibration only (scripts/automix-backtest.mts); the sheet
   * never sets it. Absent, every output is byte-identical to the engine without
   * the field (scripts/automix-check.mts holds that with its golden copies).
   */
  tuning?: Tuning;
};

/**
 * What a walk-forward back-test may vary, nothing else:
 *   lambda     per goal, the share of cost that is the worst economy (index.ts LAMBDA);
 *   shocks     the four stress economies' sizes, pp (econ.ts; default history.json shocks);
 *   baseShift  a correction to the forecast's own path, pp, added to EVERY economy
 *              (the base included) wherever a rate or CPI can move — prime from
 *              month 2, bond tracks at their resets, CPI-linked indexation —
 *              phased in over twelve months like the shocks. New money is still
 *              priced on the curve as it stands, and the board's own figures
 *              (`outlook`, the typed read-out) do not move.
 */
export type Tuning = {
  lambda?: Partial<Record<GoalId, number>>;
  shocks?: { rateUp: number; rateDown: number; cpiUp: number; cpiDown: number };
  baseShift?: { rate: number; cpi: number };
};

/* ----------------------------------------------------------------- output */

export type TrackShare = { track: TrackKey; amount: number; share: number };

/** One mix, priced the way the board prices it. */
export type MixMetrics = {
  /** Total owed, ₪ (guarantees excluded). */
  balance: number;
  /** החזר חודשי — month one, as the board's read-out shows it. */
  monthly: number;
  /** The highest monthly payment over the life of the mix under the board's assumptions. */
  peakMonthly: number;
  /** Months until the last payment of the whole mix. */
  months: number;
  /** Every future payment, nominal. */
  totalPaid: number;
  /** totalPaid − balance: interest plus indexation. */
  totalCost: number;
  /**
   * סה״כ ריבית exactly as the board's read-out states it for this mix:
   * Σ priceLoan(row, typed).totalInterest over owed rows (see `totals` in
   * Simulator.tsx). The sheet's cost column quotes this one, so the figure a
   * goal promises is the figure the new tab's read-out shows.
   */
  totalInterest: number;
  /** Present value of every payment at the board's discount rate. */
  pv: number;
  /** Balance-weighted rate today, %. */
  avgRate: number;
  /** By track, largest first. */
  shares: TrackShare[];
  /** Share of the balance whose rate cannot change (קל"צ + ק"צ). */
  fixedShare: number;
  /** Share of the balance linked to CPI (ק"צ + מ"צ). */
  linkedShare: number;
  /**
   * The same mix down the years under the BoI forecast (directive 451) — the
   * pricing the board's charts, unified schedule and comparison use. The
   * fields above are the TYPED pricing (rate as entered, CPI at the board's
   * one %), which is what the board's read-out and grid show. null when the
   * board has no forecast.
   */
  outlook: { peakMonthly: number; totalPaid: number; totalCost: number; pv: number } | null;
};

/** What happens to one debt of the master. */
export type DebtMove = {
  /** The master row's id. */
  id: string;
  label: string;
  group: "mortgage" | "loan";
  /**
   * What refinancing it borrows: "housing", or "allPurpose" for a consumer loan
   * and for a mortgage row whose purpose is כל מטרה (banks price a refinance by
   * the purpose of the money). The proposal's tranches of the same segment fund it.
   */
  segment: "housing" | "allPurpose";
  balance: number;
  rate: number;
  months: number;
  action: "keep" | "refinance" | "consolidate";
  /** One plain Hebrew sentence with the numbers that decided it. */
  why: string;
  /** הפרשי היוון + statutory fees charged for prepaying this debt, ₪ (0 when kept). */
  fee: number;
  feeEstimated: boolean;
  /**
   * Override only: a debt due now (AutoMixResult.dueNow.items), always paid off
   * from the new money. For arrears on an account the mix leaves out, `id` is
   * that item's id ("line:<uid>" or "file:<case>"), NOT a master row.
   */
  due?: boolean;
  /** Override only: arrears on this KEPT debt, brought current from the new money, ₪. */
  cure?: number;
  /**
   * Set when the debt is clearly cheaper than the new money that would replace
   * it (rules.ts CHEAP_KEEP): how many points its forecast all-in rate sits
   * under the cheapest new money of its segment at its own term. Set on a debt
   * the answer keeps under the rule. Every goal but the lowest payment and the
   * consolidation holds such a debt by default; savings, stability and קיצור
   * שנים move it when holding costs them materially, and the moved debt's `why`
   * then says what holding would cost.
   */
  heldCheap?: number;
};

/** Small rows of one lender, track and decision, shown as one line (Proposal.moveGroups). */
export type MoveGroup = {
  /** The DebtMove ids in this line (one id = a line of its own). */
  ids: string[];
  label: string;
  action: DebtMove["action"];
  count: number;
  /** Σ balance, ₪. */
  balance: number;
  /** Σ fee, ₪. */
  fee: number;
  /** The single move's own `why`, or one sentence for the group. */
  why: string;
};

export type NewTranche = {
  track: TrackKey;
  segment: "housing" | "allPurpose";
  amount: number;
  years: number;
  rate: number;
  monthly: number;
  /** A balloon (rules.ts BALLOON): 3 = בלון חלקי (interest only), 4 = בלון מלא (nothing until the end). */
  schedule?: 3 | 4;
  /** A balloon's last payment, ₪, and its year. */
  end?: { due: number; year: number };
  /** The part of `amount` that refinances renovation money: on the board it is its own מחזור לשיפוץ row. */
  renovation?: number;
  /**
   * Set on a tranche under a tenth of its segment's new money (rules.ts
   * SLIVER_SHARE), saying why it stays: removing it costs the goal more than
   * the engine gives up for one less track, or a rule needs it.
   */
  keptSmall?: string;
  /**
   * On a line of two lenders (index.ts composeLine): the book key (lender-book.ts) of the non-bank lender that lends
   * this tranche. The bank's part carries none.
   */
  lender?: string;
};

export type Check = {
  label: string;
  ok: boolean;
  value: string;
  /** The rule and its source, e.g. "הוראה 329 §7 — ריבית משתנה עד ⅔". */
  rule: string;
};

export type StressRow = {
  id: string;
  label: string;
  /** Highest monthly payment in this economy. */
  peakMonthly: number;
  totalPaid: number;
  /**
   * The same two figures for the master in the same economy, or, when debt is
   * due now (AutoMixResult.dueNow), for the reference: today's mix cannot go on
   * as it is, so the comparison is today plus clearing that debt.
   */
  todayPeakMonthly: number;
  todayTotalPaid: number;
};

/**
 * One lender against ONE MIX (owner, 2026-12-24: "the lender ranking should be based on which lender, bank or non bank, will accept
 * the customer based on the situation and the תמהיל"): the client's record there, and this mix at its own prices, term, share and
 * share of the income (index.ts whoTakes).
 */
export type MixTaker = {
  key: string;
  name: string;
  kind: "bank" | "nonbank" | "insurer";
  /** no: this mix is not one it writes for this client. */
  tone: "high" | "mid" | "maybe" | "low" | "no";
  /** The mix was built at this one. */
  mine: boolean;
  /** Holds the client's mortgage today. */
  own: boolean;
  /** All the household pays a month with this mix at this lender's prices, and as a share of the income as it counts it. */
  monthly: number | null;
  load: number | null;
  /** The longest term it gives this client. */
  years: number;
  /** The most of the income it lets all the payments take. */
  cap: number;
  /** Why not, and what stops it. */
  why: string | null;
  stop?: "load" | "share" | "sum" | "age" | "record" | "other";
  /** Within its limit only if it leaves out what another borrower pays of the mortgage (ClientProfile.coPays). */
  leans?: true;
};
export type Proposal = {
  goal: GoalId;
  /** Who takes this mix, the surest first. Absent on a line that moves nothing. */
  who?: { amount: number; lien: "first" | "second"; /** ₪ of the mortgage that stays at its bank in this mix, and that any other lender would have to repay as well. */ kept?: number; /** What another borrower pays of the mortgage in this mix, ₪ a month, and the payments to the income with it in, as the lender the mix is built at counts them (null: a bank finds no income left). */ co?: { pays: number; full: number | null }; /** All that the client pays at the start, to the income: a bank leaves out loans about to end, and takes the others off the income. */ paid?: number; list: MixTaker[] };
  /** The tab's name on the board. */
  label: string;
  /** One line under the name: what this goal does, in the advisor's words. */
  tagline: string;
  /**
   * ok          — a real improvement on its own goal;
   * no-gain     — solved, but not materially better than today (shown, not offered);
   * unavailable — cannot be built for this master (`note` says why).
   */
  status: "ok" | "no-gain" | "unavailable";
  note?: string;
  /** Same mix as another goal's answer → that goal's id (the sheet folds them). */
  sameAs?: GoalId;
  /** מחזור ואיחוד יחד only: the מחזור goal the line is built on (its rules hold, e.g. who may repay an eligibility loan). */
  basis?: GoalId;
  /**
   * How the new money is secured: "bank" (a bank refinance), "firstLien" (a
   * non-bank lender takes the first lien, the bank mortgage is repaid in full),
   * "secondLien" (the bank mortgage stays; the non-bank loan is registered
   * behind it). `structureWhy` says why, with the other structure's figures.
   */
  structure?: "bank" | "firstLien" | "secondLien";
  structureWhy?: string;
  /** איחוד against the client's other, mortgage-free property (ClientProfile.freeProperty), on a first lien. */
  onFreeProperty?: boolean;
  /**
   * Two deals read as one line (index.ts separate): the split איחוד (the bank's כל מטרה money and a non-bank
   * lender behind it), or a מחזור at the bank beside an איחוד at another lender or on the other property. Each
   * part was solved, and is held, under its own lender's law; `checks` holds both parts'.
   */
  twoLenders?: boolean;
  /**
   * The non-bank lender of the office's table this line is priced at (tiers.ts NONBANK_LENDERS): its name, its
   * LTV cap (share of the property's value, null = not stated) and its file fee (share of the loan).
   */
  lender?: LenderLine;
  /**
   * /aa111test: a non-bank line standing where the bank refused the goal (index.ts nonbankFallback). The bank's
   * reason, in one sentence; the line itself is the goal solved at the lenders of the book that take this client.
   */
  bankRefused?: string;
  /** Other lenders' answers to the same goal (AutoMixInput.lenderAlts): read by the combined lines, never shown. */
  alts?: Proposal[];
  /** The next surest lender's answer to a combined line, for a client with marks; inside the build only. */
  spare?: Proposal;
  /** Internal, on the lowest payment of the combined lines: the pair of that pass that is worth the most (adoptLowest gives it the balanced line where it is better on both). */
  valued?: Proposal;
  /** On a saving line: the mix that is cheapest at an equal payment (index.ts fairSaving), until steadyLines sets it out as its own line. Between builds only, never shown. */
  twin?: Proposal;
  /**
   * Which product this is (owner, 2026-12-02: "significant separation between איחוד הלוואות and מחזור"):
   * "refi" = מחזור המשכנתא (the mortgage only; consumer loans stay as they are), "consolidate" = איחוד
   * הלוואות (the loans only; the mortgage stays), "together" = both at once.
   */
  /** "cash": גיוס הסכום, the client's request for more money with the mortgage as it is. */
  section?: "refi" | "consolidate" | "together" | "cash";
  /**
   * Always set when `structure` is "bank": "internal" = the mortgage stays at its
   * bank and the new money is that bank's (its rates, or the client's own lower
   * record there, or the system plus the client's premium); "move" = the whole
   * mortgage moves to another bank (the system average, or the bank the advisor
   * picked). Absent on non-bank structures.
   */
  refinance?: "internal" | "move";
  /** The bank whose prices this proposal's new money carries ("system" = the average of the banks). */
  priceBank?: BankId;
  /** On a bank structure: the bank to go to, the client's own or the one that suits them best, and its record with such clients. */
  bankTo?: { id: BankId; own: boolean; name: string; accept?: AcceptView };
  /** On a line of two bank loans: the bank of the loans on the client's other property. `bankTo` is then the mortgage's. */
  bankThere?: { id: BankId; own: boolean; name: string; accept?: AcceptView };
  /**
   * The monthly ceiling this goal was held to (every goal but payment): the
   * budget; for קיצור שנים up to 10% above today's payment when no budget was
   * set and the higher payment ends the debt at least a year sooner.
   */
  budget?: number;

  /** The complete proposal mix, ready for the board: kept rows + new tranches. */
  rows: ImportedLoan[];
  /** גובה התמהיל for the new tab. */
  target: number;

  metrics: MixMetrics;
  /** proposal − today. Negative monthly/months/totalPaid = better. */
  delta: { monthly: number; months: number; totalPaid: number; totalCost: number; totalInterest: number; pv: number };

  /**
   * מאוזן only: the two measures it balances, against the reference. `relief`
   * = reference − this payment (₪ a month); `saving` = reference − this forecast
   * total paid (₪). `reliefMax` = the most relief that pays no more in total;
   * `savingMax` = the most forecast saving the budget allows; `t` = the smaller
   * of the two shares (relief/reliefMax, saving/savingMax), the share of each the
   * client gets at least. A maximum below materiality is not balanced against
   * (`t` is then the other share).
   */
  balance?: { relief: number; reliefMax: number; saving: number; savingMax: number; t: number };

  /** What the switch itself costs, ₪ — all of it already inside `rows` when financed. */
  costs: {
    prepaymentFees: number;
    feesEstimated: boolean;
    /** File opening, appraisal, registration — the new loan's one-off costs. */
    setup: number;
    /** Are fees and setup rolled into the new principal (true) or paid in cash? */
    financed: boolean;
    /**
     * The first month from which the client is ahead and stays ahead if they
     * closed everything then: cumulative (old − new payments) + (old − new
     * balance) ≥ 0, costs financed. 0 = from the first month (מיידי); null = never.
     */
    breakEvenMonths: number | null;
  };

  /**
   * The offer against today's loans paid at the same monthly sum (index.ts paceOn), ₪ in the BoI forecast: both pay
   * `payment` a month or more, the spare prepays the dearest loan. `diff` = offer − keep (negative = a real saving);
   * `months` = when today's loans would end that way; `lasting` = the average monthly relief over the next five years;
   * `worse` = materially more than that; `sound` = fit to be recommended. Absent on the lowest-payment lines and where debt is due now.
   */
  pace?: { payment: number; keep: number; offer: number; diff: number; months: number; lasting: number; worse: boolean; sound: boolean };
  moves: DebtMove[];
  /**
   * `moves` for a short list: every move under SMALL_MOVE (rules.ts, ₪20,000) of
   * one lender, track and decision folded into one line with a count and a sum;
   * every other move a line of its own, in `moves` order. Present only when it
   * folds something. `moves` stays complete.
   */
  moveGroups?: MoveGroup[];
  tranches: NewTranche[];
  /**
   * החזר חודשי נמוך, מאוזן, קיצור שנים: the five-year payment guard. "absolute":
   * no payment above `caps[0]` in any economy (today's payment; קיצור שנים its
   * ceiling); "relative": today's own mix rises above that in a stress economy,
   * so in each economy the mix pays no more than today's mix would there at its
   * own five-year peak (`caps` per economy, `stress` order); "none": neither.
   * `holds`: the proposal's own rows hold it on every month 1–60.
   */
  guard?: { kind: "absolute" | "relative" | "none"; caps: number[]; holds: boolean };
  /** Why this mix — three to five sentences, each carrying its numbers. */
  reasons: string[];
  /** What the advisor must check or tell the client before filing it. */
  caveats: string[];
  checks: Check[];
  stress: StressRow[];
};

/** Something the engine read in the document that drives the proposals. */
export type Finding = {
  id: string;
  /** high = costs real money now · medium = worth acting on · info = context. */
  severity: "high" | "medium" | "info";
  title: string;
  detail: string;
  /** Master row ids it is about. */
  rows: string[];
  /** About the whole sheet (an old report, why nothing is offered), not a cost in it: shown first, and not labelled as one. */
  lead?: boolean;
  /** ₪ a year this costs against today's market, when it can be put in money. */
  annualCost?: number;
};

/** One thing in the client's condition that refuses a mix, or would without the override. */
export type Block = {
  id: string;
  /** Short name of the obstacle, e.g. "הליך חדלות פירעון". */
  title: string;
  /** One sentence: what the document shows and what it means for new credit. */
  detail: string;
  /** Master row ids it is about. */
  rows: string[];
  /** Did `profile.override` lift it? */
  overridden: boolean;
  /** What has to happen in the real world before a mix built past it can be filed. */
  condition: string;
  /**
   * What the block does while it is NOT overridden:
   *   refuses — no goal is built (insolvency);
   *   limits  — something is left out or cut (past-due debt outside the mix, no
   *             all-purpose money without collateral, a shorter term for age,
   *             no enlarging an LTV breach);
   *   prices  — the mix is still built, at the lender who would take it
   *             (arrears, enforcement → non-bank).
   */
  effect: "refuses" | "limits" | "prices";
  /** Is it law for the lender chosen (never lifted by the override)? */
  law: boolean;
};

export type AutoMixResult = {
  ok: boolean;
  /** The main lines only, posted before the rest of the build (AutoMixInput.onPartial); the final result replaces it. */
  provisional?: boolean;
  /** When !ok: why nothing could be built, in Hebrew. */
  reason?: string;
  today: MixMetrics;
  /** The client's financial health, its level and why (health.ts). On the outermost build alone. */
  health?: import("./health").Health;
  findings: Finding[];
  proposals: Proposal[];
  recommended: GoalId | null;
  /**
   * The offer that saves the most, when it is not `recommended` and saves materially
   * more than it (index.ts mostSavingOf): the sheet's second badge, "הכי חוסך".
   */
  mostSaving?: GoalId | null;
  /**
   * The best line of each product the sheet shows (tabs.ts: מחזור, איחוד, both), and the line the sheet opens on: the
   * recommendation, else the best value of the three (index.ts topsOf). Absent on nested builds.
   */
  best?: Partial<Record<"refi" | "consolidate" | "together", GoalId>>;
  lead?: GoalId | null;
  /**
   * What the client's own facts still lack for an איחוד (index.ts consolidationNeeds): it is built only from a property
   * value, a net income and an age the advisor gave. Present only where the file has loans to consolidate; the section
   * is then one "unavailable" line that names them, and the sheet points at the fields.
   */
  consolidationNeeds?: ("propertyValue" | "income" | "age")[];
  /**
   * Nothing offered inside today's payment because part of the mortgage is a
   * bullet or balloon (interest only): the lowest probed budget at which the
   * savings goal has an offer, its payment, and what it saves in the forecast
   * (index.ts unlockOf). The sheet offers to recompute at that budget.
   */
  /**
   * WHAT WOULD OPEN THE SAVING when the savings goal has none: the lowest budget (among a few steps above
   * today's payment, or above the typed budget) at which it saves materially, its month one and saving, and
   * when the client's typed income caps the payment-to-income ratio (329 §5), the income that saving needs.
   */
  /** Why one product has nothing by itself: what stays unpaid beside it, as a share of the income. */
  alone?: Partial<Record<"refi" | "consolidate", { stays: "loans" | "mortgage"; monthly: number; share: number }>>;
  unlock?: { budget: number; monthly: number; saving: number; income?: number } | null;
  /**
   * משכנתא הפוכה, for a client of 58 and over whom no goal relieves (index.ts reverseOf): the reverse and
   * pension lenders of the office's table, from what age, up to what share of the home, and whether today's
   * debt fits under the largest share. The sheet says it in one line; the amount by age is the reverse tool's.
   */
  reverse?: { lenders: { lender: string; kind: string; floor: number; ltv: number | null; minAge: number }[]; owed: number; share: number | null; fits: boolean | null; age: number } | null;
  /** /aa111test: who lends this client (index.ts bankFitOf): the bank's verdict, its reasons and risk signals, and every lender of the book with its own verdict. */
  bankFit?: BankFit | null;
  /** What the balloon deals are worked out from (balloon.ts balloonsFor): only with the home's value, on the sheet's own build. */
  balloon?: import("./balloon").BalloonFacts | null;
  /** /aa111test: משכנתא לגיל השלישי (index.ts seniorOf), from 55: every senior product of the book, what it would lend at this age and value, and whether today's debt fits. */
  senior?: SeniorBlock | null;
  /** The market the new money was priced on — shown as provenance. */
  pricing: {
    asOf: string;
    /** The bank whose prices `rows` show: the picked bank, else the bank that holds the mortgage (an internal refinance), else "system". */
    bank: BankId;
    /** An internal refinance at the bank that holds the whole mortgage: 329 §7 is measured on all its credit on the property (Q&A 5.1), not on the new money alone. */
    sameBank?: boolean;
    /** The tier the new money was priced at, and — when it was read from the document — why. */
    tier: PricingTier;
    tierWhy: string;
    rows: { track: TrackKey; label: string; rate10: number; rate20: number; rate30: number }[];
    notes: string[];
  };
  /** Master rows the engine could not use, and why. */
  skipped: { id: string; label: string; why: string }[];
  /**
   * Everything in the client's condition that stands between them and a mix,
   * whether or not it was overridden. Empty for a clean file. While any block
   * with `overridden: false` remains, the goals it touches are "unavailable".
   */
  blocks: Block[];
  /**
   * Override only, when the condition puts debt due now in the picture (null
   * otherwise): what it is, and the REFERENCE every proposal's "versus today" is
   * measured from: today's mix kept, plus the cheapest monthly way this lender
   * clears the due debt and cures the arrears (solved as a mix, costs included).
   * Balances are as the report states them; the growth until payoff is a caveat.
   */
  dueNow: {
    total: number;
    /** kind "called": a row in the mix in arrears of 90+ days (or in legal hands), which its lender calls in full. */
    items: { id: string; label: string; balance: number; kind: "past-due" | "outside" | "enforcement" | "called" | "cash"; rowId: string | null }[];
    /** Arrears on kept rows, brought current from the new money. */
    cures: { rowId: string; overdue: number }[];
    /**
     * `pv`: the reference's forecast present value at the board's discount rate (the savings/balanced PV cap).
     * `outlookPaid`: its total paid under the BoI forecast, so the sheet can state its differences on the
     * board's forecast as the comparison card does (present only when the board runs on the forecast).
     */
    reference: { monthly: number; totalPaid: number; months: number; pv?: number; outlookPaid?: number; /** What it adds to today by a balloon's length in months: the debt left, and the interest until then. */ over?: Record<number, { balance: number; interest: number }> };
    /**
     * No lender of the book writes the client's request for more money (גיוס הסכום unavailable): the reference is the
     * engine's yardstick only, no offer, and the sheet does not show it as one (Astra review 4).
     */
    cashUnwritten?: boolean;
    /**
     * With cashUnwritten: what the figures of `reference` and of the stress table's comparison are. "estimate": today's mix and
     * such a loan at the market's price, which no lender writes. "costly": the same, where a lender would write it and its costs do not pay. "deal": the lowest-payment deal the client can have.
     */
    yardstick?: "estimate" | "costly" | "deal";
    /** The budget the budget goals were held to. */
    budget: number;
    /** "profile": profile.budget; "reference": the reference's own payment (the default). */
    budgetSource: "profile" | "reference";
  } | null;
  ms: number;
};

/**
 * WHAT MORE THE CLIENT COULD GET (index.ts headroomOf), solved after the goals, on request: the two levers the
 * headroom study found worth 20% and more (2026-12-03, typical profile, 55 files): a higher monthly payment
 * (+10% of today's: the most-saving goal saved 65% more in all, +25%: 128%) and a lower rate from the bank
 * (0.15 points off every track: 15% more; 0.3 points: 30%).
 */
export type Headroom = {
  /** The payment the goals were held to (the typed budget, or today's payment). */
  base: number;
  /** The most-saving and years goals at that payment, as the sheet already shows them (null = not offered). */
  at: LadderPoint;
  /** Higher payments, each a build of the two goals at that budget; only rungs that add materially to the one below. */
  rungs: (LadderPoint & { budget: number; extra: number })[];
  /** With the income typed: the highest payment the payment-to-income cap (329 §5) allows; rungs stop there. */
  ptiCap: number | null;
  /** Per offered goal: what a rate cut on the new money is worth on that very mix (re-priced, not re-solved). */
  cuts: Partial<Record<GoalId, RateCut>>;
};
export type LadderPoint = {
  /** חיסכון מקסימלי: month one and the forecast saving against the reference. */
  savings: { monthly: number; saving: number } | null;
  /** קיצור שנים: month one and how many months sooner the debt ends. */
  years: { monthly: number; months: number; saving: number } | null;
};
export type RateCut = {
  /** `step` points off one track's new money: the monthly and forecast total it takes off (positive = cheaper). */
  step: number;
  tracks: { track: TrackKey; amount: number; monthly: number; paid: number }[];
  /** `cut` points off every track of the new money. */
  all: { cut: number; monthly: number; paid: number };
};

export const DEFAULT_PROFILE: ClientProfile = {
  income: null,
  propertyValue: null,
  propertyType: "single",
  age: null,
  bank: "system",
  negotiated: 0,
  budget: null,
  consolidate: true,
  tier: "auto",
  override: false,
};

/** The lender of the book a non-bank line is priced at (index.ts lenderLineOf). */
export type LenderLine = {
  name: string;
  /** At its dearer price, for a payment past its usual share of the income (policies.ts beyond). */
  dear?: true;
  /** Its LTV for this client (a senior product's by age), share; null = not stated. */
  ltv: number | null;
  /** Its file fee, share of the loan. */
  fee: number;
  key?: string;
  lien?: "first" | "second";
  kind?: "nonbank" | "insurer" | "bank";
  senior?: boolean;
  /** This client's typical prices on the tracks it quotes, % (the line's tranches carry them). */
  rates?: Partial<Record<"prime" | "kz" | "klz", number>>;
  /** A track the lender quotes no price for, priced on the market ladder. */
  ladder?: ("prime" | "kz")[];
  pti?: number | null;
  minAmount?: number | null;
  maxAmount?: number | null;
  ageEnd?: number;
  /** The lender states its age at the end (else ageEnd is the market's practice). */
  ageStated?: boolean;
  /** The file fee is the 1% estimate: the lender states none. */
  feeEstimated?: boolean;
  accepts?: "green" | "redCase" | "red";
  /** How likely this lender is to take this client, by its own answers to others like them (acceptance.ts). Absent for a clean client. */
  accept?: AcceptView;
  exit?: string | null;
  notes?: string[];
  sources?: string[];
};

/** likely: takes clients like this one; case: some and not others; unlikely: hardly ever. */
export type AcceptView = { level: "likely" | "case" | "unlikely"; /** What is behind the client's back and still makes it no sure thing here. */ was?: string; /** The mark it takes least well. */ why: string | null; /** Too little is known to say more than אולי. */ maybe?: boolean; /** What a mix sent there risks (acceptance.ts Accept.doubt). */ doubt: 0 | 1 | 2; /** The lender's own limit that this client is past. */ over?: string };

/** How well a lender fits the client (match.ts): the weighed sum, and its three pieces, each 0 to 1. */
export type Match = { score: number; approve: number; price: number; room: number; /** `approve` rests on few answers, or on none. */ thin: boolean };
/** One mark on the client's report at one lender: how well it takes such clients, 0 to 1. `thin`: too little is known, אולי. */
export type MarkView = { sign: string; word: string; p: number; thin: boolean; /** The lender's own limit on it, met or passed, in a few words (tolerance.ts). */ limit?: string; /** This client is past it. */ past?: true };

/** One lender of the book against this client (tiers.ts lenderFit). */
export type LenderRow = {
  key: string;
  name: string;
  lien: "first" | "second";
  kind: "nonbank" | "insurer" | "bank";
  senior: boolean;
  ok: boolean;
  /** The first rule of the book that leaves it out. */
  why: string | null;
  /** Left out for want of anything known of it with such a client, and over nothing else: אולי, and no refusal. */
  unsure?: true;
  /** What the fit rests on that is not typed yet (the property's value, the borrower's age). */
  conditional: string[];
  rates: Partial<Record<"prime" | "kz" | "klz", number>>;
  fee: number;
  ltvCap: number | null;
  pti: number | null;
  years: number;
  minAmount: number | null;
  maxAmount: number | null;
  accepts: "green" | "redCase" | "red";
  /** How likely it is to take this client (acceptance.ts). Absent for a clean client: nothing sets the lenders apart. */
  accept?: AcceptView;
  /** A track it lends on and quotes no price for: the market's estimate. */
  guess?: Partial<Record<"prime" | "kz" | "klz", number>>;
  /** Every mark of the client at this lender, the one it answers worst first. Absent for a client with none. */
  marks?: MarkView[];
  /** What the pane ranks by; only on a lender that fits. */
  match?: Match;
  /** A bank that holds the client's mortgage today. */
  own?: boolean;
  /** On the client's own bank: ₪ of its mortgage that is cheaper today than the bank's new money, and stays as it is. `allIn` counts it at its own rates. */
  kept?: number;
  /** A bank asked for the mortgage and the loans together: its price for the loans' part (all-purpose money), %. */
  loansAt?: number;
  /** Its price: the blend of its tracks and the file fee over five years, %. */
  allIn: number;
  /** The file fee is the 1% estimate: the lender states none. */
  feeEstimated: boolean;
  notes: string[];
  sources: string[];
};

export type BankFit = {
  /** bank: a bank lends at market terms; bankPremium: a bank, at a risk premium; nonbank: no bank refinances this file (or the advisor fixed it). */
  verdict: "bank" | "bankPremium" | "nonbank";
  /** One line for the sheet's band. */
  title: string;
  /** Why the bank refuses (nonbank), or what a bank will price (premium). */
  reasons: string[];
  /** What a bank's underwriter will weigh against the file, though it does not refuse it (PTI over 40%, bureau records, age). */
  signals: string[];
  /** מחזור goals the bank refused that a non-bank lender of the book answers here (Proposal.bankRefused). */
  fallback: GoalId[];
  grade: "A" | "B" | "C" | "D";
  gradeLabel: string;
  /** What each lien would be asked for: the amount and the LTV on its own measure. */
  ask: { first: { amount: number; ltv: number | null }; second: { amount: number; ltv: number | null } | null };
  /** The client's side of the limits: today's payment to income, the age, the longest term that age gives. null = not typed. */
  client: { pti: number | null; age: number | null; years: number };
  /** The best match first (match.ts), then those that do not fit. */
  lenders: { first: LenderRow[]; second: LenderRow[] };
  /** Each bank on the first lien at its own average prices (Bank of Israel), and by how it answered clients with the same marks. */
  banks: LenderRow[];
  /**
   * The mortgage and the loans at one lender: what מחזור ואיחוד, and an איחוד on a first lien, ask for. `ask.first`, `banks` and
   * `lenders.first` are the mortgage alone. Ranked, the best first. null: the client has only one of the two.
   */
  whole: { amount: number; ltv: number | null; /** All of today's payments to the income. */ pti: number | null; rows: LenderRow[] } | null;
  /** On the second lien's question, the bank that holds the mortgage: it lends all-purpose money beside its own first lien. */
  behind: LenderRow[];
  /** The loans on the client's other property, that has nothing on it: a first lien there. null: no such property, or no loans. */
  free?: { amount: number; ltv: number | null; pti: number | null; rows: LenderRow[] } | null;
  /** Bridges (≤ 5 years): in the book, never a mix. */
  /** Why no bank refinances this file, where the file itself decides it. */
  refused?: string | null;
  /** The home, and all the debts as a share of it. null: its value is not typed. */
  home?: { value: number; all: number; mortgage: boolean } | null;
  bridges: { name: string; lien?: "first" | "second"; minValue?: number | null; minAmount?: number | null; ltv: number | null; years: number | null; price: string; accepts: "green" | "redCase" | "red"; note: string | null }[];
  /** The sources' dates, for the panel's foot. */
  asOf: { office: string; nonbank: string; senior: string };
};

export type SeniorRow = {
  key: string;
  name: string;
  kind: "nonbank" | "insurer" | "bank";
  minAge: number;
  ok: boolean;
  why: string | null;
  /** Its LTV at this age, share. */
  ltv: number | null;
  /** The most it lends on this home at this age, ₪ (less the mortgage left, where its rule says so). null = value unknown. */
  maxLoan: number | null;
  /** Does today's debt fit under it. null = value unknown. */
  fits: boolean | null;
  rates: Partial<Record<"prime" | "kz" | "klz", number>>;
  /** A monthly payment of principal is offered (שפיצר): the optimizer can build on it. */
  amortizes: boolean;
  schedules: string;
  conditions: string;
  fee: string;
  asOf: string;
};
export type SeniorBlock = { age: number; value: number | null; owed: number; rows: SeniorRow[] };

/** The groups of nested builds a helper worker can work out beside the main one (index.ts helperBuild): both products in one bank deal, and the loans at the non-bank lenders. */
export type HelperPart = "joint" | "nonbank";
export const HELPER_PARTS: HelperPart[] = ["joint", "nonbank"];
