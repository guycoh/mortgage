// What a loaded document IS, in the advisor's words rather than the file's.
//
// Mizrahi names every letter "דוח יתרות מזרחי טפחות <client> <date>", so three
// letters of one household differ only by "(1)" and "(2)" at the end of the
// name, and that end is exactly what a truncated label cuts off. A bank letter
// is told apart by its תיק and what the loan was for; a credit report by whose
// it is. The file name stays available on hover, never as the label.

import type { ImportSummary } from "./credit";

export interface DocEntry {
  /** Index into `reports`: the document this entry opens. */
  doc: number;
  kind: "bank" | "credit";
  /** What the bank mark is drawn from. */
  lender: string;
  /** "תיק 428946023", or the person a credit report is about. */
  title: string;
  /** Purpose, track count; quiet. */
  detail: string[];
  /** Files the document was put back together from (a letter sent in parts). */
  parts: number;
  date: string;
  fileName: string;
}

const tracks = (n: number) => (n === 1 ? "מסלול אחד" : `${n} מסלולים`);
const debts = (n: number) => (n === 1 ? "התחייבות אחת" : `${n} התחייבויות`);

/**
 * One entry per תיק for a bank letter (a single PDF can hold three of them),
 * one per report for a credit report.
 */
export function docEntries(reports: ImportSummary[]): DocEntry[] {
  return reports.flatMap((r, doc): DocEntry[] => {
    const parts = r.fileName ? r.fileName.split(" + ").length : 1;
    const base = { doc, parts, date: r.reportDate, fileName: r.fileName };
    if (r.bank) {
      const lender = r.bank.bankLabel || r.loans[0]?.source_bank || "";
      const loans = r.bank.loans.filter((l) => l.tranches.length);
      if (!loans.length) {
        return [{ ...base, kind: "bank", lender, title: lender || "תדפיס משכנתא", detail: [tracks(r.loans.length)] }];
      }
      return loans.map((l) => ({
        ...base,
        kind: "bank" as const,
        lender,
        title: l.loanNumber ? `תיק ${l.loanNumber}` : lender || "תדפיס משכנתא",
        detail: [l.purpose, tracks(l.tranches.length)].filter(Boolean),
      }));
    }
    return [
      {
        ...base,
        kind: "credit",
        lender: "",
        title: r.clientName || "חיווי אשראי",
        detail: ["חיווי אשראי", debts(r.loans.filter((l) => !l.is_guarantor).length)],
      },
    ];
  });
}

/** The people named across the documents, each once, in the order met. */
export function householdNames(reports: ImportSummary[]): string[] {
  const seen = new Map<string, string>();
  for (const r of reports) {
    for (const raw of (r.clientName || "").split(/[,،]/)) {
      const name = raw.replace(/\s+/g, " ").trim();
      if (name && !seen.has(name)) seen.set(name, name);
    }
  }
  return [...seen.values()];
}

/** "3 תדפיסי משכנתא" / "חיווי אשראי ו־2 תדפיסי משכנתא". */
export function docsLine(reports: ImportSummary[]): string {
  const bank = reports.filter((r) => r.bank).length;
  const credit = reports.length - bank;
  const out: string[] = [];
  if (credit) out.push(credit === 1 ? "חיווי אשראי" : `${credit} דוחות חיווי אשראי`);
  if (bank) out.push(bank === 1 ? "תדפיס משכנתא" : `${bank} תדפיסי משכנתא`);
  return out.join(" ו");
}

/** The lenders behind the bank letters, each once. */
export function lendersLine(reports: ImportSummary[]): string {
  return [...new Set(reports.filter((r) => r.bank).map((r) => r.bank!.bankLabel).filter(Boolean))].join(", ");
}

/** The dates the documents were printed, each once, oldest first. */
export function reportDates(reports: ImportSummary[]): string[] {
  const key = (d: string) => d.split("/").reverse().join("");
  return [...new Set(reports.map((r) => r.reportDate).filter(Boolean))].sort((a, b) => key(a).localeCompare(key(b)));
}

/** A short name for a viewer tab. */
export function docTab(r: ImportSummary): string {
  if (r.bank) {
    const n = r.bank.loans.map((l) => l.loanNumber).filter(Boolean);
    if (n.length === 1) return `תיק ${n[0]}`;
    if (n.length > 1) return `${n.length} תיקים · ${r.bank.bankLabel}`;
    return r.bank.bankLabel || "תדפיס משכנתא";
  }
  return r.clientName ? `חיווי · ${r.clientName}` : "חיווי אשראי";
}
