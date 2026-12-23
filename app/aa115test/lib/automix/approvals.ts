// WHAT LENDERS ACTUALLY APPROVED (owner, 2026-12-19: "fix it so future reference will be significantly better and
// realistic"). The engine's prices, ages and payment shares were read from lender tables, a rating report and a rule
// of thumb. This file holds the same figures read from the approvals in principle the office received, and it wins
// where it has enough of them.
//
// The sample: 286 approvals dated 13/08/2026 to 15/12/2026, 190 of them with a readable table of terms, 110
// households. Read only from the office's own files. ONLY AGGREGATES are kept here: no name, number, date of one
// client, amount or address, and no figure that rests on fewer households than stated.
//
// How a figure is read:
//   one household counts once per lender, lien and track (its latest approval), so a client with five drafts is not
//   five clients; bridges, balloons and terms under 5 years are left out.
//   mid   the median household: the price of a client with a clean report (grade A).
//   high  the 80th percentile (the dearest of three where there are only three): grade B. These approvals are for
//         people who came to consolidate debts, so the dear end is what a file with marks on it was given.
//   A lender's track needs MIN_HOUSEHOLDS of its own. With one or two, the dearer of its own and the median of every
//   lender on that lien is used; with none, its table's price, and never under that median.
//   Grade B is at least MARKED_STEP over grade A: on some tracks the dear end of few households is hardly dearer.
//   ageEnd / pti  the figure reached by at least TWO households: one exception is not a policy.
//
// An approval in principle is an opening offer: the signed rate is often lower. The bank's HOUSING prices therefore
// stay on the Bank of Israel's executed averages, which are official and state every bank. Its ALL-PURPOSE prices had
// no such source per bank (the Bank of Israel gives one premium for the whole system, and the engine added each bank's
// housing difference to it), so there the approvals replace an estimate.

import type { BankId, TrackKey } from "@/app/aa107test/lib/market";

export const MIN_HOUSEHOLDS = 3;
export const MARKED_STEP = 0.5;

/**
 * n households: their middle price and the dear end of them; `low`, the best price at least two of them got, where it
 * is better than the middle; `over`, the same for loans above LTV_STEP of the home, where the lender prices them apart.
 */
export type ApprovedPrice = { n: number; mid: number; high: number; low?: number; over?: { n: number; mid: number; high: number } };
/** Above this share of the home freesbe's ק"צ steps up (5.9% on five of the six loans under it, 6.4% in the middle over it). No other lender's approvals show a step. */
export const LTV_STEP = 0.7;
export type ApprovedLender = { prime?: ApprovedPrice; kz?: ApprovedPrice; ageEnd?: number; pti?: number };

export const APPROVALS = {
  from: "2026-08-13",
  asOf: "2026-12-15",
  label: "אישורים עקרוניים שהתקבלו במשרד, אוגוסט עד דצמבר 2026",
  documents: 286,
  households: 110,

  /** prime: the margin over prime, points; kz: the CPI-linked fixed rate, %. Keys: lender-book.ts. */
  lenders: {
    "freesbe/first": { kz: { n: 6, mid: 5.9, high: 6.4, over: { n: 4, mid: 6.4, high: 6.9 } }, prime: { n: 4, mid: 2.2, high: 2.35 }, ageEnd: 92, pti: 0.6 },
    "freesbe/second": { kz: { n: 10, mid: 7.7, high: 7.8, low: 7.5 }, prime: { n: 8, mid: 3.15, high: 3.4, low: 2.99 } },
    "loanswise/first": { kz: { n: 12, mid: 6.9, high: 7.5, low: 6.65 }, prime: { n: 2, mid: 2.45, high: 2.6 } },
    "loanswise/second": { kz: { n: 8, mid: 8, high: 8.39, low: 7.55 }, prime: { n: 1, mid: 3.7, high: 3.7 } },
    "mimunyashir/first": { kz: { n: 10, mid: 6.27, high: 6.85, low: 5.55 }, prime: { n: 1, mid: 1.94, high: 1.94 }, ageEnd: 95, pti: 0.6 },
    "mimunyashir/second": { kz: { n: 3, mid: 8.15, high: 8.23 } },
    "alber/first": { kz: { n: 3, mid: 5.9, high: 6.6 } },
    "alber/second": { kz: { n: 1, mid: 7.44, high: 7.44 }, prime: { n: 1, mid: 3, high: 3 } },
    "clal/first": { kz: { n: 3, mid: 4.6, high: 4.6 } },
  } as Record<string, ApprovedLender>,

  /** Every non-bank lender on the lien together (an insurer is not one of them). */
  lien: {
    first: { kz: { n: 35, mid: 6.49, high: 6.9 }, prime: { n: 7, mid: 2.2, high: 2.35 } },
    second: { kz: { n: 22, mid: 7.7, high: 8 }, prime: { n: 10, mid: 3.15, high: 3.4 } },
  } as Record<"first" | "second", { kz: ApprovedPrice; prime: ApprovedPrice }>,

  /**
   * The age of the YOUNGEST borrower at the end of a bank loan: 83. Two banks approved it (83.5 and 83.1); one more
   * household reached 90 at מזרחי טפחות, one household and one bank. The 80 used before was passed by 7 of 17 bank
   * households.
   */
  bankAgeEnd: 83,
  /** Above this age some banks still stop: the line says the bank has to confirm it. */
  bankAgeAsk: 80,
  /**
   * CPI-linked money, as a share of the loan. Non-bank first liens: 50 of 61 approval documents wholly linked, 4 at
   * 45% to 62%; second liens 28 of 44 wholly or mostly. Banks: 16 of 38 households were approved over a third, ten of
   * them at half. The lowest-payment lines may go as far (owner, 2026-12-20: "we're supposed to offer the most
   * optimized, best possible תמהיל"); every other line keeps the engine's own third (rules.ts LINKED_MAX).
   */
  linkedShare: { bank: 0.5, nonbank: 1 },
  /**
   * Balloon loans a BANK granted (nothing or interest only each month, the principal at the end): none in 76 bank
   * documents of 33 households, four of those households over 60, all four with regular loans. Leumi publishes one from
   * 60 ("משכנתא זהב"); until an approval shows it, no mix stands on it. (A balloon the bank already holds may still be
   * replaced by another: rules.ts BALLOON.)
   */
  bankBalloons: { granted: 0, documents: 76 } as { granted: number; documents: number },

  /**
   * All-purpose money at a bank: approved less what the engine priced at that same bank and term, points. A bank
   * with under 4 households takes the system's. A track of a bank with under 4 takes its sister's (ק"צ from קל"צ,
   * מל"צ from מ"צ): the purpose premium is one figure for each pair at the source.
   */
  allPurpose: {
    system: { klz: 0.39, kz: 0.28, prime: 0.21, mlz: 0.03, mz: 0.14 },
    "Mizrahi Tefahot": { klz: 0.57, kz: 0.09, prime: 0.19, mlz: -0.13, mz: -0.13 },
    Leumi: { klz: 0.48, kz: 0.48, prime: 0.15, mlz: 0.61, mz: 0.61 },
    Jerusalem: { klz: -0.96, kz: -1.26, prime: -1.28, mlz: -1.68, mz: -1.68 },
  } as Partial<Record<string, Record<TrackKey, number>>>,
};

/** The all-purpose correction for a bank's track, points. */
export function allPurposeShift(bank: BankId, track: TrackKey): number {
  return (APPROVALS.allPurpose[bank as string] ?? APPROVALS.allPurpose.system!)[track];
}

/**
 * A non-bank product's price on a track, by the approvals: a clean client's and one with marks on the report.
 * `quote` is the lender table's own typical price (null: not quoted). `from`: whose evidence the price rests on, its
 * own approvals, every lender's, or its table. null when the approvals say nothing: an insurer without approvals of
 * its own, קל"צ, which none of the approvals carried, or a track the lender neither quotes nor was seen on.
 */
export type Approved = { mid: number; high: number; from: "own" | "others" | "table" };
/**
 * `said`: the lender's own price of today for a clean client, and what it asks of one who is not (said.ts). One or two
 * approvals say little; approvals that repeat what the lender says, within SAID_CLOSE, are its price.
 */
export const SAID_CLOSE = 0.1;
export function approvedPrice(key: string, kind: "nonbank" | "insurer" | "bank", lien: "first" | "second", track: "prime" | "kz" | "klz", quote: number | null, ltv: number | null = null, said: { v: number; high: number | null } | null = null): Approved | null {
  if (track === "klz") return null;
  const marked = (mid: number, high: number) => Math.max(high, mid + MARKED_STEP);
  const own = APPROVALS.lenders[key]?.[track];
  if (own?.over && own.over.n >= MIN_HOUSEHOLDS && ltv !== null && ltv > LTV_STEP) return { mid: own.over.mid, high: marked(own.over.mid, own.over.high), from: "own" };
  if (own && own.n >= MIN_HOUSEHOLDS) return { mid: own.mid, high: marked(own.mid, own.high), from: "own" };
  if (kind !== "nonbank") return null;
  const all = APPROVALS.lien[lien][track];
  if (own) {
    const close = !!said && Math.abs(own.mid - said.v) <= SAID_CLOSE + 1e-9;
    const mid = close ? Math.max(own.mid, said.v) : Math.max(own.mid, all.mid);
    return { mid, high: marked(mid, Math.max(own.high, all.high, said?.high ?? 0)), from: close || own.mid >= all.mid ? "own" : "others" };
  }
  if (quote === null) return null;
  // (מימון ישיר's second lien: ק"צ seen approved, prime never, and its table says "from prime + 5.65": the median of
  // the other lenders, prime + 3.15, is not its price. Independent review, 2026-12-19.)
  const mid = Math.max(quote, all.mid);
  return { mid, high: marked(mid, Math.max(mid + (all.high - all.mid), said?.high ?? 0)), from: quote >= all.mid ? "table" : "others" };
}
