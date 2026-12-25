// HOW WELL A LENDER FITS THIS CLIENT (owner, 2026-12-22: "present visually the most fitting גופי מימון with their match
// strength based on the customer's data"). It ranks and draws the גופי מימון pane and nothing else: no line is built, priced
// or left out by it. The solve chooses its lender on what the client gains there (index.ts), and may open another.
//
// Three things make a match, each 0 to 1, and the pane draws each as its own piece of one bar:
//   approve  how the lender answered clients with the same marks (acceptance.ts). It weighs the most: an offer that is
//            refused is no offer. It is the score itself and not a promise: on clients the table was not built from, the
//            likely ones were approved three times in four.
//   price    its blended price and file fee against the cheapest lender that fits, over PRICE_SPAN points of rate.
//   room     how far the client stands from the lender's limits: the share of the home, the share of the income, the term.
//            Lenders say it themselves on the phone: near the edge on two of them at once is a refusal, though each is inside.
// A chance better by 0.2 is worth about 4 points of rate. The weights are a judgment and not a measurement: which of two lenders took a client was measured for `approve` alone.

import type { Accept } from "./acceptance";
import type { AcceptView, LenderRow, Match, Proposal } from "./types";

export const MATCH_WEIGHT = { approve: 0.65, price: 0.2, room: 0.15 } as const;
/** Points of rate from the cheapest fitting lender at which the price adds nothing. */
export const PRICE_SPAN = 6;
/** This far under a limit and further, the limit is no matter. */
export const EASY = 0.1;
/**
 * The client's own bank is weighed this many points under its price (index.ts bankRows). Another bank's published average is
 * what its clients paid and no offer to this one. A bank's price for one client is foretold within 0.35 points on average
 * (tiers.ts EVENT_SHARE, walk-forward), so between two banks a gap is one only from about half a point (0.35 × √2). Under
 * it the client's own bank comes first, after what the client keeps by staying is counted. Read against closed deals: the
 * bank the client went to stood first far more often than by the averages alone.
 */
export const OWN_EDGE = 0.5;
/** What a lender is held to where it states nothing (tiers.ts DEFAULT_LTV, DEFAULT_PTI). */
const LTV = 0.8;
const PTI = 0.5;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
/** An unknown (the value, the income) is neither room nor its lack. */
const UNKNOWN = 0.5;

export type MatchAsk = {
  ltv: number | null;
  /** Today's payment to income. */
  pti: number | null;
  /** The longest term the client's age gives anywhere. */
  fullYears: number;
  /** The client's grade is worse than A. */
  marked: boolean;
  /** No credit report was read: nobody knows how the client pays, and a lender's chance is neither high nor low. */
  unknown?: boolean;
};

export function matchOf(o: { accept: Accept; /** The price it is weighed at. */ price: number; ltvCap: number | null; /** Up to here the share of the home needs no exception (a bank's all-purpose money, rules.ts AP_LTV): full room, and none at the cap. */ easyLtv?: number; pti: number | null; years: number; takesRed: boolean }, best: number, ask: MatchAsk): Match {
  // A mark the evidence does not cover (a debt past its term): a lender that publishes it reviews such clients, and no record.
  // (And a mortgage badly late before the last year is a record, though no mark of the year: index.ts bankTakes.)
  const known = o.accept.signs.length > 0 || !!o.accept.was;
  const approve = known ? clamp(o.accept.p) : ask.unknown ? UNKNOWN : ask.marked ? (o.takesRed ? 0.6 : 0.4) : 1;
  const price = clamp(1 - (o.price - best) / PRICE_SPAN);
  const near = (at: number | null, cap: number) => (at === null ? UNKNOWN : clamp((cap - at) / EASY));
  const cap = o.ltvCap ?? LTV;
  const share = o.easyLtv === undefined || ask.ltv === null ? near(ask.ltv, cap) : ask.ltv <= o.easyLtv ? 1 : clamp((cap - ask.ltv) / Math.max(1e-6, cap - o.easyLtv));
  const room = (share + near(ask.pti, o.pti ?? PTI) + clamp(o.years / Math.max(1, ask.fullYears))) / 3;
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return {
    score: r(MATCH_WEIGHT.approve * approve + MATCH_WEIGHT.price * price + MATCH_WEIGHT.room * room),
    approve: r(approve),
    price: r(price),
    room: r(room),
    thin: known ? o.accept.marks.some((m) => m.thin) : ask.marked || !!ask.unknown,
  };
}
/** How a match is said: by how the lender takes such clients, or that too little is known. */
export type Tone = "high" | "mid" | "maybe" | "low";
const OF: Record<AcceptView["level"], Tone> = { likely: "high", case: "mid", unlikely: "low" };
export const toneOfAccept = (a: AcceptView): Tone => (a.maybe ? "maybe" : OF[a.level]);
type Ranked = Pick<LenderRow, "accept" | "match" | "allIn" | "own">;
/** The price a lender is ranked at: the client's own bank under its own (OWN_EDGE). */
export const weighedPrice = (r: Pick<LenderRow, "allIn" | "own">): number => r.allIn - (r.own ? OWN_EDGE : 0);
/** (No lender stood out on clean clients: acceptance.ts. Among them the price and the limits order the list, by the score, and are no chance.) */
export const toneOf = (r: Ranked): Tone => (r.accept ? toneOfAccept(r.accept) : r.match?.thin ? "maybe" : "high");
/** One known to take such clients comes before one that sometimes does, and a guess comes after both, however cheap. */
const TIER: Record<Tone, number> = { high: 0, mid: 1, maybe: 2, low: 3 };
/** The best first: by what is known, then by the match; of two alike, the cheaper. */
export const byMatch = (a: Ranked, b: Ranked) => TIER[toneOf(a)] - TIER[toneOf(b)] || (b.match?.score ?? 0) - (a.match?.score ?? 0) || weighedPrice(a) - weighedPrice(b);
/** The bank a line's loans on the client's other property are at: on a line of two bank loans, not the mortgage's own. */
export const bankOnFree = (p: Proposal): Proposal["bankTo"] => (!p.onFreeProperty || p.structure !== "bank" ? undefined : p.twoLenders ? p.bankThere : p.bankTo);
