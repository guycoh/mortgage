// WHAT THE LENDERS THEMSELVES SAY TODAY (owner, 2026-12-23: "implementing the new data into the engine, properly, without
// regressions"). The book (lender-book.ts) was read from tables, and every figure there answers to its cell. This file holds
// what came after it, from the lenders' own representatives, their approval letters and their public sites, each figure with
// its month. It is laid over the book and never written into it: a product here is the book's product with the figures that
// changed, and a lender the book does not know is a product of its own.
//
// What gets in: said by the lender as its rule or printed in its letter, checked against what it really approved
// (approvals.ts, acceptance.ts), and of the product it is said of. Not in: one client's case; a figure two of its own people
// say differently; a sentence about a bridge or a reverse mortgage, for the regular mortgage; anything heard once, unless it
// only makes the engine more careful. A rule that depends on the client is in policies.ts.
//
// NO COUNTS, NAMES OR WORDS OF ANYONE: this goes to a public place.

import { BOOK, type Product, type Quote, type QuoteKind } from "./lender-book";
import type { Depth, Sign } from "./record";

/** rep: the lender's representative; letter: its approval in principle; site: its public site; office: what the office works by with it. */
export type Who = "rep" | "letter" | "site" | "office";
type Change = Partial<Pick<Product, "ltv" | "pti" | "years" | "ageEnd" | "ageAsk" | "valueAsk" | "minAge" | "ageLtv" | "minAmount" | "maxAmount" | "minValue" | "fee" | "exit" | "onlyTracks">> & {
  /** Laid over the book's quotes, track by track; null: a track the lender does not write. */
  quote?: Partial<Record<keyof Product["quote"], Quote | null>>;
  /** A note that takes the place of the book's where the two would contradict each other. */
  notes?: string[];
  asOf: string;
  who: Who[];
};

/**
 * A price as the lender says it. "from": its best client's (typicalOf adds the step measured in SOURCES.said); "upTo": what
 * it charges as said: a list price, an average, the dear end of a range. `high`: what it asks of a client who is not clean.
 */
export const said = (v: number, kind: QuoteKind = "from", high?: number): Quote => ({ v, kind, from: "said", src: "said", ...(high !== undefined ? { high } : {}) });
/** "From" prices on a public site: an advertisement, so the widest step of all, the office table's. */
const site = (v: number): Quote => ({ v, kind: "from", from: "site", src: "site" });

const BTB_NOTES = ["פריים בלבד", "העמלה כוללת דמי ניהול לשנתיים: ₪5,000 ועוד 1.5% עד מיליון ₪ ו-80% מימון, ומעל זה 5% ועוד 2.36%", "שמאות לפי שווי שוק, בלי הפחתה על פיצולים"];
/** By the book's keys. */
export const SAID: Record<string, Change> = {
  // The file fee "plus VAT", with a minimum: dearer than the book's on a small loan and cheaper on a large one.
  "nowon/first": { asOf: "2026-05", who: ["site"], fee: { pct: 0.25, nis: null, minNis: 3500, vat: true, src: "site" } },
  "nowon/second": { asOf: "2026-05", who: ["site"], fee: { pct: 0.5, nis: null, minNis: 5000, vat: true, src: "site" } },
  "pama/first": { asOf: "2026-12", who: ["site", "rep"], ageEnd: 85, exit: "6 חודשי ריבית לאורך כל התקופה" },
  "pama/second": { asOf: "2026-12", who: ["site", "rep"], ageEnd: 85, fee: { pct: 1, nis: null, src: "rep" }, exit: "6 חודשי ריבית לאורך כל התקופה" },
  // (650,000 since 12/2026; the 600,000 of the tables was still confirmed in the spring.)
  // (To 85 as its rule, and to 95 by a special approval: the office saw such approvals more than once, approvals.ts.)
  "mimunyashir/first": { asOf: "2026-12", who: ["rep"], minValue: 650_000, ageAsk: 85 },
  "mimunyashir/second": { asOf: "2026-12", who: ["rep"], minValue: 650_000 },
  // Its regular loan for the third age. (No home under ₪650,000, as in all its loans; the site speaks of ₪1.5M and more: said on the line.)
  "mimunyashir-reverse/senior": {
    asOf: "2026-12",
    who: ["site", "rep"],
    minAge: 60,
    ageLtv: [[60, 60]],
    ageEnd: 100,
    minAmount: 300_000,
    maxAmount: 8_000_000,
    minValue: 650_000,
    valueAsk: 1_500_000,
    quote: { kz: site(5.55) },
    notes: ["משכנתא פנסיונית מגיל 60 ועד גיל 100 בסיום", "שישה חודשי עמלת פירעון בשנתיים הראשונות"],
  },
  // The underwriting limit on a second lien in its rating report.
  "credito/first": { asOf: "2026-12", who: ["site"], quote: { prime: site(0.6), kz: site(3.9) } },
  "credito/second": { asOf: "2026-12", who: ["site"], ltv: 75, quote: { prime: site(2.9) } },
  // (Its tariff of 2023, still the one on its site. The book states none.)
  "clal/first": { asOf: "2026-12", who: ["site"], fee: { pct: 0.4, nis: null, maxNis: 10_000, src: "site" } },
  // (More of the income only at 60% to 70% of the home, and how much was not said: half it is.)
  "freesbe/second": { asOf: "2026-08", who: ["office", "rep"], ageEnd: 85, pti: 0.5 },
  "alber/first": { asOf: "2026-09", who: ["rep"], maxAmount: 10_000_000 },
  "alber/second": { asOf: "2026-09", who: ["rep"], maxAmount: 10_000_000 },
  // Prime and nothing else. (The engine used to write its loans half in ק"צ, at the market's price.)
  "btb/first": { asOf: "2026-10", who: ["rep", "site"], onlyTracks: ["prime"], quote: { prime: said(3.5, "upTo") }, exit: "אין עמלת פירעון מוקדם", notes: BTB_NOTES },
  "btb/second": { asOf: "2026-10", who: ["rep", "site"], onlyTracks: ["prime"], exit: "אין עמלת פירעון מוקדם", notes: BTB_NOTES },
  // Prime, and a variable linked track the engine does not build: no fixed linked one.
  "wecheck/first": {
    asOf: "2026-12",
    who: ["rep", "site"],
    onlyTracks: ["prime"],
    fee: { pct: 0.9, nis: null, vat: true, src: "rep" },
    exit: "6 חודשי ריבית בשנתיים הראשונות, אחר כך 3",
    notes: ["פריים ומשתנה צמודה בלבד, בלי קבועה צמודה", "לא טאבו ירדני", "דירה יחידה (רכישה): פתיחת תיק 360"],
  },
  "wecheck/second": { asOf: "2026-12", who: ["rep", "site"], onlyTracks: ["prime"], quote: { prime: said(5, "upTo"), kz: null }, notes: ["פריים ומשתנה צמודה בלבד, בלי קבועה צמודה"] },
  // Balloons and bridges: never a mix, listed on the sheet with their terms. freesbe's and מימון ישיר's: 70% of the home (at
  // freesbe 75% with the interest that adds up).
  ...Object.fromEntries(["freesbe-partial", "freesbe-full", "freesbe-free", "freesbe-partial-2", "freesbe-full-2", "freesbe-free-2"].map((k) => [`${k}/bridge`, { asOf: "2026-12", who: ["rep"], ltv: 70 } as Change])),
  "mimunyashir-balloon/bridge": { asOf: "2026-03", who: ["rep"], ltv: 70 },
  "doi/bridge": { asOf: "2026-12", who: ["rep", "site"], ltv: 65, years: 5 },
  "cargo/bridge": { asOf: "2026-10", who: ["letter", "rep"], quote: { prime: said(10, "range") }, notes: ["בלון מלא בלבד, ועל הריבית מתווסף מע״מ"], minValue: 1_000_000, fee: { pct: null, nis: 6700, src: "letter" } },
  "meitav/bridge": { asOf: "2026-12", who: ["site"], minAmount: 500_000, maxAmount: 10_000_000 },
  "ibi-senior/senior": { asOf: "2026-08", who: ["rep"], quote: { kz: said(4.6, "from", 5.2) } },
  "jerusalem-senior/senior": { asOf: "2026-12", who: ["site"], fee: { pct: null, nis: 360, src: "site" } },
};

type New = Product & { asOf: string; who: Who[]; /** Nobody said it: the engine's own caution. */ assumed?: (keyof Product)[] };
/** The least a lender of the book lends on a mortgage is ₪100,000 to ₪400,000, in the middle ₪150,000: taken for one that did not say. */
const MIN_UNSAID = 150_000;
const more = (p: Pick<New, "key" | "lender" | "lien" | "ltv" | "years" | "ageEnd" | "quote" | "fee" | "exit" | "pti" | "notes" | "asOf" | "who"> & Partial<New>): New => ({
  kind: "nonbank",
  use: "long",
  purpose: "any",
  schedules: "שפיצר",
  minAmount: MIN_UNSAID,
  assumed: ["minAmount"],
  maxAmount: null,
  minValue: null,
  // (Neither says it takes marked clients, so each opens for one only on evidence: SAID_MARKS, acceptance.ts.)
  accepts: "green",
  src: {},
  ...p,
});
/** Lenders the book has no row for. */
export const NEW: New[] = [
  more({
    key: "sixt/first",
    lender: "סיקסט",
    lien: "first",
    ltv: 85,
    years: 30,
    ageEnd: null,
    // (Quoted from prime + 1.5 and about 5%; approved at 2.75 and 6%: what was approved is the price.)
    quote: { prime: said(2.75, "upTo"), kz: said(6, "upTo"), klz: said(7) },
    fee: { pct: 1, nis: null, src: "letter" },
    exit: null,
    pti: 0.4,
    notes: ["גיל בסיום ומינימום הלוואה לא נמסרו: נלקחו 80 ו-150,000 ₪", "יחס החזר נבדק לפי 40%, ובתיק טוב גם מעבר לזה"],
    asOf: "2026-09",
    who: ["rep", "letter"],
  }),
  more({
    key: "sixt/second",
    lender: "סיקסט",
    lien: "second",
    ltv: 85,
    years: 30,
    ageEnd: null,
    quote: { prime: said(3.5, "upTo"), kz: said(7.3, "upTo") },
    fee: { pct: 1, nis: null, src: "letter" },
    exit: null,
    pti: 0.4,
    notes: ["גיל בסיום ומינימום הלוואה לא נמסרו: נלקחו 80 ו-150,000 ₪", "יחס החזר נבדק לפי 40%, ובתיק טוב גם מעבר לזה"],
    asOf: "2026-10",
    who: ["rep", "letter"],
  }),
  more({
    key: "ampa/first",
    lender: "אמפא",
    lien: "first",
    ltv: 90,
    years: 40,
    ageEnd: 90,
    quote: { prime: said(3.4, "upTo") },
    onlyTracks: ["prime"],
    fee: { pct: 0.5, nis: null, src: "letter" },
    exit: "תלויה במועד הפירעון",
    pti: 0.5,
    notes: ["פריים בלבד", "מינימום הלוואה לא נמסר: נלקח 150,000 ₪"],
    asOf: "2026-12",
    who: ["rep", "letter"],
  }),
  more({
    key: "ampa/second",
    lender: "אמפא",
    lien: "second",
    // (No limit was said for a second lien: the market's 80% holds it, tiers.ts NONBANK_LTV.)
    ltv: null,
    years: 40,
    ageEnd: 90,
    quote: { prime: said(5, "upTo") },
    onlyTracks: ["prime"],
    fee: { pct: 0.5, nis: null, src: "letter" },
    exit: "תלויה במועד הפירעון",
    pti: 0.5,
    notes: ["פריים בלבד", "שיעור המימון בשעבוד שני ומינימום הלוואה לא נמסרו: נלקחו 80% ו-150,000 ₪"],
    asOf: "2026-12",
    who: ["rep"],
  }),
  more({
    key: "ampa-balloon/bridge",
    use: "bridge",
    minAmount: null,
    assumed: [],
    lender: "אמפא",
    lien: "first",
    ltv: 70,
    years: 3,
    ageEnd: null,
    quote: { prime: said(3.75, "upTo") },
    fee: { pct: 0.5, nis: null, src: "letter" },
    exit: null,
    pti: null,
    notes: [],
    asOf: "2026-12",
    who: ["letter", "site"],
  }),
];

const laid = <T extends Product>(p: T): T => {
  const c = SAID[p.key];
  if (!c) return p;
  const { asOf: _a, who: _w, quote, ...rest } = c;
  if (!quote) return { ...p, ...rest };
  const q: Product["quote"] = { ...p.quote };
  for (const [k, v] of Object.entries(quote) as [keyof Product["quote"], Quote | null][]) {
    if (v) q[k] = v;
    else delete q[k];
  }
  return { ...p, ...rest, quote: q };
};
/** Every product the engine knows: the book's under what its lenders say today, and the lenders the book has no row for. */
export const LENDERS: Product[] = [...BOOK.map(laid), ...NEW];

/**
 * WHO THEY SAY THEY TAKE. Read by acceptance.ts, and only where the office's own answers are too few to speak: a lender is
 * known by what it did before what it says.
 *   yes   takes such clients      case   looks at each one      no   does not, as its rule
 *   maybe / hardly   heard once, or of one client: it moves the strength a little and is still said as אולי
 * Of the regular mortgage alone. What a lender said about a bridge or a reverse mortgage is not here: now on took clients
 * with every kind of mark on a balloon of a year, and none on a mortgage.
 */
export type SaidMark = "yes" | "case" | "no" | "maybe" | "hardly";
export type SaidOn = { lien?: "first" | "second"; /** The worst arrears of the last year, in months. */ arrears?: number; /** How much of each mark, and how long ago (tolerance.ts). */ depth?: Depth };
export const SAID_MARKS: Record<string, Partial<Record<Sign, SaidMark | { as: SaidMark; only: (o: SaidOn) => boolean }>>> = {
  "ווי צ'ק": { ret: "case", arr: "hardly", arrm: "hardly", morta: "hardly", enf: "hardly", enfc: "hardly", low: "hardly" },
  אמפא: { ret: "hardly", arr: "maybe", arrm: "maybe", morta: "hardly", enf: "no", enfc: "hardly", ins: "hardly", low: "maybe" },
  סיקסט: { ret: "hardly", arr: "hardly", arrm: "hardly", morta: "hardly", enf: "hardly", enfc: "maybe", ins: "hardly", low: "maybe" },
  // A month or two of arrears pass on a first lien; a long one does not. (Arrears, said without the account: of any, arrm too.)
  freesbe: { morta: "no", arr: { as: "case", only: (o) => o.lien === "first" && (o.arrears ?? Infinity) <= 2 }, arrm: { as: "case", only: (o) => o.lien === "first" && (o.arrears ?? Infinity) <= 2 }, enf: "case" },
  "מימון ישיר": { morta: "no" },
  פמה: { low: "case", ins: "maybe", morta: "hardly", arr: "hardly", arrm: "hardly" },
  "קרדיט 360": { low: "case", arr: "maybe", arrm: "maybe" },
  // (Heard of its mortgages, at second hand: a client who is not in order pays a little more and gets the same share.)
  "now on": { ret: "maybe", low: "maybe" },
  "אופל בלאנס": { enfc: "yes", ins: "yes", low: "yes", enf: "maybe", arr: "maybe", arrm: "maybe" },
  קרדיטו: { enf: "hardly", low: "maybe", ins: "maybe", ret: "hardly", arr: "hardly", arrm: "hardly", enfc: "hardly", morta: "hardly" },
  הראל: { ret: "hardly", arr: "hardly", arrm: "hardly", morta: "hardly", enf: "hardly", enfc: "hardly", ins: "hardly", low: "hardly" },
  Tarya: { morta: "hardly" },
  BTB: { enf: "hardly" },
  "בנק הפועלים": { enf: "no", enfc: "yes", low: "no", ins: "hardly", morta: "hardly" },
  "בנק ירושלים": { morta: "no", enf: "no", ins: "maybe" },
  "בנק דיסקונט": { ins: "maybe", enf: "hardly", enfc: "hardly", morta: "hardly" },
  "בנק לאומי": { morta: "hardly" },
  "בנק מרכנתיל": { ret: "maybe", morta: "hardly", ins: "hardly", low: "hardly" },
  "הבנק הבינלאומי": { enf: "hardly", low: "hardly", enfc: "hardly", ret: "hardly", arr: "hardly", arrm: "hardly", morta: "hardly" },
};
