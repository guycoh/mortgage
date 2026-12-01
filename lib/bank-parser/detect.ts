// Which lender printed this, and where in the file the data actually is.
//
// Detection runs on markers that are structural rather than cosmetic: the
// wording of a regulated form's heading, a service number in a footer, the name
// of the tranche column. Logos are images and never reach the text layer, and
// letterhead prose gets reworded — but "הנדון: פירוט יתרות ועמלות פירעון מוקדם"
// is the name of a form and does not drift.
//
// Everything is matched on whitespace-stripped, reading-order text, because a
// heading can be split across glyph runs at any letter.
//
// Two of these files are mostly boilerplate: Leumi ships four pages of fee
// explanation before the numbers, and one sample turned out to be two complete
// statements concatenated. So detection also reports which pages carry data and
// how many statements are in the file — parsing two mortgages as one would add
// their balances together.

import type { RawPage } from "@/lib/credit-parser/types";
import { has, pageText } from "./text";
import type { BankId } from "./types";

export interface Detection {
  bank: BankId;
  template: string;
  dataPages: number[];
  documents: { from: number; to: number; dataPages: number[] }[];
  confidence: number;
}

interface Rule {
  bank: BankId;
  template: string;
  /** Every one must appear somewhere in the file. */
  must: string[];
  /** Each raises confidence. */
  hints?: string[];
  /** Marks a page that carries tranche data. */
  dataPage: string[];
  /** Marks the first page of a statement, for splitting concatenated files. */
  docStart?: string;
}

/**
 * Mercantile prints on the same core-banking template as Discount, down to the
 * field labels, so it must be tested first: its own name is the only thing that
 * tells them apart.
 */
const RULES: Rule[] = [
  {
    bank: "mercantile",
    template: "discount-core/mercantile",
    must: ["מרכנתיל", "נתוני הלוואות"],
    hints: ["שאילתה", "פרטי סילוק", "יתרת תקופה בחודשים"],
    dataPage: ["פרטי סילוק"],
    docStart: "תדפיס נתוני ההלוואות",
  },
  {
    bank: "discount",
    template: "discount-core/discount",
    must: ["דיסקונט", "נתוני הלוואות"],
    hints: ["פרטי משכנתא כולל יתרה לסילוק", "פרטי סילוק", "יתרת תקופה בחודשים"],
    dataPage: ["פרטי סילוק"],
    docStart: "פרטי משכנתא כולל יתרה לסילוק",
  },
  {
    bank: "leumi",
    template: "leumi/payoff-detail",
    must: ["לאומי למשכנתאות"],
    hints: ["פירוט יתרות ועמלות פירעון מוקדם", "מספר משנה", "שיטת פירעון ההלוואה"],
    // The fee-explanation pages also say משנה; the grid is the only thing that
    // carries the column header.
    dataPage: ["מספר משנה"],
    docStart: "שאלות ותשובות בנושא ביצוע פרעון מלא",
  },
  {
    bank: "poalim",
    template: "poalim/mishkan-details",
    must: ["פרטי משכנתאות"],
    hints: ["בנק הפועלים", "משכן", "מספר הלוואה ומספר מרכיב", "*2401"],
    dataPage: ["מספר הלוואה ומספר מרכיב"],
    docStart: "הנדון: פרטי משכנתאות",
  },
  {
    // Mizrahi-Tefahot. Named for the form, not for a logo: the heading, the
    // *8860 mortgage line and the 03-5656621 fax are all this lender's, and its
    // own name appears only in the closing pages ("בנק מזרחי-טפחות בע"מ"), which
    // an advisor sending in the first few pages of a statement will not include.
    // So the form title is the must and the name is a hint — the reverse would
    // reject a perfectly readable extract.
    bank: "mizrahi",
    template: "mizrahi/full-payoff",
    must: ["נתונים לסילוק מלא של הלוואה"],
    hints: ["מזרחי-טפחות", "8860", "שם החלק בהלוואה", "03-5656621", "הופק באינטרנט"],
    dataPage: ["שם החלק בהלוואה"],
    docStart: "נתונים לסילוק מלא של הלוואה בתיק",
  },
  {
    // Bank Jerusalem's סילוקית: a fixed-pitch printout, one block per loan under
    // "הלוואה N - סילוק מלא , הסכם לתיוק M". The form name and the lender's
    // name are both in the letterhead of every page, so both are required.
    // Its blocks run across page breaks onto pages with no marker of their own,
    // so the reader takes the whole file and dataPages is informational only.
    bank: "jerusalem",
    template: "jerusalem/payoff",
    must: ["בנק ירושלים", "סילוקית בתיק"],
    hints: ["פירוט סילוקית", "הסכם לתיוק", "סיכום הסילוקית", "תשלומים שנותרו"],
    dataPage: ["הסכם לתיוק"],
  },
  {
    // הבנק הבינלאומי's "אישור פרטי הלוואה/ות". The bank's name is only in the
    // signature on the last page, so the form's own field names are the must:
    // "ריבית נוכחית (ליום מסירת המידע)" and "יתרת משנה" appear on no other
    // lender's form. Blocks run across page breaks, so the reader takes the
    // whole file, like Jerusalem.
    bank: "fibi",
    template: "fibi/loan-details",
    must: ["מסירת המידע", "יתרת משנה"],
    hints: ["הבינלאומי", "אישור פרטי הלוואה", "מספר_משנה", "לצורכי השוואה", "סה\"כ ללווה"],
    dataPage: ["מספר_הלוואה", "מספר הלוואה", "מסירת המידע"],
  },
];

/**
 * Identify the lender and locate the data.
 *
 * Returns null rather than a best guess. A wrong template does not fail loudly
 * — it reads the right-looking numbers out of the wrong cells and produces a
 * mortgage that looks plausible and is not the client's.
 */
export function detectBank(pages: RawPage[]): Detection | null {
  const perPage = pages.map((p) => pageText(p));
  const whole = perPage.join("\n");

  for (const rule of RULES) {
    if (!rule.must.every((m) => has(whole, m))) continue;

    const dataPages = pages
      .filter((_, i) => rule.dataPage.some((d) => has(perPage[i], d)))
      .map((p) => p.page);
    if (!dataPages.length) continue;

    const hits = (rule.hints ?? []).filter((h) => has(whole, h)).length;
    const confidence = Math.min(1, 0.65 + 0.09 * hits);

    return {
      bank: rule.bank,
      template: rule.template,
      dataPages,
      documents: splitDocuments(pages, perPage, rule, dataPages),
      confidence,
    };
  }
  return null;
}

/**
 * Does this file open a letter of `bank` — is its first page the page that
 * lender's letter starts with? False for a lender with no such marker.
 *
 * Several PDFs dropped at once: a file that opens a letter is a new letter, a
 * file that does not is the rest of the one before it (lib/bank-parser/assemble).
 */
export function opensLetter(pages: RawPage[], bank: BankId): boolean | null {
  const rule = RULES.find((r) => r.bank === bank);
  if (!rule?.docStart || !pages.length) return null;
  return has(pageText(pages[0]), rule.docStart);
}

/**
 * Split a file into separate statements.
 *
 * One Leumi sample is two complete statements in one PDF — the four pages of fee
 * boilerplate simply start again halfway through. A start marker only opens a
 * new statement once the previous one has produced data; otherwise a header
 * repeated on every page would split the file into single pages.
 */
function splitDocuments(
  pages: RawPage[],
  perPage: string[],
  rule: Rule,
  dataPages: number[]
): { from: number; to: number; dataPages: number[] }[] {
  const all = [{ from: 1, to: pages.length, dataPages }];
  if (!rule.docStart) return all;

  const starts: number[] = [];
  let seenData = false;
  pages.forEach((p, i) => {
    if (has(perPage[i], rule.docStart!) && (starts.length === 0 || seenData)) {
      starts.push(p.page);
      seenData = false;
    }
    if (dataPages.includes(p.page)) seenData = true;
  });

  if (starts.length <= 1) return all;

  return starts.map((from, i) => {
    const to = i + 1 < starts.length ? starts[i + 1] - 1 : pages.length;
    return { from, to, dataPages: dataPages.filter((d) => d >= from && d <= to) };
  });
}
