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
import { said } from "./said";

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
  /** The client's grade (tiers.ts). Absent: not known. */
  grade?: "A" | "B" | "C" | "D";
  /** Another lender's mortgage that stays ahead of it, ₪, where this one may take part of the loans (tiers.ts). */
  ahead?: number;
  /** The money this lender would lend. */
  amount?: number;
  /** The payment-to-income today. null or absent: the income is not known. */
  ptiToday?: number | null;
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
  either?: { ltv: number; pti: number; lien?: "first" };
  /** Its prices for this client, over the table's. */
  quote?: (o: PolicyAsk, book: Product["quote"]) => Product["quote"];
  /** Its file fee for this loan. */
  fee?: (o: PolicyAsk, book: Product["fee"]) => Product["fee"];
  /** Past its usual share of the income it lends up to this one, at a dearer price (tiers.ts lenderTrackRate). */
  beyond?: { pti: number };
};

const has = (o: PolicyAsk, ...s: Sign[]) => s.some((x) => o.signs?.includes(x));
const under = (cap: number, book: number | null) => (book === null ? cap : Math.min(book, cap));
/** A report was read, and it holds no returned payment and no arrears of any length in its last year, no open mark, and no file or restriction that was. */
const spotless = (o: PolicyAsk) => !!o.year && !o.year.returns && !o.year.arrears && !o.year.overdue && !o.year.barred && !o.signs?.length;

const HOME_BEHIND = "המשכנתא הקיימת בפיגור: לא נכנס בשעבוד שני, רק במקומה";
const HOME_LATE = "המשכנתא הקיימת בפיגור: לא מלווה עד שהפיגור נפרע";
const HOME_OFTEN = "המשכנתא לא שולמה יותר מ-3 פעמים בשנה האחרונה: לא נכנס בשעבוד שני, רק במקומה";
/** ווי צ'ק on a first lien: prime + 1.5 up to 70% of the home and + 3.9 on the part above, as one price. No value typed: as at its 85%. */
const wecheckPrime = (ltv: number | null) => {
  const l = Math.min(0.85, ltv ?? 0.85);
  return Math.round(100 * (l <= 0.7 ? 1.5 : (0.7 * 1.5 + (l - 0.7) * 3.9) / l)) / 100;
};
const VAT = 1.18;

/** By the lender's name in the book. */
export const POLICIES: Record<string, Policy[]> = {
  "LOANS WISE": [
    { asOf: "2026-11", no: (o) => (o.lien === "second" && has(o, "morta") ? HOME_BEHIND : null) },
    // A home of up to ₪1M: 75%.
    { asOf: "2026-08", ltv: (o, book) => (o.value !== null && o.value <= 1_000_000 ? under(75, book) : book) },
    // 85% is for a client with nothing on the report. With a mark: up to 80%.
    { asOf: "2026-03", ltv: (o, book) => (o.signs?.length ? under(80, book) : book) },
  ],
  // (Neither lien: the arrears are repaid first, and then a loan in the mortgage's place is open.)
  "מימון ישיר": [
    { asOf: "2026-11", no: (o) => (has(o, "morta") ? HOME_LATE : null) },
    // On a second lien 80% is for good clients alone; with a mark, 75%.
    { asOf: "2026-12", ltv: (o, book) => (o.lien === "second" && o.signs?.length ? under(75, book) : book) },
  ],
  freesbe: [
    { asOf: "2026-11", either: { ltv: 75, pti: 0.5 } },
    { asOf: "2026-07", no: (o) => (has(o, "morta") ? "לא מלווה ללקוח שהמשכנתא שלו בפיגור" : null) },
    { asOf: "2026-10", no: (o) => (has(o, "res") ? "לא מלווה ללקוח שהחשבון שלו מוגבל היום" : null) },
  ],
  אלבר: [
    // A mortgage returned more than three times in the last year: on a first lien alone.
    { asOf: "2026-08", no: (o) => (o.lien === "second" && (o.year?.missed ?? 0) > 3 ? HOME_OFTEN : null) },
    // 80% with no returned payments and no arrears; else the book's 75%. (On a first lien: the table's 80% on a second
    // is a balloon, not a mortgage. With no report read, nobody knows, and it stays at the book's.)
    { asOf: "2026-08", ltv: (o, book) => (book !== null && o.lien === "first" && spotless(o) ? Math.max(book, 80) : book) },
    // Up to half the income. (What the engine held it to already, as a guess: now it is stated.)
    { asOf: "2026-12", pti: (_, book) => book ?? 0.5 },
    // Its price for a client with no returned payments and no arrears; without a clean report, its standard one.
    {
      asOf: "2026-09",
      quote: (o, book) =>
        spotless(o)
          ? { ...book, prime: o.lien === "first" ? said(1.9, "from", 3.5) : said(3), kz: said(o.lien === "first" ? 5.5 : 7.4) }
          : o.lien === "first"
            ? { ...book, prime: said(3.5, "upTo") }
            : book,
    },
  ],
  "ווי צ'ק": [
    { asOf: "2026-10", pti: (_, book) => under(0.45, book) },
    { asOf: "2026-09", quote: (o, book) => (o.lien === "first" ? { ...book, prime: said(wecheckPrime(o.ltv)) } : book) },
  ],
  פמה: [
    // (Another lender's rule, on returned payments, stood here by mistake until 2026-12-24.)
    // Up to half the income at its price, and up to 60% at a dearer one.
    { asOf: "2026-03", beyond: { pti: 0.6 } },
  ],
  // 85% for a client graded A whose payments, all of them, stay within 40% of the income; else 80%.
  "now on": [
    { asOf: "2026-09", ltv: (o, book) => (o.grade && o.grade !== "A" ? under(80, book) : book), pti: (_, book) => book ?? 0.5, either: { ltv: 80, pti: 0.4, lien: "first" } },
  ],
  // 85% for a client in order.
  "קרדיט 360": [{ asOf: "2026-08", ltv: (o, book) => (book !== null && o.lien === "first" && spotless(o) ? Math.max(book, 85) : book) }],
  // (A restriction shuts it even once it has ended.)
  אמפא: [
    { asOf: "2026-11", no: (o) => (has(o, "enf") ? "לא נכנס לתיק פתוח בהוצאה לפועל" : null) },
    { asOf: "2026-11", no: (o) => (has(o, "res") || o.year?.barred ? "לא מלווה ללקוח עם חשבון מוגבל, גם אם ההגבלה הסתיימה" : null) },
  ],
  BTB: [
    // Up to ₪1M and 80% of the home: ₪5,000 and 0.75% a year; else 5% and 1% a year plus VAT. The yearly part is charged
    // for two years. (No value typed: the dearer.)
    {
      asOf: "2026-08",
      fee: (o) => ({ ...(o.ltv !== null && o.ltv <= 0.8 && (o.amount ?? Infinity) <= 1_000_000 ? { pct: 1.5, nis: 5000 } : { pct: Math.round(100 * (5 + 2 * VAT)) / 100, nis: null }), src: "rep" }),
    },
    // Prime + 3.5 from 85% of the home; under it the + 2.5 its loans were signed at. (No value typed: the dearer.)
    { asOf: "2026-06", quote: (o, book) => (o.lien === "first" && o.ltv !== null && o.ltv < 0.85 ? { ...book, prime: said(2.5, "upTo") } : book) },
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
  let { ltv, pti, quote, fee } = p;
  let no: string | null = null;
  let either: Policy["either"];
  let beyond: Policy["beyond"];
  for (const r of rules) {
    no ??= r.no?.(o) ?? null;
    if (r.ltv) ltv = r.ltv(o, ltv);
    if (r.pti) pti = r.pti(o, pti);
    // (A lender that takes part of the loans is priced at its own share of the home, and not at all the debts'.)
    if (r.quote) quote = r.quote(o.ahead !== undefined && o.ltv !== null && ltv !== null && 100 * o.ltv > ltv ? { ...o, ltv: ltv / 100 } : o, quote);
    if (r.fee) fee = r.fee(o, fee);
    if (!r.either?.lien || r.either.lien === o.lien) either ??= r.either;
    beyond ??= r.beyond;
  }
  // (A client held under the lower share of the home already has nothing to choose between.)
  if (either && ltv !== null && ltv <= either.ltv) either = undefined;
  const same = quote === p.quote && fee === p.fee;
  const as = (ltv: number | null, pti: number | null, also?: true, dear?: true) => ({ product: same && ltv === p.ltv && pti === p.pti && !also ? p : { ...p, quote, fee, ltv, pti, ...(also ? { also } : {}), ...(dear ? { dear } : {}) }, no });
  // (Only where an income was typed: with none, no share of it binds, and the dearer price would buy nothing. Nor at grade
  // C, whose price has no dearer step to say.)
  if (beyond && o.ptiToday !== undefined && o.ptiToday !== null && (o.grade === "A" || o.grade === "B")) return [as(ltv, pti), as(ltv, beyond.pti, true, true)];
  if (!either || pti === null || pti <= either.pti || o.ltv === null || 100 * o.ltv < NEAR * either.ltv) return [as(ltv, pti)];
  // (A limit here narrows what the lender took before; it opens nothing. A client past its table's own share stays out:
  // let in on the debts that must move alone, freesbe took the place of a better answer, 2026-12-23, R014.)
  if (ltv !== null && 100 * o.ltv > ltv + 1e-9) return [as(ltv, either.pti)];
  return [as(ltv, either.pti), as(under(either.ltv - JUST_UNDER, ltv), pti, true)];
}
