// LIMITS NEWER THAN THE BOOK (owner, 2026-12-23: "the engine should use the new rules"). The book's figures come from
// tables; these are the lenders' working limits of 06/2026 to 12/2026 where they differ from the book, or bind something
// the book has no column for. A limit that repeats the book is not here.
//
// What gets in: a rule of the lender's own (not one client's case), that the engine can check on a file, and that nothing
// the lender did contradicts (acceptance.ts). A limit that needs what nobody typed (the older borrower's age, income per
// head, undivided land) is not guessed at.
//
// Read once, in tiers.ts lenderFit, on the client in front of us: what comes out is the lender's product as it stands
// for this client, and everything after it (the choice of lenders, the solve, the checks, the pane) reads that.

import type { Product } from "./lender-book";
import type { Sign, Year } from "./acceptance";

export type PolicyAsk = {
  lien: "first" | "second";
  /** The debts this structure can put on the home, as a share of its value (its costs come on top). null = unknown. */
  ltv: number | null;
  value: number | null;
  signs?: Sign[];
  /** The report's last year as it is (acceptance.ts yearOf). null = no report. */
  year?: Year | null;
  /** Behind a mortgage that stays, or partly stays, at a non-bank lender. */
  behindNonbank?: boolean;
};
export type Policy = {
  /** Month it was current. */
  asOf: string;
  /** Refused outright: the reason, in the advisor's words. */
  no?: (o: PolicyAsk) => string | null;
  /** The share of the home, %, for this client. */
  ltv?: (o: PolicyAsk, book: number | null) => number | null;
  /** The share of the income, for this client. */
  pti?: (o: PolicyAsk, book: number | null) => number | null;
  /** Never at the edge on both: from `ltv` % of the home, no more than `pti` of the income. */
  either?: { ltv: number; pti: number };
};

const has = (o: PolicyAsk, ...s: Sign[]) => s.some((x) => o.signs?.includes(x));
const under = (cap: number, book: number | null) => (book === null ? cap : Math.min(book, cap));
/** A report was read, and its last year holds no returned payment, no arrears of any length and no open mark. */
const spotless = (o: PolicyAsk) => !!o.year && !o.year.returns && !o.year.arrears && !o.year.overdue && !has(o, "ret", "arr", "morta", "enf", "low", "ins", "res");

const HOME_BEHIND = "המשכנתא הקיימת בפיגור: לא נכנס בשעבוד שני, רק במקומה";

/** By the lender's name in the book. */
export const POLICIES: Record<string, Policy[]> = {
  "LOANS WISE": [
    { asOf: "2026-11", no: (o) => (o.lien === "second" && has(o, "morta") ? HOME_BEHIND : null) },
    // A home of up to ₪1M: 75%.
    { asOf: "2026-08", ltv: (o, book) => (o.value !== null && o.value <= 1_000_000 ? under(75, book) : book) },
  ],
  "מימון ישיר": [{ asOf: "2026-11", no: (o) => (o.lien === "second" && has(o, "morta") ? HOME_BEHIND : null) }],
  freesbe: [{ asOf: "2026-11", either: { ltv: 75, pti: 0.5 } }],
  אלבר: [
    // 80% with no returned payments and no arrears; else the book's 75%. (On a first lien: the table's 80% on a second
    // is a balloon, not a mortgage. With no report read, nobody knows, and it stays at the book's.)
    { asOf: "2026-08", ltv: (o, book) => (book !== null && o.lien === "first" && spotless(o) ? Math.max(book, 80) : book) },
    // Up to half the income. (What the engine held it to already, as a guess: now it is stated.)
    { asOf: "2026-12", pti: (_, book) => book ?? 0.5 },
  ],
  "ווי צ'ק": [{ asOf: "2026-10", pti: (_, book) => under(0.45, book) }],
  פמה: [{ asOf: "2026-11", no: (o) => (has(o, "ret") ? "לא מקבל לקוח עם הרבה החזרות תשלומים" : null) }],
  BTB: [
    { asOf: "2026-08", no: (o) => (has(o, "ret") || !!o.year?.returns ? "לא מקבל החזרות תשלומים בשנה האחרונה" : null) },
    { asOf: "2026-06", no: (o) => (o.lien === "second" && o.behindNonbank ? "לא נכנס בשעבוד שני מאחורי מלווה חוץ בנקאי" : null) },
  ],
};

/** The costs a line finances on top of the debts: past this share of the way to an `either` limit, a line can end over it. */
const NEAR = 0.93;
/** A cap under a limit that is itself refused (75% and up): shown as 75%, never reached. */
const JUST_UNDER = 0.01;

/**
 * The product as this lender offers it to this client today, and the rule that refuses it, if one does. Two where the
 * lender limits the home and the income together and this client may come near both: as large a share of the home with
 * half the income, and (`also`) under that share of the home with the income its table allows. Each holds on the
 * finished line, costs included, because each is an ordinary limit of the solve.
 */
export function asStated<T extends Product>(p: T, o: PolicyAsk): { product: T; no: string | null }[] {
  // (Its reverse mortgage and senior loan have their own age tables: these limits are the regular loan's.)
  const rules = p.use === "long" ? POLICIES[p.lender] : undefined;
  if (!rules) return [{ product: p, no: null }];
  let { ltv, pti } = p;
  let no: string | null = null;
  let either: Policy["either"];
  for (const r of rules) {
    no ??= r.no?.(o) ?? null;
    if (r.ltv) ltv = r.ltv(o, ltv);
    if (r.pti) pti = r.pti(o, pti);
    either ??= r.either;
  }
  const as = (ltv: number | null, pti: number | null, also?: true) => ({ product: ltv === p.ltv && pti === p.pti && !also ? p : { ...p, ltv, pti, ...(also ? { also } : {}) }, no });
  if (!either || pti === null || pti <= either.pti || o.ltv === null || 100 * o.ltv < NEAR * either.ltv) return [as(ltv, pti)];
  // (A limit here narrows what the lender took before; it opens nothing. A client past its table's own share stays out:
  // let in on the debts that must move alone, freesbe took the place of a better answer, 2026-12-23, R014.)
  if (ltv !== null && 100 * o.ltv > ltv + 1e-9) return [as(ltv, either.pti)];
  return [as(ltv, either.pti), as(under(either.ltv - JUST_UNDER, ltv), pti, true)];
}
