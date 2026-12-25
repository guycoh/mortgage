// WHO GIVES A BALLOON, AND ON WHAT TERMS (owner, 2026-12-24: "balloon should be an option to pick when the user wants a balloon
// solution, so it will show the absolute best options").
//
// A balloon is a short loan on a home whose principal is repaid at its end, by a sale or a refinance:
//   part   בלון חלקי: the interest is paid every month, and the principal at the end
//   full   בלון מלא: nothing is paid until the end, and the interest is added to the debt
//
// The prices, the limits and the fees of a lender that stands in the lender book (lender-book.ts, under what its own people say
// today: said.ts) are read from there by its key. What is written here is what the book has no column for: which of the two it
// gives and for how long, whether it looks at the income, and the terms of the lenders the book has no balloon row for.
// Sources: the lenders' own price sheets, approval letters and sites, and their representatives, 2026. A price nobody stated is
// null: such a lender is named, and is never the best one.

import type { Product } from "./lender-book";

export type BalloonKind = "part" | "full";
export type BalloonTerms = {
  lender: string;
  /** The product in the lender book whose price, limits and fee these are. */
  key?: string;
  lien: "first" | "second";
  /** The longest it gives of each kind, months. Absent: it does not give that kind, or nobody said it does. */
  part?: number;
  full?: number;
  /** Shorter than this it does not lend, months. */
  least?: number;
  /** Points over prime, or a fixed rate a year, as a typical client gets it. Over the book's. null: not stated. */
  prime?: number | null;
  fixed?: number;
  /** The same on a full balloon, where it differs. */
  fullPrime?: number;
  /** A dearer price on what stands above this share of the home (פמה). */
  above?: { ltv: number; prime: number };
  /** % of the home the debt on it may reach, the interest that is added in it. Over the book's. */
  ltv?: number;
  /** % of the home for a full balloon, where it differs. */
  fullLtv?: number;
  min?: number;
  max?: number;
  minValue?: number;
  fee?: Product["fee"];
  /** The interest carries VAT. */
  vatOnRate?: true;
  /** Does it hold the payments to the income? null: nobody said. (A full balloon has no payment to hold.) */
  income: boolean | null;
  /** What leaving early costs, or what it asks at the end. */
  exit?: string;
};

const pct = (p: number, more: Partial<Product["fee"]> = {}): Product["fee"] => ({ pct: p, nis: null, src: "rep", ...more });

export const BALLOON_TERMS: BalloonTerms[] = [
  // freesbe: 70% of the home, 75% with the interest that is added.
  { lender: "freesbe", key: "freesbe-partial/bridge", lien: "first", part: 84, income: true, exit: "פירעון מוקדם: 6 חודשי ריבית" },
  { lender: "freesbe", key: "freesbe-full/bridge", lien: "first", full: 24, fullLtv: 75, income: null, exit: "פירעון מוקדם: 6 חודשי ריבית" },
  { lender: "freesbe", key: "freesbe-partial-2/bridge", lien: "second", part: 84, income: true, exit: "פירעון מוקדם: 6 חודשי ריבית" },
  { lender: "freesbe", key: "freesbe-full-2/bridge", lien: "second", full: 24, fullLtv: 75, income: null, exit: "פירעון מוקדם: 6 חודשי ריבית" },
  { lender: "מימון ישיר", key: "mimunyashir-balloon/bridge", lien: "first", part: 60, full: 18, fullPrime: 5.1, income: true },
  { lender: "אמפא", key: "ampa-balloon/bridge", lien: "first", part: 36, full: 36, income: true },
  { lender: "פמה", lien: "first", full: 36, least: 18, prime: 3.9, above: { ltv: 60, prime: 6 }, ltv: 70, min: 200_000, fee: pct(1), income: null, exit: "העמלה יורדת לאפס לקראת סוף הבלון" },
  { lender: "now on", lien: "first", part: 12, full: 12, prime: 3, ltv: 70, min: 400_000, fee: pct(1, { vat: true }), income: null },
  { lender: "now on", lien: "second", part: 12, full: 12, prime: 3, ltv: 70, min: 400_000, fee: pct(2, { vat: true }), income: null },
  { lender: "אלבר", lien: "second", part: 12, prime: 4, ltv: 70, min: 200_000, max: 1_200_000, fee: pct(1, { perYear: true }), income: true },
  { lender: "Tarya", key: "tarya-bridge/bridge", lien: "first", part: 60, income: true, exit: "יש קנס יציאה, הסכום לא ידוע" },
  { lender: "Tarya", key: "tarya-bridge/bridge", lien: "second", part: 60, prime: 7.25, max: 500_000, income: true, exit: "יש קנס יציאה, הסכום לא ידוע" },
  { lender: "כלל", key: "clal-bridge/bridge", lien: "first", part: 60, income: true },
  { lender: "מנורה מבטחים", key: "menora-bridge/bridge", lien: "first", part: 60, income: true },
  { lender: "מכלול", key: "mechlol/bridge", lien: "first", part: 60, full: 60, ltv: 70, income: true },
  { lender: "מכלול", key: "mechlol/bridge", lien: "second", part: 60, full: 60, ltv: 70, min: 250_000, income: true },
  { lender: "DOI", key: "doi/bridge", lien: "first", part: 60, income: null, exit: "אין עמלת פירעון מוקדם" },
  { lender: "M-LOAN", key: "mloan/bridge", lien: "first", part: 60, full: 60, income: null, exit: "פירעון מוקדם: 6 תשלומי ריבית" },
  { lender: "קרן קמינו", key: "camino/bridge", lien: "first", part: 36, income: true },
  { lender: "מגן קרדיט", key: "magen/bridge", lien: "first", part: 60, full: 60, ltv: 65, fullLtv: 50, income: null },
  { lender: "קרן גשרים", key: "gesharim/bridge", lien: "first", part: 60, income: false, exit: "פירעון מוקדם בקנס ריבית יחסי" },
  { lender: "קרן גשרים", key: "gesharim/bridge", lien: "second", part: 60, ltv: 50, income: false, exit: "פירעון מוקדם בקנס ריבית יחסי" },
  { lender: "OBLIGO", key: "obligo/bridge", lien: "first", part: 60, income: null, exit: "אין עמלת פירעון מוקדם" },
  { lender: "OBLIGO", key: "obligo/bridge", lien: "second", part: 60, ltv: 50, income: null, exit: "אין עמלת פירעון מוקדם" },
  { lender: "IBI קוואלטי", key: "ibi/bridge", lien: "first", part: 60, full: 60, income: true, exit: "אפשר לצאת אחרי חצי שנה" },
  { lender: "IBI קוואלטי", key: "ibi/bridge", lien: "second", part: 60, full: 60, income: true, exit: "אפשר לצאת אחרי חצי שנה" },
  { lender: "קרגו", key: "cargo/bridge", lien: "first", full: 24, min: 200_000, vatOnRate: true, income: false, exit: "אפשר לפרוע אחרי חצי שנה, בהודעה של 90 יום" },
  { lender: "קרגו", key: "cargo/bridge", lien: "second", full: 24, min: 200_000, vatOnRate: true, income: false, exit: "אפשר לפרוע אחרי חצי שנה, בהודעה של 90 יום" },
  { lender: "טופ מימון", key: "top/bridge", lien: "first", part: 60, least: 12, fixed: 15, min: 400_000, fee: { pct: 2.9, nis: 11_000, vat: true, src: "letter" }, income: null, exit: "התחייבות ל-12 עד 24 חודשים" },
  { lender: "פתרונות אשראי", key: "credit-solutions/bridge", lien: "first", part: 36, min: 180_000, income: false, exit: "פירעון מוקדם: 3 חודשי ריבית" },
  { lender: "מיטב דש", key: "meitav/bridge", lien: "first", part: 36, income: null },
  { lender: "MIF", lien: "first", part: 24, full: 24, fixed: 11, ltv: 65, fee: pct(3), income: null, exit: "רוצים דרך יציאה ברורה, לא רק מכירת הבית" },
  // Given, and at no price anybody stated.
  { lender: "סיקסט", lien: "first", part: 24, full: 24, prime: null, ltv: 70, income: null },
  { lender: "סיקסט", lien: "second", part: 24, full: 24, prime: null, ltv: 70, income: null },
  { lender: "LOANS WISE", lien: "first", full: 24, prime: null, ltv: 70, fee: pct(0.5), income: null },
  { lender: "LOANS WISE", lien: "second", full: 24, prime: null, ltv: 70, fee: pct(1), income: null },
  { lender: "קרדיטו", lien: "first", part: 36, full: 36, prime: null, ltv: 70, income: null },
  { lender: "אופל בלאנס", lien: "first", part: 48, prime: null, ltv: 65, income: null },
  { lender: "נובו מילניום", lien: "first", part: 12, prime: null, ltv: 65, income: null },
];
