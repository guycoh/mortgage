// גופי המימון — THE LENDER BOOK תמהיל אופטימלי reads on /aa111test (owner, 2026-12-12: "add to our גופי מימון
// table … implement these rules, parse them correctly and organize them for our תמהיל אופטימלי … what's allowed
// and what's acceptable").
//
// Three sources, merged product by product (one product = one lender, one lien, one use):
//   office   the office's own table (Supabase hacamm_funding_tracks, the sales desk and /funding_bodies read it),
//            entered 2026-09-18 … 2026-11-18; snapshot in sources/office-table.json. Freshest: where it states a
//            figure, that figure is used.
//   nonbank  "השוואה בין גופים חוץ בנקאיים.xlsx" (no date inside; the file is of 2026-04): 24 lenders, most named
//            only by their logo (matched to rows by the logo's anchor cell). It adds what the office table has no
//            column for: prime margins and קל"צ prices, LTV by purpose and lien, minimum and maximum amounts,
//            minimum property value, which clients a lender takes (green / red / refused), its PTI cap, and which
//            products are bridges (≤ 5 years) rather than mortgages.
//   senior   "משכנתא לגיל השלישי.xlsx": insurers (dated 01.10.2024) and banks (29.03.2023) lending to 55/60+, each
//            insurer's age → LTV table (transcribed from the images in column N).
//
// Every figure carries its cell: "nb!H31" (non-bank sheet), "sr!H9" (senior insurers), "srb!D8" (senior banks),
// "tbl:<lender>|<lien>|<track>|<schedule>" (office row). `scripts/_aa111-book-check.mts` re-reads every cell and
// fails on a figure the cell does not hold. A "~text" suffix asserts words, not numbers (who a lender takes).
//
// No contact names or phone numbers are copied (the senior sheet lists lenders' staff); the Excels stay outside the
// repository.

export type Track = "prime" | "kz" | "klz";
export type SourceId = "office" | "nonbank" | "senior" | "freesbe" | "said" | "site";
/**
 * How a price is written: "from" (החל מ / מ-, the best client's price), "plain" (a bare figure in a broker's
 * comparison: read as a best-client price too), "range" (low–high: the high end is used, the lender's own spread),
 * "upTo" (עד: a ceiling, used as it is).
 */
export type QuoteKind = "from" | "plain" | "range" | "upTo";
/** prime: the margin over prime, points; kz/klz: the rate, %. */
/** high: what the lender itself says a client who is not clean pays (said.ts). */
export type Quote = { v: number; kind: QuoteKind; from: SourceId; src: string; high?: number };
/** Who the lender takes: green (חיווי ירוק בלבד, or nothing stated), redCase (red reviewed case by case), red (red indicators and refused borrowers). */
export type Accepts = "green" | "redCase" | "red";
/** long = an amortizing mortgage the optimizer can build on; bridge = a bridge or balloon product (גישור, בלון, free: short or interest-only), never a mix; senior = 55/60+ by an age table; unsecured = no lien. */
export type Use = "long" | "bridge" | "senior" | "unsecured";

export type Product = {
  key: string;
  lender: string;
  kind: "nonbank" | "insurer" | "bank";
  use: Use;
  lien: "first" | "second";
  /** any = רכישה/כל מטרה (money against an owned home: a refinance, an איחוד); purchase = רכישה only. */
  purpose: "any" | "purchase";
  schedules: string;
  /** % of the property's value on the lien's own measure (a second lien: first and second together), for money against an owned home. */
  ltv: number | null;
  minAmount: number | null;
  maxAmount: number | null;
  minValue: number | null;
  years: number | null;
  /** The borrower's age at the loan's end. null = not stated (the engine reads the market's practice). */
  ageEnd: number | null;
  quote: Partial<Record<Track, Quote>>;
  /** Exactly the tracks the lender writes, when the data says so (Tarya: a prime anchor on every long product). */
  onlyTracks?: Track[];
  /** A track whose own age at the end differs from the product's (כלל: prime to 70, the fixed tracks to 80). */
  trackAgeEnd?: Partial<Record<Track, number>>;
  /**
   * A second-lien product's stated add over the lender's first lien, points (פמה, קרדיט 360). A track a second-lien
   * product does not quote is the lender's first-lien quote plus this add, or, where none is stated, the lender's
   * own gap between its two ק"צ quotes (now on: 5.9 and 7.0), or the engine's SECOND_LIEN_SPREAD.
   */
  secondAdd?: { v: number; src: string };
  fee: { pct: number | null; nis: number | null; minNis?: number; maxNis?: number; vat?: boolean; perYear?: boolean; src: string | null };
  exit: string | null;
  accepts: Accepts;
  /** The lender's own payment-to-income cap (share). null = not stated. */
  pti: number | null;
  /** The same product under the other of two limits its lender sets together (policies.ts): solved beside it, shown once. */
  also?: true;
  /** And at a dearer price: past the lender's usual share of the income (policies.ts beyond), a grade down. */
  dear?: true;
  /** Ends past this age by a special approval alone, though ageEnd was reached (said.ts). */
  ageAsk?: number;
  /** Its site asks for a home over this value: said on the line, and not held where its people say less (said.ts). */
  valueAsk?: number;
  /** Senior products: the youngest borrower's minimum age, and the LTV by that age. */
  minAge?: number;
  ageLtv?: readonly (readonly [number, number])[];
  /** Senior: who signs or certifies (children's notice, a psychogeriatric doctor's approval). */
  conditions?: string;
  notes: string[];
  src: Partial<Record<"ltv" | "minAmount" | "maxAmount" | "minValue" | "years" | "ageEnd" | "accepts" | "pti" | "minAge" | "purpose" | "use" | "lien" | "exit" | "ageLtv", string>>;
};

/**
 * Each source's step from a quoted (best-client) price to a typical one, read where a source meets a published
 * book average. Mimun Yashir is the only lender with both: its reported averages for Q1 2026 (Globes, as cited
 * by shakoof.org.il) were fixed CPI-linked 7.47% and prime 9.6% (prime then about 5.53%: a 4.07-point margin).
 *   office   ק"צ floor 5.6 → 7.47: 1.87, the engine's FLOOR_TO_TYPICAL 1.8 (tiers.ts) since 2026-12-02.
 *   nonbank  ק"צ 6.62 (nb!H31) → 7.47: 0.85 → 0.9; prime P+2.9 (nb!H31) → P+4.07: 1.17 → 1.2.
 *   senior   no lender to read it on; the broker comparison's own step (nonbank) is used. A range's high end
 *            is the lender's own spread and takes no step.
 * Fixed-rate levels barely moved between the sources' dates (BoI housing ק"צ 3.20% 10/2024, 3.15% 04/2026,
 * 3.33% 10/2026; קל"צ 4.82, 4.77, 4.81), so no quote is moved for its age. Prime quotes are margins.
 */
export const SOURCES: Record<SourceId, { label: string; asOf: string; step: { fixed: number; prime: number } }> = {
  office: { label: "טבלת גופי המימון של המשרד", asOf: "2026-09", step: { fixed: 1.8, prime: 1.8 } },
  nonbank: { label: "השוואה בין גופים חוץ בנקאיים", asOf: "2026-04", step: { fixed: 0.9, prime: 1.2 } },
  senior: { label: "משכנתא לגיל השלישי", asOf: "2024-10", step: { fixed: 0.9, prime: 1.2 } },
  // freesbe's own track sheet ("freesbe מסלולים.pdf", data of 10.3.2026; "fz" in a citation). Its fixed rates are the
  // office table's freesbe rows to the figure (the office entered them from it), so they take the office's step; its
  // prime margins are new and take the only prime step read on a book average (Mimun Yashir: 1.2).
  freesbe: { label: "freesbe משכנתאות, מסלולי משכנתאות", asOf: "2026-03-10", step: { fixed: 1.8, prime: 1.2 } },
  // What the lenders say today (said.ts). The step of a representative's best price to what was then approved there, read
  // on the seven prices known both ways (אלבר, סיקסט, LOANS WISE): −0.2 to 1.25 points, 0.46 on average.
  said: { label: "נציגי המלווה ומכתבי האישור שלו", asOf: "2026-12", step: { fixed: 0.5, prime: 0.5 } },
  // A public site's "from": an advertisement. It takes the widest step here, the office table's.
  site: { label: "אתר המלווה", asOf: "2026-12", step: { fixed: 1.8, prime: 1.8 } },
};

/** A quote's typical price for a good client: the quote plus its source's step (a range's high end and an "up to" stand as they are). */
export function typicalOf(q: Quote, track: Track): number {
  if (q.kind === "range" || q.kind === "upTo") return q.v;
  const s = SOURCES[q.from].step;
  return q.v + (track === "prime" ? s.prime : s.fixed);
}
/** The same of what the lender asks of a client who is not clean, where it says so. */
export const typicalHigh = (q: Quote | undefined, track: Track): number | null => (q?.high === undefined ? null : typicalOf({ ...q, v: q.high }, track));

const q = (v: number, kind: QuoteKind, from: SourceId, src: string): Quote => ({ v, kind, from, src });

/** age → %: a run of ages at `start`, rising one point a year (age − offset), as the tables print it. */
const run = (from: number, to: number, offset: number): [number, number][] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, from + i - offset]);
const list = (...xs: [number, number][]): [number, number][] => xs;

/** The LTV a senior product gives at an age: the table's row for that age, or the last row below it (Credit 360 prints every fifth year). */
export function ltvAtAge(p: Product, age: number): number | null {
  if (!p.ageLtv?.length || age < (p.minAge ?? p.ageLtv[0][0])) return null;
  let v: number | null = null;
  for (const [a, x] of p.ageLtv) if (a <= age) v = x;
  return v;
}

/** The age a senior loan ends by where its lender states none (Leumi's senior loan, srb!D8: "מגיל 60 ועד גיל 90"). */
export const SENIOR_AGE_END = 90;

const N = "nonbank" as const;
const O = "office" as const;
const S = "senior" as const;
const F = "freesbe" as const;

export const BOOK: Product[] = [
  /* ------------------------------------------------------------------ long-term mortgages (the optimizer's) */
  {
    key: "harel/first",
    lender: "הראל",
    kind: "insurer",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר, בלון חלקי, בלון מלא",
    ltv: 60,
    minAmount: 250_000,
    maxAmount: 4_000_000,
    minValue: 1_000_000,
    years: 40,
    ageEnd: 85,
    quote: { prime: q(0.8, "plain", N, "nb!H3"), kz: q(3.8, "plain", N, "nb!H3"), klz: q(5.8, "plain", N, "nb!H3") },
    fee: { pct: null, nis: 2000, src: "nb!I3" },
    exit: "מעל חמש שנים פטור מעמלות",
    accepts: "redCase",
    pti: null,
    notes: ["נכס קיים עד 60%, נכס שני והלאה 80%", "דיור ציבורי (חלמיש, עמיגור, עמידר), משרד ומסחר, בנייה עצמית; לא מחיר למשתכן, לא נחלות וקיבוצים", "דרגה שנייה לא צוינה"],
    src: { ltv: "nb!F3", minAmount: "nb!E3", maxAmount: "nb!E3", minValue: "nb!E3", years: "nb!G3", ageEnd: "nb!G3", accepts: "nb!L3~לבחון אדום", exit: "nb!J3", purpose: "nb!C3~כל מטרה" },
  },
  {
    key: "loanswise/first",
    lender: "LOANS WISE",
    kind: "nonbank",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר, גרייס, כפי יכולתך, בלון מלא",
    ltv: 85,
    minAmount: 250_000,
    maxAmount: null,
    minValue: 600_000,
    years: 30,
    ageEnd: 85,
    quote: { prime: q(2.6, "plain", N, "nb!H5"), kz: q(6.5, "from", O, "tbl:LOANS WISE|דרגה ראשונה|ק\"צ|שפיצר") },
    fee: { pct: 0.25, nis: null, minNis: 1250, src: "nb!I5" },
    exit: "עד שנתיים חצי שנה ריבית, אחר כך 3 חודשי ריבית",
    accepts: "red",
    pti: 0.5,
    notes: ["רכישה עד 90% בדרגה ראשונה; כל מטרה עד 85% בראשונה ו-80% בשנייה", "מסחרי ועסקי על ת.ז, נחלות; לא קיבוצים"],
    src: { ltv: "nb!F5", minAmount: "nb!E5", minValue: "nb!E5", years: "nb!G5", ageEnd: "nb!G5", accepts: "nb!L5~מסורבים", pti: "nb!L5", exit: "nb!J5", purpose: "nb!C5~כל מטרה" },
  },
  {
    key: "loanswise/second",
    lender: "LOANS WISE",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר, גרייס, כפי יכולתך, בלון מלא",
    ltv: 80,
    minAmount: 150_000,
    maxAmount: null,
    minValue: 600_000,
    years: 30,
    ageEnd: 80,
    quote: { prime: q(5.2, "plain", N, "nb!H5"), kz: q(8.5, "from", O, "tbl:LOANS WISE|דרגה שניה|ק\"צ|שפיצר") },
    fee: { pct: 0.25, nis: null, minNis: 1250, src: "nb!I5" },
    exit: "עד שנתיים חצי שנה ריבית, אחר כך 3 חודשי ריבית",
    accepts: "red",
    pti: 0.5,
    notes: ["גיל בסיום בשעבוד שני 80, לפי טבלת המשרד (בקובץ 85 לכלל המוצרים)"],
    src: { ltv: "nb!F5", minAmount: "nb!E5", minValue: "nb!E5", years: "tbl:LOANS WISE|דרגה שניה|ק\"צ|שפיצר", ageEnd: "tbl:LOANS WISE|דרגה שניה|ק\"צ|שפיצר", accepts: "nb!L5~מסורבים", pti: "nb!L5", purpose: "nb!C5~כל מטרה" },
  },
  {
    key: "nowon/first",
    lender: "now on",
    kind: "nonbank",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר, בלון חלקי, בלון מלא",
    ltv: 85,
    minAmount: 400_000,
    maxAmount: 8_000_000,
    minValue: 500_000,
    years: 40,
    ageEnd: 80,
    quote: { prime: q(3, "from", N, "nb!H7"), kz: q(5.9, "from", O, "tbl:now on|דרגה ראשונה|ק\"צ|שפיצר") },
    fee: { pct: 0.5, nis: null, maxNis: 10_000, src: "tbl:now on|דרגה ראשונה|ק\"צ|שפיצר,nb!I7" },
    exit: "3 חודשי ריבית לאורך כל המשכנתא",
    accepts: "redCase",
    pti: null,
    notes: ["בקובץ מינימום 200,000 ומימון 80%; טבלת המשרד (מאוחרת יותר): מינימום 400,000 לעסקה, עד 8 מיליון ללווה, שפיצר עד 85%", "גישורים עד 5 שנים, טווח ארוך עד 40; גם תושבי חוץ", "לקוחות מורכבים ממש בקטנה, בעיקר לקוחות תקינים"],
    src: { ltv: "tbl:now on|דרגה ראשונה|ק\"צ|שפיצר", minAmount: "tbl:now on|דרגה ראשונה|ק\"צ|שפיצר", maxAmount: "tbl:now on|דרגה ראשונה|ק\"צ|שפיצר", minValue: "nb!E7", years: "tbl:now on|דרגה ראשונה|ק\"צ|שפיצר", ageEnd: "tbl:now on|דרגה ראשונה|ק\"צ|שפיצר", accepts: "nb!L7~מורכבים", exit: "nb!J7", purpose: "nb!C7~כל מטרה" },
  },
  {
    key: "nowon/second",
    lender: "now on",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 80,
    minAmount: 400_000,
    maxAmount: 8_000_000,
    minValue: null,
    years: 40,
    ageEnd: 80,
    quote: { kz: q(7, "from", O, "tbl:now on|דרגה שניה|ק\"צ|שפיצר") },
    fee: { pct: 0.5, nis: null, src: "tbl:now on|דרגה שניה|ק\"צ|שפיצר" },
    exit: "3 חודשי ריבית לאורך כל המשכנתא",
    accepts: "redCase",
    pti: null,
    notes: ["מחיר פריים בשעבוד שני לא צוין: פריים לפי הערכת השוק", "תקרת פתיחת התיק (10,000) ושווי הנכס המינימלי בקובץ הם של השעבוד הראשון"],
    src: { ltv: "tbl:now on|דרגה שניה|ק\"צ|שפיצר", minAmount: "tbl:now on|דרגה שניה|ק\"צ|שפיצר", maxAmount: "tbl:now on|דרגה שניה|ק\"צ|שפיצר", years: "tbl:now on|דרגה שניה|ק\"צ|שפיצר", ageEnd: "tbl:now on|דרגה שניה|ק\"צ|שפיצר", accepts: "nb!L7~מורכבים" },
  },
  {
    key: "pama/first",
    lender: "פמה",
    kind: "nonbank",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר, גרייס, בלון",
    ltv: 80,
    minAmount: 200_000,
    maxAmount: 7_500_000,
    minValue: null,
    years: 40,
    ageEnd: null,
    quote: { prime: q(2, "plain", N, "nb!H8"), kz: q(5.2, "plain", N, "nb!H8"), klz: q(8, "plain", N, "nb!H8") },
    fee: { pct: 0.75, nis: null, src: "nb!I8" },
    exit: "במסלולים מסוימים אין",
    accepts: "redCase",
    pti: null,
    notes: ["דיור ציבורי, משרד ומסחר, בנייה עצמית; לא מחיר למשתכן, לא נחלות"],
    src: { ltv: "nb!F8", minAmount: "nb!E8", maxAmount: "nb!E8", years: "nb!G8", accepts: "nb!L8~לבחון אדום", exit: "nb!J8", purpose: "nb!C8~כל מטרה" },
  },
  {
    key: "pama/second",
    lender: "פמה",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר, גרייס, בלון",
    ltv: 80,
    minAmount: 200_000,
    maxAmount: 7_500_000,
    minValue: null,
    years: 40,
    ageEnd: null,
    quote: {},
    secondAdd: { v: 1.5, src: "nb!H8" },
    fee: { pct: 0.75, nis: null, src: "nb!I8" },
    exit: "במסלולים מסוימים אין",
    accepts: "redCase",
    pti: null,
    notes: ["דרגה שנייה \"בערך 1.5% מעל\"; שיעור המימון בשעבוד שני לא צוין בנפרד, ונלקח 80% יחד"],
    src: { ltv: "nb!F8", minAmount: "nb!E8", maxAmount: "nb!E8", years: "nb!G8", accepts: "nb!L8~לבחון אדום", purpose: "nb!C8~כל מטרה" },
  },
  {
    key: "credit360/first",
    lender: "קרדיט 360",
    kind: "nonbank",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 80,
    minAmount: 400_000,
    maxAmount: 8_000_000,
    minValue: 1_000_000,
    years: 40,
    ageEnd: null,
    quote: { prime: q(3, "from", N, "nb!H24"), kz: q(6.2, "plain", N, "nb!H24"), klz: q(10.25, "plain", N, "nb!H24") },
    fee: { pct: 2, nis: null, src: "nb!I24" },
    exit: "מחושב כמו במערכת הבנקאית, בלי מדרגות ההנחה",
    accepts: "redCase",
    pti: null,
    notes: ["עד 50 שנה במקסימום, המקובל עד 40", "גם נחלות, קיבוצים ודיור ציבורי"],
    src: { ltv: "nb!F24", minAmount: "nb!E24", maxAmount: "nb!E24", minValue: "nb!E24", years: "nb!G24", accepts: "nb!L24~לבחון אדום", exit: "nb!J24", purpose: "nb!C24~כל מטרה" },
  },
  {
    key: "credit360/second",
    lender: "קרדיט 360",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר, בלון חלקי, בלון מלא",
    ltv: 75,
    minAmount: 400_000,
    maxAmount: 8_000_000,
    minValue: 1_000_000,
    years: 40,
    ageEnd: null,
    quote: { kz: q(6.5, "from", O, "tbl:קרדיט 360|דרגה שניה|ק\"צ|שפיצר") },
    secondAdd: { v: 1.5, src: "nb!H25" },
    fee: { pct: 2, nis: null, src: "tbl:קרדיט 360|דרגה שניה|ק\"צ|שפיצר" },
    exit: "מחושב כמו במערכת הבנקאית, בלי מדרגות ההנחה",
    accepts: "redCase",
    pti: null,
    notes: ["\"80% כחריג, עד 75% אפשרי אך לא יותר מ-25% מהסכום\"", "פתיחת תיק 0.75%–2% (טבלת המשרד): נלקח 2%", "ק\"צ בשעבוד שני 6.5% לפי טבלת המשרד; פריים וקל\"צ: 1.5 נק׳ מעל השעבוד הראשון"],
    src: { ltv: "nb!F25", minAmount: "nb!E25", maxAmount: "nb!E25", minValue: "nb!E25", years: "nb!G25", accepts: "nb!L24~לבחון אדום", purpose: "nb!C24~כל מטרה" },
  },
  {
    key: "mimunyashir/first",
    lender: "מימון ישיר",
    kind: "nonbank",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 80,
    minAmount: 300_000,
    maxAmount: 6_000_000,
    minValue: 600_000,
    years: 30,
    ageEnd: 80,
    quote: { prime: q(2.9, "from", N, "nb!H31"), kz: q(5.6, "from", O, "tbl:מימון ישיר|דרגה ראשונה|ק\"צ|שפיצר"), klz: q(9.9, "from", N, "nb!H31") },
    fee: { pct: 0.5, nis: null, src: "tbl:מימון ישיר|דרגה ראשונה|ק\"צ|שפיצר" },
    exit: "התחייבות לחצי שנה",
    accepts: "green",
    pti: 0.4,
    notes: ["בקובץ: מימון 75%, עד 40 שנה, פתיחת תיק 0.25%; טבלת המשרד (מאוחרת יותר): 80%, 30 שנה, 0.5%", "לא מפחיתים קנס במחיר למשתכן"],
    src: { ltv: "tbl:מימון ישיר|דרגה ראשונה|ק\"צ|שפיצר", minAmount: "nb!E31", maxAmount: "nb!E31", minValue: "nb!L34", years: "tbl:מימון ישיר|דרגה ראשונה|ק\"צ|שפיצר", ageEnd: "tbl:מימון ישיר|דרגה ראשונה|ק\"צ|שפיצר", pti: "nb!L31", exit: "nb!J31", purpose: "nb!C31~כל מטרה" },
  },
  {
    key: "mimunyashir/second",
    lender: "מימון ישיר",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 80,
    minAmount: 150_000,
    maxAmount: 1_000_000,
    minValue: 600_000,
    years: 30,
    ageEnd: 80,
    quote: { prime: q(5.65, "from", N, "nb!H35"), kz: q(7.5, "from", O, "tbl:מימון ישיר|דרגה שניה|ק\"צ|שפיצר") },
    fee: { pct: 0.5, nis: null, src: "tbl:מימון ישיר|דרגה שניה|ק\"צ|שפיצר" },
    exit: "התחייבות לחצי שנה",
    accepts: "green",
    pti: 0.4,
    notes: ["בקובץ: 75% כולל הדרגה הראשונה; טבלת המשרד: 80%", "יחס ההחזר 40% כתוב בשורת השעבוד הראשון; כאן הנחה שחל על המלווה כולו"],
    src: { ltv: "tbl:מימון ישיר|דרגה שניה|ק\"צ|שפיצר", minAmount: "nb!E35", maxAmount: "nb!E35", minValue: "nb!L35", years: "nb!G35", ageEnd: "tbl:מימון ישיר|דרגה שניה|ק\"צ|שפיצר", pti: "nb!L31", exit: "nb!J35", purpose: "nb!C35~כל מטרה" },
  },
  {
    key: "credito/first",
    lender: "קרדיטו",
    kind: "nonbank",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 70,
    minAmount: 100_000,
    maxAmount: 4_000_000,
    minValue: null,
    years: 30,
    ageEnd: 85,
    quote: { prime: q(1.9, "from", N, "nb!H38"), kz: q(4.8, "from", O, "tbl:קרדיטו|דרגה ראשונה|ק\"צ|שפיצר") },
    fee: { pct: 1.5, nis: null, src: "tbl:קרדיטו|דרגה ראשונה|ק\"צ|שפיצר" },
    exit: "אין, רק על הפריים",
    accepts: "green",
    pti: 0.4,
    notes: ["בקובץ פתיחת תיק 0.35% (מינימום 3,000); טבלת המשרד (מאוחרת יותר): 1.5%", "יחס החזר עד 40%, \"לא שמרני\""],
    src: { ltv: "nb!F38", minAmount: "nb!E38", maxAmount: "nb!E38", years: "nb!G38", ageEnd: "tbl:קרדיטו|דרגה ראשונה|ק\"צ|שפיצר", pti: "nb!L38", exit: "nb!J38", purpose: "nb!C38~כל מטרה" },
  },
  {
    key: "credito/second",
    lender: "קרדיטו",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 70,
    minAmount: 100_000,
    maxAmount: 1_500_000,
    minValue: null,
    years: 30,
    ageEnd: 85,
    quote: { prime: q(3.9, "from", N, "nb!H39"), kz: q(6, "from", O, "tbl:קרדיטו|דרגה שניה|ק\"צ|שפיצר") },
    fee: { pct: 3.5, nis: 3000, src: "tbl:קרדיטו|דרגה שניה|ק\"צ|שפיצר" },
    exit: "אין, רק על הפריים",
    accepts: "green",
    pti: 0.4,
    notes: ["בקובץ פתיחת תיק 0.35% (מינימום 3,000); טבלת המשרד: 3.5% ועוד 3,000"],
    src: { ltv: "nb!F39", minAmount: "nb!E39", maxAmount: "nb!E39", years: "nb!G39", ageEnd: "tbl:קרדיטו|דרגה שניה|ק\"צ|שפיצר", pti: "nb!L39", exit: "nb!J39", purpose: "nb!C39~כל מטרה" },
  },
  {
    key: "clal/first",
    lender: "כלל",
    kind: "insurer",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 60,
    minAmount: 300_000,
    maxAmount: 8_000_000,
    minValue: null,
    years: 25,
    ageEnd: 80,
    quote: { prime: q(2.5, "range", N, "nb!H43"), kz: q(4.2, "from", O, "tbl:כלל|דרגה ראשונה|ק\"צ|שפיצר"), klz: q(6.25, "from", O, "tbl:כלל|דרגה ראשונה|קל\"צ|שפיצר") },
    trackAgeEnd: { prime: 70 },
    fee: { pct: null, nis: null, src: null },
    exit: null,
    accepts: "green",
    pti: null,
    notes: [
      "פריים לפי חלקו בהלוואה: עד 40% פריים ועוד 1.2, עד 50% ועוד 1.5, עד 65% ועוד 1.6, מעל 65% ועוד 1.9–2.5; נלקח 2.5, שתקף בכל חלק",
      "הלוואה לכל מטרה בלבד: פריים עד 40% מההלוואה, פריים ועוד 2 (המנוע לא מגביל חלק מסלול למלווה אחד: נבדק לפני הגשה)",
      "פריים עד גיל 70 בסיום (טבלת המשרד), המסלולים הקבועים עד 80",
      "במחזור הלוואה קיימת בבנק אין הבדל בריבית בין כסף לרכישה לכסף לכל מטרה",
      "אין שעבוד לדרגה שנייה",
      "פתיחת תיק בטווח ארוך לא צוינה",
    ],
    src: { ltv: "nb!F45", minAmount: "nb!E45", maxAmount: "nb!E45", years: "tbl:כלל|דרגה ראשונה|ק\"צ|שפיצר", ageEnd: "tbl:כלל|דרגה ראשונה|ק\"צ|שפיצר", purpose: "nb!C45~כל מטרה" },
  },
  {
    key: "menora/first",
    lender: "מנורה מבטחים",
    kind: "insurer",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 60,
    minAmount: 500_000,
    maxAmount: 6_000_000,
    minValue: null,
    years: 30,
    ageEnd: 80,
    quote: { klz: q(6.5, "upTo", N, "nb!H41") },
    fee: { pct: 0.5, nis: null, src: "nb!I41" },
    exit: "בהתאם לבנק ישראל",
    accepts: "green",
    pti: null,
    notes: ["נכס קיים, לרכישה או לכל מטרה: 60%", "מסלולים כמו בבנק (פריים עד שני שלישים, משתנות, צמודות ולא צמודות); מחיר פורסם לקל\"צ בלבד (עד 6.5%)", "אין שעבוד לדרגה שנייה"],
    src: { ltv: "nb!F41", minAmount: "nb!E41", maxAmount: "nb!E41", years: "nb!G41", ageEnd: "nb!G41", exit: "nb!J41", purpose: "nb!C41~כל מטרה" },
  },
  {
    key: "freesbe/first",
    lender: "freesbe",
    kind: "nonbank",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר, גרייס (עד 60 חודשים)",
    ltv: 80,
    minAmount: 150_000,
    maxAmount: 10_000_000,
    minValue: null,
    years: 30,
    ageEnd: null,
    quote: { prime: q(2.4, "plain", F, "fz"), kz: q(6.4, "from", O, "tbl:freesbe|דרגה ראשונה|ק\"צ|שפיצר"), klz: q(7.9, "from", O, "tbl:freesbe|דרגה ראשונה|קל\"צ|שפיצר") },
    fee: { pct: 0.25, nis: null, minNis: 1000, src: "tbl:freesbe|דרגה ראשונה|ק\"צ|שפיצר,fz" },
    exit: "עד שנתיים 6 חודשי ריבית, מעל שנתיים 3 חודשי ריבית",
    accepts: "green",
    pti: null,
    notes: [
      "גיליון המסלולים של freesbe (10.3.2026): רכישה עד 90%, כל מטרה עד 85%; טבלת המשרד (מאוחרת יותר): 80%, ונלקח 80%",
      "הלוואות מיוחדות: שעבוד נכס מסחרי, קרקעות חקלאיות",
      "גם בלון חלקי (84 חודשים), בלון מלא ו-free (24 חודשים): ברשימת הגישור והבלון",
    ],
    src: { ltv: "tbl:freesbe|דרגה ראשונה|ק\"צ|שפיצר", minAmount: "fz", maxAmount: "fz(image)", years: "tbl:freesbe|דרגה ראשונה|ק\"צ|שפיצר", exit: "fz~חודשי ריבית" },
  },
  {
    key: "freesbe/second",
    lender: "freesbe",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר, גרייס (עד 60 חודשים)",
    ltv: 80,
    minAmount: 150_000,
    maxAmount: 10_000_000,
    minValue: null,
    years: 30,
    ageEnd: null,
    quote: { prime: q(4.15, "plain", F, "fz"), kz: q(8.4, "from", O, "tbl:freesbe|דרגה שניה|ק\"צ|שפיצר"), klz: q(9.9, "from", O, "tbl:freesbe|דרגה שניה|קל\"צ|שפיצר") },
    fee: { pct: 0.25, nis: null, minNis: 1000, src: "tbl:freesbe|דרגה שניה|ק\"צ|שפיצר,fz" },
    exit: "עד שנתיים 6 חודשי ריבית, מעל שנתיים 3 חודשי ריבית",
    accepts: "green",
    pti: null,
    notes: [
      "גיליון המסלולים של freesbe (10.3.2026): שעבוד שני עד 85%; טבלת המשרד (מאוחרת יותר): 80%, ונלקח 80%",
      "גם בלון חלקי, בלון מלא ו-free בשעבוד שני: ברשימת הגישור והבלון",
    ],
    src: { ltv: "tbl:freesbe|דרגה שניה|ק\"צ|שפיצר", minAmount: "fz", maxAmount: "fz(image)", years: "tbl:freesbe|דרגה שניה|ק\"צ|שפיצר", exit: "fz~חודשי ריבית" },
  },
  {
    key: "alber/first",
    lender: "אלבר",
    kind: "nonbank",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר, בלון חלקי, תשלום ריבית",
    ltv: 75,
    minAmount: 150_000,
    maxAmount: null,
    minValue: null,
    years: 30,
    ageEnd: null,
    quote: { kz: q(7, "plain", N, "nb!H14") },
    fee: { pct: 0.25, nis: null, minNis: 500, src: "nb!I14" },
    exit: "חצי שנה ריבית קדימה",
    accepts: "redCase",
    pti: null,
    notes: ["75% לדרגה ראשונה ושנייה יחד", "דיור ציבורי, נחלות, קיבוצים עם שיוך, יו\"ש (מנהל אזרחי)"],
    src: { ltv: "nb!F14", minAmount: "nb!E14", years: "nb!G14", accepts: "nb!L14~אדום", exit: "nb!J14", purpose: "nb!C14~כל מטרה" },
  },
  {
    key: "alber/second",
    lender: "אלבר",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר, בלון חלקי, תשלום ריבית",
    ltv: 75,
    minAmount: 150_000,
    maxAmount: null,
    minValue: null,
    years: 30,
    ageEnd: null,
    quote: { kz: q(9, "plain", N, "nb!H14") },
    fee: { pct: 0.25, nis: null, minNis: 500, src: "nb!I14" },
    exit: "חצי שנה ריבית קדימה",
    accepts: "redCase",
    pti: null,
    notes: ["טבלת המשרד: שעבוד שני בבלון חלקי מ-7.3%, עד 80% (מוצר בלון, לא שפיצר)"],
    src: { ltv: "nb!F14", minAmount: "nb!E14", years: "nb!G14", accepts: "nb!L14~אדום", purpose: "nb!C14~כל מטרה" },
  },
  {
    key: "btb/first",
    lender: "BTB",
    kind: "nonbank",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 85,
    minAmount: 100_000,
    maxAmount: null,
    minValue: null,
    years: 40,
    ageEnd: 80,
    quote: { prime: q(2, "range", N, "nb!H29") },
    fee: { pct: 5, nis: null, src: "tbl:BTB|דרגה ראשונה|פריים|שפיצר" },
    exit: "תחנת יציאה כל 5 שנים",
    accepts: "green",
    pti: null,
    notes: ["בקובץ פתיחת תיק \"מע\"מ ועוד 1% לכל שנת הלוואה\"; טבלת המשרד: 5%", "שמאות לפי שווי שוק, בלי הפחתה על פיצולים"],
    src: { ltv: "nb!F29", minAmount: "nb!E29", years: "nb!G29", ageEnd: "tbl:BTB|דרגה ראשונה|פריים|שפיצר", exit: "nb!J29", purpose: "nb!C29~כל מטרה" },
  },
  {
    key: "btb/second",
    lender: "BTB",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 85,
    minAmount: 100_000,
    maxAmount: null,
    minValue: null,
    years: 40,
    ageEnd: 80,
    quote: { prime: q(3.5, "range", N, "nb!H29") },
    fee: { pct: 5, nis: null, src: "tbl:BTB|דרגה ראשונה|פריים|שפיצר^" },
    exit: "תחנת יציאה כל 5 שנים",
    accepts: "green",
    pti: null,
    notes: ["פריים ועוד 2.5–3.5 בשעבוד שני"],
    src: { ltv: "nb!F29", minAmount: "nb!E29", years: "nb!G29", exit: "nb!J29", purpose: "nb!C29~כל מטרה" },
  },
  {
    key: "wecheck/first",
    lender: "ווי צ'ק",
    kind: "nonbank",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר, גרייס חלקי, גרייס מלא",
    ltv: 85,
    minAmount: 100_000,
    maxAmount: 6_000_000,
    minValue: null,
    years: 30,
    ageEnd: 80,
    quote: { prime: q(2.8, "from", N, "nb!H30") },
    fee: { pct: 2, nis: null, src: "nb!I30" },
    exit: "לפני שנתיים כל הריביות, אחר כך 3 חודשי ריבית קדימה",
    accepts: "green",
    pti: null,
    notes: ["עד 60% מימון ריביות נמוכות יותר", "לא טאבו ירדני", "דירה יחידה (רכישה): פתיחת תיק 360"],
    src: { ltv: "nb!F30", minAmount: "nb!E30", maxAmount: "nb!E30", years: "nb!G30", ageEnd: "nb!G30", purpose: "nb!C30~כל מטרה" },
  },
  {
    key: "wecheck/second",
    lender: "ווי צ'ק",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 85,
    minAmount: 100_000,
    maxAmount: 1_500_000,
    minValue: null,
    years: 30,
    ageEnd: 80,
    quote: { kz: q(12, "from", O, "tbl:ווי צ'ק|דרגה שניה|ק\"צ|שפיצר") },
    fee: { pct: 2, nis: null, src: "tbl:ווי צ'ק|דרגה שניה|ק\"צ|שפיצר" },
    exit: "לפני שנתיים כל הריביות, אחר כך 3 חודשי ריבית קדימה",
    accepts: "green",
    pti: null,
    notes: ["מוצר נוסף בטבלת המשרד: 80% במשתנה צמודה 8.8%, 20% בפריים ועוד 5.5 (לא בתמהיל: מוצר משולב בהרכב קבוע)"],
    src: { ltv: "tbl:ווי צ'ק|דרגה שניה|ק\"צ|שפיצר", minAmount: "nb!E30", maxAmount: "nb!E30", years: "tbl:ווי צ'ק|דרגה שניה|ק\"צ|שפיצר", ageEnd: "tbl:ווי צ'ק|דרגה שניה|ק\"צ|שפיצר" },
  },
  {
    key: "opalbalance/second",
    lender: "אופל בלאנס",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 60,
    minAmount: null,
    maxAmount: null,
    minValue: null,
    years: 25,
    ageEnd: 80,
    quote: { kz: q(13, "from", O, "tbl:אופל בלאנס|דרגה שניה|ק\"צ|שפיצר") },
    fee: { pct: null, nis: null, src: null },
    exit: null,
    accepts: "redCase",
    pti: null,
    notes: ["בטבלת המשרד בלבד; לקוחות מורכבים"],
    src: { ltv: "tbl:אופל בלאנס|דרגה שניה|ק\"צ|שפיצר", years: "tbl:אופל בלאנס|דרגה שניה|ק\"צ|שפיצר", ageEnd: "tbl:אופל בלאנס|דרגה שניה|ק\"צ|שפיצר", accepts: "tbl:אופל בלאנס|דרגה שניה|ק\"צ|שפיצר" },
  },
  {
    key: "tarya/first",
    lender: "Tarya",
    kind: "nonbank",
    use: "long",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 80,
    minAmount: null,
    maxAmount: 15_000_000,
    minValue: null,
    years: 40,
    ageEnd: 80,
    quote: { prime: q(2, "from", N, "nb!H47") },
    onlyTracks: ["prime"],
    fee: { pct: 2, nis: null, vat: true, src: "nb!I47" },
    exit: null,
    accepts: "green",
    pti: 0.4,
    notes: ["עד 60% משווי הנכס פריים ועוד 2, מעל 60% פריים ועוד 4; משתנה כל חודש, עוגן פריים", "נכס מתחת למיליון: שיעור המימון לפי שוויו", "בכפוף לביטוח חיים"],
    src: { ltv: "nb!F47", maxAmount: "nb!E47", years: "nb!G47", ageEnd: "nb!G47", pti: "nb!L47", purpose: "nb!C47~כל מטרה" },
  },
  {
    key: "tarya/second",
    lender: "Tarya",
    kind: "nonbank",
    use: "long",
    lien: "second",
    purpose: "any",
    schedules: "שפיצר",
    ltv: 70,
    minAmount: null,
    maxAmount: 2_000_000,
    minValue: null,
    years: 25,
    ageEnd: 80,
    quote: { prime: q(4, "from", N, "nb!H48") },
    onlyTracks: ["prime"],
    fee: { pct: 2, nis: null, vat: true, src: "nb!I48" },
    exit: null,
    accepts: "green",
    pti: 0.4,
    notes: ["עד 70% כולל הדרגה הראשונה; אפשר תשלום ריבית בלבד"],
    src: { ltv: "nb!F48", maxAmount: "nb!E48", years: "nb!G48", ageEnd: "nb!G48", pti: "nb!L48", purpose: "nb!C48~כל מטרה" },
  },
  {
    key: "menora/purchase",
    lender: "מנורה מבטחים",
    kind: "insurer",
    use: "long",
    lien: "first",
    purpose: "purchase",
    schedules: "שפיצר",
    ltv: 75,
    minAmount: 500_000,
    maxAmount: 6_000_000,
    minValue: null,
    years: 30,
    ageEnd: 80,
    quote: {},
    fee: { pct: 0.5, nis: null, src: "nb!I40" },
    exit: "בהתאם לבנק ישראל",
    accepts: "green",
    pti: null,
    notes: ["רכישה בלבד: משתנה כל שנתיים צמודה 2.5%"],
    src: { ltv: "nb!F40", minAmount: "nb!E40", maxAmount: "nb!E40", years: "nb!G40", ageEnd: "nb!G40", purpose: "nb!C40~רכישה" },
  },

  /* ------------------------------------------------------------------------- bridges: ≤ 5 years, never a mix */
  bridge("mechlol", "מכלול", "first", { ltv: 75, min: 500_000, max: 14_000_000, value: 1_000_000, years: 5, prime: q(7, "range", N, "nb!H6"), fee: { pct: 1, nis: null, perYear: true, src: "nb!I6" }, accepts: "red", notes: ["שעבוד שני מ-250,000"], src: { ltv: "nb!F6", minAmount: "nb!E6", maxAmount: "nb!E6", years: "nb!G6", accepts: "nb!L6~מסורבים" } }),
  bridge("doi", "DOI", "first", { ltv: 70, min: 350_000, value: 1_200_000, years: 3, prime: q(9, "range", N, "nb!H9"), fee: { pct: null, nis: null, src: "nb!I9" }, accepts: "green", notes: ["שווי מינימלי 1.2 מיליון אם הלווה גר בנכס", "אין עמלת פירעון מוקדם"], src: { ltv: "nb!F9", minAmount: "nb!E9", years: "nb!G9" } }),
  bridge("mloan", "M-LOAN", "first", { ltv: 85, min: 250_000, years: 5, klz: q(19, "range", N, "nb!H10"), fee: { pct: null, nis: 10_000, src: "nb!I10" }, accepts: "red", notes: ["בלון חלקי או מלא בלבד", "עמלת פירעון מוקדם 6 תשלומי ריבית"], src: { ltv: "nb!F10", minAmount: "nb!E10", years: "nb!G10~חמש שנים", accepts: "nb!L10~לא פוסלים" } }),
  bridge("tishrei", "קרן תשרי", "first", { purpose: "purchase", ltv: 86.5, min: 500_000, years: 5, kz: q(6.4, "from", N, "nb!H11"), fee: { pct: null, nis: 360, src: "nb!I11" }, accepts: "green", pti: 0.4, notes: ["רכישה בלבד, ריבית בלבד", "מעל 1.8 מיליון: פריים ועוד 3", "יחס החזר עד 40%, חריג עד 50%"], src: { ltv: "nb!F11", minAmount: "nb!E11", years: "nb!G11", pti: "nb!L11", purpose: "nb!C11~רכישה" } }),
  bridge("phoenix-gamma", "הפניקס גמא", "first", { ltv: 70, min: 1_500_000, value: 3_000_000, years: 5, prime: q(3, "plain", N, "nb!H12"), fee: { pct: 1, nis: null, src: "nb!I12" }, accepts: "green", notes: ["נכסים מסחריים, קרקעות, תעשייה; בעיקר לקוחות עסקיים"], src: { ltv: "nb!F12", minAmount: "nb!E12", minValue: "nb!E12", years: "nb!G12" } }),
  bridge("camino", "קרן קמינו", "first", { ltv: 60, min: 300_000, value: 670_000, years: 5, prime: q(7, "from", N, "nb!H16"), fee: { pct: 1, nis: null, perYear: true, src: "nb!I16" }, accepts: "green", pti: 0.4, notes: ["3 שנים, עד 5 כחריג", "לא מסחרי"], src: { ltv: "nb!F16", minAmount: "nb!E16", minValue: "nb!E16", pti: "nb!L16" } }),
  bridge("magen", "מגן קרדיט", "first", { ltv: 70, min: 300_000, max: 3_000_000, value: 1_000_000, years: 5, prime: q(4, "from", N, "nb!H20"), fee: { pct: 1, nis: null, perYear: true, vat: true, src: "nb!I20" }, accepts: "red", notes: ["בלון מלא עד 50%, חלקי עד 65%; גם החזר לפי שפיצר 30 שנה", "נחלות וקיבוצים; לא דיור ציבורי"], src: { ltv: "nb!F20", minAmount: "nb!E20", maxAmount: "nb!E20", minValue: "nb!E20", years: "nb!G20", accepts: "nb!L20~אדום" } }),
  bridge("gesharim", "קרן גשרים", "first", { ltv: 65, min: 500_000, max: 15_000_000, value: 1_300_000, years: 5, prime: q(6, "from", N, "nb!H22"), fee: { pct: 3, nis: null, src: "nb!I22" }, accepts: "red", notes: ["שעבוד שני עד 50%", "בר רשות, דיור ציבורי, מחיר למשתכן"], src: { ltv: "nb!F22", minAmount: "nb!E22", maxAmount: "nb!E22", minValue: "nb!E22", years: "nb!G22", accepts: "nb!L22~אדום" } }),
  bridge("obligo", "OBLIGO", "first", { ltv: 65, min: 100_000, years: 5, prime: q(6, "range", N, "nb!H26"), kz: q(10, "plain", N, "nb!H26"), fee: { pct: 3, nis: null, vat: true, src: "nb!I26" }, accepts: "red", notes: ["שעבוד שני עד 50%", "אין עמלת פירעון מוקדם"], src: { ltv: "nb!F26", minAmount: "nb!E26", years: "nb!G26", accepts: "nb!L26~אדום" } }),
  bridge("ibi", "IBI", "first", { ltv: 70, min: 100_000, prime: q(9, "range", N, "nb!H28"), fee: { pct: 1, nis: null, perYear: true, src: "nb!I28" }, accepts: "green", notes: ["כל מטרה, גישור וטווח ארוך, ראשונה ושנייה: לטווח הארוך לא צוינו תקופה ומחיר", "לא השלמות רכישה, נחלות, דיור ציבורי ומחיר למשתכן"], src: { ltv: "nb!F28", minAmount: "nb!E28" } }),
  bridge("clal-bridge", "כלל", "first", { ltv: 60, min: 300_000, max: 8_000_000, years: 5, prime: q(2.5, "plain", N, "nb!H46"), fee: { pct: 1, nis: null, src: "nb!I46" }, accepts: "green", notes: [], src: { ltv: "nb!F46", minAmount: "nb!E46", maxAmount: "nb!E46", years: "nb!G46" } }),
  bridge("menora-bridge", "מנורה מבטחים", "first", { ltv: 60, min: 500_000, max: 6_000_000, years: 5, prime: q(2.2, "plain", N, "nb!H42"), fee: { pct: null, nis: null, src: null }, accepts: "green", notes: ["לנרכש 75%, נכס קיים 60%"], src: { minAmount: "nb!E42", maxAmount: "nb!E42", years: "nb!G42" } }),
  bridge("tarya-bridge", "Tarya", "first", { ltv: 70, max: 15_000_000, years: 5, prime: q(6.75, "range", N, "nb!H50"), fee: { pct: 2, nis: null, src: "nb!I50" }, accepts: "green", pti: 0.5, notes: ["שעבוד שני עד 500,000, פריים ועוד 6.75–7.25"], src: { ltv: "nb!F50", maxAmount: "nb!E50", years: "nb!G50", pti: "nb!L50" } }),
  bridge("mimunyashir-balloon", "מימון ישיר", "first", { ltv: 75, min: 300_000, max: 5_000_000, value: 600_000, years: 5, prime: q(2.9, "from", N, "nb!H32"), fee: { pct: 0.25, nis: null, src: "nb!I32" }, accepts: "green", notes: ["בלון חלקי עד 5 שנים; בלון מלא שנה, פריים ועוד 3.9"], src: { ltv: "nb!F32", minAmount: "nb!E32", maxAmount: "nb!E32", minValue: "nb!L32", years: "nb!G32" } }),
  // freesbe's balloon and free products (its track sheet, 10.3.2026): never a mix. The table's cells are drawn, not text:
  // their LTV, term and fee are checked against FREESBE_TABLE in the checker (read off the rendered page).
  bridge("freesbe-partial", "freesbe", "first", { ltv: 80, years: 7, prime: q(3.4, "plain", F, "fz"), kz: q(7.4, "plain", F, "fz"), fee: { pct: 0.5, nis: null, minNis: 1000, src: "fz(image)" }, accepts: "green", notes: ["בלון חלקי, עד 84 חודשים"], src: {} }),
  bridge("freesbe-full", "freesbe", "first", { ltv: 75, years: 2, prime: q(4.2, "plain", F, "fz"), kz: q(8.2, "plain", F, "fz"), fee: { pct: 0.5, nis: null, minNis: 1000, src: "fz(image)" }, accepts: "green", notes: ["בלון מלא: 24 חודשים במסלול אחיד, 48 חודשים אם לפחות 50% מההלוואה בשפיצר"], src: {} }),
  bridge("freesbe-free", "freesbe", "first", { ltv: 85, years: 2, prime: q(3.9, "plain", F, "fz"), kz: q(7.9, "plain", F, "fz"), fee: { pct: 0.25, nis: null, minNis: 1000, src: "fz(image)" }, accepts: "green", notes: ["free, 24 חודשים; לרכישה עד 90%"], src: {} }),
  bridge("freesbe-partial-2", "freesbe", "second", { ltv: 80, years: 7, prime: q(4.15, "plain", F, "fz"), kz: q(8.15, "plain", F, "fz"), fee: { pct: 0.5, nis: null, minNis: 1000, src: "fz(image)" }, accepts: "green", notes: ["שעבוד שני, בלון חלקי, עד 84 חודשים"], src: {} }),
  bridge("freesbe-full-2", "freesbe", "second", { ltv: 75, years: 2, prime: q(4.95, "plain", F, "fz"), kz: q(8.95, "plain", F, "fz"), fee: { pct: 0.5, nis: null, minNis: 1000, src: "fz(image)" }, accepts: "green", notes: ["שעבוד שני, בלון מלא: 24 חודשים, 48 אם לפחות 50% בשפיצר"], src: {} }),
  bridge("freesbe-free-2", "freesbe", "second", { ltv: 85, years: 2, prime: q(4.3, "plain", F, "fz"), kz: q(8.4, "plain", F, "fz"), fee: { pct: 0.25, nis: null, minNis: 1000, src: "fz(image)" }, accepts: "green", notes: ["שעבוד שני, free, 24 חודשים"], src: {} }),
  bridge("meitav", "מיטב דש", "first", { ltv: 60, years: 3, kz: q(10, "from", O, "tbl:מיטב דש|דרגה ראשונה|ק\"צ|בלון חלקי"), fee: { pct: null, nis: null, src: null }, accepts: "green", notes: ["בטבלת המשרד בלבד"], src: {} }),
  bridge("cargo", "קרגו", "first", { ltv: 65, years: 2, fee: { pct: null, nis: null, src: null }, accepts: "green", notes: ["בטבלת המשרד בלבד; בלון מלא, פריים"], src: {} }),
  bridge("top", "טופ מימון", "first", { ltv: 70, years: 5, prime: undefined, fee: { pct: null, nis: null, src: null }, accepts: "redCase", notes: ["בטבלת המשרד בלבד: פריים בבלון חלקי, ריבית מינימום 15%"], src: {} }),
  bridge("credit-solutions", "פתרונות אשראי", "first", { ltv: 65, years: 3, kz: q(12, "from", O, "tbl:פתרונות אשראי|דרגה ראשונה|ק\"צ|בלון חלקי"), fee: { pct: 2, nis: null, src: null }, accepts: "redCase", notes: ["בטבלת המשרד בלבד; לקוחות מורכבים"], src: {} }),

  /* ----------------------------------------------------------------------------------------------- unsecured */
  {
    key: "yahav/solo",
    lender: "בנק יהב (סולו)",
    kind: "bank",
    use: "unsecured",
    lien: "first",
    purpose: "any",
    schedules: "שפיצר, גרייס",
    ltv: null,
    minAmount: null,
    maxAmount: 400_000,
    minValue: null,
    years: 18,
    ageEnd: null,
    quote: { prime: q(1, "from", N, "nb!H18") },
    fee: { pct: 1.8, nis: null, src: "nb!I18" },
    exit: null,
    accepts: "green",
    pti: null,
    notes: ["הלוואה ללא שעבוד: המוצר הרגיל 120,000, עד 400,000 לפי הלקוח", "ערבים גם לא מקרבה ראשונה"],
    src: { maxAmount: "nb!E18", years: "nb!G18" },
  },

  /* ---------------------------------------------------------------------------- senior: 55/60+, by age table */
  senior("harel-senior", "הראל", "insurer", {
    minAge: 60,
    minValue: 1_000_000,
    min: 250_000,
    max: 4_000_000,
    schedules: "שפיצר, בלון חלקי, בלון מלא (ניתן לשלב)",
    quote: { kz: q(4.8, "range", S, "sr!H9"), klz: q(7.5, "plain", S, "sr!H9"), prime: q(2.5, "range", S, "sr!H9") },
    fee: { pct: null, nis: 1000, src: "sr!J9" },
    accepts: "redCase",
    conditions: "יידוע ילדים; מעל גיל 80 גם אישור רופא",
    amortizes: true,
    ageLtv: [...run(60, 79, 40), ...list([80, 40], [81, 41.5], [82, 43], [83, 44.5], [84, 46], [85, 47.5], [86, 49], [87, 50], [88, 50], [89, 50], [90, 50], [91, 50], [92, 50], [93, 50], [94, 50])],
    notes: ["דירה יחידה: פתיחת תיק 600", "אין עמלת פירעון מוקדם", "טאבו, מנהל, חברה משכנת, מושע עם הסכם שיתוף, בר רשות, תמ\"א, דיור ציבורי"],
    src: { minAge: "sr!C9", minValue: "sr!D9", minAmount: "sr!E9", maxAmount: "sr!F9", accepts: "sr!M9~חיווי אדום", ageLtv: "sr!N9(image)" },
  }),
  senior("ayalon-senior", "איילון", "insurer", {
    minAge: 55,
    minValue: 1_300_000,
    min: 100_000,
    max: 1_250_000,
    schedules: "בלון חלקי, שפיצר (ניתן לשלב ולעבור בלי קנס)",
    quote: { kz: q(5.2, "range", S, "sr!H10"), klz: q(8.25, "range", S, "sr!H10"), prime: q(4.5, "range", S, "sr!H10") },
    fee: { pct: null, nis: 5000, src: "sr!J10" },
    accepts: "green",
    conditions: "יידוע ילדים בכל גיל; אישור פסיכוגריאטר מגיל 80",
    amortizes: true,
    ageLtv: [...run(55, 80, 40), ...list([81, 41.5], [82, 43], [83, 44.5], [84, 46], [85, 47.5], [86, 49], [87, 50.5], [88, 52], [89, 53.5], [90, 55])],
    notes: ["פתיחת תיק עד 250,000: 3,000; מעל: 5,000 (מצורף לקרן)", "משתנה כל 5 צמודה מ-4.4% (טבלת המשרד: מ\"צ 4.4%, עד 40%)", "אין עמלת פירעון מוקדם"],
    src: { minAge: "sr!C10", minValue: "sr!D10", minAmount: "sr!E10", maxAmount: "sr!F10", accepts: "sr!M10~חיווי ירוק בלבד", ageLtv: "sr!N10(image)" },
  }),
  senior("credit360-senior", "קרדיט 360", "nonbank", {
    minAge: 55,
    minValue: 1_000_000,
    min: 400_000,
    max: 10_000_000,
    schedules: "גרייס, בלון, שפיצר",
    quote: { prime: q(3, "from", S, "sr!H11"), kz: q(5.3, "plain", S, "sr!H11") },
    fee: { pct: 1, nis: null, src: "sr!J11" },
    accepts: "green",
    conditions: "יידוע ילדים בכל גיל; אישור פסיכוגריאטר מגיל 55",
    amortizes: true,
    ageLtv: list([55, 20], [60, 30], [65, 35], [70, 40], [75, 45], [80, 50], [85, 55], [90, 60]),
    notes: ["הטבלה מדפיסה כל חמש שנים: בגיל שבין שתי שורות חל השיעור של השורה הנמוכה"],
    src: { minAge: "sr!C11", minValue: "sr!D11", minAmount: "sr!E11", maxAmount: "sr!F11", accepts: "sr!M11~חיווי ירוק בלבד", ageLtv: "sr!N11(image)" },
  }),
  senior("phoenix-senior", "הפניקס", "insurer", {
    minAge: 60,
    minValue: 1_000_000,
    min: 200_000,
    schedules: "גרייס חלקי, בלון, שפיצר",
    quote: { kz: q(5.3, "range", S, "sr!H12"), prime: q(5, "range", S, "sr!H12") },
    fee: { pct: null, nis: 5900, src: "sr!J12" },
    accepts: "redCase",
    conditions: "יידוע ילדים; מעל גיל 80 גם אישור רופא",
    amortizes: true,
    ageLtv: [...run(60, 79, 45), ...list([80, 35], [81, 36.5], [82, 38], [83, 39.5], [84, 41], [85, 42.5], [86, 44], [87, 45.5], [88, 47], [89, 48.5], [90, 50], [91, 50], [92, 50], [93, 50], [94, 50])],
    notes: ["רכישת דירה יחידה בלי עמלת פתיחה; נכס קיים או נוסף 5,900 (ניתן למיקוח)"],
    src: { minAge: "sr!C12", minValue: "sr!D12", minAmount: "sr!E12", accepts: "sr!M12~חיווי אדום", ageLtv: "sr!N12(image)" },
  }),
  senior("clal-senior", "כלל", "insurer", {
    minAge: 55,
    minValue: 1_000_000,
    min: 250_000,
    schedules: "בלון, שפיצר, גרייס (ניתן לעבור מסלולים)",
    quote: { kz: q(4.6, "from", S, "sr!H15"), prime: q(3, "plain", S, "sr!H15") },
    fee: { pct: null, nis: 360, src: "sr!J15" },
    accepts: "redCase",
    conditions: "יידוע ילדים בכל גיל (ייבחן לגופו); אישור פסיכוגריאטר מגיל 80",
    amortizes: true,
    ageLtv: run(55, 89, 40),
    notes: [],
    src: { minAge: "sr!C15", minValue: "sr!D15", minAmount: "sr!E15", accepts: "sr!M15~חיווי אדום", ageLtv: "sr!N15(image)" },
  }),
  senior("mimunyashir-reverse", "מימון ישיר", "nonbank", {
    minAge: 65,
    minValue: null,
    min: null,
    schedules: "שפיצר, בלון חלקי",
    quote: { kz: q(5.6, "from", O, "tbl:מימון ישיר הפוכה|דרגה ראשונה|ק\"צ|שפיצר") },
    fee: { pct: 0.5, nis: null, src: "tbl:מימון ישיר הפוכה|דרגה ראשונה|ק\"צ|שפיצר" },
    accepts: "redCase",
    conditions: "אישור רופא פסיכוגריאטר",
    amortizes: true,
    flatLtv: 60,
    ageEnd: 90,
    years: 30,
    notes: ["משכנתא הפוכה מגיל 65; ללקוחות עם בידיאי שלילי ריבית 6%", "שישה חודשי עמלת פירעון בשנתיים הראשונות"],
    src: { minAge: "tbl:מימון ישיר הפוכה|דרגה ראשונה|ק\"צ|שפיצר", ageEnd: "tbl:מימון ישיר הפוכה|דרגה ראשונה|ק\"צ|שפיצר", years: "tbl:מימון ישיר הפוכה|דרגה ראשונה|ק\"צ|שפיצר" },
  }),
  senior("ibi-senior", "IBI קוואלטי", "nonbank", {
    minAge: 60,
    minValue: 500_000,
    min: 200_000,
    max: 10_000_000,
    schedules: "גרייס, בלון מלא",
    quote: { prime: q(3.5, "from", S, "sr!H13"), kz: q(4.7, "from", S, "sr!H13") },
    fee: { pct: null, nis: 4000, vat: true, src: "sr!J13" },
    accepts: "red",
    conditions: "בלי יידוע ילדים; אישור פסיכוגריאטר מגיל 60",
    amortizes: false,
    ageLtv: run(60, 94, 37),
    notes: ["ריבית בלבד או בלון מלא: אין החזר קרן חודשי", "חיווי אדום: פתיחת תיק 0.5%–2% ומע\"מ"],
    src: { minAge: "sr!C13", minValue: "sr!D13", minAmount: "sr!E13", maxAmount: "sr!F13", accepts: "sr!M13~חיווי אדום", ageLtv: "sr!N13(image)" },
  }),
  senior("credito-senior", "קרדיטו", "nonbank", {
    minAge: 60,
    minValue: null,
    min: null,
    schedules: "גרייס חלקי, בלון מלא (ניתן לעבור מסלולים)",
    quote: { kz: q(4, "from", S, "sr!H14") },
    fee: { pct: 0.35, nis: null, minNis: 3000, src: "sr!J14" },
    accepts: "green",
    conditions: "יידוע ילדים או אישור פסיכוגריאטר (אחד מהשניים)",
    amortizes: false,
    ageLtv: [...run(60, 72, 40), ...list([73, 34], [74, 35], [75, 36], [76, 37], [77, 38], [78, 39], [79, 41], [80, 42], [81, 43], [82, 44], [83, 45], [84, 46], [85, 47], [86, 48], [87, 49], [88, 50], [89, 51], [90, 52], [91, 53], [92, 54], [93, 54], [94, 55], [95, 56], [96, 56], [97, 57], [98, 57], [99, 58])],
    notes: ["גרייס או בלון: אין החזר קרן חודשי", "בטבלה גיל 73 34% וגיל 79 41%, כפי שהודפס"],
    src: { minAge: "sr!C14", accepts: "sr!M14~חיווי ירוק בלבד", ageLtv: "sr!N14(image)" },
  }),
  senior("tefahot-senior", "מזרחי טפחות", "bank", {
    minAge: 60,
    minValue: null,
    min: 40_000,
    schedules: "בלון חלקי, עד 15 שנה (טבלת המשרד)",
    quote: { kz: q(6.5, "from", O, "tbl:בנק מזרחי|דרגה ראשונה|ק\"צ|בלון חלקי") },
    fee: { pct: null, nis: 360, src: "srb!B9" },
    accepts: "green",
    conditions: "הילדים חותמים על טופס ידיעה (טבלת המשרד)",
    amortizes: false,
    flatLtv: 45,
    ageEnd: 80,
    years: 15,
    notes: ["טבלת המשרד (פנסיונית, 2026): בלון חלקי, עד 15 שנה, עד גיל 80", "בקובץ (2023): סכום חד־פעמי או תוספת קבועה להכנסה, עד 30 שנה, בלי הגבלת גיל לפריסה; בוחנים יחס החזר", "לא נדרש ביטוח חיים"],
    src: { minAge: "srb!B11", minAmount: "srb!B9", ageEnd: "tbl:בנק מזרחי|דרגה ראשונה|ק\"צ|בלון חלקי", years: "tbl:בנק מזרחי|דרגה ראשונה|ק\"צ|בלון חלקי" },
  }),
  senior("poalim-senior", "בנק הפועלים", "bank", {
    minAge: 67,
    minValue: null,
    min: null,
    schedules: "שפיצר, בלון חלקי, בלון מלא (50%)",
    quote: {},
    fee: { pct: null, nis: 360, src: "srb!C8" },
    accepts: "green",
    conditions: "יידוע ילדים",
    amortizes: true,
    flatLtv: 50,
    lessMortgage: true,
    ageEnd: 100,
    entryMax: 97,
    years: 30,
    notes: ["50% משווי הנכס בניכוי יתרת המשכנתא, כולל ריבית נדחית; לפי הצעיר מבין הלווים; כניסה עד גיל 97", "מחיר הכסף ככל מטרה; עמלת פירעון רגילה; אין חובת ביטוח חיים", "עדכון 29.03.2023"],
    src: { minAge: "srb!C8", ageEnd: "srb!C8", years: "srb!C8" },
  }),
  senior("leumi-senior", "בנק לאומי", "bank", {
    minAge: 60,
    minValue: 300_000,
    min: 50_000,
    schedules: "שפיצר, בלון חלקי, בלון מלא עד 20 שנה (בלון מלא עד 25% מהסכום)",
    quote: { prime: q(2, "plain", S, "srb!D8"), kz: q(5, "plain", S, "srb!D8"), klz: q(7, "plain", S, "srb!D8") },
    fee: { pct: null, nis: 360, src: "srb!D8" },
    accepts: "green",
    conditions: "יידוע ילדים כשההלוואה לעזרה לבן משפחה; מגיל 75 אישור רופא על צלילות",
    amortizes: true,
    flatLtv: 50,
    lessMortgage: true,
    ageEnd: 90,
    years: 20,
    notes: ["כל מטרה על נכס קיים בלבד, לא לרכישה; 50% בניכוי יתרת המשכנתא", "ק\"צ עד מחצית ההלוואה; פעימה אחת", "עדכון 29.03.2023"],
    src: { minAge: "srb!D8", minValue: "srb!D8", minAmount: "srb!D8", ageEnd: "srb!D8", years: "srb!D8" },
  }),
  senior("jerusalem-senior", "בנק ירושלים", "bank", {
    minAge: 55,
    minValue: 500_000,
    min: 300_000,
    schedules: "ריבית בלבד (קל\"צ או ק\"צ)",
    quote: { klz: q(8, "range", S, "srb!E9") },
    fee: { pct: null, nis: null, src: null },
    accepts: "green",
    conditions: "יידוע ילדים ואישור רופא בכל גיל; 50% בקל\"צ, בק\"צ (5.5%–6%) עד 35% בלבד",
    amortizes: false,
    flatLtv: 50,
    ageEnd: 85,
    notes: ["קל\"צ עד 50% לכל מטרה, ק\"צ עד 35%; גילאי 55 עד 85", "יש עמלות פירעון מוקדם", "עדכון 29.03.2023"],
    src: { minAge: "srb!E11", minValue: "srb!E9", minAmount: "srb!E9", ageEnd: "srb!E11" },
  }),
];

function bridge(
  id: string,
  lender: string,
  lien: "first" | "second",
  o: {
    purpose?: "any" | "purchase";
    ltv: number;
    min?: number;
    max?: number;
    value?: number;
    years?: number;
    prime?: Quote;
    kz?: Quote;
    klz?: Quote;
    fee: Product["fee"];
    accepts: Accepts;
    pti?: number;
    notes: string[];
    src: Product["src"];
  }
): Product {
  return {
    key: `${id}/bridge`,
    lender,
    kind: "nonbank",
    use: "bridge",
    lien,
    purpose: o.purpose ?? "any",
    schedules: "גישור, בלון",
    ltv: o.ltv,
    minAmount: o.min ?? null,
    maxAmount: o.max ?? null,
    minValue: o.value ?? null,
    years: o.years ?? 5,
    ageEnd: null,
    quote: { ...(o.prime ? { prime: o.prime } : {}), ...(o.kz ? { kz: o.kz } : {}), ...(o.klz ? { klz: o.klz } : {}) },
    fee: o.fee,
    exit: null,
    accepts: o.accepts,
    pti: o.pti ?? null,
    notes: o.notes,
    src: o.src,
  };
}

function senior(
  id: string,
  lender: string,
  kind: Product["kind"],
  o: {
    minAge: number;
    minValue: number | null;
    min: number | null;
    max?: number;
    schedules: string;
    quote: Product["quote"];
    fee: Product["fee"];
    accepts: Accepts;
    conditions: string;
    /** A monthly payment of principal is offered (שפיצר): the optimizer can build on it. */
    amortizes: boolean;
    ageLtv?: [number, number][];
    /** A share that does not grow with age (banks; Mimun Yashir's reverse). */
    flatLtv?: number;
    /** The share is of the value less the mortgage left on the home (Poalim, Leumi). */
    lessMortgage?: boolean;
    /** The oldest age it takes a borrower at (Poalim: 97, ending by 100). */
    entryMax?: number;
    ageEnd?: number | null;
    years?: number;
    notes: string[];
    src: Product["src"];
  }
): Product & { amortizes: boolean; lessMortgage?: boolean; entryMax?: number } {
  return {
    key: `${id}/senior`,
    lender,
    kind,
    use: "senior",
    lien: "first",
    purpose: "any",
    schedules: o.schedules,
    ltv: o.flatLtv ?? (o.ageLtv ? Math.max(...o.ageLtv.map(([, x]) => x)) : null),
    minAmount: o.min,
    maxAmount: o.max ?? null,
    minValue: o.minValue,
    years: o.years ?? 30,
    // Not stated for the insurers: Leumi's senior loan ends by 90, the more cautious of the two banks that state one.
    ageEnd: o.ageEnd === undefined ? SENIOR_AGE_END : o.ageEnd,
    quote: o.quote,
    fee: o.fee,
    exit: null,
    accepts: o.accepts,
    pti: null,
    minAge: o.minAge,
    ...(o.ageLtv ? { ageLtv: o.ageLtv } : o.flatLtv ? { ageLtv: [[o.minAge, o.flatLtv]] as [number, number][] } : {}),
    conditions: o.conditions,
    amortizes: o.amortizes,
    ...(o.lessMortgage ? { lessMortgage: true } : {}),
    ...(o.entryMax ? { entryMax: o.entryMax } : {}),
    notes: o.notes,
    src: o.src,
  };
}


export type SeniorProduct = Product & { amortizes: boolean; lessMortgage?: boolean; entryMax?: number };
export const isSenior = (p: Product): p is SeniorProduct => p.use === "senior";
