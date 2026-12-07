// Read a mortgage statement, whichever of the supported lenders printed it.
//
// Detection first, then the matching reader. A template that is recognised but
// not yet implemented says so by name — "בנק לאומי" rather than "unsupported
// file" — because the two are different problems for whoever is holding the PDF.

import type { RawPage } from "@/lib/credit-parser/types";
import { detectBank, type Detection } from "./detect";
import { parseDiscount } from "./banks/discount";
import { parsePoalim } from "./banks/poalim";
import { parseLeumi } from "./banks/leumi";
import { parseMizrahi } from "./banks/mizrahi";
import { parseJerusalem } from "./banks/jerusalem";
import { parseFibi } from "./banks/fibi";
import { BANK_LABEL, type BankStatement } from "./types";
import { pageLines, toDate } from "./text";
import { fxCurrencyNamed, primeByAnchor, settlePaymentDay, termAgainstMonthly } from "./checks";

/** True when this looks like a bank mortgage statement at all. */
export function isBankStatement(pages: RawPage[]): boolean {
  return detectBank(pages) !== null;
}

/**
 * Parse a statement into tranches.
 *
 * Throws rather than returning an empty statement: a mortgage that silently
 * reads as zero tranches would fill the board with nothing and look like the
 * client has no debt.
 */
export function parseBankStatement(pages: RawPage[]): BankStatement {
  const det = detectBank(pages);
  if (!det) {
    throw new Error(
      "לא זוהתה תבנית בנק מוכרת בקובץ. נתמכים: דיסקונט, מרכנתיל, לאומי, הפועלים, מזרחי טפחות, ירושלים, הבינלאומי."
    );
  }

  switch (det.bank) {
    case "discount":
    case "mercantile":
      return withMeta(parseDiscount(pages, det.bank, det.dataPages), det);
    case "poalim":
      return withMeta(parsePoalim(pages, det.dataPages), det);
    case "leumi":
      // One file can hold two complete statements — two different mortgages for
      // the same borrower, boilerplate and all. Each is parsed against its own
      // pages and the results joined, because reading them together mixes two
      // mortgages into one balance and reading only the first loses half the debt.
      // And one statement can itself cover two loans — one appendix per loan,
      // then each loan's grid pages under its own "בהלוואה <number>" heading
      // (Yaniv, 04/10/2026: 01-65 on pp. 7–8, 02-64 on p. 9). Read as one, every
      // tranche was filed under the first loan number and that loan took the
      // second one's printed total. So each document is split by the loan its
      // pages name, and every part parsed on its own.
      return withMeta(
        joinStatements(
          det.documents.flatMap((d) => byLeumiLoan(pages, d.dataPages).map((dp) => parseLeumi(pages, dp)))
        ),
        det
      );
    case "mizrahi":
      // One PDF can hold several תיקים, each its own letter with its own
      // "מס' תיק", מטרת הלוואה and summary page (בר לב, 10/11/2026: 425622954
      // רכישת דירה, 444004091 כל מטרה, 444058015 מיחזור בבנק-לא לדיור). Read
      // as one, every part took the first file's number and purpose, so the
      // כל מטרה money imported as housing. Each file is read against its own
      // pages: the head (number, purpose, header figures) is the slice's first
      // page and the summary is that file's own.
      return withMeta(
        joinStatements(
          det.documents.map((d) =>
            parseMizrahi(
              pages.filter((p) => p.page >= d.from && p.page <= d.to),
              d.dataPages
            )
          )
        ),
        det
      );
    case "jerusalem":
      return withMeta(parseJerusalem(pages), det);
    case "fibi":
      return withMeta(parseFibi(pages), det);
    default:
      throw new Error(
        `זוהה מסמך של ${BANK_LABEL[det.bank]}, אך הקריאה עבור התבנית הזו עדיין לא נתמכת.`
      );
  }
}

/**
 * Join the statements found in one file.
 *
 * Same borrower, several mortgages. Loans and tranches concatenate; the client
 * and the date come from the first that states them, since a blank in one
 * document should not erase a value the other printed.
 */
function joinStatements(
  parts: BankStatement[],
  note = (n: number) => `הקובץ מכיל ${n} הלוואות נפרדות — כולן נקראו.`
): BankStatement {
  const { kept: live, reprints } = dropReprints(parts.filter((p) => p.tranches.length));
  if (live.length <= 1) {
    const only = live[0] ?? parts[0];
    return reprints ? { ...only, warnings: [REPRINT_NOTE, ...only.warnings] } : only;
  }
  const first = live[0];
  return {
    ...first,
    client: {
      name: live.find((p) => p.client.name)?.client.name ?? "",
      idNumber: live.find((p) => p.client.idNumber)?.client.idNumber ?? "",
      address: live.find((p) => p.client.address)?.client.address ?? "",
    },
    loans: live.flatMap((p) => p.loans),
    tranches: live.flatMap((p) => p.tranches),
    printedPayoff: live.every((p) => p.printedPayoff != null)
      ? Math.round(live.reduce((s, p) => s + p.printedPayoff!, 0) * 100) / 100
      : null,
    totals: {
      balance: live.reduce((s, p) => s + p.totals.balance, 0),
      payoff: live.reduce((s, p) => s + p.totals.payoff, 0),
      monthly: live.reduce((s, p) => s + p.totals.monthly, 0),
      breakFee: live.reduce((s, p) => s + p.totals.breakFee, 0),
    },
    bankLabel: [...new Set(live.map((p) => p.bankLabel).filter(Boolean))].join(" ו"),
    warnings: [
      note(live.length),
      ...(reprints ? [REPRINT_NOTE] : []),
      ...live.flatMap((p) => p.warnings),
    ],
  };
}

/**
 * Group a Leumi document's grid pages by the loan each one is headed with. A
 * page that names no loan (a continuation) stays with the loan before it.
 */
function byLeumiLoan(pages: RawPage[], dataPages: number[]): number[][] {
  const groups: { loan: string; pages: number[] }[] = [];
  for (const n of dataPages) {
    const page = pages.find((p) => p.page === n);
    const text = page ? pageLines(page).map((l) => l.text).join("\n") : "";
    const loan = (text.match(/בהלוואה\s*(\d[\d-]{7,})/) ?? [])[1] ?? "";
    const last = groups[groups.length - 1];
    if (last && (!loan || loan === last.loan)) last.pages.push(n);
    else groups.push({ loan, pages: [n] });
  }
  return groups.length ? groups.map((g) => g.pages) : [dataPages];
}

/**
 * The letters of one household read as one mortgage.
 *
 * Mizrahi sends a letter per תיק, so a household with three תיקים arrives as
 * three PDFs. The board already holds every row; the readings (the client
 * summary, the mortgage analysis, the cost map) read a statement, and they used
 * to take the first letter alone, so two of the three תיקים were missing from
 * every reading. Joined the way one PDF holding three תיקים is joined.
 */
export function joinLetters(parts: BankStatement[]): BankStatement | null {
  if (!parts.length) return null;
  return parts.length === 1
    ? parts[0]
    : joinStatements(parts, (n) => `נקראו ${n} תדפיסים נפרדים כמשכנתא אחת.`);
}

const REPRINT_NOTE ="אותה הלוואה מופיעה בקובץ יותר מפעם אחת — נקראה פעם אחת בלבד.";

/**
 * Drop a statement that is the same loan printed again.
 *
 * The bank's site prints a statement per click, and a client who clicks twice
 * sends one PDF holding the same letter twice — seconds apart, every figure
 * identical (Gonen, 15/10/2026: pages 9–16 reprint pages 1–8 at 13:30:10 instead
 * of 13:30:06). Joined as two mortgages it doubled the debt on the board. A
 * second mortgage at the same lender has its own loan number, so the set of
 * tranche ids is what tells a reprint from a second loan. Where the same loan
 * appears under two dates, the later statement is the one that is still true.
 */
function dropReprints(parts: BankStatement[]): { kept: BankStatement[]; reprints: number } {
  const byKey = new Map<string, BankStatement>();
  const order: string[] = [];
  for (const p of parts) {
    const key = p.tranches.map((t) => t.uid).sort().join("|");
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, p);
      order.push(key);
    } else if ((toDate(p.statementDate)?.getTime() ?? 0) > (toDate(prev.statementDate)?.getTime() ?? 0)) {
      byKey.set(key, p);
    }
  }
  return { kept: order.map((k) => byKey.get(k)!), reprints: parts.length - order.length };
}

/**
 * Say what did not come through.
 *
 * The mix needs a balance, a rate and a term per tranche. A missing rate does
 * not fail loudly — it lands in the board as 0% and quietly understates the
 * cost of the mortgage — so every gap is named against the tranche it belongs
 * to and carried to the surface.
 */
function auditTranches(st: BankStatement): string[] {
  const out: string[] = [];
  for (const t of st.tranches) {
    const missing: string[] = [];
    if (t.rate === null) missing.push("ריבית");
    if (!t.months) missing.push("יתרת תקופה");
    if (t.balance === null) missing.push("יתרה");
    if (missing.length) {
      out.push(
        `${t.loanNumber}${t.trancheNumber ? ` חלק ${t.trancheNumber}` : ""}: לא נקראו ${missing.join(", ")} — יש להשלים ידנית.`
      );
    }
  }
  return out;
}

/** Carry the detection's own findings onto the statement. */
/**
 * A מענק is a grant on every bank's letter, whatever column says so. Poalim
 * prints it as סוג הלוואה (its reader sets `grant`); another bank may put the
 * word in the track, the funding source (Mizrahi's סוג ההלוואה), the repayment
 * method or the purpose. One rule for every template, after every reader, so a
 * new bank's grant is not priced as a loan until someone notices.
 */
function markGrants(st: BankStatement) {
  const all = [...st.tranches, ...st.loans.flatMap((l) => l.tranches)];
  for (const t of all)
    if (!t.grant && /מענק/.test(`${t.rawTrack} ${t.fundingSource} ${t.amortization} ${t.purpose}`)) t.grant = true;
}

function withMeta(st: BankStatement, det: Detection): BankStatement {
  markGrants(st);
  settlePaymentDay(st);
  const warnings = [
    ...st.warnings,
    ...auditTranches(st),
    ...primeByAnchor(st),
    ...fxCurrencyNamed(st),
    ...termAgainstMonthly(st),
  ];
  if (det.confidence < 0.8) {
    warnings.push(`זיהוי התבנית בביטחון ${Math.round(det.confidence * 100)}% בלבד — כדאי לוודא את הנתונים.`);
  }
  return { ...st, template: det.template, warnings };
}

export { detectBank };
export type { Detection };
export * from "./types";
